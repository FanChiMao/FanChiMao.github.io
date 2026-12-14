// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import icon from 'astro-icon';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { satteri } from '@astrojs/markdown-satteri';
import { articleHast } from './src/lib/article-markdown.mjs';

/** A chapter with no published posts yet is noindex (see its view), so keep it out of the sitemap too. */
/** @param {string} dir */
const published = (dir) =>
  existsSync(dir) && readdirSync(dir).some((f) => f.endsWith('.json') && !JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).draft);
const STUB_SLUGS = [
  ...(published('./src/content/journey') ? [] : ['journey']),
  ...(published('./src/content/ajie') ? [] : ['ajie']),
];
const stubPath = STUB_SLUGS.length ? new RegExp(`^/(?:(?:zh-tw|zh-cn|ja)/)?personal/(?:${STUB_SLUGS.join('|')})/$`) : /^$/;

export default defineConfig({
  site: 'https://52hzfan.com',
  trailingSlash: 'ignore',
  compressHTML: true,
  build: { format: 'directory' },
  // Articles' code blocks carry both themes; the page shows the one matching the site's theme.
  markdown: {
    shikiConfig: { themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false },
    // Article math, tables and source links (the plugin only touches src/content/articles).
    processor: satteri({ features: { math: true }, hastPlugins: [articleHast] }),
  },
  // The AI Lab worker loads ONNX Runtime with import(): keep workers as ES modules in the build too.
  vite: { worker: { format: 'es' } },
  integrations: [
    icon({ include: { lucide: ['*'], mdi: ['github', 'linkedin', 'facebook', 'instagram', 'youtube', 'skateboarding'] } }),
    sitemap({
      // Skip standalone apps, the private admin page, old URLs that are now redirects (gallery, companion) and placeholder chapters.
      filter: (page) => {
        const path = new URL(page).pathname;
        return !path.startsWith('/playground/') && !path.startsWith('/admin/') && !/^\/(?:(?:zh-tw|zh-cn|ja)\/)?(?:gallery|personal\/companion)\//.test(path) && !stubPath.test(path);
      },
      i18n: {
        defaultLocale: 'en',
        locales: { en: 'en', 'zh-tw': 'zh-TW', 'zh-cn': 'zh-CN', ja: 'ja' },
      },
    }),
  ],
});
