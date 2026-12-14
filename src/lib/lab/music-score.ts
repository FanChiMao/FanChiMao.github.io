/**
 * From Basic Pitch's notes (seconds) to a score (bars and beats): the music tool's sheet music.
 *
 * 1. Beats come from the original song, not the separated part (a bass line alone has too few
 *    onsets): an onset envelope (spectral flux), a tempo from its autocorrelation with a prior
 *    around 120 bpm, a steady grid fitted to the whole song, then small smoothed corrections.
 * 2. Each beat is cut into four sixteenths and every note snaps to that grid; 4/4 is assumed, and
 *    the first bar starts on whichever of every fourth beat carries the most weight.
 * 3. The key is the Krumhansl–Schmuckler match of the notes' pitch classes; it sets the key
 *    signature and whether black keys are written as sharps or flats.
 * 4. Notes that start together are one chord; a chord lasts until the next one starts (one voice
 *    per staff, which keeps the page readable). Durations split at bar lines and beats, with ties.
 */
import { Fft, type Note } from './music-dsp';

// ---- 1. Onset envelope and beats.

const ENV_RATE = 22050;
const ENV_N = 1024;
const ENV_HOP = 256;
export const ENV_FPS = ENV_RATE / ENV_HOP;

/** Spectral flux of mono audio at 22.05 kHz, with the local mean taken away: one value a frame. */
export function onsetEnvelope(audio: Float32Array): Float32Array<ArrayBuffer> {
  const frames = Math.max(0, Math.floor((audio.length - ENV_N) / ENV_HOP) + 1);
  const env = new Float32Array(frames);
  if (!frames) return env;
  const fft = new Fft(ENV_N);
  const win = Float64Array.from({ length: ENV_N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / ENV_N));
  const re = new Float64Array(ENV_N);
  const im = new Float64Array(ENV_N);
  const bins = 372; // up to 8 kHz
  let prev = new Float64Array(bins);
  let cur = new Float64Array(bins);
  for (let f = 0; f < frames; f++) {
    const o = f * ENV_HOP;
    for (let i = 0; i < ENV_N; i++) {
      re[i] = audio[o + i] * win[i];
      im[i] = 0;
    }
    fft.run(re, im);
    let flux = 0;
    for (let k = 1; k < bins; k++) {
      cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      if (f) flux += Math.max(0, cur[k] - prev[k]);
    }
    env[f] = flux;
    [prev, cur] = [cur, prev];
  }
  // Take away a moving average (about 0.4 s) and scale to unit spread.
  const half = Math.round(0.2 * ENV_FPS);
  const out = new Float32Array(frames);
  let sum = 0;
  let lo = 0;
  let hi = -1;
  for (let f = 0; f < frames; f++) {
    while (hi < Math.min(frames - 1, f + half)) sum += env[++hi];
    while (lo < f - half) sum -= env[lo++];
    out[f] = Math.max(0, env[f] - sum / (hi - lo + 1));
  }
  let sq = 0;
  for (const v of out) sq += v * v;
  const sd = Math.sqrt(sq / frames) || 1;
  for (let f = 0; f < frames; f++) out[f] /= sd;
  return out;
}

const at = (env: Float32Array, x: number) => {
  const i = Math.floor(x);
  if (i < 0 || i >= env.length - 1) return 0;
  return env[i] + (env[i + 1] - env[i]) * (x - i);
};

/** A steady beat for the whole song: period (frames) from the autocorrelation with a log-normal
 * prior around 120 bpm, then period and phase together from a comb over the envelope. With a
 * `period` given (a tempo the user typed), only the phase is searched. */
function steadyBeat(env: Float32Array, period?: number) {
  if (period) return { period, phase: combPhase(env, period, period).phase };
  const minLag = Math.floor((60 * ENV_FPS) / 200);
  const maxLag = Math.ceil((60 * ENV_FPS) / 55);
  const score = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
    const bpm = (60 * ENV_FPS) / lag;
    score[lag] = (s / (env.length - lag)) * Math.exp(-0.5 * Math.log2(bpm / 120) ** 2);
  }
  let best = minLag;
  for (let lag = minLag; lag <= maxLag; lag++) if (score[lag] > score[best]) best = lag;
  const a = score[best - 1] ?? 0;
  const b = score[best];
  const c = score[best + 1] ?? 0;
  const d = a - 2 * b + c;
  const p0 = best + (d < 0 ? (0.5 * (a - c)) / d : 0);
  return combPhase(env, p0 * 0.97, p0 * 1.03);
}

