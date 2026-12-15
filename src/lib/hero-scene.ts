/**
 * The professional hero's 3D scene (three.js): a two-stage vision pipeline drawn as point clouds.
 *
 *   stage 1, restoration (a U-Net): noisy input -> encoder -> bottleneck -> decoder -> denoised
 *   stage 2, a separate detector: the denoised image lifts out onto its own plane, where oriented
 *   boxes are drawn
 *
 * The output is the site's action-figure card and the input is that card with Gaussian noise; the feature maps in
 * between are edge and intensity maps of that result, tinted by depth. Particles mean something:
 * when a layer finishes, its features fly into the next one, and a skip connection fires when a
 * decoder level takes the matching encoder's detail.
 *
 * The run is measured in stops (`x`, 0..SPAN): 0 is the overview, layer i is reached at i + 1 and
 * the detector at DET_STOP. With `setFlight(true)` the camera flies from stop to stop (desktop
 * scroll); otherwise it holds the overview and the run plays in place. Every frame reports screen
 * positions of named anchors (for HTML labels) and where the run is.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  NormalBlending,
  QuadraticBezierCurve3,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from 'three';

export type Pixels = { w: number; h: number; data: Uint8ClampedArray };
/** A detection on the output, in image fractions (centre, size) and degrees clockwise. */
export type Box = { id: string; u: number; v: number; w: number; h: number; a: number; color: string };
export type Anchor = { x: number; y: number; on: boolean };

type Layer = { id: string; x: number; y: number; w: number; res: [number, number]; slices: number };

/** The U: input, two encoder stages, bottleneck, two decoder stages, output. */
const LAYERS: Layer[] = [
  { id: 'in', x: -6.2, y: 1.0, w: 3.0, res: [150, 165], slices: 1 },
  { id: 'e1', x: -3.75, y: 0.1, w: 2.1, res: [48, 53], slices: 2 },
  { id: 'e2', x: -1.8, y: -0.65, w: 1.45, res: [32, 35], slices: 3 },
  { id: 'b', x: 0, y: -1.25, w: 0.9, res: [20, 22], slices: 4 },
  { id: 'd2', x: 1.8, y: -0.65, w: 1.45, res: [32, 35], slices: 3 },
  { id: 'd1', x: 3.75, y: 0.1, w: 2.1, res: [48, 53], slices: 2 },
  { id: 'out', x: 6.2, y: 1.0, w: 3.0, res: [150, 165], slices: 1 },
]
const LAST = LAYERS.length - 1;
/** Sheet height / width: the photo pair is cropped to this (see Hero.astro). */
export const ASPECT = 1.1;
/** Sheets are turned about y, so the stack is seen at an angle. */
const TURN = -0.62;
const SLICE_GAP = 0.24;
const FOV = 34;

/** Stops: 0 overview, layer i at i + 1, the detector at DET_STOP; the run ends at SPAN. */
export const DET_STOP = LAST + 2;
export const SPAN = DET_STOP + 0.6;
/** The camera holds at a stop for the first part of each step, then glides to the next. */
const HOLD = 0.3;
/** Detection boxes come up one by one once the image has landed on the detector plane. */
const boxAt = (i: number) => DET_STOP + 0.05 + i * 0.08;

export type RunInfo = {
  x: number;
  /** -1 overview, else the stop being shown (0 input .. LAST output, LAST + 1 detector). */
  stage: number;
  found: number;
  status: 'ready' | 'restore' | 'detect' | 'done';
};

const turn = (x: number, z: number) => [x * Math.cos(TURN) + z * Math.sin(TURN), -x * Math.sin(TURN) + z * Math.cos(TURN)];
/** A point on layer `l`'s sheet: (s, t) in -0.5..0.5 across and down, `d` along its normal. */
function onSheet(l: Layer, s: number, t: number, d = 0) {
  const [x, z] = turn(s * l.w, d);
  return new Vector3(l.x + x, l.y - t * l.w * ASPECT, z);
}

const OUT = LAYERS[LAST];
const DET = { x: OUT.x - 0.6, y: OUT.y + 0.2, z: 2.6, w: 3.3 };
const onDet = (s: number, t: number, d = 0) => new Vector3(DET.x + s * DET.w, DET.y - t * DET.w * ASPECT, DET.z + d);

