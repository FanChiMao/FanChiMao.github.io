/**
 * ONNX Runtime Web for the AI Lab's workers: loaded once from the CDN at a pinned version, with
 * models kept in Cache Storage after their first download.
 *
 * Every model comes in two copies (see each repo's onnx/export.py):
 *  - fp16: fp16 maths, reductions kept in fp32 (fp16 sums of a whole feature map overflow).
 *  - w16: fp16 weights, fp32 maths; for GPUs without shader-f16 and for the CPU.
 */
const ORT_VERSION = '1.31.1';
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
const CACHE = 'ailab-models-v1';

import type { BackendChoice } from './protocol';

export type Ep = 'webgpu' | 'wasm';
/**
 * The discrete GPU when there is one: more memory, and faster. Browsers that let a page choose (dual-GPU
 * Macs) honour it; on Windows the system's per-app setting decides and this changes nothing.
 */
export const GPU_PREFERENCE = { powerPreference: 'high-performance' } as const;
export type ModelFiles = { fp16: string; w16: string };

let ort: any;

export async function getOrt() {
  if (!ort) {
    // A module worker in dev and in the build alike (vite.worker.format 'es'), so import(), not importScripts.
    ort = await import(/* @vite-ignore */ `${ORT_BASE}ort.webgpu.min.mjs`);
    ort.env.wasm.wasmPaths = ORT_BASE;
    ort.env.wasm.numThreads = 1; // No cross-origin isolation on GitHub Pages, so no threads.
    ort.env.logLevel = 'error';
    ort.env.webgpu.powerPreference = GPU_PREFERENCE.powerPreference; // the same adapter pickBackend looked at
  }
  return ort;
}

export async function pickBackend(choice?: BackendChoice): Promise<{ ep: Ep; f16: boolean }> {
  if (choice?.cpu) return { ep: 'wasm', f16: false };
  try {
    const gpu = (navigator as any).gpu;
    const adapter = gpu && (await gpu.requestAdapter(GPU_PREFERENCE));
    if (adapter) return { ep: 'webgpu', f16: !choice?.noF16 && adapter.features.has('shader-f16') };
  } catch {
    // No usable GPU: the CPU path below.
  }
  return { ep: 'wasm', f16: false };
}

/** The model bytes, from the browser cache or the network (reporting bytes as they arrive). */
export async function fetchModel(url: string, onProgress?: (loaded: number, total: number) => void): Promise<Uint8Array> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CACHE);
    const hit = await cache.match(url);
    if (hit) return new Uint8Array(await hit.arrayBuffer());
  } catch {
    cache = null; // Private windows can refuse storage; download every time then.
  }
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok || !res.body) throw new Error(`model download failed (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  // Straight into one buffer of the announced size, so a phone never holds the model twice;
  // chunks only if the size is unknown or turns out wrong (a compressed response).
  let into: Uint8Array<ArrayBuffer> | null = total ? new Uint8Array(total) : null;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  let last = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (into && loaded + value.length > into.length) {
      parts.push(into.subarray(0, loaded));
      into = null;
    }
    if (into) into.set(value, loaded);
    else parts.push(value);
    loaded += value.length;
    const now = performance.now();
    if (onProgress && now - last > 120) {
      last = now;
      onProgress(loaded, total);
    }
  }
  let bytes: Uint8Array<ArrayBuffer>;
  if (into) bytes = loaded === into.length ? into : into.slice(0, loaded);
  else {
    bytes = new Uint8Array(loaded);
    let at = 0;
    for (const p of parts) {
      bytes.set(p, at);
      at += p.length;
    }
  }
  try {
    await cache?.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }));
    if (cache) await prune(cache, url);
  } catch {
    // Quota or private mode: fine, it just downloads again next time.
  }
  return bytes;
}

/** A model's name without its version: `srmnet-real-v2-fp16.onnx` and `-v1-` are the same model. */
const stem = (url: string) => url.replace(/-v\d+(?=-(fp16|w16)\.onnx$)/, '');

/** Once a new version of a model is cached, its older versions only take up space. */
async function prune(cache: Cache, url: string) {
  const mine = stem(url);
  for (const req of await cache.keys()) if (req.url !== url && stem(req.url) === mine) await cache.delete(req);
}

/**
 * A session for one model on the best backend: WebGPU (fp16 maths when the GPU has shader-f16)
 * or, failing that, the CPU with the w16 copy.
 */
export async function openSession(
  models: ModelFiles,
  hooks: { backend?: (ep: Ep) => void; download?: (loaded: number, total: number) => void; prepare?: () => void } = {},
  choice?: BackendChoice,
): Promise<{ session: any; ep: Ep }> {
  const ort = await getOrt();
  const backend = await pickBackend(choice);
  hooks.backend?.(backend.ep);
  const url = backend.ep === 'webgpu' && backend.f16 ? models.fp16 : models.w16;
  const bytes = await fetchModel(url, hooks.download);
  hooks.prepare?.();
  try {
    const session = await ort.InferenceSession.create(bytes, { executionProviders: [backend.ep], logSeverityLevel: 3 });
    return { session, ep: backend.ep };
  } catch (err) {
    if (backend.ep !== 'webgpu') throw err;
    // A GPU that WebGPU lists but ONNX Runtime cannot use: run on the CPU instead.
    const w16 = url === models.w16 ? bytes : await fetchModel(models.w16, hooks.download);
    const session = await ort.InferenceSession.create(w16, { executionProviders: ['wasm'], logSeverityLevel: 3 });
    hooks.backend?.('wasm');
    return { session, ep: 'wasm' };
  }
}

/** Out-of-memory errors get their own message on the page (lower the resolution). */
export const isMemoryError = (message: string) => /memory|OOM|allocat|buffer size|maxBufferSize|maxStorageBufferBindingSize/i.test(message);