/** The period (between lo and hi frames) and phase whose comb of beats sits on the most onset. */
function combPhase(env: Float32Array, lo: number, hi: number) {
  let out = { period: lo, phase: 0 };
  let bestS = -1;
  for (let p = lo; p <= hi; p += 0.02) {
    for (let ph = 0; ph < p; ph += 0.25) {
      let s = 0;
      let n = 0;
      for (let x = ph; x < env.length; x += p, n++) s += at(env, x);
      if (n && s / n > bestS) {
        bestS = s / n;
        out = { period: p, phase: ph };
      }
    }
  }
  return out;
}

/**
 * Beat times in seconds. The steady grid holds the song together; each beat may then move a
 * little towards its strongest nearby onset, and those moves are smoothed over a couple of bars,
 * so a played tempo can drift without one loud off-beat pulling a single beat away.
 */
export function trackBeats(env: Float32Array, bpm?: number): { beats: number[]; bpm: number } {
  if (env.length < ENV_FPS * 2) return { beats: [], bpm: bpm ?? 120 };
  const { period, phase } = steadyBeat(env, bpm ? (60 * ENV_FPS) / bpm : undefined);
  const reach = 0.12 * period;
  const raw: number[] = [];
  for (let x = phase; x < env.length; x += period) {
    let bestX = x;
    let bestS = -Infinity;
    for (let y = x - reach; y <= x + reach; y += 0.25) {
      const s = at(env, y) - 2 * ((y - x) / reach) ** 2;
      if (s > bestS) {
        bestS = s;
        bestX = y;
      }
    }
    raw.push(bestX - x);
  }
  const half = 4;
  const frames = raw.map((_, k) => {
    const near = raw.slice(Math.max(0, k - half), k + half + 1).sort((p, q) => p - q);
    return phase + k * period + near[near.length >> 1];
  });
  return { beats: frames.map((f) => (f * ENV_HOP + ENV_N / 2) / ENV_RATE), bpm: (60 * ENV_FPS) / period };
}

// ---- 2. Time and the grid.

export type Grid = {
  /** Beat times (seconds), at least two. */
  beats: number[];
  /** Index into `beats` of the first downbeat. */
  down: number;
  /** Sixteenths before beat `down` that the score starts with (whole leading bars). */
  lead: number;
  bpm: number;
};

/** Song time in sixteenths from the start of the score. */
export function unitAt(g: Grid, sec: number) {
  const B = g.beats;
  const last = B.length - 1;
  let i: number;
  if (sec <= B[0]) i = 0;
  else if (sec >= B[last]) i = last - 1;
  else {
    let a = 0;
    let b = last;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (B[m] <= sec) a = m;
      else b = m;
    }
    i = a;
  }
  const beat = i + (sec - B[i]) / (B[i + 1] - B[i]);
  return (beat - g.down) * 4 + g.lead;
}

/** Seconds at a point of the score given in sixteenths (the inverse of unitAt). */
export function timeAt(g: Grid, unit: number) {
  const beat = (unit - g.lead) / 4 + g.down;
  const B = g.beats;
  const last = B.length - 1;
  const i = Math.max(0, Math.min(last - 1, Math.floor(beat)));
  return B[i] + (beat - i) * (B[i + 1] - B[i]);
}

/**
 * Beats for the song, falling back to a steady 120 bpm from 0 s when it has no pulse to find.
 * `scale` 2 or 0.5 doubles or halves the tempo found (the usual mistake of a beat tracker).
 * `fixedBpm`, when given, is the tempo to write at: only where the beats fall is still found.
 */