/** Bilinear sample of an RGBA image at (u, v) in 0..1, as 0..1 floats. */
function sample(img: Pixels, u: number, v: number): [number, number, number] {
  const x = Math.min(img.w - 1, Math.max(0, u * (img.w - 1)));
  const y = Math.min(img.h - 1, Math.max(0, v * (img.h - 1)));
  const i = (Math.round(y) * img.w + Math.round(x)) * 4;
  return [img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255];
}

/** Feature maps of the result: luminance, |dx|, |dy| and |laplacian|, at the layer's resolution. */
function features(img: Pixels, rx: number, ry: number) {
  const lum = new Float32Array(rx * ry);
  for (let j = 0; j < ry; j++)
    for (let i = 0; i < rx; i++) {
      const [r, g, b] = sample(img, i / (rx - 1), j / (ry - 1));
      lum[j * rx + i] = 0.3 * r + 0.55 * g + 0.15 * b;
    }
  const at = (i: number, j: number) => lum[Math.min(ry - 1, Math.max(0, j)) * rx + Math.min(rx - 1, Math.max(0, i))];
  const maps = [new Float32Array(rx * ry), new Float32Array(rx * ry), new Float32Array(rx * ry), new Float32Array(rx * ry)];
  for (let j = 0; j < ry; j++)
    for (let i = 0; i < rx; i++) {
      const k = j * rx + i;
      maps[0][k] = lum[k];
      maps[1][k] = Math.abs(at(i + 1, j) - at(i - 1, j));
      maps[2][k] = Math.abs(at(i, j + 1) - at(i, j - 1));
      maps[3][k] = Math.abs(4 * lum[k] - at(i + 1, j) - at(i - 1, j) - at(i, j + 1) - at(i, j - 1));
    }
  // Each map to 0..1 by its 98th percentile, so a few strong edges do not wash the rest out.
  for (const m of maps) {
    const top = [...m].sort((a, b) => a - b)[Math.floor(m.length * 0.98)] || 1;
    for (let k = 0; k < m.length; k++) m[k] = Math.min(1, m[k] / top);
  }
  return maps;
}

const SHEET_VERT = /* glsl */ `
  uniform float uTime, uX, uIntro, uScale, uLight, uFade;
  uniform vec3 uC1, uC2, uC3;
  attribute vec4 aData;   // layer, seed, u (across the sheet), point size (world units)
  attribute vec3 color;   // image colour; for feature maps: tint, value, slice share
  varying vec3 vColor;
  varying float vAlpha;
  float h(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    float L = aData.x, seed = aData.y, u = aData.z;
    vec3 p = position;
    float at = L + 0.85;
    float done = smoothstep(at - 0.3, at + 0.05, uX);
    float flash = exp(-pow((uX - at) / 0.22, 2.0));
    vec3 col;
    float own = 1.0;
    if (L < 0.5) {
      // The input: a low-light photo with sensor noise that never settles.
      float n = h(seed + floor(uTime * 14.0));
      col = color * (0.9 + 0.3 * (n - 0.5)) + vec3(h(seed * 1.7 + floor(uTime * 11.0)) - 0.5) * 0.05;
      p.z += (h(seed * 3.3 + floor(uTime * 9.0)) - 0.5) * 0.05;
      col *= 1.0 + flash * 1.4;
    } else if (L > ${(LAST - 0.5).toFixed(1)}) {
      // The output: revealed by a sweep once the run arrives.
      // The output: a faint outline until the run arrives, then revealed by a soft sweep.
      float front = clamp((uX - at + 0.6) / 0.6, 0.0, 1.0) * 1.3;
      float shown = smoothstep(u, u + 0.3, front);
      col = mix(uC1 * 0.5, color, shown);
      own = mix(0.06, 1.0, shown);
    } else {
      // Feature maps: dim until computed, a flash as the run passes, a slow shimmer after.
      float tint = color.r, f = color.g;
      vec3 base = tint < 0.5 ? mix(uC1, uC2, tint * 2.0) : mix(uC2, uC3, (tint - 0.5) * 2.0);
      float shimmer = 0.82 + 0.18 * sin(uTime * 1.7 + seed * 6.283 + u * 4.0);
      float lit = (0.1 + f * 0.95) * (0.16 + 0.84 * done) * shimmer + flash * 0.8;
      col = base * lit;
      // On a light page, brightness becomes opacity: weak features fade out instead of going dark.
      if (uLight > 0.5) col = base * 0.9;
      vAlpha = uLight > 0.5 ? clamp(lit, 0.04, 1.0) : 1.0;
    }
    // The intro: every point flies in from a scattered cloud.
    vec3 scatter = (vec3(h(seed * 1.3), h(seed * 2.7), h(seed * 5.1)) - 0.5) * vec3(30.0, 16.0, 20.0);
    float k = clamp((uIntro - h(seed * 9.7) * 0.4 - L * 0.03) / 0.42, 0.0, 1.0);
    k = 1.0 - pow(1.0 - k, 3.0);
    p = mix(p + scatter, p, k);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = max(1.0, aData.w * uScale / -mv.z);
    vColor = col;
    bool feature = L > 0.5 && L < ${(LAST - 0.5).toFixed(1)};
    vAlpha = own * (1.0 - uFade) * mix(0.25, 1.0, k) * (feature && uLight > 0.5 ? clamp((0.1 + color.g * 0.95) * (0.16 + 0.84 * done) + flash * 0.8, 0.04, 1.0) : 1.0);
  }
`;

