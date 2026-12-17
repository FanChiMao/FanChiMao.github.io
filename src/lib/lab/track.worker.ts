/**
 * Vehicle tracking for the AI Lab (AI CUP 2024, FanChiMao/Competition-2024-PyTorch-Tracking):
 * YOLOv9-c finds the cars in a frame, OSNet describes each one, tracker.ts links them over frames.
 *
 * Models (exported by that repo's onnx/export.py):
 *  - detectors (YOLOv9-c, YOLOv8-x, YOLO-World v2): 1x3xHxW RGB 0..1, sides multiples of 32
 *    -> 1x(4+classes)xN rows of centre x, centre y, width, height, then a score per class
 *    (car, or car and bus), in input pixels. Any class counts as a vehicle, as in the repo.
 *  - ReID: `crops` Bx3x256x128, ImageNet-normalized RGB -> `features` Bx512.
 */
import type { BackendChoice, TrackMessage, TrackRequest } from './protocol';
import { getOrt, isMemoryError, openSession } from './runtime';
import { nms, Tracker, type Box, type Detection } from './tracker';

const post = (m: TrackMessage) => (self as unknown as Worker).postMessage(m);

/** As the repo runs its detectors: 640 px, NMS IoU 0.45; the score floor comes with each model. */
const SIZE = 640;
const IOU = 0.45;
const MAX_AREA = 0.3;
const CROP_W = 128;
const CROP_H = 256;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

let ort: any;
let det: any = null;
let reid: any = null;
let reidLoading: Promise<void> | null = null;
let detFor = ''; // the fp16 URL of the detector in `det`
let detLoading: Promise<void> | null = null;
let score = 0.25;
/** The detector's fixed input size, if it has one: every frame is letterboxed into it. */
let fixed: { w: number; h: number } | null = null;
let tracker: Tracker | null = null;
let job = 0;

async function load(models: Extract<TrackRequest, { type: 'start' }>['models'], choice: BackendChoice) {
  ort = await getOrt();
  const hooks = {
    backend: (ep: 'webgpu' | 'wasm') => post({ type: 'backend', ep }),
    download: (loaded: number, total: number) => post({ type: 'progress', stage: 'download', loaded, total }),
    prepare: () => post({ type: 'progress', stage: 'prepare', loaded: 0, total: 0 }),
  };
  // The small ReID model first, so the download bar then belongs to the big detector alone.
  // (The backend choice only changes with a page load, after a crash, so it never outdates these.)
  reidLoading ??= openSession(models.reid, hooks, choice).then((r) => void (reid = r.session)).catch((err) => {
    reidLoading = null;
    throw err;
  });
  await reidLoading;
  // One detector at a time: switching models frees the last one's memory first.
  if (detFor !== models.det.fp16) {
    detFor = models.det.fp16;
    detLoading = (async () => {
      await det?.release?.();
      det = null;
      det = (await openSession(models.det, hooks, choice)).session;
    })().catch((err) => {
      detFor = '';
      throw err;
    });
  }
  await detLoading;
}

const canvas = (w: number, h: number) => {
  const c = new OffscreenCanvas(w, h);
  return { c, ctx: c.getContext('2d', { willReadFrequently: true })! };
};