export function makeGrid(env: Float32Array, notes: Note[], seconds: number, scale = 1, fixedBpm?: number): Grid {
  let { beats, bpm } = trackBeats(env, fixedBpm);
  if (fixedBpm) scale = 1;
  if (beats.length < 8) {
    bpm = fixedBpm ?? 120;
    const step = 60 / bpm;
    beats = Array.from({ length: Math.ceil(seconds / step) + 2 }, (_, i) => i * step);
  }
  const strength = (sec: number) => at(env, (sec * ENV_RATE - ENV_N / 2) / ENV_HOP);
  for (let s = scale; s >= 2; s /= 2) {
    beats = beats.flatMap((b, i) => (i + 1 < beats.length ? [b, (b + beats[i + 1]) / 2] : [b]));
    bpm *= 2;
  }
  for (let s = scale; s <= 0.5; s *= 2) {
    // Keep the half of the beats that falls on the stronger onsets.
    let even = 0;
    for (let i = 0; i < beats.length; i++) even += (i % 2 ? -1 : 1) * strength(beats[i]);
    const keep = even >= 0 ? 0 : 1;
    beats = beats.filter((_, i) => i % 2 === keep);
    bpm /= 2;
  }
  // Pick the downbeat: the phase (of four) whose beats carry the most onset strength and note starts.
  const weight = (b: number) => {
    let w = strength(beats[b]) * 2;
    const half = (beats[Math.min(b + 1, beats.length - 1)] - beats[Math.max(0, b - 1)]) / 16;
    for (const [s, e, , a] of notes) if (Math.abs(s - beats[b]) < half) w += a * Math.min(1, e - s);
    return w;
  };
  let down = 0;
  let best = -1;
  for (let d = 0; d < 4 && d < beats.length; d++) {
    let s = 0;
    for (let b = d; b < beats.length; b += 4) s += weight(b);
    if (s > best) {
      best = s;
      down = d;
    }
  }
  // Flux rises as an onset enters the window, a little before the note starts: shift the beats by
  // the notes' mean offset from the grid (a circular mean over a sixteenth), when there are enough.
  if (notes.length >= 16) {
    let x = 0;
    let y = 0;
    for (const [s, e, , a] of notes) {
      const g0: Grid = { beats, down: 0, lead: 0, bpm };
      const u = unitAt(g0, s);
      const w = a * Math.min(1, e - s);
      x += w * Math.cos(2 * Math.PI * u);
      y += w * Math.sin(2 * Math.PI * u);
    }
    if (Math.hypot(x, y) > 0) {
      const shift = Math.atan2(y, x) / (2 * Math.PI); // in sixteenths, within ±0.5
      beats = beats.map((b, i) => b + (shift / 4) * ((beats[Math.min(i + 1, beats.length - 1)] - beats[Math.max(0, i - 1)]) / (i === 0 || i === beats.length - 1 ? 1 : 2)));
    }
  }
  const g: Grid = { beats, down, lead: 0, bpm };
  let first = 0;
  for (const n of notes) first = Math.min(first, unitAt(g, n[0]));
  g.lead = Math.ceil(-Math.floor(first) / 16) * 16;
  return g;
}

// ---- 3. Key and spelling.

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_NAMES: Record<number, string> = { [-5]: 'D♭', [-4]: 'A♭', [-3]: 'E♭', [-2]: 'B♭', [-1]: 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F♯' };
const MINOR_NAMES: Record<number, string> = { [-5]: 'B♭', [-4]: 'F', [-3]: 'C', [-2]: 'G', [-1]: 'D', 0: 'A', 1: 'E', 2: 'B', 3: 'F♯', 4: 'C♯', 5: 'G♯', 6: 'D♯' };

export type Key = { fifths: number; minor: boolean; name: string };

const pearson = (a: number[], b: number[]) => {
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / (Math.sqrt(da * db) || 1);
};

/** Fifths of the major key on pitch class `pc`, kept between five flats and six sharps. */
const fifthsOf = (pc: number) => {
  const f = (pc * 7) % 12;
  return f > 6 ? f - 12 : f;
};

export function findKey(notes: Note[]): Key {
  const hist = new Array<number>(12).fill(0);
  for (const [s, e, p, a] of notes) hist[p % 12] += (e - s) * (0.3 + a);
  let best = { r: -2, fifths: 0, minor: false };
  for (let t = 0; t < 12; t++) {
    const rot = (prof: number[]) => prof.map((_, i) => prof[(i - t + 12) % 12]);
    const rM = pearson(hist, rot(MAJOR));
    const rm = pearson(hist, rot(MINOR));
    if (rM > best.r) best = { r: rM, fifths: fifthsOf(t), minor: false };
    if (rm > best.r) best = { r: rm, fifths: fifthsOf((t + 3) % 12), minor: true };
  }
  return { fifths: best.fifths, minor: best.minor, name: (best.minor ? MINOR_NAMES : MAJOR_NAMES)[best.fifths] };
}

const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SHARPS: [number, number][] = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
const FLATS: [number, number][] = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];

