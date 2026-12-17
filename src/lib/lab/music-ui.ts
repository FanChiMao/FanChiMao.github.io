/**
 * The AI Lab's music tool (Intel DevCup 2022, CyberAudio): a song in, one part separated out by
 * Open-Unmix, then that part written down as notes by Basic Pitch.
 *
 * The page decodes the song (the browser resamples it to 44.1 kHz), the worker does the models.
 * Every version plays in step (original, the part, the rest, the notes as a synth), so switching
 * between them is instant; the stage draws their waveforms and, once transcribed, a piano roll.
 * The notes are also written out as sheet music (music-score.ts puts them on bars and beats,
 * OpenSheetMusicDisplay engraves them, loaded only then), following playback bar by bar.
 */
import type { MusicMessage, MusicRequest } from './protocol';
import type { Note } from './music-dsp';
import { cleanNotes, toMidi, toWav } from './music-dsp';
import { timeAt, toScore, unitAt, type Score } from './music-score';
import MusicWorker from './music.worker.ts?worker';
import { begin, end, isMobile } from './guard';

export type Stem = 'vocals' | 'drums' | 'bass' | 'other';
type Track = 'mix' | 'stem' | 'rest' | 'midi';

export type MusicConfig = {
  /** Each part's Open-Unmix model. */
  stems: Record<Stem, string>;
  basicPitch: string;
  /** At most this many seconds of a song are used (less on phones). */
  maxSeconds: number;
  maxSecondsMobile: number;
  text: {
    parts: Record<Stem, string>;
    rest: Record<Stem, string>;
    run: Record<Stem, string>;
    [key: string]: string | Record<Stem, string>;
  };
  status: Record<string, string>;
};

const RATE = 44100;

