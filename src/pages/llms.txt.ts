/**
 * /llms.txt (https://llmstxt.org): a plain-text summary of the site for AI assistants and AI
 * search, built from the same content as the pages so it never drifts from them.
 */
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { labUi, type ToolKey } from '@/i18n/lab';
import { ui } from '@/i18n/ui';
import { site } from '@/lib/site';
import { articlesIn } from '@/lib/articles';
import { articlesUi } from '@/i18n/articles';

const strip = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

export const GET: APIRoute = async ({ site: origin }) => {
  const abs = (p: string) => new URL(p, origin).href;
  const byOrder = <T extends { data: { order: number } }>(list: T[]) => list.sort((a, b) => a.data.order - b.data.order);
  const pubs = byOrder(await getCollection('publications'));
  const comps = byOrder(await getCollection('competitions'));
  const patents = byOrder(await getCollection('patents'));
  const lab = labUi.en;
  const articles = await articlesIn('en');
  const tools: ToolKey[] = ['brighten', 'dehaze', 'denoise', 'derain', 'deblur', 'retouch', 'track', 'music'];

  const lines = [
    `# ${site.name} (${site.nameZh}, Jonathan Fan)`,
    '',
    `> ${site.name} is an AI R&D engineer at ASUS working on computer vision. This is his personal site: research, experience, competitions, and an AI Lab where his models run in the browser.`,
    '',
    'In his own words:',
    '',
    ...ui.en.about.map(strip),
    '',
    `Focus areas: ${site.focus.join(', ')}.`,
    `Contact: ${site.email} · GitHub ${site.github} · LinkedIn ${site.linkedin.url}`,
    '',
    '## Pages',
    '',
    `- [Home (English)](${abs('/')}): about, experience, publications, patents, competitions, education, contact`,
    `- [Home (繁體中文)](${abs('/zh-tw/')}), [简体中文](${abs('/zh-cn/')}), [日本語](${abs('/ja/')})`,
    `- [AI Lab](${abs('/ailab/')}): ${lab.meta.description}`,
    `- [Articles](${abs('/articles/')}): ${articlesUi.en.meta.description}`,
    '',
    '## Articles',
    '',
    ...articles.map((a) => `- [${a.data.title}](${abs(`/articles/${a.slug}/`)}): ${a.data.description} (also in 繁體中文 ${abs(`/zh-tw/articles/${a.slug}/`)}, 简体中文 ${abs(`/zh-cn/articles/${a.slug}/`)}, 日本語 ${abs(`/ja/articles/${a.slug}/`)})`),
    '',
    '## AI Lab tools',
    '',
    ...tools.map((k) => `- [${lab.tools[k].name}](${abs(`/ailab/#${k}`)}): ${lab.tools[k].desc}`),
    '',
    '## Publications',
    '',
    ...pubs.map(({ data }) => {
      const links = [`[paper](${data.links.paper})`, data.links.code && `[code](${data.links.code})`, data.lab && `[live demo](${abs(`/ailab/#${data.lab[0]}`)})`];
      return `- ${data.title.en} (${data.venue.en}, ${data.year}): ${links.filter(Boolean).join(', ')}`;
    }),
    '',
    '## Competitions',
    '',
    ...comps.map(({ data }) => {
      const links = [`[code](${data.repo})`, data.lab && `[live demo](${abs(`/ailab/#${data.lab[0]}`)})`];
      const result = data.achievement ? ` ${data.achievement.en}.` : '';
      return `- ${data.title.en} (${data.year}).${result} ${strip(data.description.en)} ${links.filter(Boolean).join(', ')}`;
    }),
    '',
    '## Patents',
    '',
    ...patents.map(({ data }) => `- ${data.title.en} (Taiwan utility model ${data.publicationNumber}, ${data.publicationDate})`),
    '',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
