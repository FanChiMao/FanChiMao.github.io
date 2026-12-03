/**
 * The AI CUP 2024 vehicle tracker (FanChiMao/Competition-2024-PyTorch-Tracking), ported from
 * Tracker/tacker.py and the frame loop in inference_testset.py, single detector, "lr" motion:
 *
 *  - Each frame's cars are matched to the live tracks by appearance alone: cosine similarity of
 *    their OSNet features, one-to-one by the Hungarian method, kept when similarity >= 0.6.
 *  - A matched track takes the new box and feature; an unmatched car starts a new track.
 *  - An unmatched track waits up to 3 frames, unless its linear guess leaves the picture.
 *  - A frame with no cars at all clears every track (as the original does).
 *
 * The original also builds a "direction" mask, but it compares each track's motion with a
 * zero vector, which never rules a pair out; it is left out here with the same result.
 * Two bookkeeping quirks are not copied: there a brand-new track counts as already missed once,
 * and a track whose guess left the picture can still take one more car before it is dropped.
 */
export type Box = [number, number, number, number]; // x1, y1, x2, y2 in frame pixels

export type Detection = { box: Box; score: number; feature: Float32Array };

export type Tracked = { id: number; box: Box; score: number };

export const TRACK = { threshold: 0.6, maxUnmatched: 3 };

type Track = {
  id: number;
  box: Box;
  feature: Float32Array;
  /** Centre motion over the last matched step, for the linear guess. */
  dx: number;
  dy: number;
  unmatched: number;
};

const normalize = (f: Float32Array) => {
  let n = 0;
  for (let i = 0; i < f.length; i++) n += f[i] * f[i];
  n = Math.sqrt(n) || 1;
  const out = new Float32Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = f[i] / n;
  return out;
};

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/**
 * Minimum-cost one-to-one assignment for a rows x cols cost matrix (Hungarian method, O(n^3)),
 * like scipy's linear_sum_assignment: every row of the smaller side gets a partner.
 */
export function assign(cost: number[][]): [number, number][] {
  const rows = cost.length;
  const cols = rows ? cost[0].length : 0;
  if (!rows || !cols) return [];
  const n = Math.max(rows, cols);
  const big = 1e9;
  const a = (i: number, j: number) => (i < rows && j < cols ? cost[i][j] : big / 10);
  const u = new Float64Array(n + 1);
  const v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1);
  const way = new Int32Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(n + 1).fill(Infinity);
    const used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = a(i0 - 1, j - 1) - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const out: [number, number][] = [];
  for (let j = 1; j <= n; j++) if (p[j] - 1 < rows && j - 1 < cols) out.push([p[j] - 1, j - 1]);
  return out.sort((x, y) => x[0] - y[0]);
}

const iou = (a: Box, b: Box) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter);
};

/** Greedy non-maximum suppression, highest score first. */
export function nms<T extends { box: Box; score: number }>(items: T[], threshold = 0.45, max = 100): T[] {
  const sorted = [...items].sort((x, y) => y.score - x.score);
  const kept: T[] = [];
  for (const d of sorted) {
    if (kept.length >= max) break;
    if (kept.every((k) => iou(k.box, d.box) <= threshold)) kept.push(d);
  }
  return kept;
}

export class Tracker {
  private tracks: Track[] = [];
  private nextId = 1;
  private first = true;

  constructor(
    private width: number,
    private height: number,
  ) {}

  private start(d: Detection): Tracked {
    const t: Track = { id: this.nextId++, box: d.box, feature: normalize(d.feature), dx: 0, dy: 0, unmatched: 0 };
    this.tracks.push(t);
    return { id: t.id, box: d.box, score: d.score };
  }

  /** One frame's detections in, the same detections with their track ids out. */
  step(dets: Detection[]): Tracked[] {
    if (this.first || !this.tracks.length) {
      this.first = false;
      return dets.map((d) => this.start(d));
    }
    if (!dets.length) {
      this.tracks = [];
      return [];
    }
    const feats = dets.map((d) => normalize(d.feature));
    const sim = this.tracks.map((t) => feats.map((f) => dot(t.feature, f)));
    const matched = assign(sim.map((r) => r.map((s) => 1 - s))).filter(([i, j]) => sim[i][j] >= TRACK.threshold);

    const out: Tracked[] = new Array(dets.length);
    const usedTrack = new Set<number>();
    for (const [i, j] of matched) {
      const t = this.tracks[i];
      const b = dets[j].box;
      t.dx = (b[0] + b[2] - t.box[0] - t.box[2]) / 2;
      t.dy = (b[1] + b[3] - t.box[1] - t.box[3]) / 2;
      t.box = b;
      t.feature = feats[j];
      t.unmatched = 0;
      usedTrack.add(i);
      out[j] = { id: t.id, box: b, score: dets[j].score };
    }
    const fresh: Track[] = [];
    this.tracks.forEach((t, i) => {
      if (usedTrack.has(i)) return fresh.push(t);
      t.unmatched++;
      const g: Box = [t.box[0] + t.dx, t.box[1] + t.dy, t.box[2] + t.dx, t.box[3] + t.dy];
      const inside = g[0] >= 0 && g[1] >= 0 && g[2] <= this.width && g[3] <= this.height;
      if (inside && t.unmatched <= TRACK.maxUnmatched) fresh.push(t);
    });
    this.tracks = fresh;
    dets.forEach((d, j) => {
      if (!out[j]) out[j] = this.start(d);
    });
    return out;
  }
}
