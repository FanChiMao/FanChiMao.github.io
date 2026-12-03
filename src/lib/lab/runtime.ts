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

export type Ep = 'webgpu' | 'wasm';
export type ModelFiles = { fp16: string; w16: string };

let ort: any;

export async function getOrt() {
  if (!ort) {
    // A module worker in dev and in the build alike (vite.worker.format 'es'), so import(), not importScripts.
    ort = await import(/* @vite-ignore */ `${ORT_BASE}ort.webgpu.min.mjs`);
    ort.env.wasm.wasmPaths = ORT_BASE;
    ort.env.wasm.numThreads = 1; // No cross-origin isolation on GitHub Pages, so no threads.
    ort.env.logLevel = 'error';
  }
  return ort;
}

export async function pickBackend(): Promise<{ ep: Ep; f16: boolean }> {
  try {
    const gpu = (navigator as any).gpu;
    const adapter = gpu && (await gpu.requestAdapter());
    if (adapter) return { ep: 'webgpu', f16: adapter.features.has('shader-f16') };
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
  const parts: Uint8Array[] = [];
  let loaded = 0;
  let last = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    const now = performance.now();
    if (onProgress && now - last > 120) {
      last = now;
      onProgress(loaded, total);
    }
  }
  const bytes = new Uint8Array(loaded);
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  try {
    await cache?.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }));
  } catch {
    // Quota or private mode: fine, it just downloads again next time.
  }
  return bytes;
}

/**
 * A session for one model on the best backend: WebGPU (fp16 maths when the GPU has shader-f16)
 * or, failing that, the CPU with the w16 copy.
 */
export async function openSession(
  models: ModelFiles,
  hooks: { backend?: (ep: Ep) => void; download?: (loaded: number, total: number) => void; prepare?: () => void } = {},
): Promise<{ session: any; ep: Ep }> {
  const ort = await getOrt();
  const backend = await pickBackend();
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