export function setupMusic(root: HTMLElement, cfg: MusicConfig, opts: { signal: AbortSignal; onBusy: (on: boolean) => void; localModels?: string | null; blocked?: () => boolean }) {
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  /** The device cannot run the models (requirements.ts): the run button stays off. */
  const blocked = () => opts.blocked?.() ?? false;
  const stage = $<HTMLElement>('[data-music-stage]');
  const cv = $<HTMLCanvasElement>('[data-music-canvas]');
  const hud = $<HTMLElement>('[data-music-hud]');
  const bar = $<HTMLElement>('[data-music-bar]');
  const statusEl = $<HTMLElement>('[data-music-status]');
  const runBtn = $<HTMLButtonElement>('[data-music-run]');
  const runLabel = $<HTMLElement>('[data-music-run-label]');
  const noteBtn = $<HTMLButtonElement>('[data-music-notes]');
  const fileInput = $<HTMLInputElement>('[data-music-file]');
  const drop = $<HTMLElement>('[data-music-drop]');
  /** One button per sample song, its file in data-music-sample. */
  const sampleBtns = root.querySelectorAll<HTMLButtonElement>('[data-music-sample]');
  const player = $<HTMLElement>('[data-music-player]');
  const playBtn = $<HTMLButtonElement>('[data-music-play]');
  const seek = $<HTMLInputElement>('[data-music-seek]');
  const wave = $<HTMLCanvasElement>('[data-music-wave]');
  const timeLabel = $<HTMLElement>('[data-music-time]');
  const listen = $<HTMLElement>('[data-music-listen]');
  const saves = $<HTMLElement>('[data-music-saves]');
  const scoreBox = $<HTMLElement>('[data-music-score]');
  const sheetBox = $<HTMLElement>('[data-music-sheet-box]');
  const sheetEl = $<HTMLElement>('[data-music-sheet]');
  const mark = $<HTMLElement>('[data-music-mark]');
  const scoreInfo = $<HTMLElement>('[data-music-score-info]');
  const tempoBtns = root.querySelectorAll<HTMLButtonElement>('[data-music-tempo]');
  const bpmInput = $<HTMLInputElement>('[data-music-bpm]');
  const views = $<HTMLElement>('[data-music-views]');
  const { signal } = opts;
  const t = cfg.text as Record<string, string> & MusicConfig['text'];
  const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

  const models = structuredClone(cfg.stems);
  let basicPitch = cfg.basicPitch;
  // Test hook, as on the other tools: ?models=http://127.0.0.1:4330/ serves the same names locally.
  if (opts.localModels) {
    for (const k of Object.keys(models) as Stem[]) models[k] = opts.localModels + models[k].split('/').pop();
    basicPitch = opts.localModels + basicPitch.split('/').pop();
  }

  const say = (msg: string, tone: '' | 'error' = '') => {
    statusEl.textContent = msg;
    statusEl.dataset.tone = tone;
  };
  const showHud = (msg: string, fraction: number | null) => {
    hud.textContent = msg;
    bar.hidden = fraction === null;
    if (fraction !== null) bar.style.setProperty('--p', String(fraction));
  };
  const setState = (s: 'empty' | 'ready' | 'busy') => (stage.dataset.state = s);
  const chosenStem = () => (root.querySelector<HTMLInputElement>('[data-music-stem]:checked')?.value ?? 'vocals') as Stem;
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ---- What is loaded: the song, and what has been made from it.
  let ctx: AudioContext | null = null;
  const audio = () => (ctx ??= new AudioContext({ sampleRate: RATE }));
  let name = 'song';
  let buffers: Partial<Record<Track, AudioBuffer>> = {};
  let stemOf: Stem | null = null; // the part `stem` and `rest` hold
  let notes: Note[] = [];
  let pick: Track = 'mix';
  // The sample song plays and transcribes but its results are not offered for download.
  let fromSampleSong = false;
  // The score: the song's onset envelope (from the worker), the notes on bars, and the engraver.
  let envelope: Float32Array | null = null;
  let score: Score | null = null;
  let tempoScale = 1;
  // A tempo the user typed; while set, ½× and 2× change it instead of the estimate's scale.
  let fixedBpm: number | undefined;
  const BPM_MIN = 30;
  const BPM_MAX = 300;
  let view: 'wave' | 'score' = 'wave';
  let busy = false;
  let job = 0;

  // ---- Drawing: a lane per waveform, and the piano roll above them once there are notes.
  type Peaks = { width: number; lo: Float32Array; hi: Float32Array };
  const peaks = new Map<AudioBuffer, Peaks>();
  const peaksOf = (buf: AudioBuffer, width: number): Peaks => {
    const have = peaks.get(buf);
    if (have && have.width === width) return have;
    const lo = new Float32Array(width);
    const hi = new Float32Array(width);
    const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
    const per = buf.length / width;
    for (let x = 0; x < width; x++) {
      let a = 0;
      let b = 0;
      const s = Math.floor(x * per);
      const e = Math.min(buf.length, Math.floor((x + 1) * per));
      for (let i = s; i < e; i += 4) {
        let v = 0;
        for (const ch of chans) v += ch[i];
        v /= chans.length;
        if (v < a) a = v;
        if (v > b) b = v;
      }
      lo[x] = a;
      hi[x] = b;
    }
    const p = { width, lo, hi };
    peaks.set(buf, p);
    return p;
  };
  // The stage's gold on the dark stage, as on the other tools; ink on paper in light mode.
  const colours = () =>
    document.documentElement.dataset.theme === 'dark'
      ? { accent: '#ffc864', text: '#ffffff', muted: 'rgba(255,255,255,0.55)', line: 'rgba(255,255,255,0.07)', tab: 'rgba(11,16,32,0.78)' }
      : { accent: '#c98a12', text: '#0c1222', muted: 'rgba(12,18,34,0.5)', line: 'rgba(12,18,34,0.06)', tab: 'rgba(255,255,255,0.85)' };
  const duration = () => buffers.mix?.duration ?? 0;
  const lanes = (): { track: Track; label: string }[] => {
    if (!buffers.mix) return [];
    const list: { track: Track; label: string }[] = [{ track: 'mix', label: t.mix }];
    if (buffers.stem && stemOf) list.push({ track: 'stem', label: t.parts[stemOf] }, { track: 'rest', label: t.rest[stemOf] });
    return list;
  };
  const draw = (at = position()) => {
    const dpr = devicePixelRatio || 1;
    const W = Math.round(cv.clientWidth * dpr);
    const H = Math.round(cv.clientHeight * dpr);
    if (!W || !H) return;
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    const c = colours();
    const L = lanes();
    if (!L.length) return;
    const pad = 12 * dpr;
    const roll = notes.length ? Math.round(H * 0.58) : 0;
    const laneH = (H - roll - pad * (L.length + 1)) / L.length;
    const x0 = pad;
    const w = W - 2 * pad;
    const dur = duration() || 1;
    const px = (sec: number) => x0 + (sec / dur) * w;
    g.font = `600 ${Math.round(11 * dpr)}px system-ui, sans-serif`;
    g.textBaseline = 'top';

    if (roll) {
      // Piano roll: one row per semitone over the notes' range, the notes sounding now lit up.
      let lo = 127;
      let hi = 0;
      for (const n of notes) {
        lo = Math.min(lo, n[2]);
        hi = Math.max(hi, n[2]);
      }
      lo -= 2;
      hi += 2;
      const top = pad;
      const rh = (roll - pad) / (hi - lo + 1);
      g.globalAlpha = 0.5;
      g.fillStyle = c.line;
      for (let p = lo; p <= hi; p++) if ([1, 3, 6, 8, 10].includes(p % 12)) g.fillRect(x0, top + (hi - p) * rh, w, rh);
      g.globalAlpha = 1;
      if (score) {
        // Bar lines of the score, so the roll and the sheet line up.
        g.fillStyle = c.line;
        for (let b = 0; b <= score.bars; b++) {
          const sec = timeAt(score.grid, b * 16);
          if (sec >= 0 && sec <= dur) g.fillRect(px(sec) - dpr / 2, top, dpr, roll - pad);
        }
      }
      for (const [s, e, p, a] of notes) {
        const on = at >= s && at < e;
        g.fillStyle = on ? c.text : c.accent;
        g.globalAlpha = on ? 1 : 0.35 + 0.65 * Math.min(1, a * 1.6);
        g.fillRect(px(s), top + (hi - p) * rh + 0.5, Math.max(1.5 * dpr, px(e) - px(s)), Math.max(1, rh - 1));
      }
      g.globalAlpha = 1;
      g.fillStyle = c.muted;
      const octave = (p: number) => `C${Math.floor(p / 12) - 1}`;
      for (let p = lo; p <= hi; p++) if (p % 12 === 0) g.fillText(octave(p), x0 + 4 * dpr, top + (hi - p) * rh + 2 * dpr);
    }

    L.forEach((lane, i) => {
      const buf = buffers[lane.track]!;
      const top = roll + pad + i * (laneH + pad);
      const mid = top + laneH / 2;
      const pk = peaksOf(buf, Math.max(1, Math.round(w / dpr)));
      const lit = lane.track === pick;
      const step = w / pk.width;
      for (let x = 0; x < pk.width; x++) {
        const played = (x + 0.5) / pk.width <= at / dur;
        g.fillStyle = lit ? c.accent : c.muted;
        g.globalAlpha = (lit ? 1 : 0.4) * (played || at === 0 ? 1 : 0.6);
        const y1 = mid - pk.hi[x] * laneH * 0.42;
        const y2 = mid - pk.lo[x] * laneH * 0.42;
        g.fillRect(x0 + x * step, y1, Math.max(1, step * 0.8), Math.max(1, y2 - y1));
      }
      g.globalAlpha = 1;
      // The label on a small tab, so it reads over the waveform.
      const tw = g.measureText(lane.label).width + 10 * dpr;
      g.fillStyle = c.tab;
      g.beginPath();
      g.roundRect(x0, top, tw, 17 * dpr, 4 * dpr);
      g.fill();
      g.fillStyle = lit ? c.text : c.muted;
      g.fillText(lane.label, x0 + 5 * dpr, top + 3 * dpr);
    });

    if (at > 0) {
      g.fillStyle = c.text;
      g.fillRect(px(at) - dpr / 2, 0, dpr, H);
    }
  };

  // The bar under the stage: the song's waveform, lit up to where it plays.
  const drawWave = (at = position()) => {
    const dpr = devicePixelRatio || 1;
    const W = Math.round(wave.clientWidth * dpr);
    const H = Math.round(wave.clientHeight * dpr);
    const buf = buffers[pick] ?? buffers.mix;
    if (!W || !H || !buf) return;
    if (wave.width !== W || wave.height !== H) {
      wave.width = W;
      wave.height = H;
    }
    const g = wave.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    const css = getComputedStyle(wave);
    const c = { accent: css.getPropertyValue('--accent').trim() || '#3b82f6', line: css.getPropertyValue('--border').trim() || 'rgba(128,128,128,.35)' };
    const cols = Math.max(1, Math.round(W / (3 * dpr)));
    const pk = peaksOf(buf, cols);
    let most = 1e-6;
    for (let x = 0; x < cols; x++) most = Math.max(most, pk.hi[x] - pk.lo[x]);
    const slot = W / cols;
    for (let x = 0; x < cols; x++) {
      const h = Math.max(2 * dpr, (H - 2 * dpr) * ((pk.hi[x] - pk.lo[x]) / most));
      g.fillStyle = (x + 0.5) / cols <= at / (duration() || 1) ? c.accent : c.line;
      g.fillRect(x * slot + slot * 0.15, (H - h) / 2, Math.max(1, slot * 0.7), h);
    }
  };
  const label = (at = position()) => (timeLabel.textContent = `${clock(at)} / ${clock(duration())}`);
  const refresh = () => {
    const at = position();
    draw(at);
    drawWave(at);
    label(at);
    follow(at);
    seek.value = String(Math.round(at * 10));
  };
  // Redraw when the theme changes.
  const themeWatch = new MutationObserver(() => refresh());
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => themeWatch.disconnect());
  let resizeFrame = 0;
  window.addEventListener(
    'resize',
    () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        if (score && view === 'score' && sheetBox.clientWidth !== laidWidth) engrave();
        refresh();
      });
    },
    { signal },
  );

  // ---- Sheet music, the stage's second view. The engraver (about 1 MB) loads with the first score;
  // the highlight follows playback bar by bar, and a click on a bar plays from there.
  let osmd: any = null;
  let boxes: ({ x: number; y: number; w: number; h: number } | null)[] = [];
  let markBar = -2;
  let laidWidth = 0;
  const engrave = () => {
    const narrow = sheetBox.clientWidth < 560;
    osmd.zoom = narrow ? 0.6 : 0.8;
    osmd.render();
    laidWidth = sheetBox.clientWidth;
    // Each bar's box (all staves), in pixels from the top left of the sheet.
    const unit = 10 * osmd.zoom;
    boxes = (osmd.GraphicSheet?.MeasureList ?? []).map((staves: any[]) => {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const gm of staves ?? []) {
        const ps = gm?.PositionAndShape;
        if (!ps) continue;
        x0 = Math.min(x0, ps.AbsolutePosition.x);
        x1 = Math.max(x1, ps.AbsolutePosition.x + ps.Size.width);
        // From the top staff line to the bottom one (a staff is 4 units tall), with room for stems.
        y0 = Math.min(y0, ps.AbsolutePosition.y);
        y1 = Math.max(y1, ps.AbsolutePosition.y + 4);
      }
      if (!Number.isFinite(x0)) return null;
      return { x: x0 * unit, y: (y0 - 3) * unit, w: (x1 - x0) * unit, h: (y1 - y0 + 6) * unit };
    });
    markBar = -2;
    follow(position());
  };
  /** Moves the highlight to the bar being played; scrolls the sheet along while playing. */
  function follow(at: number) {
    if (!score || !boxes.length || scoreBox.hidden) return;
    const bar = playing || at > 0 ? Math.floor(unitAt(score.grid, at) / 16) : -1;
    if (bar === markBar) return;
    markBar = bar;
    const b = boxes[bar];
    mark.hidden = !b;
    if (!b) return;
    const y = b.y + sheetEl.offsetTop;
    Object.assign(mark.style, { left: `${b.x + sheetEl.offsetLeft}px`, top: `${y}px`, width: `${b.w}px`, height: `${b.h}px` });
    if (playing && (y < sheetBox.scrollTop || y + b.h > sheetBox.scrollTop + sheetBox.clientHeight)) sheetBox.scrollTo({ top: Math.max(0, y - 12), behavior: 'smooth' });
  }
  const setView = (v: 'wave' | 'score', lay = true) => {
    view = score ? v : 'wave';
    scoreBox.hidden = view !== 'score';
    views.hidden = !score;
    views.querySelectorAll<HTMLElement>('[data-music-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.musicView === view)));
    if (lay && view === 'score' && osmd && sheetBox.clientWidth !== laidWidth) engrave();
    markBar = -2;
    follow(position());
  };
  views.addEventListener(
    'click',
    (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-music-view]');
      if (b) setView(b.dataset.musicView as 'wave' | 'score');
    },
    { signal },
  );
  const program = (stem: Stem) => (stem === 'bass' ? 33 : 0);
  const writeScore = async () => {
    if (!envelope || !notes.length || !stemOf) return;
    score = toScore(notes, envelope, duration(), { title: name, part: t.parts[stemOf], program: program(stemOf), scale: tempoScale, bpm: fixedBpm });
    const key = fill(score.key.minor ? t.keyMinor : t.keyMajor, { k: score.key.name });
    scoreInfo.textContent = fill(t.scoreInfo, { bpm: Math.round(score.grid.bpm), key });
    bpmInput.value = String(Math.round(score.grid.bpm));
    bpmInput.disabled = false;
    tempoBtns.forEach((b) => {
      const f = Number(b.dataset.musicTempo);
      b.disabled = fixedBpm ? fixedBpm * f > BPM_MAX || fixedBpm * f < BPM_MIN : f * tempoScale > 2 || f * tempoScale < 0.5;
    });
    setView('score', false); // laid out below, once the new score is loaded
    if (!osmd) {
      const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay');
      osmd = new OpenSheetMusicDisplay(sheetEl, {
        autoResize: false,
        backend: 'svg',
        autoBeam: true,
        drawTitle: false,
        drawSubtitle: false,
        drawComposer: false,
        drawLyricist: false,
        drawCredits: false,
        drawPartNames: false,
        drawMeasureNumbers: true,
        drawingParameters: 'compacttight',
      });
    }
    await osmd.load(score.xml);
    engrave();
    draw();
  };
  const clearScore = () => {
    score = null;
    envelope = null;
    tempoScale = 1;
    fixedBpm = undefined;
    bpmInput.value = '';
    boxes = [];
    laidWidth = 0;
    mark.hidden = true;
    osmd?.clear();
    setView('wave');
  };
  sheetBox.addEventListener(
    'click',
    (e) => {
      if (!score || busy) return;
      const r = sheetEl.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const bar = boxes.findIndex((b) => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      if (bar >= 0) seekTo(Math.max(0, timeAt(score.grid, bar * 16)) + 0.001);
    },
    { signal },
  );
  tempoBtns.forEach((btn) =>
    btn.addEventListener(
      'click',
      async () => {
        if (!score || busy) return;
        const f = Number(btn.dataset.musicTempo);
        if (fixedBpm) fixedBpm = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(fixedBpm * f)));
        else tempoScale *= f;
        try {
          await writeScore();
        } catch (err) {
          fail(err);
        }
      },
      { signal },
    ),
  );

  // A typed tempo rewrites the score at exactly that tempo; clearing the box goes back to the estimate.
  bpmInput.addEventListener(
    'change',
    async () => {
      if (!score || busy) return;
      const raw = bpmInput.value.trim();
      const v = Math.round(Number(raw));
      if (raw && !(v >= BPM_MIN && v <= BPM_MAX)) {
        bpmInput.value = String(Math.round(score.grid.bpm));
        return;
      }
      fixedBpm = raw ? v : undefined;
      tempoScale = 1;
      try {
        await writeScore();
      } catch (err) {
        fail(err);
      }
    },
    { signal },
  );

  // ---- Playback: every version starts together, each through its own gain, so the listen
  // switch only changes which one is heard.
  let sources: AudioBufferSourceNode[] = [];
  let gains: Partial<Record<Track, GainNode>> = {};
  let startedAt = 0; // context time minus song time while playing
  let pausedAt = 0;
  let playing = false;
  let frame = 0;
  const position = () => (playing && ctx ? Math.min(duration(), ctx.currentTime - startedAt) : pausedAt);
  const stopSources = () => {
    for (const s of sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {}
      s.disconnect();
    }
    sources = [];
    gains = {};
  };
  const pause = () => {
    if (!playing) return;
    pausedAt = position();
    playing = false;
    stopSources();
    cancelAnimationFrame(frame);
    playBtn.dataset.playing = 'false';
    playBtn.setAttribute('aria-label', t.play);
    refresh();
  };
  const tick = () => {
    if (!playing) return;
    if (position() >= duration() - 0.01) {
      pause();
      pausedAt = 0;
      refresh();
      return;
    }
    refresh();
    frame = requestAnimationFrame(tick);
  };
  const play = async () => {
    if (!buffers.mix || playing) return;
    const ac = audio();
    await ac.resume();
    if (pausedAt >= duration() - 0.05) pausedAt = 0;
    for (const [track, buf] of Object.entries(buffers) as [Track, AudioBuffer][]) {
      const src = ac.createBufferSource();
      src.buffer = buf;
      const gain = ac.createGain();
      gain.gain.value = track === pick ? 1 : 0;
      src.connect(gain).connect(ac.destination);
      src.start(ac.currentTime + 0.03, pausedAt);
      sources.push(src);
      gains[track] = gain;
    }
    startedAt = ac.currentTime + 0.03 - pausedAt;
    playing = true;
    playBtn.dataset.playing = 'true';
    playBtn.setAttribute('aria-label', t.pause);
    frame = requestAnimationFrame(tick);
  };
  const seekTo = (sec: number) => {
    const was = playing;
    pause();
    pausedAt = Math.max(0, Math.min(duration(), sec));
    refresh();
    if (was) void play();
  };
  const choosePick = (track: Track) => {
    if (!buffers[track]) return;
    pick = track;
    const now = ctx?.currentTime ?? 0;
    for (const [k, g] of Object.entries(gains) as [Track, GainNode][]) g.gain.setTargetAtTime(k === track ? 1 : 0, now, 0.012);
    listen.querySelectorAll<HTMLInputElement>('input').forEach((r) => (r.checked = r.value === track));
    refresh();
  };
  playBtn.addEventListener('click', () => (playing ? pause() : void play()), { signal });
  seek.addEventListener('input', () => seekTo(Number(seek.value) / 10), { signal });
  cv.addEventListener(
    'click',
    (e) => {
      if (!buffers.mix || busy) return;
      const r = cv.getBoundingClientRect();
      const pad = 12;
      seekTo(((e.clientX - r.left - pad) / (r.width - 2 * pad)) * duration());
    },
    { signal },
  );
  listen.addEventListener('change', (e) => choosePick((e.target as HTMLInputElement).value as Track), { signal });

  // The listen choices and downloads that exist for what has been made so far.
  const showResults = () => {
    const stem = stemOf;
    listen.querySelectorAll<HTMLElement>('[data-listen]').forEach((el) => {
      const track = el.dataset.listen as Track;
      el.hidden = !buffers[track];
      const nameEl = el.querySelector<HTMLElement>('.seg__name');
      if (nameEl && stem && track === 'stem') nameEl.textContent = t.parts[stem];
      if (nameEl && stem && track === 'rest') nameEl.textContent = t.rest[stem];
    });
    listen.hidden = !buffers.stem;
    saves.querySelectorAll<HTMLElement>('[data-music-save]').forEach((el) => {
      const what = el.dataset.musicSave as 'stem' | 'rest' | 'midi' | 'xml';
      el.hidden = what === 'midi' ? !notes.length : what === 'xml' ? !score : !buffers[what];
      const nameEl = el.querySelector<HTMLElement>('[data-music-save-name]');
      if (nameEl && stem) nameEl.textContent = what === 'stem' ? t.parts[stem] : what === 'rest' ? t.rest[stem] : what === 'midi' ? 'MIDI' : 'MusicXML';
    });
    saves.hidden = !buffers.stem || fromSampleSong;
    const drums = (stemOf ?? chosenStem()) === 'drums';
    noteBtn.hidden = !buffers.stem;
    noteBtn.disabled = busy || drums || !buffers.stem;
    noteBtn.title = drums ? t.drums : '';
  };
  const download = (bytes: Uint8Array<ArrayBuffer>, file: string, type: string) => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  saves.addEventListener(
    'click',
    (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-music-save]');
      if (!el || !stemOf || fromSampleSong) return;
      const what = el.dataset.musicSave as 'stem' | 'rest' | 'midi' | 'xml';
      if (what === 'midi') return download(toMidi(notes, program(stemOf)), `${name}_${stemOf}.mid`, 'audio/midi');
      if (what === 'xml') return score && download(new TextEncoder().encode(score.xml) as Uint8Array<ArrayBuffer>, `${name}_${stemOf}.musicxml`, 'application/vnd.recordare.musicxml+xml');
      const buf = buffers[what]!;
      const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
      download(toWav(chans, buf.sampleRate), `${name}_${what === 'stem' ? stemOf : `no-${stemOf}`}.wav`, 'audio/wav');
    },
    { signal },
  );

  // ---- The worker: one per page, made on the first run.
  let worker: Worker | null = null;
  let waiting: ((m: MusicMessage) => void) | null = null;
  let running = '';
  const onMessage = (e: MessageEvent<MusicMessage>) => {
    const m = e.data;
    if (m.type === 'progress') {
      const mb = (b: number) => (b / 2 ** 20).toFixed(0);
      if (m.stage === 'download') showHud(fill(cfg.status.download, { n: mb(m.loaded), t: m.total ? mb(m.total) : '?' }), m.total ? m.loaded / m.total : null);
      else if (m.stage === 'prepare') showHud(cfg.status.prepare, null);
      else showHud(fill(running, { n: m.loaded, t: m.total }), m.total ? m.loaded / m.total : 0);
      return;
    }
    if (m.id !== job) return;
    waiting?.(m);
  };
  const ask = (req: MusicRequest, transfer: Transferable[] = []) =>
    new Promise<MusicMessage>((resolve) => {
      if (!worker) {
        worker = new MusicWorker();
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', (e) => waiting?.({ type: 'error', id: job, message: e.message || 'worker failed', memory: false }));
      }
      waiting = resolve;
      worker.postMessage(req, transfer);
    });

  const setBusy = (on: boolean) => {
    busy = on;
    opts.onBusy(on);
    runBtn.disabled = on || !buffers.mix || blocked();
    fileInput.disabled = on;
    sampleBtns.forEach((b) => (b.disabled = on));
    root.querySelectorAll<HTMLInputElement>('[data-music-stem]').forEach((r) => (r.disabled = on));
    drop.classList.toggle('is-disabled', on);
    if (on) tempoBtns.forEach((b) => (b.disabled = true));
    if (on) bpmInput.disabled = true;
    if (on) begin('music');
    else end();
    showResults();
  };
  const fail = (err: unknown) => {
    const e = err as Error & { memory?: boolean };
    say(e.memory ? cfg.status.tooBig : fill(cfg.status.failed, { n: e.message }), 'error');
  };

  // ---- Separation: the chosen part, and the rest as what is left of the mix.
  const separateNow = async () => {
    if (!buffers.mix || busy || blocked()) return;
    pause();
    const stem = chosenStem();
    const mine = ++job;
    setBusy(true);
    root.dispatchEvent(new CustomEvent('music:run', { detail: 'separate' }));
    setState('busy');
    say('');
    running = t.separating;
    showHud(fill(running, { n: 0, t: '…' }), 0);
    const mix = buffers.mix;
    try {
      const left = mix.getChannelData(0).slice();
      const right = (mix.numberOfChannels > 1 ? mix.getChannelData(1) : mix.getChannelData(0)).slice();
      const res = await ask({ type: 'separate', id: mine, model: models[stem], left, right }, [left.buffer, right.buffer]);
      if (res.type === 'error') throw Object.assign(new Error(res.message), { memory: res.memory });
      if (res.type !== 'separated') return;
      const ac = audio();
      const stemBuf = ac.createBuffer(2, mix.length, RATE);
      const restBuf = ac.createBuffer(2, mix.length, RATE);
      stemBuf.copyToChannel(res.left, 0);
      stemBuf.copyToChannel(res.right, 1);
      for (let c = 0; c < 2; c++) {
        const m = mix.getChannelData(Math.min(c, mix.numberOfChannels - 1));
        const s = c === 0 ? res.left : res.right;
        const r = restBuf.getChannelData(c);
        for (let i = 0; i < m.length; i++) r[i] = m[i] - s[i];
      }
      buffers = { mix, stem: stemBuf, rest: restBuf };
      stemOf = stem;
      notes = [];
      clearScore();
      say(''); // the result speaks for itself: no line about how long it took
      runLabel.textContent = t.again;
      choosePick('stem');
      root.dispatchEvent(new CustomEvent('music:done', { detail: 'separate' }));
    } catch (err) {
      fail(err);
    } finally {
      setState('ready');
      setBusy(false);
      refresh();
    }
  };

  // ---- Transcription of the separated part, and a simple synth to hear the notes.
  const synth = async (list: Note[], seconds: number) => {
    const off = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
    const out = off.createGain();
    out.gain.value = 0.5;
    out.connect(off.destination);
    for (const [s, e, p, a] of list) {
      const osc = off.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 440 * 2 ** ((p - 69) / 12);
      const env = off.createGain();
      const peak = 0.12 + 0.3 * Math.min(1, a);
      const end = Math.max(s + 0.06, e);
      env.gain.setValueAtTime(0, s);
      env.gain.linearRampToValueAtTime(peak, s + 0.008);
      env.gain.setTargetAtTime(peak * 0.6, s + 0.008, 0.15);
      env.gain.setTargetAtTime(0, end, 0.04);
      osc.connect(env).connect(out);
      osc.start(s);
      osc.stop(Math.min(seconds, end + 0.3));
    }
    return off.startRendering();
  };
  const transcribe = async () => {
    const stemBuf = buffers.stem;
    if (!stemBuf || !stemOf || busy || stemOf === 'drums') return;
    pause();
    const mine = ++job;
    setBusy(true);
    root.dispatchEvent(new CustomEvent('music:run', { detail: 'transcribe' }));
    setState('busy');
    say('');
    running = t.transcribing;
    showHud(fill(running, { n: 0, t: '…' }), 0);
    try {
      // Mono at 22.05 kHz, as Basic Pitch takes it: the browser downmixes and resamples. The whole
      // song goes too, for the beats.
      const mono22 = async (buf: AudioBuffer) => {
        const off = new OfflineAudioContext(1, Math.ceil(buf.length / 2), 22050);
        const src = off.createBufferSource();
        src.buffer = buf;
        src.connect(off.destination);
        src.start();
        return (await off.startRendering()).getChannelData(0).slice();
      };
      const mono = await mono22(stemBuf);
      const mix = await mono22(buffers.mix!);
      const res = await ask({ type: 'transcribe', id: mine, model: basicPitch, audio: mono, mix }, [mono.buffer, mix.buffer]);
      if (res.type === 'error') throw Object.assign(new Error(res.message), { memory: res.memory });
      if (res.type !== 'notes') return;
      // Faint blips dropped and split held notes joined: the roll, synth, MIDI and score all use these.
      notes = cleanNotes(res.notes);
      clearScore();
      root.dispatchEvent(new CustomEvent('music:done', { detail: 'transcribe' }));
      if (!notes.length) {
        say(t.noNotes);
        delete buffers.midi;
      } else {
        buffers.midi = await synth(notes, stemBuf.duration);
        const found = fill(t.notes, { n: notes.length, t: (res.ms / 1000).toFixed(1) });
        say(found);
        choosePick('midi');
        envelope = res.envelope;
        showHud(t.laying, null);
        try {
          await writeScore();
        } catch (err) {
          console.error(err);
          clearScore();
          say(`${found} ${t.scoreFailed}`);
        }
      }
    } catch (err) {
      fail(err);
    } finally {
      setState('ready');
      setBusy(false);
      refresh();
    }
  };

  // ---- Choosing a song. Nothing runs until the run button.
  const resetResults = () => {
    pause();
    pausedAt = 0;
    buffers = {};
    stemOf = null;
    notes = [];
    clearScore();
    pick = 'mix';
    peaks.clear();
    runLabel.textContent = t.run[chosenStem()] ?? '';
  };
  let picking = 0;
  /** `sample`: the sample song's URL when one was picked, else null. */
  const choose = async (file: Blob, fileName: string, sample: string | null) => {
    if (busy) return;
    const mine = ++picking;
    resetResults();
    player.hidden = true;
    showResults();
    sampleBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.musicSample === sample)));
    fromSampleSong = sample !== null;
    setState('busy');
    showHud(t.decoding, null);
    say('');
    try {
      const decoded = await audio().decodeAudioData(await file.arrayBuffer());
      if (mine !== picking) return;
      const limit = isMobile() ? cfg.maxSecondsMobile : cfg.maxSeconds;
      let buf = decoded;
      if (decoded.duration > limit + 0.5) {
        buf = audio().createBuffer(decoded.numberOfChannels, Math.round(limit * RATE), RATE);
        for (let c = 0; c < decoded.numberOfChannels; c++) buf.copyToChannel(decoded.getChannelData(c).subarray(0, buf.length), c);
        say(fill(t.limit, { n: limit }));
      }
      buffers = { mix: buf };
      name = fileName.replace(/\.[^.]+$/, '') || 'song';
      seek.max = String(Math.round(buf.duration * 10));
      player.hidden = false;
      runBtn.disabled = blocked();
      setState('ready');
      refresh();
    } catch {
      if (mine !== picking) return;
      buffers = {};
      runBtn.disabled = true;
      setState('empty');
      say(t.notAudio, 'error');
    }
  };

  sampleBtns.forEach((btn) =>
    btn.addEventListener(
      'click',
      async () => {
        if (busy) return;
        const url = btn.dataset.musicSample!;
        try {
          const blob = await (await fetch(url)).blob();
          await choose(blob, url.split('/').pop()!, url);
        } catch {
          say(t.notAudio, 'error');
        }
      },
      { signal },
    ),
  );
  fileInput.addEventListener(
    'change',
    () => {
      const f = fileInput.files?.[0];
      if (f) void choose(f, f.name, null);
    },
    { signal },
  );
  drop.addEventListener(
    'dragover',
    (e) => {
      e.preventDefault();
      if (!busy) drop.classList.add('is-over');
    },
    { signal },
  );
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'), { signal });
  drop.addEventListener(
    'drop',
    (e) => {
      e.preventDefault();
      drop.classList.remove('is-over');
      const f = e.dataTransfer?.files[0];
      if (f && !busy) void choose(f, f.name, null);
    },
    { signal },
  );
  // Another part: the song stays, ready to separate again.
  root.querySelectorAll<HTMLInputElement>('[data-music-stem]').forEach((r) =>
    r.addEventListener(
      'change',
      () => {
        if (!r.checked) return;
        runLabel.textContent = stemOf === r.value ? t.again : t.run[r.value as Stem];
        showResults();
      },
      { signal },
    ),
  );
  runBtn.addEventListener('click', separateNow, { signal });
  noteBtn.addEventListener('click', transcribe, { signal });
  signal.addEventListener('abort', () => {
    pause();
    if (busy) end(); // leaving the page mid-run is not a crash
    worker?.terminate();
    void ctx?.close();
  });

  runLabel.textContent = t.run[chosenStem()];
  showResults();
  /** Called when the reader leaves this tool: playback stops, the result stays. */
  return {
    leave: pause,
    isBusy: () => busy,
    /** The panel just became visible: canvases can measure themselves now. */
    show: () => requestAnimationFrame(refresh),
    /** The device check changed: the run button follows. */
    gate: () => {
      if (!busy) runBtn.disabled = !buffers.mix || blocked();
    },
  };
}
