/**
 * Signal processing for the AI Lab's music tool (Intel DevCup 2022, CyberAudio), with no
 * dependencies so it runs in the worker and in tests alike.
 *
 * Separation follows the repo's Separator_openvino: a 4096-point STFT with a hop of 1024
 * (Hann window, reflect-padded at both ends), Open-Unmix estimates the target's magnitude, which
 * takes the mix's phase and goes back through the inverse STFT.
 *
 * Transcription follows Basic Pitch (Spotify): 2 s windows of 22.05 kHz mono audio overlapping by
 * 30 frames, the model's note and onset maps stitched back together, then turned into notes the
 * way basic_pitch/note_creation.py does it (inferred onsets and the "melodia trick").
 */

// ---- FFT: iterative radix-2, complex, in place.
export class Fft {
  readonly n: number;
  private readonly rev: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  constructor(n: number) {
    this.n = n;
    const bits = Math.log2(n);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
  }
  /** Forward transform (e^{-i...}); `inverse` conjugates the twiddles and does not scale. */
  run(re: Float64Array, im: Float64Array, inverse = false) {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    const s = inverse ? -1 : 1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step];
          const wi = s * sin[k * step];
          const a = start + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }
}

// ---- Separation.
export const N_FFT = 4096;
export const HOP = 1024;
export const BINS = N_FFT / 2 + 1;
/** Periodic Hann, as librosa's stft uses. */
const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

/** Frames of a centred STFT over `length` samples (librosa: 1 + length // hop). */
export const frameCount = (length: number) => 1 + Math.floor(length / HOP);

/**
 * Separates one target from a stereo mix, a chunk of frames at a time so memory stays flat on long
 * songs. `model(mag, frames)` gets the mix magnitude laid out [channel][bin][frame] and returns
 * the target's magnitude in the same layout. Each chunk sees `margin` extra frames of context on
 * both sides (Open-Unmix's LSTMs look both ways) that are dropped again afterwards.
 */
export async function separate(
  channels: [Float32Array, Float32Array],
  model: (mag: Float32Array, frames: number) => Promise<Float32Array>,
  opts: { chunk?: number; margin?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]> {
  const chunk = opts.chunk ?? 430; // about 10 s
  const margin = opts.margin ?? 43; // about 1 s each side
  const L = channels[0].length;
  const T = frameCount(L);
  const win = hann(N_FFT);
  const fft = new Fft(N_FFT);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  const out: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(L), new Float32Array(L)];
  const wsum = new Float32Array(L);
  // Sample i of the reflect-padded signal (numpy's 'reflect': the edge sample is not repeated).
  const at = (x: Float32Array, i: number) => {
    if (i < 0) i = -i;
    if (i >= L) i = 2 * (L - 1) - i;
    return i < 0 || i >= L ? 0 : x[i];
  };
  // Window-square sum of the frames over each sample, for the inverse STFT's normalisation.
  for (let f = 0; f < T; f++) {
    const s = f * HOP - N_FFT / 2;
    for (let n = 0; n < N_FFT; n++) {
      const i = s + n;
      if (i >= 0 && i < L) wsum[i] += win[n] * win[n];
    }
  }
  const total = Math.ceil(T / chunk);
  for (let c = 0; c < total; c++) {
    const a = c * chunk;
    const b = Math.min(T, a + chunk);
    const lo = Math.max(0, a - margin);
    const hi = Math.min(T, b + margin);
    const F = hi - lo;
    const mag = new Float32Array(2 * BINS * F);
    // The mix's spectrum for the frames kept (a..b), to give the estimate its phase.
    const keepRe = new Float32Array(2 * BINS * (b - a));
    const keepIm = new Float32Array(2 * BINS * (b - a));
    for (let ch = 0; ch < 2; ch++) {
      const x = channels[ch];
      for (let f = lo; f < hi; f++) {
        const s = f * HOP - N_FFT / 2;
        for (let n = 0; n < N_FFT; n++) {
          re[n] = at(x, s + n) * win[n];
          im[n] = 0;
        }
        fft.run(re, im);
        const keep = f >= a && f < b;
        for (let k = 0; k < BINS; k++) {
          mag[(ch * BINS + k) * F + (f - lo)] = Math.hypot(re[k], im[k]);
          if (keep) {
            const j = (ch * BINS + k) * (b - a) + (f - a);
            keepRe[j] = re[k];
            keepIm[j] = im[k];
          }
        }
      }
    }
    const est = await model(mag, F);
    // Estimated magnitude with the mix's phase, back to samples (overlap-add).
    for (let ch = 0; ch < 2; ch++) {
      const y = out[ch];
      for (let f = a; f < b; f++) {
        for (let k = 0; k < BINS; k++) {
          const j = (ch * BINS + k) * (b - a) + (f - a);
          const m = est[(ch * BINS + k) * F + (f - lo)];
          const r = Math.hypot(keepRe[j], keepIm[j]);
          re[k] = r > 0 ? (m * keepRe[j]) / r : m;
          im[k] = r > 0 ? (m * keepIm[j]) / r : 0;
        }
        for (let k = 1; k < BINS - 1; k++) {
          re[N_FFT - k] = re[k];
          im[N_FFT - k] = -im[k];
        }
        im[0] = 0;
        im[BINS - 1] = 0;
        fft.run(re, im, true);
        const s = f * HOP - N_FFT / 2;
        for (let n = 0; n < N_FFT; n++) {
          const i = s + n;
          if (i >= 0 && i < L) y[i] += (re[n] / N_FFT) * win[n];
        }
      }
    }
    opts.onProgress?.(c + 1, total);
  }
  for (let ch = 0; ch < 2; ch++) {
    const y = out[ch];
    for (let i = 0; i < L; i++) y[i] = wsum[i] > 1e-8 ? y[i] / wsum[i] : 0;
  }
  return out;
}