async function detect(frame: ImageBitmap): Promise<{ box: Box; score: number }[]> {
  // The frame goes in at the top left, grey around it, so a box maps back by the scale alone.
  const s = fixed ? Math.min(fixed.w / frame.width, fixed.h / frame.height) : SIZE / Math.max(frame.width, frame.height);
  const w = Math.round(frame.width * s);
  const h = Math.round(frame.height * s);
  const W = fixed ? fixed.w : Math.ceil(w / 32) * 32;
  const H = fixed ? fixed.h : Math.ceil(h / 32) * 32;
  const { ctx } = canvas(W, H);
  ctx.fillStyle = 'rgb(114,114,114)'; // YOLO's letterbox grey
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(frame, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, W, H).data;
  const n = W * H;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    input[i] = px[i * 4] / 255;
    input[i + n] = px[i * 4 + 1] / 255;
    input[i + 2 * n] = px[i * 4 + 2] / 255;
  }
  const result = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, H, W]) });
  const output = result[det.outputNames[0]];
  const out = output.data as Float32Array;
  const rows = output.dims[1];
  const N = output.dims[2];
  const found: { box: Box; score: number }[] = [];
  for (let i = 0; i < N; i++) {
    let best = 0;
    for (let c = 4; c < rows; c++) best = Math.max(best, out[c * N + i]);
    if (best < score) continue;
    const cx = out[i] / s;
    const cy = out[N + i] / s;
    const bw = out[2 * N + i] / s;
    const bh = out[3 * N + i] / s;
    const box: Box = [
      Math.max(0, cx - bw / 2),
      Math.max(0, cy - bh / 2),
      Math.min(frame.width, cx + bw / 2),
      Math.min(frame.height, cy + bh / 2),
    ];
    const area = (box[2] - box[0]) * (box[3] - box[1]);
    // A "car" over 30% of the picture is the detector mistaking a stretch of road for one
    // (it learned from intersection cameras), never a real car in traffic footage.
    if (box[2] - box[0] >= 2 && box[3] - box[1] >= 2 && area <= MAX_AREA * frame.width * frame.height) found.push({ box, score: best });
  }
  output.dispose?.();
  return nms(found, IOU);
}

async function describe(frame: ImageBitmap, boxes: Box[]): Promise<Float32Array[]> {
  if (!boxes.length) return [];
  const { ctx } = canvas(CROP_W, CROP_H);
  const per = 3 * CROP_W * CROP_H;
  const plane = CROP_W * CROP_H;
  const batch = new Float32Array(boxes.length * per);
  boxes.forEach((b, k) => {
    // Each car stretched to 256 x 128, as torchreid's FeatureExtractor resizes its crops.
    ctx.drawImage(frame, b[0], b[1], b[2] - b[0], b[3] - b[1], 0, 0, CROP_W, CROP_H);
    const px = ctx.getImageData(0, 0, CROP_W, CROP_H).data;
    const o = k * per;
    for (let i = 0; i < plane; i++)
      for (let c = 0; c < 3; c++) batch[o + c * plane + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  });
  const result = await reid.run({ crops: new ort.Tensor('float32', batch, [boxes.length, 3, CROP_H, CROP_W]) });
  const f = result.features.data as Float32Array;
  const dim = f.length / boxes.length;
  const out = boxes.map((_, k) => f.slice(k * dim, (k + 1) * dim));
  result.features.dispose?.();
  return out;
}

async function handle(req: TrackRequest) {
  if (req.type === 'start') {
    job = req.id;
    tracker = new Tracker(req.width, req.height);
    await load(req.models, req.backend); // the page sends one run at a time, so loads never overlap
    score = req.models.det.score;
    fixed = req.models.det.input ?? null;
    post({ type: 'ready', id: req.id });
    return;
  }
  const { frame } = req;
  try {
    if (req.id !== job || !tracker) return; // a stopped run's frames still in the queue
    const t0 = performance.now();
    const found = await detect(frame);
    const features = await describe(frame, found.map((d) => d.box));
    const dets: Detection[] = found.map((d, k) => ({ ...d, feature: features[k] }));
    const boxes = tracker.step(dets);
    post({ type: 'frame', id: req.id, index: req.index, boxes, ms: performance.now() - t0 });
  } finally {
    frame.close();
  }
}

// Frames are handled strictly in order: the tracker's state depends on the one before.
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<TrackRequest>) => {
  const req = e.data;
  queue = queue.then(() =>
    handle(req).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      post({ type: 'error', id: req.id, message, memory: isMemoryError(message) });
    }),
  );
};
