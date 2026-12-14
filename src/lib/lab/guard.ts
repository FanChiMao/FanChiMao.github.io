/**
 * When a run takes the whole tab down (iOS closes a page that uses too much memory, with no error
 * the page could catch), the next load notices and steps the AI Lab down to a lighter mode:
 *
 *   0  as usual (phones and tablets already run every model in tiles)
 *   1  tiles everywhere, and fp32 maths instead of shader-f16
 *   2  the processor (WebAssembly), still in tiles
 *
 * A level is kept per tool family ('restore', 'track', 'music') in localStorage, which lives outside the
 * page's own process and so survives the crash. `?safe=0|1|2` sets it by hand (0 resets it).
 */
export type Mode = { level: number; tile?: number; noF16: boolean; cpu: boolean };
export type Scope = 'restore' | 'track' | 'music';

const KEY = 'ailab:guard';
type State = { running: Scope | null; levels: Partial<Record<Scope, number>> };

const read = (): State => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s === 'object') return { running: s.running ?? null, levels: s.levels ?? {} };
  } catch {}
  return { running: null, levels: {} };
};
const write = (s: State) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
};

/** Phones and tablets: their browsers close a page long before a desktop would run out of memory. */
export const isMobile = () =>
  /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * Called once per page load: settles a run that never finished (the crash) and any `?safe=`
 * override. Returns the scope that crashed last time, if any.
 */
export function recover(): Scope | null {
  const s = read();
  const crashed = s.running;
  if (crashed) s.levels[crashed] = Math.min(2, (s.levels[crashed] ?? 0) + 1);
  s.running = null;
  const forced = new URLSearchParams(location.search).get('safe');
  if (forced !== null && /^[012]$/.test(forced)) s.levels = { restore: Number(forced), track: Number(forced), music: Number(forced) };
  write(s);
  // Leaving the page mid-run is not a crash: only a page that never got to say goodbye counts.
  addEventListener('pagehide', () => {
    const now = read();
    if (now.running) write({ ...now, running: null });
  });
  return crashed;
}

export function mode(scope: Scope): Mode {
  const level = read().levels[scope] ?? 0;
  return { level, tile: isMobile() || level >= 1 ? 256 : undefined, noF16: level >= 1, cpu: level >= 2 };
}

/** Around a run: mark it as started, and clear the mark once it ends either way. */
export const begin = (scope: Scope) => write({ ...read(), running: scope });
export const end = () => write({ ...read(), running: null });