// ---- Transcription (Basic Pitch).
export const BP_RATE = 22050;
export const BP_SAMPLES = 43844; // 2 s minus one hop
const BP_HOP = 256;
const BP_FRAMES = 172; // model output frames per window
const BP_OVERLAP = 30; // frames
const BP_FPS = Math.floor(BP_RATE / BP_HOP); // 86
const MIDI_OFFSET = 21; // the lowest key, A0

/** Overlapping windows of the audio, ready for the model: [windows][43844]. */
export function bpWindows(audio: Float32Array) {
  const overlap = BP_OVERLAP * BP_HOP;
  const hop = BP_SAMPLES - overlap;
  const padded = audio.length + overlap / 2;
  const count = Math.max(1, Math.ceil(padded / hop));
  const data = new Float32Array(count * BP_SAMPLES);
  for (let w = 0; w < count; w++) {
    for (let n = 0; n < BP_SAMPLES; n++) {
      const i = w * hop + n - overlap / 2;
      if (i >= 0 && i < audio.length) data[w * BP_SAMPLES + n] = audio[i];
    }
  }
  return { count, data };
}

/** The model's windows of one output ([windows][172][bins]) stitched into [frames][bins]. */
export function bpUnwrap(out: Float32Array, windows: number, bins: number, audioLength: number) {
  const half = BP_OVERLAP / 2;
  const per = BP_FRAMES - 2 * half;
  const frames = Math.min(windows * per, Math.floor((audioLength * BP_FPS) / BP_RATE));
  const res = new Float32Array(frames * bins);
  for (let f = 0; f < frames; f++) {
    const w = Math.floor(f / per);
    const src = (w * BP_FRAMES + half + (f % per)) * bins;
    res.set(out.subarray(src, src + bins), f * bins);
  }
  return { frames, data: res };
}

/** A note: start and end in seconds, MIDI pitch, and loudness 0..1. */
export type Note = [start: number, end: number, pitch: number, amplitude: number];

/** Seconds of output frame `f` (basic_pitch's model_frames_to_time, magic number included). */
const frameTime = (f: number) => {
  const windowOffset = (BP_HOP / BP_RATE) * (BP_FRAMES - BP_SAMPLES / BP_HOP) + 0.0018;
  return (f * BP_HOP) / BP_RATE - windowOffset * Math.floor(f / BP_FRAMES);
};

