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

// ---------------------------------------------------------------- showing the counts

const COUNTS_KEY = 'hits:counts:v1';
const COUNTS_TTL = 5 * 60_000;
let countsPromise: Promise<Record<string, number> | null> | null = null;

/** All-time article views and AI Lab runs by target (GET /v1/hits/counts), kept 5 minutes per tab. */
function counts(): Promise<Record<string, number> | null> {
  if (!API) return Promise.resolve(null);
  countsPromise ??= (async () => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(COUNTS_KEY) ?? 'null') as { t: number; counts: Record<string, number> } | null;
      if (kept && Date.now() - kept.t < COUNTS_TTL) return kept.counts;
    } catch {}
    try {
      const r = await fetch(`${API}/v1/hits/counts`, { credentials: 'omit' });
      if (!r.ok) return null;
      const { counts } = (await r.json()) as { counts: Record<string, number> };
      try {
        sessionStorage.setItem(COUNTS_KEY, JSON.stringify({ t: Date.now(), counts }));
      } catch {}
      return counts;
    } catch {
      return null;
    }
  })();
  return countsPromise;
}

/**
 * Fill every [data-hits] on the page: its value lists targets to add up ('lab:denoise/*' takes
 * every target under that prefix), data-hits-label is the text with {n}, written into its
 * [data-hits-n] child (or itself), and data-hits-title an optional tooltip. Shown from one up;
 * hidden while the count is zero or unknown. Run again after a language switch (it rewrites the text).
 */
export async function showCounts(): Promise<void> {
  const c = await counts();
  if (!c) return;
  const fmt = new Intl.NumberFormat(document.documentElement.lang || undefined);
  const sum = (key: string) =>
    key.endsWith('*') ? Object.entries(c).reduce((a, [t, n]) => a + (t.startsWith(key.slice(0, -1)) ? n : 0), 0) : (c[key] ?? 0);
  for (const el of document.querySelectorAll<HTMLElement>('[data-hits]')) {
    const n = el.dataset.hits!.split(/\s+/).filter(Boolean).reduce((a, k) => a + sum(k), 0);
    el.hidden = n < 1;
    if (n < 1) continue;
    const text = (tpl: string | undefined) => (tpl ?? '{n}').replace('{n}', fmt.format(n));
    (el.querySelector('[data-hits-n]') ?? el).textContent = text(el.dataset.hitsLabel);
    if (el.dataset.hitsTitle) el.title = text(el.dataset.hitsTitle);
  }
}