/** Letter, alteration and octave of a MIDI pitch in a key: the scale's own names, else sharps or flats by key. */
export function spell(pitch: number, fifths: number, minor = false) {
  const pc = pitch % 12;
  const tonic = (((fifths * 7) % 12) + 12) % 12;
  const tonicLetter = (fifths < 0 ? FLATS : SHARPS)[tonic][0];
  // The major scale of the key by letter, plus a minor key's raised seventh (the fifth degree's letter, sharpened).
  const steps = [0, 2, 4, 5, 7, 9, 11];
  let letter = -1;
  let alter = 0;
  for (let i = 0; i < 7; i++) if ((tonic + steps[i]) % 12 === pc) letter = (tonicLetter + i) % 7;
  if (letter < 0 && minor && pc === (tonic + 8) % 12) letter = (tonicLetter + 4) % 7;
  if (letter >= 0) alter = ((pc - NATURAL[letter] + 18) % 12) - 6;
  else [letter, alter] = (fifths < 0 ? FLATS : SHARPS)[pc];
  const octave = Math.floor((pitch - alter) / 12) - 1;
  return { step: LETTERS[letter], alter, octave };
}

// ---- 4. Events, bars and MusicXML.

type Event = { start: number; len: number; pitches: number[] | null };

/** Chords on the grid for one staff: one voice, each chord held until the next begins. */
function chords(notes: Note[], g: Grid): Event[] {
  const byStart = new Map<number, { pitches: Set<number>; ends: number[] }>();
  for (const [s, e, p] of notes) {
    const a = Math.round(unitAt(g, s));
    const b = Math.max(a + 1, Math.round(unitAt(g, e)));
    const c = byStart.get(a) ?? { pitches: new Set(), ends: [] };
    c.pitches.add(p);
    c.ends.push(b);
    byStart.set(a, c);
  }
  const starts = [...byStart.keys()].sort((x, y) => x - y);
  return starts.map((s, i) => {
    const c = byStart.get(s)!;
    const ends = c.ends.sort((x, y) => x - y);
    let end = ends[ends.length >> 1];
    if (i + 1 < starts.length) end = Math.min(end, starts[i + 1]);
    return { start: s, len: Math.max(1, end - s), pitches: [...c.pitches].sort((x, y) => x - y) };
  });
}

const TYPE: Record<number, [string, boolean]> = {
  16: ['whole', false],
  12: ['half', true],
  8: ['half', false],
  6: ['quarter', true],
  4: ['quarter', false],
  3: ['eighth', true],
  2: ['eighth', false],
  1: ['16th', false],
};

/** A length inside one bar, as written values: none crosses a beat unless it starts on one. */
export function pieces(pos: number, len: number): number[] {
  const out: number[] = [];
  while (len > 0) {
    let d: number;
    if (pos % 4 !== 0 || len < 4) {
      const room = Math.min(len, 4 - (pos % 4));
      d = room >= 3 ? 3 : room === 2 && pos % 2 === 0 ? 2 : 1;
    } else if (pos === 0 && len >= 16) d = 16;
    else if ((pos === 0 || pos === 4) && len >= 12) d = 12;
    else if (len >= 8 && pos % 8 === 0) d = 8;
    else if (len >= 6) d = 6;
    else d = 4;
    out.push(d);
    pos += d;
    len -= d;
  }
  return out;
}

export type Staff = { clef: 'G' | 'F'; notes: Note[] };

/** Treble, bass, or both (split at middle C), by where most of the notes sit. */
export function staffsFor(notes: Note[]): Staff[] {
  const ps = notes.map((n) => n[2]).sort((a, b) => a - b);
  const q = (f: number) => ps[Math.min(ps.length - 1, Math.floor(f * ps.length))];
  if (q(0.1) >= 55) return [{ clef: 'G', notes }];
  if (q(0.9) <= 65) return [{ clef: 'F', notes }];
  return [
    { clef: 'G', notes: notes.filter((n) => n[2] >= 60) },
    { clef: 'F', notes: notes.filter((n) => n[2] < 60) },
  ];
}

export type Score = { xml: string; grid: Grid; key: Key; bars: number; staffs: number };

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

