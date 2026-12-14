/**
 * The AI Lab's music tool in a worker: Open-Unmix separates one part of a song, Basic Pitch turns
 * a part into notes (music-dsp.ts does the signal processing around both), and the song's onsets
 * are measured for the beats of the score (music-score.ts).
 *
 * Both run on the processor (WebAssembly). Open-Unmix is three bidirectional LSTMs, which WebGPU
 * cannot run: ONNX Runtime would send them back to the CPU and copy every chunk across, about ten
 * times slower than staying on the CPU. One Open-Unmix model is kept at a time.
 */
import type { MusicMessage, MusicRequest } from './protocol';
import { fetchModel, getOrt, isMemoryError } from './runtime';
import { BINS, BP_SAMPLES, bpNotes, bpUnwrap, bpWindows, separate } from './music-dsp';
import { onsetEnvelope } from './music-score';

const post = (m: MusicMessage, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

let ort: any;
const sessions = new Map<string, any>();
async function session(url: string, keep: (u: string) => boolean) {
  ort = await getOrt();
  const have = sessions.get(url);
  if (have) return have;
  for (const [u, s] of sessions)
    if (!keep(u)) {
      await s.release?.();
      sessions.delete(u);
    }
  const bytes = await fetchModel(url, (loaded, total) => post({ type: 'progress', stage: 'download', loaded, total }));
  post({ type: 'progress', stage: 'prepare', loaded: 0, total: 0 });
  const s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], logSeverityLevel: 3 });
  sessions.set(url, s);
  return s;
}
const isUnmix = (u: string) => /umxl/.test(u);

let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<MusicRequest>) => {
  const req = e.data;
  queue = queue.then(() => handle(req));
};

async function handle(req: MusicRequest) {
  const t0 = performance.now();
  try {
    if (req.type === 'separate') {
      // Keep Basic Pitch (tiny); drop the other Open-Unmix model first.
      const s = await session(req.model, (u) => !isUnmix(u));
      post({ type: 'progress', stage: 'run', loaded: 0, total: 1 });
      const [left, right] = await separate(
        [req.left, req.right],
        async (mag, frames) => {
          const r = await s.run({ input: new ort.Tensor('float32', mag, [1, 2, BINS, frames]) });
          const out = r.output.data as Float32Array;
          return out;
        },
        { onProgress: (done, total) => post({ type: 'progress', stage: 'run', loaded: done, total }) },
      );
      post({ type: 'separated', id: req.id, left, right, ms: performance.now() - t0 }, [left.buffer, right.buffer]);
    } else {
      const s = await session(req.model, () => true);
      const { count, data } = bpWindows(req.audio);
      // A few windows (2 s each) per run: one call for a whole song would hold every layer at once.
      const BATCH = 8;
      const note = new Float32Array(count * 172 * 88);
      const onset = new Float32Array(count * 172 * 88);
      post({ type: 'progress', stage: 'run', loaded: 0, total: count });
      for (let w = 0; w < count; w += BATCH) {
        const n = Math.min(BATCH, count - w);
        const input = new ort.Tensor('float32', data.subarray(w * BP_SAMPLES, (w + n) * BP_SAMPLES), [n, BP_SAMPLES, 1]);
        const r = await s.run({ input });
        note.set(r.note.data as Float32Array, w * 172 * 88);
        onset.set(r.onset.data as Float32Array, w * 172 * 88);
        post({ type: 'progress', stage: 'run', loaded: w + n, total: count });
      }
      const nf = bpUnwrap(note, count, 88, req.audio.length);
      const of = bpUnwrap(onset, count, 88, req.audio.length);
      const notes = bpNotes(nf.data, of.data, nf.frames);
      const ms = performance.now() - t0;
      // The song's onsets, for the beats the score is written on (a tenth of a second or so).
      const envelope = onsetEnvelope(req.mix);
      post({ type: 'notes', id: req.id, notes, envelope, ms }, [envelope.buffer]);
    }
  } catch (err) {
    const message = (err as Error)?.message ?? String(err);
    post({ type: 'error', id: req.id, message, memory: isMemoryError(message) });
  }
}