const DOT_FRAG = /* glsl */ `
  uniform float uLight;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.18, d) * vAlpha;
    if (a < 0.01) discard;
    // Dark: light adds up (glow). Light: plain alpha over the page.
    #ifdef PHOTO
      gl_FragColor = vec4(vColor, a);
    #else
      gl_FragColor = uLight > 0.5 ? vec4(vColor, a) : vec4(vColor * a, a);
    #endif
  }
`;

const TINT = /* glsl */ `
  vec3 tint(float t) { return t < 0.5 ? mix(uC1, uC2, t * 2.0) : mix(uC2, uC3, (t - 0.5) * 2.0); }
`;

/**
 * Features in flight from one layer to the next (or across a skip connection): each particle
 * leaves a point of the source sheet and lands on a point of the destination along a curve, during
 * its window of the run. Three copies per particle, a little behind each other, make a short trail.
 */
const TRANSFER_VERT = /* glsl */ `
  uniform float uX, uScale, uLight, uFade;
  uniform vec3 uC1, uC2, uC3;
  attribute vec3 aCtl, aDst;
  attribute vec4 aInfo;   // window start, window end (stops), tint at source, tint at destination
  attribute vec2 aSeed;   // stagger 0..1, trail step 0..2
  varying vec3 vColor;
  varying float vAlpha;
  ${TINT}
  void main() {
    float dur = aInfo.y - aInfo.x;
    float s = (uX - aInfo.x - aSeed.x * 0.45 * dur) / (dur * 0.55) - aSeed.y * 0.035;
    if (s <= 0.0 || s >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }
    float e = s * s * (3.0 - 2.0 * s);
    vec3 p = mix(mix(position, aCtl, e), mix(aCtl, aDst, e), e);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float a = sin(3.14159 * s) * (1.0 - aSeed.y * 0.3);
    gl_PointSize = max(1.0, 0.075 * uScale / -mv.z * (0.5 + 0.7 * a) * (1.0 - aSeed.y * 0.25) * (uLight > 0.5 ? 0.75 : 1.0));
    vec3 c = tint(mix(aInfo.z, aInfo.w, e));
    vColor = uLight > 0.5 ? c : c * (0.35 + 1.1 * a);
    vAlpha = (uLight > 0.5 ? a * 0.85 : 1.0) * (1.0 - uFade);
  }
`;

/** The denoised image lifting out of the network onto the detector's plane. */
const LIFT_VERT = /* glsl */ `
  uniform float uX, uScale;
  attribute vec3 color, aDst;
  attribute vec2 aSeed;   // stagger 0..1, point size
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float s = clamp((uX - ${(DET_STOP - 1 + HOLD).toFixed(2)} - aSeed.x * 0.28) / 0.42, 0.0, 1.0);
    if (s <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }
    float e = 1.0 - pow(1.0 - s, 3.0);
    vec3 p = mix(position, aDst, e) + vec3(0.0, 0.0, sin(3.14159 * e) * 0.7);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = max(1.0, aSeed.y * uScale / -mv.z);
    vColor = color * (1.0 + sin(3.14159 * e) * 0.5);
    vAlpha = 1.0;
  }
`;

const DUST_VERT = /* glsl */ `
  uniform float uTime, uScale, uLight;
  uniform vec3 uC1;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.12 + aSeed * 6.283) * 0.4;
    p.x += cos(uTime * 0.09 + aSeed * 12.0) * 0.3;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = max(1.0, 0.05 * uScale / -mv.z * (uLight > 0.5 ? 0.6 : 1.0));
    vColor = uLight > 0.5 ? uC1 : uC1 * (0.25 + 0.35 * fract(aSeed * 7.0));
    vAlpha = uLight > 0.5 ? 0.12 + 0.12 * fract(aSeed * 7.0) : 0.8;
  }
`;

