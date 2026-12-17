/**
 * The AI Lab's vehicle tracking panel: frames from the sample or the reader's own video go to the
 * tracking worker one by one; the stage shows each frame as soon as its cars are numbered, then
 * the whole run can be played back or scrubbed.
 *
 * Frames are kept as small JPEGs (not bitmaps), so a two-minute run stays light on memory.
 */
import type { TrackBox, TrackDetector, TrackMessage, TrackRequest } from './protocol';
import type { ModelFiles } from './runtime';
import TrackWorker from './track.worker.ts?worker';
import { begin, end, mode } from './guard';

export type TrackConfig = {
  /** The detectors to choose from, by id (the first is the default), and the ReID model. */
  detectors: Record<string, TrackDetector>;
  reid: ModelFiles;
  /** Ready-made inputs: a sequence of frames (already 1 fps) or a short video file. */
  samples: ({ kind: 'frames'; frames: string[] } | { kind: 'video'; url: string })[];
  /** The longest side frames are shown and kept at. */
  side: number;
  /** At most this many seconds of an uploaded video are tracked. */
  maxSeconds: number;
  /** How fast the result plays back, in frames per second. */
  playFps: number;
  text: Record<string, string>;
  status: Record<string, string>;
};

type Source = { kind: 'frames'; frames: string[]; pick: number } | { kind: 'video'; file: File; pick?: number };
type Frame = { jpeg: Blob; boxes: TrackBox[] };