export function toScore(notes: Note[], env: Float32Array, seconds: number, opts: { title: string; part: string; program: number; scale?: number; bpm?: number }): Score {
  const grid = makeGrid(env, notes, seconds, opts.scale, opts.bpm);
  const key = findKey(notes);
  const staffs = staffsFor(notes);
  const events = staffs.map((s) => chords(s.notes, grid));
  let total = Math.ceil(unitAt(grid, seconds));
  for (const ev of events) for (const e of ev) total = Math.max(total, e.start + e.len);
  const bars = Math.max(1, Math.ceil(total / 16));

  // Per staff and bar: the written notes and rests, ties across bar lines and beats.
  const write = (ev: Event[], staff: number, voice: number) => {
    const perBar: string[][] = Array.from({ length: bars }, () => []);
    const put = (start: number, len: number, pitches: number[] | null) => {
      let pos = start;
      let left = len;
      const parts: { bar: number; at: number; d: number }[] = [];
      while (left > 0) {
        const bar = Math.floor(pos / 16);
        const inBar = pos % 16;
        const take = Math.min(left, 16 - inBar);
        let p = inBar;
        for (const d of pieces(inBar, take)) {
          parts.push({ bar, at: p, d });
          p += d;
        }
        pos += take;
        left -= take;
      }
      parts.forEach(({ bar, at: p, d }, i) => {
        if (bar >= bars) return;
        const [type, dot] = TYPE[d];
        if (!pitches) {
          const whole = d === 16 && p === 0;
          perBar[bar].push(`<note>${whole ? '<rest measure="yes"/>' : '<rest/>'}<duration>${d}</duration><voice>${voice}</voice>${whole ? '' : `<type>${type}</type>${dot ? '<dot/>' : ''}`}<staff>${staff}</staff></note>`);
          return;
        }
        const tieStop = i > 0;
        const tieStart = i < parts.length - 1;
        pitches.forEach((pitch, k) => {
          const s = spell(pitch, key.fifths, key.minor);
          const ties = `${tieStop ? '<tie type="stop"/>' : ''}${tieStart ? '<tie type="start"/>' : ''}`;
          const tied = tieStop || tieStart ? `<notations>${tieStop ? '<tied type="stop"/>' : ''}${tieStart ? '<tied type="start"/>' : ''}</notations>` : '';
          perBar[bar].push(
            `<note>${k ? '<chord/>' : ''}<pitch><step>${s.step}</step>${s.alter ? `<alter>${s.alter}</alter>` : ''}<octave>${s.octave}</octave></pitch><duration>${d}</duration>${ties}<voice>${voice}</voice><type>${type}</type>${dot ? '<dot/>' : ''}<staff>${staff}</staff>${tied}</note>`,
          );
        });
      });
    };
    let cursor = 0;
    for (const e of ev) {
      if (e.start > cursor) put(cursor, e.start - cursor, null);
      put(e.start, e.len, e.pitches);
      cursor = e.start + e.len;
    }
    if (cursor < bars * 16) put(cursor, bars * 16 - cursor, null);
    return perBar;
  };
  const written = events.map((ev, i) => write(ev, i + 1, i * 4 + 1));

  const bpm = Math.round(grid.bpm);
  const measures: string[] = [];
  for (let b = 0; b < bars; b++) {
    let m = `<measure number="${b + 1}">`;
    if (b === 0) {
      m += `<attributes><divisions>4</divisions><key><fifths>${key.fifths}</fifths><mode>${key.minor ? 'minor' : 'major'}</mode></key><time><beats>4</beats><beat-type>4</beat-type></time>`;
      if (staffs.length > 1) m += `<staves>${staffs.length}</staves>`;
      staffs.forEach((s, i) => (m += `<clef${staffs.length > 1 ? ` number="${i + 1}"` : ''}><sign>${s.clef}</sign><line>${s.clef === 'G' ? 2 : 4}</line></clef>`));
      m += '</attributes>';
      m += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
    }
    written.forEach((w, i) => {
      if (i) m += '<backup><duration>16</duration></backup>';
      m += w[b].join('');
    });
    measures.push(m + '</measure>');
  }
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    `<score-partwise version="4.0"><work><work-title>${esc(opts.title)}</work-title></work>` +
    '<identification><encoding><software>52hzfan.com AI Lab (Basic Pitch)</software></encoding></identification>' +
    `<part-list><score-part id="P1"><part-name>${esc(opts.part)}</part-name><score-instrument id="P1-I1"><instrument-name>${esc(opts.part)}</instrument-name></score-instrument>` +
    `<midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>${opts.program + 1}</midi-program></midi-instrument></score-part></part-list>` +
    `<part id="P1">${measures.join('')}</part></score-partwise>\n`;
  return { xml, grid, key, bars, staffs: staffs.length };
}
