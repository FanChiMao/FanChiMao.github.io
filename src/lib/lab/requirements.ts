/**
 * How much memory a run needs, and whether this device has it.
 *
 * The numbers are measured, not guessed: each model's w16 copy run by ONNX Runtime on the CPU
 * (fp32 maths, one thread, no memory arena), peak working set over the process before loading.
 * For the restoration models the peak grows with the photo's pixel count, so it is kept as a
 * line fitted over 256², 512², 768² and 1024 x 768 inputs:  peak MB = base + perMP x megapixels.
 *
 * From that peak (model weights in fp32 plus activations):
 *  - WebAssembly (the CPU path) holds the peak plus a copy of the model file, and cannot grow past
 *    4 GB however much RAM the device has;
 *  - WebGPU holds it on the GPU, about half of it with shader-f16; an integrated GPU takes that
 *    from the system RAM, a discrete one from its own memory (which browsers do not report);
 *  - the page itself holds the downloaded model file, the photo as floats and the canvases.
 */
import type { Device } from './device';

export type Profile = { base: number; perMP: number; file: number };

/** Restoration architectures (file: the w16 download in MB, about the fp16 one too). */
export const RESTORE: Record<string, Profile> = {
  hwmnet: { base: 514, perMP: 2970, file: 127 },
  srmnet: { base: 280, perMP: 4202, file: 72 },
  thesis: { base: 207, perMP: 4177, file: 72 },
  cmfnet: { base: 118, perMP: 2397, file: 33 },
  // Fixed 256 x 256 input: the photo always runs in tiles, so its peak does not grow.
  sunet: { base: 610, perMP: 0, file: 195 },
};
/** Vehicle tracking: one detector (640 px letterbox) and the ReID model (a batch of 32 cars). */
export const TRACK: Record<string, Profile> = {
  yolov9c: { base: 237, perMP: 0, file: 54 },
  yolov8x: { base: 542, perMP: 0, file: 130 },
  world: { base: 586, perMP: 0, file: 139 },
};
export const REID: Profile = { base: 180, perMP: 0, file: 4 };
/** Music: one Open-Unmix model (12 s chunk) and Basic Pitch (8 windows), always on the CPU. */
export const MUSIC = { unmix: { base: 181, perMP: 0, file: 54 }, basicPitch: { base: 47, perMP: 0, file: 0.2 } };
/** The song's buffers: the decoded mix, the separated part and the rest (stereo float32), and their 22 kHz copies. */
const MUSIC_MB_PER_SECOND = 2.2;

/** Measured peaks are one run on one machine: room for other browsers and other photos. */
const MARGIN = 1.15;
/** The page around the model: decoded photo or frames, canvases, the worker and ONNX Runtime itself. */
const PAGE_MB = 200;
/** WebAssembly memory is 32-bit: 4 GB at most, a little less in practice. */
export const WASM_LIMIT_MB = 4000;
/** shader-f16 halves weights and activations; reductions and some buffers stay fp32. */
const F16 = 0.55;
/** Of the RAM a browser reports, what one tab can use before it is closed. */
const TAB_SHARE = { desktop: 0.6, mobile: 0.4 };
/** Above this share of what is available, a run works but may be slow or crowd other apps. */
const TIGHT = 0.8;

export type Path = { gpu: boolean; f16: boolean };
export type Need = {
  /** RAM the tab needs, in MB. */
  ram: number;
  /** GPU memory, in MB (0 on the CPU). */
  gpu: number;
  /** WebAssembly memory, in MB (0 on the GPU). */
  wasm: number;
};
export type Verdict = {
  level: 'ok' | 'tight' | 'blocked' | 'unknown';
  /** Why, when not ok: the RAM is short, or WebAssembly's 4 GB is. */
  reason?: 'ram' | 'wasm';
  need: Need;
  /** RAM this tab can count on, in MB, when the browser says. */
  budget: number | null;
};

/** The path a run takes on this device, after any lighter mode the crash guard chose. */
export const pathFor = (d: Device, lighter: { cpu: boolean; noF16: boolean }, cpuOnly = false): Path => {
  const gpu = d.webgpu && !lighter.cpu && !cpuOnly;
  return { gpu, f16: gpu && d.f16 && !lighter.noF16 };
};

/** The memory for models run together (their peaks add up: both sessions stay loaded). */
function needFor(models: Profile[], runMP: number, pageMB: number, path: Path, d: Device): Need {
  const peak = models.reduce((s, p) => s + p.base + p.perMP * runMP, 0) * MARGIN;
  const files = models.reduce((s, p) => s + p.file, 0);
  if (!path.gpu) {
    const wasm = peak + files; // the model file is copied in to create the session
    return { ram: Math.round(wasm + files + pageMB + PAGE_MB), gpu: 0, wasm: Math.round(wasm) };
  }
  const gpu = peak * (path.f16 ? F16 : 1);
  // An integrated GPU's memory is the system's own; ONNX Runtime keeps a copy of the file while it loads.
  const shared = d.gpuKind === 'discrete' ? 0 : gpu;
  return { ram: Math.round(2 * files + pageMB + PAGE_MB + shared), gpu: Math.round(gpu), wasm: 0 };
}

export function judge(need: Need, d: Device): Verdict {
  const budget = d.ramGB ? Math.round(d.ramGB * 1024 * (d.mobile ? TAB_SHARE.mobile : TAB_SHARE.desktop)) : null;
  if (need.wasm > WASM_LIMIT_MB) return { level: 'blocked', reason: 'wasm', need, budget };
  if (budget === null) {
    // iPhones and Safari, Firefox: no figure to go by. Phones close heavy tabs early, so a large run is worth a word.
    return { level: d.mobile && need.ram > 1200 ? 'tight' : 'unknown', reason: 'ram', need, budget };
  }
  // A capped figure (8 GB "or more") is a floor: never block on it, only warn.
  if (need.ram > budget) return { level: d.ramCapped ? 'tight' : 'blocked', reason: 'ram', need, budget };
  if (need.ram > budget * TIGHT) return { level: 'tight', reason: 'ram', need, budget };
  return { level: 'ok', need, budget };
}

/** The size a photo is run at: longest side `max`, padded to the model's multiple (as the page prepares it). */
export function runSize(w: number, h: number, max: number, mul: number, tile = 0) {
  const s = Math.min(1, max / Math.max(w, h));
  const pad = (v: number) => Math.max(tile, Math.ceil(Math.max(mul, Math.round(v * s)) / mul) * mul);
  return { w: pad(w), h: pad(h) };
}

/** A restoration run: `tile` when the photo goes through in tiles (SUNet always, phones, the crash guard). */
export function restoreNeed(arch: string, w: number, h: number, tile: number | undefined, path: Path, d: Device): Need {
  const p = RESTORE[arch];
  const mp = (w * h) / 1e6;
  // The photo as float32 in and out (24 B a pixel), its RGBA copies and the canvases (about 24 more).
  return needFor([p], tile ? (tile * tile) / 1e6 : mp, mp * 48, path, d);
}

export function trackNeed(detector: string, path: Path, d: Device): Need {
  // The finished frames are kept as JPEGs for playback: about 100 KB each, a few hundred of them.
  return needFor([TRACK[detector], REID], 0, 60, path, d);
}

export function musicNeed(seconds: number, d: Device): Need {
  return needFor([MUSIC.unmix, MUSIC.basicPitch], 0, seconds * MUSIC_MB_PER_SECOND, { gpu: false, f16: false }, d);
}

/** "1.4 GB" or "820 MB". */
export const formatMB = (mb: number) => (mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb / 10) * 10} MB`);