export function setupTrack(root: HTMLElement, cfg: TrackConfig, opts: { signal: AbortSignal; onBusy: (on: boolean) => void; localModels?: string | null; blocked?: () => boolean }) {
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const stage = $<HTMLElement>('[data-track-stage]');
  const cv = $<HTMLCanvasElement>('[data-track-canvas]');
  const ctx = cv.getContext('2d')!;
  const hud = $<HTMLElement>('[data-track-hud]');
  const bar = $<HTMLElement>('[data-track-bar]');
  const statusEl = $<HTMLElement>('[data-track-status]');
  const runBtn = $<HTMLButtonElement>('[data-track-run]');
  const runLabel = $<HTMLElement>('[data-track-run-label]');
  const stopBtn = $<HTMLButtonElement>('[data-track-stop]');
  const fileInput = $<HTMLInputElement>('[data-track-file]');
  const drop = $<HTMLElement>('[data-track-drop]');
  const sampleBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-track-sample]')];
  const rateField = $<HTMLElement>('[data-track-rate]');
  const player = $<HTMLElement>('[data-track-player]');
  const playBtn = $<HTMLButtonElement>('[data-track-play]');
  const seek = $<HTMLInputElement>('[data-track-seek]');
  const wave = $<HTMLCanvasElement>('[data-track-wave]');
  const frameLabel = $<HTMLElement>('[data-track-frame]');
  const carsLabel = $<HTMLElement>('[data-track-cars]');
  const { text: t, status, signal } = { ...cfg, signal: opts.signal };
  /** The device cannot run the chosen detector (requirements.ts): the run button stays off. */
  const blocked = () => opts.blocked?.() ?? false;

  const detectors = structuredClone(cfg.detectors);
  const reid = structuredClone(cfg.reid);
  const detectorPicks = [...root.querySelectorAll<HTMLInputElement>('[data-track-det]')];
  const chosenDetector = () => detectors[detectorPicks.find((r) => r.checked)?.value ?? ''] ?? Object.values(detectors)[0];
  // Test hook, as on the restoration tools: ?models=http://127.0.0.1:4330/ serves the same names locally.
  if (opts.localModels)
    for (const m of [...Object.values(detectors), reid]) {
      m.fp16 = opts.localModels + m.fp16.split('/').pop();
      m.w16 = opts.localModels + m.w16.split('/').pop();
    }

  const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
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
  const rate = () => Number(root.querySelector<HTMLInputElement>('[data-track-fps]:checked')?.value ?? 2);

  let source: Source | null = null;
  let frames: Frame[] = [];
  let busy = false;
  let stopRequested = false;
  let job = 0;
  let shown = -1;

  // ---- Drawing: the frame, each car's box and number, and a short trail of where it has been.
  const colour = (id: number) => `hsl(${(id * 67) % 360} 85% 58%)`;
  const centre = (b: TrackBox['box']) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const scaleOf = (w: number) => cv.width / w;
  let frameSize = { w: 1, h: 1 };
  const paint = (img: CanvasImageSource, index: number) => {
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const s = scaleOf(frameSize.w);
    const line = Math.max(2, cv.width / 400);
    ctx.lineJoin = 'round';
    ctx.font = `600 ${Math.round(Math.max(11, cv.width / 70))}px system-ui, sans-serif`;
    // Trails first, under the boxes: the last 6 frames' centres of every car still on screen.
    for (const b of frames[index]?.boxes ?? []) {
      const pts: number[][] = [];
      for (let k = Math.max(0, index - 6); k <= index; k++) {
        const hit = frames[k]?.boxes.find((x) => x.id === b.id);
        if (hit) pts.push(centre(hit.box));
      }
      if (pts.length < 2) continue;
      ctx.strokeStyle = colour(b.id);
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = line;
      ctx.beginPath();
      // A jump across a fifth of the picture in one step is a mix-up, not a car's path: no line there.
      const far = frameSize.w / 5;
      pts.forEach(([x, y], k) => {
        const [px, py] = pts[k - 1] ?? [x, y];
        if (k && Math.hypot(x - px, y - py) < far) ctx.lineTo(x * s, y * s);
        else ctx.moveTo(x * s, y * s);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    for (const b of frames[index]?.boxes ?? []) {
      const [x1, y1, x2, y2] = b.box.map((v) => v * s);
      ctx.strokeStyle = colour(b.id);
      ctx.lineWidth = line;
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      const label = `#${b.id}`;
      const pad = line * 1.5;
      const tw = ctx.measureText(label).width + pad * 2;
      const th = parseInt(ctx.font.split(' ')[1]) + pad;
      const ty = y1 - th >= 0 ? y1 - th : y1;
      ctx.fillStyle = colour(b.id);
      ctx.fillRect(x1 - line / 2, ty, tw, th);
      ctx.fillStyle = '#0b1020';
      ctx.textBaseline = 'top';
      ctx.fillText(label, x1 - line / 2 + pad, ty + pad / 2);
    }
  };
  const carsSoFar = (upTo: number) => {
    const ids = new Set<number>();
    for (let k = 0; k <= upTo && k < frames.length; k++) for (const b of frames[k].boxes) ids.add(b.id);
    return ids.size;
  };
  // The timeline under the stage: a bar per frame, its height the number of cars, lit up to `at`.
  let waveTotal = 0;
  const drawWave = (at: number) => {
    const total = waveTotal || frames.length;
    const dpr = devicePixelRatio || 1;
    const W = Math.round(wave.clientWidth * dpr);
    const H = Math.round(wave.clientHeight * dpr);
    if (!W || !H || !total) return;
    if (wave.width !== W || wave.height !== H) {
      wave.width = W;
      wave.height = H;
    }
    const g = wave.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    const css = getComputedStyle(wave);
    const accent = css.getPropertyValue('--accent').trim() || '#3b82f6';
    const idle = css.getPropertyValue('--border').trim() || 'rgba(128,128,128,.35)';
    const most = Math.max(1, ...frames.map((f) => f?.boxes.length ?? 0));
    const slot = W / total;
    const gap = Math.min(2 * dpr, slot * 0.3);
    const floor = 3 * dpr;
    const lit = g.createLinearGradient(0, H, 0, 0);
    lit.addColorStop(0, accent);
    lit.addColorStop(1, `color-mix(in srgb, ${accent} 55%, #fff)`);
    for (let k = 0; k < total; k++) {
      const n = frames[k]?.boxes.length;
      const h = n === undefined ? floor : floor + (H - floor - 2 * dpr) * (n / most);
      g.fillStyle = n !== undefined && k <= at ? lit : idle;
      g.globalAlpha = n === undefined ? 0.5 : 1;
      const x = k * slot + gap / 2;
      const w = Math.max(1, slot - gap);
      const r = Math.min(w / 2, 2 * dpr);
      g.beginPath();
      g.roundRect(x, H - h, w, h, [r, r, 0, 0]);
      g.fill();
    }
    g.globalAlpha = 1;
  };
  const label = (index: number, total: number) => {
    frameLabel.textContent = fill(t.frame, { n: index + 1, t: total });
    carsLabel.textContent = fill(t.cars, { n: carsSoFar(index) });
    drawWave(index);
  };
  window.addEventListener('resize', () => drawWave(shown), { signal: opts.signal });
  let drawing = 0;
  const show = async (index: number) => {
    const f = frames[index];
    if (!f) return;
    const mine = ++drawing;
    const bmp = await createImageBitmap(f.jpeg);
    if (mine === drawing) {
      paint(bmp, index);
      shown = index;
      seek.value = String(index);
      label(index, frames.length);
    }
    bmp.close();
  };

  // ---- Playback once a run is done.
  let playing = 0;
  const pause = () => {
    clearInterval(playing);
    playing = 0;
    playBtn.dataset.playing = 'false';
    playBtn.setAttribute('aria-label', t.play);
  };
  const play = () => {
    if (!frames.length) return;
    if (shown >= frames.length - 1) void show(0);
    playBtn.dataset.playing = 'true';
    playBtn.setAttribute('aria-label', t.pause);
    playing = window.setInterval(() => {
      if (shown >= frames.length - 1) return pause();
      void show(shown + 1);
    }, 1000 / cfg.playFps);
  };
  playBtn.addEventListener('click', () => (playing ? pause() : play()), { signal });
  seek.addEventListener(
    'input',
    () => {
      pause();
      void show(Number(seek.value));
    },
    { signal },
  );

  // ---- Sources: the sample's frames, or frames sampled from a video file.
  const fit = (w: number, h: number) => {
    const s = Math.min(1, cfg.side / Math.max(w, h));
    return { w: Math.max(2, Math.round(w * s)), h: Math.max(2, Math.round(h * s)) };
  };
  type Reader = { total: number; width: number; height: number; next: (k: number) => Promise<ImageBitmap>; done: () => void };

  const framesReader = async (list: string[]): Promise<Reader> => {
    const get = async (k: number) => createImageBitmap(await (await fetch(list[k])).blob());
    const first = await get(0);
    const size = fit(first.width, first.height);
    let pending: ImageBitmap | null = first;
    return {
      total: list.length,
      width: size.w,
      height: size.h,
      next: async (k) => {
        if (k === 0 && pending) {
          const b = pending;
          pending = null;
          return b;
        }
        return get(k);
      },
      done: () => pending?.close(),
    };
  };

  const videoReader = async (file: File): Promise<Reader> => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('not a video'));
    });
    let duration = video.duration;
    if (!Number.isFinite(duration)) {
      // Some recordings (WebM from a browser) only learn their length after a seek to the end.
      video.currentTime = 1e7;
      await new Promise((r) => (video.onseeked = r));
      duration = video.duration;
    }
    if (!video.videoWidth || !Number.isFinite(duration)) throw new Error('not a video');
    const fps = rate();
    const seconds = Math.min(duration, cfg.maxSeconds);
    if (duration > cfg.maxSeconds + 0.5) say(fill(t.limit, { n: cfg.maxSeconds }));
    const total = Math.max(1, Math.floor(seconds * fps));
    const size = fit(video.videoWidth, video.videoHeight);
    const seekTo = (time: number) =>
      new Promise<void>((resolve) => {
        if (Math.abs(video.currentTime - time) < 1e-3) return resolve();
        const done = () => {
          video.removeEventListener('seeked', done);
          resolve();
        };
        video.addEventListener('seeked', done);
        video.currentTime = time;
      });
    return {
      total,
      width: size.w,
      height: size.h,
      next: async (k) => {
        await seekTo(Math.min(duration - 0.01, (k + 0.5) / fps));
        return createImageBitmap(video, { resizeWidth: size.w, resizeHeight: size.h, resizeQuality: 'high' });
      },
      done: () => {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
      },
    };
  };

  // ---- The worker: one per page, made on the first run.
  let worker: Worker | null = null;
  let waiting: ((m: TrackMessage) => void) | null = null;
  const onMessage = (e: MessageEvent<TrackMessage>) => {
    const m = e.data;
    if (m.type === 'progress') {
      if (m.stage === 'download') {
        const mb = (b: number) => (b / 2 ** 20).toFixed(0);
        showHud(fill(status.download, { n: mb(m.loaded), t: m.total ? mb(m.total) : '?' }), m.total ? m.loaded / m.total : null);
      } else showHud(status.prepare, null);
      return;
    }
    if (m.type === 'backend') {
      if (m.ep === 'wasm') say(status.cpu);
      return;
    }
    if (m.id !== job) return;
    waiting?.(m);
  };
  const ask = (req: TrackRequest, transfer: Transferable[] = []) =>
    new Promise<TrackMessage>((resolve) => {
      waiting = resolve;
      worker!.postMessage(req, transfer);
    });

  // The rate applies to videos only. The sample frames are 1 per second already, so the picker
  // shows that (1 fps, greyed out) and gives back the reader's own choice when a video comes next.
  let videoRate = '';
  const lockRate = () => {
    const locked = source?.kind === 'frames';
    const radios = [...root.querySelectorAll<HTMLInputElement>('[data-track-fps]')];
    if (locked && rateField.dataset.locked !== 'true') videoRate = radios.find((r) => r.checked)?.value ?? '';
    if (!locked && rateField.dataset.locked === 'true' && videoRate) radios.forEach((r) => (r.checked = r.value === videoRate));
    if (locked) radios.forEach((r) => (r.checked = r.value === '1'));
    rateField.dataset.locked = String(locked);
    radios.forEach((r) => (r.disabled = busy || locked));
  };
  const setBusy = (on: boolean) => {
    busy = on;
    opts.onBusy(on);
    runBtn.hidden = on;
    stopBtn.hidden = !on;
    stopBtn.disabled = false;
    fileInput.disabled = on;
    seek.disabled = on;
    playBtn.disabled = on;
    sampleBtns.forEach((b) => (b.disabled = on));
    root.querySelectorAll<HTMLInputElement>('[data-track-det]').forEach((r) => (r.disabled = on));
    lockRate();
    drop.classList.toggle('is-disabled', on);
  };

  const run = async () => {
    if (!source || busy || blocked()) return;
    pause();
    const mine = ++job;
    stopRequested = false;
    setBusy(true);
    root.dispatchEvent(new CustomEvent('track:run'));
    frames = [];
    shown = -1;
    player.hidden = true;
    setState('busy');
    showHud(t.starting, null);
    say('');
    let reader: Reader | null = null;
    try {
      reader = source.kind === 'frames' ? await framesReader(source.frames) : await videoReader(source.file);
      cv.width = reader.width;
      cv.height = reader.height;
      frameSize = { w: reader.width, h: reader.height };
      stage.style.setProperty('--ratio', String(reader.width / reader.height));
      seek.max = String(reader.total - 1);
      waveTotal = reader.total;
      // The timeline shows up at once and fills in frame by frame as the run goes.
      player.hidden = false;
      drawWave(-1);
      if (!worker) {
        worker = new TrackWorker();
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', (e) => waiting?.({ type: 'error', id: job, message: e.message || 'worker failed', memory: false }));
      }
      // Marked as running until it ends: if the browser closes the tab meanwhile, the next load knows.
      begin('track');
      const { noF16, cpu } = mode('track');
      const ready = await ask({
        type: 'start',
        id: mine,
        models: { det: chosenDetector(), reid },
        width: reader.width,
        height: reader.height,
        backend: { noF16, cpu },
      });
      if (ready.type === 'error') throw Object.assign(new Error(ready.message), { memory: ready.memory });
      const keep = document.createElement('canvas');
      keep.width = reader.width;
      keep.height = reader.height;
      const kctx = keep.getContext('2d')!;
      for (let k = 0; k < reader.total && !stopRequested; k++) {
        const bmp = await reader.next(k);
        // Every frame at one size: a video's frames come resized already, the sample's may not.
        kctx.drawImage(bmp, 0, 0, keep.width, keep.height);
        bmp.close();
        const jpeg = await new Promise<Blob>((r) => keep.toBlob((b) => r(b!), 'image/jpeg', 0.85));
        const frame = await createImageBitmap(keep);
        const res = await ask({ type: 'frame', id: mine, index: k, frame }, [frame]);
        if (res.type === 'error') throw Object.assign(new Error(res.message), { memory: res.memory });
        if (res.type !== 'frame') continue;
        frames[k] = { jpeg, boxes: res.boxes };
        paint(keep, k);
        shown = k;
        showHud(fill(t.running, { n: k + 1, t: reader.total }), null); // the timeline below is the progress bar
        label(k, reader.total);
      }
      waveTotal = frames.length;
      if (frames.length) {
        seek.max = String(frames.length - 1);
        seek.value = String(frames.length - 1);
        label(frames.length - 1, frames.length);
        player.hidden = false;
      } else player.hidden = true;
      setState(frames.length ? 'ready' : 'empty');
      runLabel.textContent = t.again;
      root.dispatchEvent(new CustomEvent('track:done'));
    } catch (err) {
      const e = err as Error & { memory?: boolean };
      const notVideo = e.message === 'not a video';
      say(notVideo ? t.notVideo : e.memory ? status.tooBig : fill(status.failed, { n: e.message }), 'error');
      if (notVideo) source = null;
      setState(frames.length ? 'ready' : 'empty');
      if (frames.length) player.hidden = false;
    } finally {
      end();
      reader?.done();
      setBusy(false);
      runBtn.disabled = !source || blocked();
    }
  };

  // ---- Choosing what to track. Nothing runs until the run button.
  let picking = 0;
  const choose = async (next: Source) => {
    if (busy) return;
    const mine = ++picking;
    pause();
    source = next;
    frames = [];
    player.hidden = true;
    sampleBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(next.pick === i)));
    lockRate(); // those frames are already 1 per second
    runLabel.textContent = t.run;
    runBtn.disabled = blocked();
    say('');
    // A first look at what will be tracked.
    try {
      let bmp: ImageBitmap;
      if (next.kind === 'frames') bmp = await createImageBitmap(await (await fetch(next.frames[0])).blob());
      else {
        const r = await videoReader(next.file);
        bmp = await r.next(0);
        r.done();
      }
      // Another pick came in while this one was loading: that one gets the stage.
      if (mine !== picking) return bmp.close();
      const size = fit(bmp.width, bmp.height);
      cv.width = size.w;
      cv.height = size.h;
      ctx.drawImage(bmp, 0, 0, size.w, size.h);
      bmp.close();
      stage.style.setProperty('--ratio', String(size.w / size.h));
      setState('ready');
    } catch {
      if (mine !== picking) return;
      source = null;
      runBtn.disabled = true;
      setState('empty');
      say(t.notVideo, 'error');
    }
  };

  sampleBtns.forEach((b, i) =>
    b.addEventListener(
      'click',
      async () => {
        const sm = cfg.samples[i];
        if (sm.kind === 'frames') return choose({ kind: 'frames', frames: sm.frames, pick: i });
        if (busy) return;
        try {
          const blob = await (await fetch(sm.url)).blob();
          await choose({ kind: 'video', file: new File([blob], sm.url.split('/').pop()!, { type: blob.type || 'video/mp4' }), pick: i });
        } catch {
          say(t.notVideo, 'error');
        }
      },
      { signal },
    ),
  );
  fileInput.addEventListener(
    'change',
    () => {
      const f = fileInput.files?.[0];
      if (f) void choose({ kind: 'video', file: f });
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
      if (f && !busy) void choose({ kind: 'video', file: f });
    },
    { signal },
  );
  runBtn.addEventListener('click', run, { signal });
  stopBtn.addEventListener(
    'click',
    () => {
      stopRequested = true;
      stopBtn.disabled = true;
    },
    { signal },
  );
  signal.addEventListener('abort', () => {
    pause();
    stopRequested = true;
    if (busy) end(); // leaving the page mid-run is not a crash
    worker?.terminate();
  });

  /** Called when the reader leaves this tool: playback stops, the result stays for when they return. */
  /** The device check changed (another detector): the run button follows. */
  const gate = () => {
    if (!busy) runBtn.disabled = !source || blocked();
  };
  return { leave: pause, isBusy: () => busy, gate };
}
