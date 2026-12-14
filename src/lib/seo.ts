/**
 * schema.org JSON-LD pieces for the personal world's pages. They point at the Person and
 * WebSite the home page describes (StructuredData.astro), by @id.
 */
import { localeMeta, localePath, ui, type Locale } from '@/i18n/ui';
import { captionText } from '@/lib/caption-links';

export const ORIGIN = 'https://52hzfan.com';
export const personRef = { '@id': `${ORIGIN}/#person` };
export const websiteRef = { '@id': `${ORIGIN}/#website` };
export const abs = (p: string) => new URL(p, `${ORIGIN}/`).href;
export const pageUrl = (lang: Locale, path: string) => abs(localePath(lang, path));

/** Home > 52Hz Fan (personal) > ... > this page. `trail` are [name, locale-agnostic path]. */
export function breadcrumbs(lang: Locale, trail: [string, string][]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: pageUrl(lang, path) })),
  };
}

/** Breadcrumbs for a personal page: the home page, the personal world, then `rest`. */
export const personalTrail = (lang: Locale, ...rest: [string, string][]) => breadcrumbs(lang, [[ui[lang].hero.name, '/'], ['52Hz Fan', '/personal/'], ...rest]);

/** A page of the personal world: `type` is its schema.org type (CollectionPage, ImageGallery...). */
export function webPage(lang: Locale, path: string, type: string, name: string, description: string, extra: Record<string, unknown> = {}) {
  return {
    '@type': type,
    '@id': `${pageUrl(lang, path)}#page`,
    url: pageUrl(lang, path),
    name,
    description,
    inLanguage: localeMeta[lang].htmlLang,
    isPartOf: websiteRef,
    author: personRef,
    ...extra,
  };
}

/** Plain text of a caption on one line (Markdown links become their text). */
export const plain = (s: string) => captionText(s).replace(/\s+/g, ' ').trim();

export const graph = (...nodes: object[]) => JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes });
