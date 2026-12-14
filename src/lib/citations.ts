/**
 * Citation counts for the publications, fetched once per build from OpenAlex.
 *
 * Each publication lists its DOIs (`dois` in its JSON). A paper can have more than one
 * OpenAlex record, e.g. an arXiv preprint and the IEEE version under a different title,
 * so its count is the sum over the distinct records its DOIs resolve to.
 *
 * Failure (offline, rate limit, API change) resolves to an empty map so pages simply
 * render without numbers instead of showing stale or made-up ones.
 */
import { getCollection } from 'astro:content';

type Work = { id: string; doi: string | null; cited_by_count: number };

const norm = (doi: string) => doi.toLowerCase().replace(/^https?:\/\/doi\.org\//, '');

let cache: Promise<Map<string, number>> | undefined;

/** Publication id -> citation count. Empty when the fetch failed. */
async function load(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const pubs = await getCollection('publications');
  const all = [...new Set(pubs.flatMap((p) => (p.data.dois ?? []).map(norm)))];
  if (all.length === 0) return out;
  try {
    const url = `https://api.openalex.org/works?filter=doi:${all.join('|')}&per_page=100&select=id,doi,cited_by_count`;
    const res = await fetch(url, { headers: { 'User-Agent': '52hzfan.com-build' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`OpenAlex ${res.status} ${res.statusText}`);
    const works = ((await res.json()) as { results: Work[] }).results;
    const byDoi = new Map(works.filter((w) => w.doi).map((w) => [norm(w.doi!), w]));
    for (const p of pubs) {
      const seen = new Map<string, number>();
      for (const d of p.data.dois ?? []) {
        const w = byDoi.get(norm(d));
        if (w) seen.set(w.id, w.cited_by_count);
      }
      if (seen.size) out.set(p.id, [...seen.values()].reduce((a, b) => a + b, 0));
    }
  } catch (err) {
    console.warn(`[citations] counts unavailable, rendering without them: ${(err as Error).message}`);
    out.clear();
  }
  return out;
}

export const citations = () => (cache ??= load());

/** Citations for a publication id, or undefined if unknown. */
export async function citationsFor(id: string): Promise<number | undefined> {
  return (await citations()).get(id);
}

/** Total citations across all publications, or undefined if the fetch failed. */
export async function totalCitations(): Promise<number | undefined> {
  const c = await citations();
  if (c.size === 0) return undefined;
  let total = 0;
  for (const n of c.values()) total += n;
  return total;
}