/**
 * Notes from the stitched note (frame) and onset maps, [frames][88] each; the defaults are the
 * repo's: onsets over 0.5, frames over 0.3, notes at least 58 ms long.
 */
export function bpNotes(
  frameMap: Float32Array,
  onsetMap: Float32Array,
  nFrames: number,
  opts: { onset?: number; frame?: number; minMs?: number; tolerance?: number } = {},
): Note[] {
  const K = 88;
  const onsetT = opts.onset ?? 0.5;
  const frameT = opts.frame ?? 0.3;
  const minLen = Math.round(((opts.minMs ?? 58) / 1000) * (BP_RATE / BP_HOP));
  const tol = opts.tolerance ?? 11;
  const idx = (t: number, k: number) => t * K + k;

  // Inferred onsets: where the frame map rises over two steps, scaled to the onset map's peak.
  let onsetMax = 0;
  for (const v of onsetMap) onsetMax = Math.max(onsetMax, v);
  const diff = new Float32Array(nFrames * K);
  let diffMax = 0;
  for (let t = 2; t < nFrames; t++)
    for (let k = 0; k < K; k++) {
      const d1 = frameMap[idx(t, k)] - frameMap[idx(t - 1, k)];
      const d2 = frameMap[idx(t, k)] - frameMap[idx(t - 2, k)];
      const d = Math.max(0, Math.min(d1, d2));
      diff[idx(t, k)] = d;
      diffMax = Math.max(diffMax, d);
    }
  const onsets = new Float32Array(nFrames * K);
  for (let i = 0; i < onsets.length; i++) onsets[i] = Math.max(onsetMap[i], diffMax > 0 ? (onsetMax * diff[i]) / diffMax : 0);

  // Onset peaks over the threshold, latest first (as np.where(...)[::-1] orders them).
  const peaks: [number, number][] = [];
  for (let t = 1; t < nFrames - 1; t++)
    for (let k = 0; k < K; k++) {
      const v = onsets[idx(t, k)];
      if (v >= onsetT && v > onsets[idx(t - 1, k)] && v > onsets[idx(t + 1, k)]) peaks.push([t, k]);
    }
  peaks.reverse();

  const rem = Float32Array.from(frameMap.subarray(0, nFrames * K));
  const events: [number, number, number, number][] = [];
  const mean = (s: number, e: number, k: number) => {
    let sum = 0;
    for (let t = s; t < e; t++) sum += frameMap[idx(t, k)];
    return sum / Math.max(1, e - s);
  };
  const clear = (t: number, k: number) => {
    rem[idx(t, k)] = 0;
    if (k < K - 1) rem[idx(t, k + 1)] = 0;
    if (k > 0) rem[idx(t, k - 1)] = 0;
  };
  for (const [s, k] of peaks) {
    if (s >= nFrames - 1) continue;
    let i = s + 1;
    let miss = 0;
    while (i < nFrames - 1 && miss < tol) {
      miss = rem[idx(i, k)] < frameT ? miss + 1 : 0;
      i++;
    }
    i -= miss;
    if (i - s <= minLen) continue;
    for (let t = s; t < i; t++) clear(t, k);
    events.push([s, i, k + MIDI_OFFSET, mean(s, i, k)]);
  }

  // The melodia trick: notes the onsets missed, grown out from the strongest frames left.
  // Values only ever drop to 0, so the strongest frame left is the next one in this order that
  // has not been cleared (ties go to the lower index, like np.argmax).
  const order: number[] = [];
  for (let i = 0; i < rem.length; i++) if (rem[i] > frameT) order.push(i);
  order.sort((x, y) => rem[y] - rem[x] || x - y);
  for (const best of order) {
    if (rem[best] <= frameT) continue;
    const mid = Math.floor(best / K);
    const k = best % K;
    rem[best] = 0;
    let i = mid + 1;
    let miss = 0;
    while (i < nFrames - 1 && miss < tol) {
      miss = rem[idx(i, k)] < frameT ? miss + 1 : 0;
      clear(i, k);
      i++;
    }
    const end = i - 1 - miss;
    i = mid - 1;
    miss = 0;
    while (i > 0 && miss < tol) {
      miss = rem[idx(i, k)] < frameT ? miss + 1 : 0;
      clear(i, k);
      i--;
    }
    const start = i + 1 + miss;
    if (end - start <= minLen) continue;
    events.push([start, end, k + MIDI_OFFSET, mean(start, end, k)]);
  }
  return events.map(([s, e, p, a]) => [frameTime(s), frameTime(e), p, a] as Note).sort((x, y) => x[0] - y[0] || x[2] - y[2]);
}

