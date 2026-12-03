/**
 * The AI Lab's restoration models in a worker, so the page stays responsive even when it
 * falls back to the CPU. ONNX Runtime Web comes from the CDN at a pinned version.
 *
 * Every model (exported by each repo's onnx/export.py) takes `input` and gives `output`,
 * both 1x3xHxW in 0..1; runtime.ts picks its fp16 or w16 copy.
 * One session at a time: switching tools releases the last model's memory first.
 */
import type { BackendChoice, LabRequest, LabMessage } from './protocol';
import { getOrt, isMemoryError, openSession, type Ep } from './runtime';

const post = (m: LabMessage, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

let ort: any;
let session: any = null;
let ep: Ep = 'wasm';
let loading: Promise<void> | null = null;
let loadedFor = ''; // the fp16 URL and backend choice that name the model in `session`

async function load(models: { fp16: string; w16: string }, choice: BackendChoice) {
  ort = await getOrt();
  if (session) {
    await session.release?.();
    session = null;
  }
  ({ session, ep } = await openSession(models, {
    backend: (e) => post({ type: 'backend', ep: e }),
    download: (loaded, total) => post({ type: 'progress', stage: 'download', loaded, total }),
    prepare: () => post({ type: 'progress', stage: 'prepare', loaded: 0, total: 0 }),
  }, choice));
}

/** 1 in the middle, easing towards 0 at the edges, so overlapping tiles blend without seams. */
function weightWindow(n: number, ramp = 64) {
  const r = new Float32Array(n).fill(1);
  for (let i = 0; i < ramp; i++) {
    const e = Math.max(0.5 - 0.5 * Math.cos((Math.PI * i) / (ramp - 1)), 1e-3);
    r[i] = e;
    r[n - 1 - i] = e;
  }
  return r;
}
const starts = (size: number, tile: number, stride: number) => {
  if (size <= tile) return [0];
  const s: number[] = [];
  for (let p = 0; p < size - tile; p += stride) s.push(p);
  s.push(size - tile);
  return s;
};

/** For models with a fixed input size (SUNet): overlapping tiles, one at a time, blended. */
async function runTiled(input: Float32Array, w: number, h: number, tile: number) {
  const n = w * h;
  const tt = tile * tile;
  const stride = (tile * 3) / 4;
  const win = weightWindow(tile);
  const acc = new Float32Array(3 * n);
  const wsum = new Float32Array(n);
  const boxes = starts(h, tile, stride).flatMap((y) => starts(w, tile, stride).map((x) => [y, x]));
  const patch = new Float32Array(3 * tt);
  post({ type: 'progress', stage: 'run', loaded: 0, total: boxes.length });
  for (let b = 0; b < boxes.length; b++) {
    const [y0, x0] = boxes[b];
    for (let c = 0; c < 3; c++)
      for (let y = 0; y < tile; y++) patch.set(input.subarray(c * n + (y0 + y) * w + x0, c * n + (y0 + y) * w + x0 + tile), c * tt + y * tile);
    const result = await session.run({ input: new ort.Tensor('float32', patch, [1, 3, tile, tile]) });
    const o = result.output.data as Float32Array;
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++) {
        const wt = win[y] * win[x];
        const i = (y0 + y) * w + x0 + x;
        const j = y * tile + x;
        acc[i] += Math.min(1, Math.max(0, o[j])) * wt;
        acc[i + n] += Math.min(1, Math.max(0, o[j + tt])) * wt;
        acc[i + 2 * n] += Math.min(1, Math.max(0, o[j + 2 * tt])) * wt;
        wsum[i] += wt;
      }
    result.output.dispose?.();
    post({ type: 'progress', stage: 'run', loaded: b + 1, total: boxes.length });
  }
  for (let i = 0; i < n; i++) {
    acc[i] /= wsum[i];
    acc[i + n] /= wsum[i];
    acc[i + 2 * n] /= wsum[i];
  }
  return acc;
}

async function run(req: Extract<LabRequest, { type: 'run' }>) {
  // The page sends one job at a time, so a model switch never happens mid-run.
  const key = `${req.models.fp16} ${req.backend.noF16} ${req.backend.cpu}`;
  if (loadedFor !== key) {
    loadedFor = key;
    loading = load(req.models, req.backend).catch((err) => {
      loadedFor = '';
      throw err;
    });
  }
  await loading;

  const { width: w, height: h, pixels } = req;
  const n = w * h;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    input[i] = pixels[i * 4] / 255;
    input[i + n] = pixels[i * 4 + 1] / 255;
    input[i + 2 * n] = pixels[i * 4 + 2] / 255;
  }
  const tile = req.models.tile;
  const t0 = performance.now();
  let out: Float32Array;
  let result: any = null;
  if (tile) {
    out = await runTiled(input, w, h, tile);
  } else {
    post({ type: 'progress', stage: 'run', loaded: 0, total: 0 });
    result = await session.run({ input: new ort.Tensor('float32', input, [1, 3, h, w]) });
    out = result.output.data as Float32Array;
  }
  const ms = performance.now() - t0;
  const rgba = new Uint8ClampedArray(4 * n);
  for (let i = 0; i < n; i++) {
    rgba[i * 4] = out[i] * 255 + 0.5;
    rgba[i * 4 + 1] = out[i + n] * 255 + 0.5;
    rgba[i * 4 + 2] = out[i + 2 * n] * 255 + 0.5;
    rgba[i * 4 + 3] = 255;
  }
  result?.output.dispose?.();
  post({ type: 'done', id: req.id, width: w, height: h, pixels: rgba, ms, ep }, [rgba.buffer]);
}

self.onmessage = (e: MessageEvent<LabRequest>) => {
  const req = e.data;
  if (req.type !== 'run') return;
  run(req).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    post({ type: 'error', id: req.id, message, memory: isMemoryError(message) });
  });
};
