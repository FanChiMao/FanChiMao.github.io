/**
 * Technical articles, grouped by slug: src/content/articles/<slug>/<lang>.md. Every article must
 * exist in every language (the build fails otherwise), so hreflang links never point at nothing.
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import { locales, type Locale } from '@/i18n/ui';
import { starsFor } from '@/lib/github';

export type Article = CollectionEntry<'articles'>;

const split = (id: string) => {
  const [slug, lang] = id.split('/');
  return { slug, lang: lang as Locale };
};

/**
 * Published articles in one language: the paper's repo with the most GitHub stars first (counts
 * fetched once per build), then newest first. Without star counts (no repo, or the fetch failed)
 * the order is simply newest first.
 */
export async function articlesIn(lang: Locale): Promise<(Article & { slug: string })[]> {
  const all = await getCollection('articles', ({ data }) => import.meta.env.DEV || !data.draft);
  const slugs = [...new Set(all.map((a) => split(a.id).slug))];
  for (const slug of slugs) {
    const missing = locales.filter((l) => !all.some((a) => a.id === `${slug}/${l}`));
    if (missing.length) throw new Error(`Article "${slug}" is missing: ${missing.map((l) => `${slug}/${l}.md`).join(', ')}`);
  }
  const list = all.filter((a) => split(a.id).lang === lang).map((a) => ({ ...a, slug: split(a.id).slug }));
  const stars = new Map(await Promise.all(list.map(async (a) => [a.slug, (await starsFor(a.data.links.code)) ?? -1] as const)));
  return list.sort((a, b) => stars.get(b.slug)! - stars.get(a.slug)! || b.data.date.localeCompare(a.data.date));
}

/** Reading time in minutes: about 400 CJK characters or 220 words a minute, code included. */
export function minutes(body: string, lang: Locale) {
  const text = body.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  const n = lang === 'en' ? text.split(/\s+/).filter(Boolean).length / 220 : (text.match(/[぀-ヿ㐀-鿿]/g)?.length ?? 0) / 400 + (text.match(/[A-Za-z0-9_]+/g)?.length ?? 0) / 220;
  return Math.max(1, Math.round(n));
}
