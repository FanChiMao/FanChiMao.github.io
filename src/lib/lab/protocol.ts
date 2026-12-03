/** Messages between the AI Lab page and its inference worker. */

export type LabRequest = {
  type: 'run';
  id: number;
  /** `tile`: the model only takes tile x tile inputs, so the photo is run in overlapping tiles. */
  models: { fp16: string; w16: string; tile?: number };
  width: number;
  height: number;
  /** RGBA, width × height, padded to what the model needs (a multiple of its step, at least one tile). */
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** The lighter modes after a crash (guard.ts). */
  backend: BackendChoice;
};

/** fp32 maths even when the GPU has shader-f16, or the processor alone. */
export type BackendChoice = { noF16: boolean; cpu: boolean };

export type LabMessage =
  | { type: 'backend'; ep: 'webgpu' | 'wasm' }
  | { type: 'progress'; stage: 'download' | 'prepare' | 'run'; loaded: number; total: number }
  | { type: 'done'; id: number; width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer>; ms: number; ep: 'webgpu' | 'wasm' }
  | { type: 'error'; id: number; message: string; memory: boolean };

/** Messages between the vehicle tracking tool and its worker (detector + ReID + tracker). */
export type TrackRequest =
  | { type: 'start'; id: number; models: { det: TrackDetector; reid: { fp16: string; w16: string } }; width: number; height: number; backend: BackendChoice }
  | { type: 'frame'; id: number; index: number; frame: ImageBitmap };

/** A detector: its two copies and the lowest score kept (the repo uses 0.25 for YOLOv9, 0.5 for YOLOv8). */
export type TrackDetector = { fp16: string; w16: string; score: number };

export type TrackBox = { id: number; box: [number, number, number, number]; score: number };

export type TrackMessage =
  | { type: 'backend'; ep: 'webgpu' | 'wasm' }
  | { type: 'progress'; stage: 'download' | 'prepare'; loaded: number; total: number }
  | { type: 'ready'; id: number }
  | { type: 'frame'; id: number; index: number; boxes: TrackBox[]; ms: number }
  | { type: 'error'; id: number; message: string; memory: boolean };