export type SceneOptions = {
  input: Pixels;
  output: Pixels;
  boxes: Box[];
  /** Called after every frame with screen positions (CSS px) of the anchors, and the run. */
  onFrame?: (anchors: Record<string, Anchor>, run: RunInfo) => void;
};

export function createHeroScene(canvas: HTMLCanvasElement, opts: SceneOptions) {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  const world = new Group();
  scene.add(world);

  const uniforms = {
    uTime: { value: 0 },
    uX: { value: 0 },
    uIntro: { value: 0 },
    uScale: { value: 600 },
    uLight: { value: 0 },
    uFade: { value: 0 },
    uC1: { value: new Color('#5cc6ff') },
    uC2: { value: new Color('#a68bff') },
    uC3: { value: new Color('#f4c55a') },
  };

  // ---- The sheets: input, feature maps, output, as one point cloud.
  const feats = new Map<string, Float32Array[]>();
  let count = 0;
  for (const l of LAYERS) count += l.res[0] * l.res[1] * l.slices;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const data = new Float32Array(count * 4);
  let n = 0;
  LAYERS.forEach((l, li) => {
    const [rx, ry] = l.res;
    const kind = li === 0 ? 'in' : li === LAST ? 'out' : 'feat';
    let maps: Float32Array[] | undefined;
    if (kind === 'feat') {
      const key = `${rx}x${ry}`;
      if (!feats.has(key)) feats.set(key, features(opts.output, rx, ry));
      maps = feats.get(key);
    }
    const size = (l.w / rx) * (kind === 'feat' ? 0.78 : 1.05);
    for (let s = 0; s < l.slices; s++) {
      const depth = (s - (l.slices - 1) / 2) * SLICE_GAP;
      for (let j = 0; j < ry; j++)
        for (let i = 0; i < rx; i++) {
          const u = i / (rx - 1);
          const v = j / (ry - 1);
          const p = onSheet(l, u - 0.5, v - 0.5, depth);
          pos.set([p.x, p.y, p.z], n * 3);
          if (kind === 'in') {
            const [r, g, b] = sample(opts.input, u, v);
            col.set([r, g, b], n * 3);
          } else if (kind === 'out') {
            // The result is muted: a little more saturation and contrast so it reads as the payoff.
            const [r, g, b] = sample(opts.output, u, v);
            const y = 0.3 * r + 0.55 * g + 0.15 * b;
            const pop = (c: number) => Math.min(1, Math.pow(Math.max(0, y + (c - y) * 1.3), 1.08) * 1.1);
            col.set([pop(r), pop(g), pop(b)], n * 3);
          } else {
            // Tint runs cyan (shallow encoder) -> violet (bottleneck) -> gold (decoder, near the output).
            const tint = (li - 1) / (LAST - 2);
            col.set([tint, maps![(s + li) % 4][j * rx + i], s / Math.max(1, l.slices - 1)], n * 3);
          }
          data.set([li, Math.random() * 100, u, size], n * 4);
          n++;
        }
    }
  });
  // Three clouds over the same arrays: the photos keep their colours (plain alpha), the feature
  // maps glow (additive on dark).
  const ranges: [number, number][] = [];
  {
    let start = 0;
    LAYERS.forEach((l, li) => {
      const len = l.res[0] * l.res[1] * l.slices;
      if (li === 0 || li === LAST) ranges.push([start, len]);
      else if (li === 1) ranges.push([start, 0]);
      if (li > 0 && li < LAST) ranges[1][1] += len;
      start += len;
    });
  }
  const cloud = ([start, len]: [number, number]) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos.subarray(start * 3, (start + len) * 3), 3));
    g.setAttribute('color', new BufferAttribute(col.subarray(start * 3, (start + len) * 3), 3));
    g.setAttribute('aData', new BufferAttribute(data.subarray(start * 4, (start + len) * 4), 4));
    return g;
  };
  const photoMat = new ShaderMaterial({ uniforms, vertexShader: SHEET_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: NormalBlending, defines: { PHOTO: 1 } });
  const sheetMat = new ShaderMaterial({ uniforms, vertexShader: SHEET_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending });
  for (const [i, r] of ranges.entries()) {
    const pts = new Points(cloud(r), i === 1 ? sheetMat : photoMat);
    pts.frustumCulled = false;
    world.add(pts);
  }

  // ---- Feature transfers: layer i -> i + 1 while the camera glides between them, and the two skip
  // connections (encoder level -> mirrored decoder level) while that decoder level is computed.
  const rand = (l: Layer) => onSheet(l, Math.random() - 0.5, Math.random() - 0.5, (Math.floor(Math.random() * l.slices) - (l.slices - 1) / 2) * SLICE_GAP);
  const tintOf = (i: number) => Math.min(1, Math.max(0, (i - 1) / (LAST - 2)));
  const top = (l: Layer, lift: number) => new Vector3(l.x, l.y + (l.w * ASPECT) / 2 + lift, 0);
  type Transfer = { from: number; to: number; start: number; end: number; n: number; ctl: (a: Vector3, b: Vector3) => Vector3 };
  const transfers: Transfer[] = [];
  for (let i = 0; i < LAST - 1; i++)
    transfers.push({ from: i, to: i + 1, start: i + 1 + HOLD, end: i + 2, n: 200, ctl: (a, b) => a.clone().lerp(b, 0.5).add(new Vector3(0, 0.45, 0.6)) });
  const skipCtl = (a: Layer, b: Layer, h: number) => () => new Vector3((a.x + b.x) / 2, Math.max(a.y, b.y) + (a.w * ASPECT) / 2 + h, -0.3);
  const SKIPS = [
    { from: 2, to: 4, h: 2.2 },
    { from: 1, to: 5, h: 3.2 },
  ];
  for (const k of SKIPS) transfers.push({ from: k.from, to: k.to, start: k.to + HOLD, end: k.to + 1, n: 150, ctl: skipCtl(LAYERS[k.from], LAYERS[k.to], k.h) });

  const TRAIL = 3;
  const tN = transfers.reduce((a, t) => a + t.n, 0) * TRAIL;
  const tPos = new Float32Array(tN * 3);
  const tCtl = new Float32Array(tN * 3);
  const tDst = new Float32Array(tN * 3);
  const tInfo = new Float32Array(tN * 4);
  const tSeed = new Float32Array(tN * 2);
  let m = 0;
  for (const t of transfers) {
    const [A, B] = [LAYERS[t.from], LAYERS[t.to]];
    const skip = t.to - t.from > 1;
    for (let i = 0; i < t.n; i++) {
      const a = rand(A);
      const b = rand(B);
      // Skips leave from the top of the encoder sheet and arc over; the rest jump across.
      const c = skip ? t.ctl(a, b).add(new Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.8)) : t.ctl(a, b);
      const stagger = Math.random();
      for (let k = 0; k < TRAIL; k++) {
        tPos.set([a.x, a.y, a.z], m * 3);
        tCtl.set([c.x, c.y, c.z], m * 3);
        tDst.set([b.x, b.y, b.z], m * 3);
        tInfo.set([t.start, t.end, tintOf(t.from), tintOf(t.to)], m * 4);
        tSeed.set([stagger, k], m * 2);
        m++;
      }
    }
  }
  const tGeo = new BufferGeometry();
  tGeo.setAttribute('position', new BufferAttribute(tPos, 3));
  tGeo.setAttribute('aCtl', new BufferAttribute(tCtl, 3));
  tGeo.setAttribute('aDst', new BufferAttribute(tDst, 3));
  tGeo.setAttribute('aInfo', new BufferAttribute(tInfo, 4));
  tGeo.setAttribute('aSeed', new BufferAttribute(tSeed, 2));
  const dynMat = new ShaderMaterial({ uniforms, vertexShader: TRANSFER_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const tPts = new Points(tGeo, dynMat);
  tPts.frustumCulled = false;
  world.add(tPts);

  // Skip connections stay drawn as faint arcs, and light up while they carry features.
  const skipLines = SKIPS.map((k) => {
    const [A, B] = [LAYERS[k.from], LAYERS[k.to]];
    const curve = new QuadraticBezierCurve3(top(A, 0.05), skipCtl(A, B, k.h)(), top(B, 0.05));
    const mat = new LineBasicMaterial({ color: 0xa68bff, transparent: true, opacity: 0.16, depthWrite: false });
    const line = new Line(new BufferGeometry().setFromPoints(curve.getPoints(80)), mat);
    line.frustumCulled = false;
    world.add(line);
    return { k, mat };
  });

  // ---- Stage 2: the denoised image lifts out onto the detector's plane.
  const [orx, ory] = OUT.res;
  const lN = orx * ory;
  const lPos = new Float32Array(lN * 3);
  const lDst = new Float32Array(lN * 3);
  const lSeed = new Float32Array(lN * 2);
  const outStart = LAYERS.slice(0, LAST).reduce((a, l) => a + l.res[0] * l.res[1] * l.slices, 0);
  for (let j = 0; j < ory; j++)
    for (let i = 0; i < orx; i++) {
      const k = j * orx + i;
      const u = i / (orx - 1);
      const v = j / (ory - 1);
      const a = onSheet(OUT, u - 0.5, v - 0.5);
      const b = onDet(u - 0.5, v - 0.5);
      lPos.set([a.x, a.y, a.z], k * 3);
      lDst.set([b.x, b.y, b.z], k * 3);
      // Left to right, like the reveal, with some scatter.
      lSeed.set([u * 0.75 + Math.random() * 0.25, (DET.w / orx) * 1.05], k * 2);
    }
  const lGeo = new BufferGeometry();
  lGeo.setAttribute('position', new BufferAttribute(lPos, 3));
  lGeo.setAttribute('color', new BufferAttribute(col.subarray(outStart * 3, (outStart + lN) * 3), 3));
  lGeo.setAttribute('aDst', new BufferAttribute(lDst, 3));
  lGeo.setAttribute('aSeed', new BufferAttribute(lSeed, 2));
  const liftMat = new ShaderMaterial({ uniforms, vertexShader: LIFT_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: NormalBlending, defines: { PHOTO: 1 } });
  const lift = new Points(lGeo, liftMat);
  lift.frustumCulled = false;
  world.add(lift);

  // ---- Dust far behind, for depth.
  const DUST = 600;
  const dustPos = new Float32Array(DUST * 3);
  const dustSeed = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    dustPos.set([(Math.random() - 0.5) * 34, (Math.random() - 0.5) * 18, -4 - Math.random() * 12], i * 3);
    dustSeed[i] = Math.random();
  }
  const dustGeo = new BufferGeometry();
  dustGeo.setAttribute('position', new BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aSeed', new BufferAttribute(dustSeed, 1));
  const dustMat = new ShaderMaterial({ uniforms, vertexShader: DUST_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const dust = new Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  // ---- Oriented detection boxes on the detector's plane, with a heading tick.
  const boxes = opts.boxes.map((b) => {
    const r = (b.a * Math.PI) / 180;
    const corner = (dx: number, dy: number) => {
      // In image pixels-ish units (fractions scaled by the sheet aspect), turned clockwise by a.
      const x = dx * Math.cos(r) - dy * ASPECT * Math.sin(r);
      const y = (dx * Math.sin(r) + dy * ASPECT * Math.cos(r)) / ASPECT;
      return onDet(b.u + x - 0.5, b.v + y - 0.5, 0.03);
    };
    const hw = b.w / 2;
    const hh = b.h / 2;
    const pts = [corner(-hw, -hh), corner(hw, -hh), corner(hw, hh), corner(-hw, hh)];
    const mat = new LineBasicMaterial({ color: new Color(b.color), transparent: true, opacity: 0, depthWrite: false });
    const loop = new LineLoop(new BufferGeometry().setFromPoints(pts), mat);
    const tick = new Line(new BufferGeometry().setFromPoints([corner(0, -hh), corner(0, -hh - 0.05)]), mat);
    loop.frustumCulled = tick.frustumCulled = false;
    world.add(loop, tick);
    // Label anchor: the box's top-left corner as drawn.
    return { b, mat, anchor: pts[0] };
  });

  // ---- Camera, layout and input.
  let width = 1;
  let height = 1;
  let mobile = false;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let target = 0;
  let shown = 0;
  /** 0..1: how far the scroll has taken over the frame (text gone, scene centred). */
  let focus = 0;
  let flight = false;
  let fly = 0;
  const tanH = Math.tan(((FOV / 2) * Math.PI) / 180);

  function resize() {
    const r = canvas.getBoundingClientRect();
    width = Math.max(1, r.width);
    height = Math.max(1, r.height);
    const dpr = Math.min(devicePixelRatio || 1, width < 700 ? 2 : 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    mobile = width < 900;
    // Point sizes are given in world units: pixels = size * scale / depth.
    uniforms.uScale.value = (height * dpr) / (2 * tanH);
  }

  /** The overview: where the camera sits when it is not flying (world space). */
  const overview = { pos: new Vector3(), look: new Vector3() };
  function layout(time: number) {
    // Desktop: the network sits right of the text, and moves to the middle as the scroll takes over.
    // Phones: the whole U across the top, above the text.
    const f = focus;
    if (mobile) {
      const fit = Math.min(0.62, (tanH * 19 * camera.aspect) / 8.4);
      world.scale.setScalar(fit);
      world.position.set(0, 2.9, 0);
    } else {
      world.scale.setScalar(0.64 + 0.26 * f);
      world.position.set(2.2 * (1 - f), 0.35 - 0.75 * f, 0);
    }
    // A slow sway, so the stack never sits still; none while flying through it.
    world.rotation.y = (Math.sin(time * 0.17) * 0.07 + pointer.x * 0.06) * (1 - fly);
    world.updateMatrixWorld();
    overview.pos.set(pointer.x * 1.2, 2.4 + pointer.y * 0.7, mobile ? 19 : 17 - 0.8 * f);
    overview.look.set(0, mobile ? 0.4 : -0.2, 0);
  }

  // Flight stops: in front of each sheet (a little from the left and above), then the detector.
  const UP = new Vector3(0, 1, 0);
  const normal = new Vector3(Math.sin(TURN), 0, Math.cos(TURN));
  const sheetDir = normal.clone().add(new Vector3(0.25, 0.3, 0.5)).normalize();
  const detDir = new Vector3(0.06, 0.1, 1).normalize();
  type Shot = { pos: Vector3; look: Vector3 };
  function shot(c: Vector3, dir: Vector3, w: number, h: number, fill: number, nudge: number): Shot {
    const d = Math.max(w / 2 / (fill * tanH * camera.aspect), h / 2 / (fill * tanH));
    // Nudge the subject right of centre, leaving room for the caption at the bottom left.
    const right = dir.clone().negate().cross(UP).normalize().multiplyScalar(-nudge * w);
    const look = c.clone().add(right);
    return { pos: look.clone().addScaledVector(dir, d), look };
  }
  function stops(): Shot[] {
    const m4 = world.matrixWorld;
    const list = LAYERS.map((l) => shot(onSheet(l, 0, 0), sheetDir, l.w, l.w * ASPECT, l.id === 'b' ? 0.34 : 0.5, 0.16));
    list.push(shot(new Vector3(DET.x, DET.y, DET.z), detDir, DET.w, DET.w * ASPECT, 0.6, 0.17));
    for (const s of list) {
      s.pos.applyMatrix4(m4);
      s.look.applyMatrix4(m4);
    }
    return [{ pos: overview.pos.clone(), look: overview.look.clone() }, ...list];
  }
  const goal = { pos: new Vector3(), look: new Vector3() };
  function path(x: number) {
    const list = stops();
    const k = Math.min(list.length - 1, Math.floor(x));
    const n = Math.min(list.length - 1, k + 1);
    const f = Math.min(1, Math.max(0, (x - k - HOLD) / (1 - HOLD)));
    const e = f * f * f * (f * (f * 6 - 15) + 10);
    goal.pos.lerpVectors(list[k].pos, list[n].pos, e);
    goal.look.lerpVectors(list[k].look, list[n].look, e);
    // Rise a little between stops, so each glide reads as a move over the network.
    goal.pos.y += Math.sin(Math.PI * e) * 0.6 * world.scale.x;
  }
  const cam = { pos: new Vector3(), look: new Vector3(), set: false };

  const anchors: Record<string, Anchor> = {};
  const v = new Vector3();
  function project(id: string, p: Vector3, on: boolean) {
    v.copy(p).applyMatrix4(world.matrixWorld).project(camera);
    anchors[id] = { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, on: on && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 };
  }

  function info(x: number): RunInfo {
    const found = boxes.filter((_, i) => x >= boxAt(i) + 0.05).length;
    const stage = x < 0.55 ? -1 : Math.min(DET_STOP, Math.floor(x + 0.35)) - 1;
    const status = x < 0.6 ? 'ready' : x < DET_STOP - 1 + HOLD ? 'restore' : found < boxes.length ? 'detect' : 'done';
    return { x, stage, found, status };
  }

  function frame(time: number) {
    uniforms.uTime.value = time;
    // Ease toward the target, but jump back at once (a new run starts from the input).
    shown = target < shown - 1 ? target : shown + (target - shown) * 0.12;
    uniforms.uX.value = shown;
    pointer.x += (pointer.tx - pointer.x) * 0.04;
    pointer.y += (pointer.ty - pointer.y) * 0.04;
    fly += ((flight && !mobile ? 1 : 0) - fly) * 0.08;
    layout(time);

    if (flight && !mobile) path(shown);
    else {
      goal.pos.copy(overview.pos);
      goal.look.copy(overview.look);
    }
    if (!cam.set) {
      cam.pos.copy(goal.pos);
      cam.look.copy(goal.look);
      cam.set = true;
    }
    cam.pos.lerp(goal.pos, 0.1);
    cam.look.lerp(goal.look, 0.1);
    camera.position.copy(cam.pos);
    camera.position.x += pointer.x * 0.3 * fly;
    camera.position.y += pointer.y * 0.2 * fly;
    camera.lookAt(cam.look);

    // Once the detector has the image, the network steps back (all the way, when flying to it).
    const fade = Math.min(1, Math.max(0, (shown - (DET_STOP - 0.6)) / 0.5)) * (0.55 + 0.4 * fly);
    uniforms.uFade.value = fade;
    for (const s of skipLines) {
      const active = shown > s.k.to + HOLD - 0.1 && shown < s.k.to + 1.1 ? 1 : 0;
      s.mat.opacity += (((uniforms.uLight.value ? 0.22 : 0.16) + active * 0.45) * (1 - fade) - s.mat.opacity) * 0.1;
    }
    boxes.forEach((b, i) => (b.mat.opacity = Math.min(1, Math.max(0, (shown - boxAt(i)) / 0.1)) * 0.95));

    renderer.render(scene, camera);

    LAYERS.forEach((l, i) => project(`layer:${l.id}`, top(l, i === 0 || i === LAST ? 0.42 : 0.18), (i === 0 || i === LAST || !mobile) && fade < 0.4));
    project('layer:det', onDet(0, -0.5, 0).add(new Vector3(0, 0.38, 0)), shown > DET_STOP - 0.4);
    boxes.forEach((x, i) => project(`box:${x.b.id}`, x.anchor, shown >= boxAt(i) + 0.05));
    opts.onFrame?.(anchors, info(shown));
  }

  // ---- Loop: runs only while visible.
  let raf = 0;
  let running = false;
  let t0 = performance.now();
  let introStart = -1;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const time = (now - t0) / 1000;
    if (introStart < 0) introStart = time;
    uniforms.uIntro.value = Math.min(1, (time - introStart) / 2.6);
    frame(time);
  };

  return {
    resize,
    /** Where the run is, in stops (0..SPAN). */
    setRun(x: number) {
      target = Math.min(SPAN, Math.max(0, x));
    },
    /** Fly the camera from stop to stop (true), or hold the overview. */
    setFlight(on: boolean) {
      flight = on;
    },
    setFocus(f: number) {
      focus = Math.min(1, Math.max(0, f));
    },
    setPointer(x: number, y: number) {
      pointer.tx = x;
      pointer.ty = y;
    },
    setTheme(light: boolean) {
      uniforms.uLight.value = light ? 1 : 0;
      const blend = light ? NormalBlending : AdditiveBlending;
      for (const m of [sheetMat, dynMat, dustMat]) {
        // (photoMat always blends plainly)
        m.blending = blend;
        m.needsUpdate = true;
      }
      uniforms.uC1.value.set(light ? '#0a74c2' : '#5cc6ff');
      uniforms.uC2.value.set(light ? '#6d4dff' : '#a68bff');
      uniforms.uC3.value.set(light ? '#b4790f' : '#f4c55a');
      for (const s of skipLines) s.mat.color.set(light ? '#6d4dff' : '#a68bff');
    },
    play() {
      if (running) return;
      running = true;
      t0 = performance.now() - uniforms.uTime.value * 1000;
      raf = requestAnimationFrame(tick);
    },
    pause() {
      running = false;
      cancelAnimationFrame(raf);
    },
    /** One still frame of the finished run (reduced motion). */
    still() {
      uniforms.uIntro.value = 1;
      target = shown = SPAN;
      cam.set = false;
      frame(0);
    },
    dispose() {
      cancelAnimationFrame(raf);
      scene.traverse((o) => {
        const m = o as Points;
        m.geometry?.dispose();
      });
      for (const m of [photoMat, sheetMat, dynMat, dustMat, liftMat, ...skipLines.map((s) => s.mat), ...boxes.map((b) => b.mat)]) m.dispose();
      renderer.dispose();
    },
  };
}

export type HeroScene = ReturnType<typeof createHeroScene>;
