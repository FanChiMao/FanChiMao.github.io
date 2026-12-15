/**
 * Anonymous counters for what is read and used: article views and reads to the end, AI Lab tools
 * opened and models run (POST /v1/hits on the stats Worker, workers/achievement-stats).
 *
 * - Nothing identifies the visitor: no installation secret, no cookie; the Worker only adds one to
 *   a daily counter for the target and event.
 * - Sent with navigator.sendBeacon (text/plain, no preflight, survives leaving the page); the
 *   answer is never read and a failure changes nothing on the page.
 * - Production builds only, so local development never adds to the real numbers. Off when the
 *   browser asks not to be tracked (Do Not Track or Global Privacy Control).
 * - Views, reads and opens count once per tab session per target; runs count every time.
 */
const API = (import.meta.env.PUBLIC_PASSPORT_STATS_API_URL ?? '').trim().replace(/\/+$/, '');

export type HitEvent = 'view' | 'read' | 'open' | 'run' | 'done' | 'fail';

const ONCE = new Set<HitEvent>(['view', 'read', 'open']);
const SEEN_KEY = 'hits:seen:v1';

function enabled(): boolean {
  if (!API || !import.meta.env.PROD) return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack !== '1' && nav.globalPrivacyControl !== true;
}

/** True the first time this tab session reports `key`. */
function firstTime(key: string): boolean {
  try {
    const seen = new Set<string>(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]'));
    if (seen.has(key)) return false;
    seen.add(key);
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    // No sessionStorage: count it anyway.
  }
  return true;
}

/**
 * Count one event. `target` is 'article:<slug>', 'lab:<tool>' or 'lab:<tool>/<model or step>';
 * `ms` is the run time of a 'done'.
 */
export function hit(target: string, event: HitEvent, ms?: number): void {
  if (!enabled()) return;
  if (ONCE.has(event) && !firstTime(`${target}|${event}`)) return;
  const body = JSON.stringify(ms === undefined ? { target, event } : { target, event, ms: Math.round(ms) });
  try {
    if (navigator.sendBeacon?.(`${API}/v1/hits`, body)) return;
  } catch {
    // Fall through to fetch.
  }
  fetch(`${API}/v1/hits`, { method: 'POST', body, keepalive: true, mode: 'no-cors', credentials: 'omit' }).catch(() => {});
}
