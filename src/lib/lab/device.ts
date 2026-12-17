/**
 * What the AI Lab can learn about the reader's device, once per page load:
 *
 *  - the GPU WebGPU would use (name, discrete or integrated, shader-f16, its largest buffer);
 *  - the memory the browser reports (navigator.deviceMemory: Chromium only, rounded to a power
 *    of two, and capped at 8 in some builds, so 8 can mean "8 GB or more");
 *  - phone or computer.
 *
 * Browsers do not say how much graphics memory a GPU has, nor (outside Chromium) how much RAM
 * the device has: those stay unknown rather than guessed, and nothing is blocked on an unknown.
 */
import { isMobile } from './guard';
import { GPU_PREFERENCE } from './runtime';

export type GpuKind = 'discrete' | 'integrated' | 'software' | 'unknown';

export type Device = {
  mobile: boolean;
  /** WebGPU gave an adapter that is not a software fallback. */
  webgpu: boolean;
  f16: boolean;
  gpuName: string;
  gpuKind: GpuKind;
  /** adapter.limits.maxBufferSize in MB: one tensor larger than this cannot exist on the GPU. */
  maxBufferMB: number | null;
  /** navigator.deviceMemory in GB (rounded to a power of two), or null when the browser does not tell. */
  ramGB: number | null;
  /** Some Chromium builds cap deviceMemory at 8: from 8 up the real amount may be larger, so it is only a floor. */
  ramCapped: boolean;
  cores: number | null;
};

const DISCRETE = [
  /geforce|rtx\s*\d|gtx\s*\d|quadro|tesla|titan|nvidia\s+a\d{2,4}\b/,
  /radeon\s*(\(tm\)\s*)?(rx|pro|r9|r7|hd\s*\d)/,
  /firepro|instinct/,
  /\barc\s*(\(tm\)\s*)?[ab]\d{3}/, // Intel Arc A770, B580 (the iGPU is just "Arc Graphics")
];
const INTEGRATED = [
  /intel.*(uhd|hd graphics|iris|xe graphics|\(r\) graphics|arc\s*(\(tm\)\s*)?graphics)/,
  /radeon\s*(\(tm\)\s*)?graphics|radeon\s*\d{3,4}m\b|vega\s*\d+\s*graphics|radeon\s*vega/,
  /apple|mali|adreno|powervr|immortalis|qualcomm|snapdragon|videocore|tegra/,
];
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|microsoft basic|software/;

/** Discrete or integrated from what the GPU calls itself. */
export function classify(name: string, vendor = ''): GpuKind {
  const s = `${vendor} ${name}`.toLowerCase();
  if (SOFTWARE.test(s)) return 'software';
  if (DISCRETE.some((r) => r.test(s))) return 'discrete';
  if (INTEGRATED.some((r) => r.test(s))) return 'integrated';
  // Only the vendor is known: NVIDIA ships discrete GPUs on PCs; Apple, Qualcomm and Arm only integrated ones.
  if (/nvidia/.test(s)) return 'discrete';
  if (/apple|qualcomm|arm|imagination|samsung/.test(s)) return 'integrated';
  return 'unknown';
}

/** The renderer string WebGL gives (Chromium: "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 …, D3D11)"). */
function webglRenderer(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 4070". */
export function tidyName(raw: string): string {
  let s = raw.trim();
  const angle = /^ANGLE \((.*)\)$/.exec(s);
  if (angle) s = angle[1].split(',')[1]?.trim() ?? angle[1];
  // macOS: "ANGLE Metal Renderer: Apple M3 Pro".
  s = s.replace(/^.*Renderer:\s*/i, '');
  return s
    .replace(/\s*\(0x[0-9a-f]+\)/gi, '')
    .replace(/\s+(Direct3D|D3D|OpenGL|Vulkan|Metal).*$/i, '')
    .replace(/\((TM|R)\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

let found: Promise<Device> | null = null;

export function detect(): Promise<Device> {
  return (found ??= (async () => {
    const nav = navigator as Navigator & { deviceMemory?: number; gpu?: any };
    const ramGB = typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : null;
    const device: Device = {
      mobile: isMobile(),
      webgpu: false,
      f16: false,
      gpuName: '',
      gpuKind: 'unknown',
      maxBufferMB: null,
      ramGB,
      ramCapped: ramGB !== null && ramGB >= 8,
      cores: nav.hardwareConcurrency || null,
    };
    let vendor = '';
    let architecture = '';
    try {
      // The same adapter the models get (runtime.ts).
      const adapter = await nav.gpu?.requestAdapter(GPU_PREFERENCE);
      if (adapter) {
        const info = adapter.info ?? (await adapter.requestAdapterInfo?.()) ?? {};
        const fallback = Boolean(info.isFallbackAdapter ?? adapter.isFallbackAdapter);
        vendor = String(info.vendor ?? '');
        architecture = String(info.architecture ?? '');
        device.gpuName = String(info.description ?? '');
        device.webgpu = !fallback;
        device.f16 = adapter.features.has('shader-f16');
        device.maxBufferMB = Math.floor(Number(adapter.limits.maxBufferSize) / 2 ** 20) || null;
        if (fallback) device.gpuKind = 'software';
      }
    } catch {
      // No WebGPU: the models run on the processor.
    }
    // WebGPU rarely gives the full name (description is usually empty): WebGL does.
    const renderer = tidyName(webglRenderer());
    if (!device.gpuName) device.gpuName = renderer;
    if (device.gpuKind === 'unknown') {
      device.gpuKind = classify(`${device.gpuName} ${renderer}`, vendor);
      // A phone's GPU is always part of its chip.
      if (device.gpuKind === 'unknown' && device.mobile) device.gpuKind = 'integrated';
    }
    if (!device.gpuName) device.gpuName = [vendor, architecture].filter(Boolean).join(' ');
    return device;
  })());
}