/**
 * Tidies Basic Pitch's notes for reading and listening:
 * - a note shorter than `shortSec` and fainter than `faint` is dropped (a blip of bleed or noise);
 * - two notes of one pitch that touch (gap at most `gapSec`) are joined when either is shorter than
 *   `shortSec`. bpNotes ends a note where the next onset of that pitch begins, so a held note the
 *   onset map re-triggers comes out as a note plus a sliver; a real re-strike is rarely that brief.
 */
export function cleanNotes(notes: Note[], opts: { shortSec?: number; faint?: number; gapSec?: number } = {}): Note[] {
  const short = opts.shortSec ?? 0.1;
  const faint = opts.faint ?? 0.4;
  const gap = opts.gapSec ?? 0.03;
  const byPitch = new Map<number, Note[]>();
  for (const n of notes) {
    if (n[1] - n[0] < short && n[3] < faint) continue;
    const list = byPitch.get(n[2]) ?? [];
    list.push(n);
    byPitch.set(n[2], list);
  }
  const out: Note[] = [];
  for (const list of byPitch.values()) {
    list.sort((x, y) => x[0] - y[0]);
    let cur: Note = [...list[0]];
    for (const n of list.slice(1)) {
      const d1 = cur[1] - cur[0];
      const d2 = n[1] - n[0];
      if (n[0] - cur[1] <= gap && (d1 < short || d2 < short)) {
        cur = [cur[0], Math.max(cur[1], n[1]), cur[2], (cur[3] * d1 + n[3] * d2) / (d1 + d2 || 1)];
      } else {
        out.push(cur);
        cur = [...n];
      }
    }
    out.push(cur);
  }
  return out.sort((x, y) => x[0] - y[0] || x[2] - y[2]);
}

// ---- MIDI: one track, 120 bpm, 480 ticks per beat (so 960 ticks a second).
export function toMidi(notes: Note[], program = 0): Uint8Array<ArrayBuffer> {
  const TPS = 960;
  const ev: { tick: number; on: boolean; pitch: number; vel: number }[] = [];
  for (const [s, e, p, a] of notes) {
    const vel = Math.max(1, Math.min(127, Math.round(127 * a)));
    ev.push({ tick: Math.round(s * TPS), on: true, pitch: p, vel });
    ev.push({ tick: Math.max(Math.round(s * TPS) + 1, Math.round(e * TPS)), on: false, pitch: p, vel: 0 });
  }
  ev.sort((x, y) => x.tick - y.tick || Number(x.on) - Number(y.on));
  const body: number[] = [];
  const vlq = (v: number) => {
    const b = [v & 0x7f];
    while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80);
    body.push(...b);
  };
  vlq(0);
  body.push(0xff, 0x51, 0x03, 0x07, 0xa1, 0x20); // tempo: 500000 µs per beat
  vlq(0);
  body.push(0xc0, program & 0x7f);
  let last = 0;
  for (const x of ev) {
    vlq(x.tick - last);
    last = x.tick;
    body.push(x.on ? 0x90 : 0x80, x.pitch, x.vel);
  }
  vlq(0);
  body.push(0xff, 0x2f, 0x00);
  const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  return new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, 0x01, 0xe0, // MThd: format 0, 1 track, 480 ticks per beat
    0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body,
  ]);
}

// ---- WAV: 16-bit PCM.
export function toWav(channels: Float32Array[], rate: number): Uint8Array<ArrayBuffer> {
  const n = channels[0].length;
  const c = channels.length;
  const buf = new ArrayBuffer(44 + n * c * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * c * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, c, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * c * 2, true);
  v.setUint16(32, c * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * c * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let ch = 0; ch < c; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  return new Uint8Array(buf);
}
