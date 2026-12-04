/**
 * Generates the 1200x630 social preview images in public/og/: <lang>.png for the site, and
 * ailab-<lang>.png for the AI Lab and personal-<lang>.png for the personal world (their card images:
 * src/assets/og/ailab-card.webp and personal-card.webp, made with GPT; the night version, since one
 * preview serves every viewer, light or dark).
 * Pass a set's name to make only that one (node scripts/og.mjs ailab).
 *
 * The images are committed, so this only needs to run after changing the name, title or
 * design. It renders an HTML template in a local Chromium-based browser (Edge or Chrome)
 * so CJK text uses real system fonts:
 *
 *   npx -y -p puppeteer-core node scripts/og.mjs
 *   BROWSER="C:/Program Files/Google/Chrome/Application/chrome.exe" npx -y -p puppeteer-core node scripts/og.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Resolve puppeteer-core from wherever npx (or the caller) installed it.
const load = createRequire(join(process.cwd(), 'noop.js'));
const puppeteer = load('puppeteer-core');

const browserPath =
  process.env.BROWSER ??
  (process.platform === 'win32'
    ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
    : process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : '/usr/bin/google-chrome');

const font = (p) => `data:font/woff2;base64,${readFileSync(join(root, 'node_modules', p)).toString('base64')}`;
// Card images load from disk: as large data: URLs they now and then failed to render.
const webp = (p) => pathToFileURL(join(root, p)).href;

const copy = {
  en: { kicker: 'Professional', name: 'Jonathan Fan', role: 'AI R&D Engineer · ASUS', line: 'Computer vision, deep learning and AI product development', tags: ['Oriented object detection', 'Image restoration', 'IEEE Best Dissertation'], cjk: '' },
  'zh-tw': { kicker: '專業', name: '范植貿 Jonathan Fan', role: '華碩 AI 研發工程師', line: '電腦視覺、深度學習與 AI 產品開發', tags: ['旋轉物件偵測', '影像修復', 'IEEE 最佳碩博士論文獎'], cjk: '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC"' },
  'zh-cn': { kicker: '专业', name: '范植贸 Jonathan Fan', role: '华硕 AI 研发工程师', line: '计算机视觉、深度学习与 AI 产品开发', tags: ['旋转目标检测', '图像修复', 'IEEE 最佳硕博士论文奖'], cjk: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC"' },
  ja: { kicker: 'プロフェッショナル', name: '范植貿 Jonathan Fan', role: 'ASUS AI研究開発エンジニア', line: 'コンピュータビジョン・深層学習・AI製品開発', tags: ['回転物体検出', '画像復元', 'IEEE 最優秀論文賞'], cjk: '"Yu Gothic UI", "Meiryo", "Hiragino Sans", "Noto Sans JP"' },
};

const labCopy = {
  en: { kicker: 'Professional', name: 'AI Lab', role: 'Try my models live', line: 'Image restoration and vehicle tracking, on your device', tags: ['Image restoration', 'Vehicle tracking', 'WebGPU · no uploads'] },
  'zh-tw': { kicker: '專業', name: 'AI 實驗室', role: '線上試用我的研究模型', line: '影像修復與車輛追蹤，直接在你的裝置上推論', tags: ['影像修復', '低幀率車輛追蹤', 'WebGPU · 不上傳'] },
  'zh-cn': { kicker: '专业', name: 'AI 实验室', role: '在线试用我的研究模型', line: '图像修复与车辆追踪，直接在你的设备上推理', tags: ['图像修复', '低帧率车辆追踪', 'WebGPU · 不上传'] },
  ja: { kicker: 'プロフェッショナル', name: 'AI ラボ', role: '研究モデルをその場で試す', line: '画像復元と車両追跡を、あなたの端末で推論', tags: ['画像復元', '低フレームレート追跡', 'WebGPU · アップロードなし'] },
};

const personalCopy = {
  en: { kicker: 'Personal world', name: '52Hz Fan', role: 'Beyond Work', line: "Beyond the algorithms, there's a whole other world.", tags: ['Gallery', 'Journey', 'Ajie the cat', 'Achievements'] },
  'zh-tw': { kicker: '個人世界', name: '52Hz Fan', role: '工作之外', line: '在演算法之外，還有另一個世界。', tags: ['相簿', '旅程', '阿桔', '成就'] },
  'zh-cn': { kicker: '个人世界', name: '52Hz Fan', role: '工作之外', line: '在算法之外，还有另一个世界。', tags: ['相册', '旅程', '阿桔', '成就'] },
  ja: { kicker: 'パーソナルワールド', name: '52Hz Fan', role: '仕事の向こう側', line: 'アルゴリズムの向こうに、もうひとつの世界があります。', tags: ['ギャラリー', '旅', 'アジエ', '実績'] },
};

/* Same oriented boxes as the hero, in hero/3.webp pixel space (682 x 720). */
const boxes = [
  { cx: 393, cy: 154, w: 250, h: 92, a: 0, c: '#4ade80', l: 'text 0.99' },
  { cx: 331, cy: 454, w: 178, h: 404, a: 0, c: '#5cc6ff', l: 'person 0.97' },
  { cx: 528, cy: 450, w: 62, h: 86, a: 0, c: '#f87171', l: 'card 0.92' },
  { cx: 535, cy: 563.5, w: 58, h: 124, a: 43, c: '#a78bfa', l: 'guitar · 43°' },
];

/** One oriented box plus its tag, placed above the box's axis-aligned bounds. */
function box(b) {
  const r = (b.a * Math.PI) / 180;
  const hw = (Math.abs(b.w * Math.cos(r)) + Math.abs(b.h * Math.sin(r))) / 2;
  const hh = (Math.abs(b.w * Math.sin(r)) + Math.abs(b.h * Math.cos(r))) / 2;
  const tw = b.l.length * 14 + 16;
  const tx = Math.min(Math.max(0, b.cx - hw), 682 - tw);
  const ty = Math.max(0, b.cy - hh - 34);
  return `<rect x="${-b.w / 2}" y="${-b.h / 2}" width="${b.w}" height="${b.h}" rx="3" fill="${b.c}22" stroke="${b.c}" stroke-width="4" transform="translate(${b.cx} ${b.cy}) rotate(${b.a})"/>
    <rect x="${tx}" y="${ty}" width="${tw}" height="30" rx="5" fill="${b.c}"/>
    <text x="${tx + 8}" y="${ty + 22}" font-family="Consolas, monospace" font-size="22" font-weight="700" fill="#071019">${b.l}</text>`;
}

/** The right-hand card: an image (682 x 720 proportions), boxes drawn over it, and its status line. */
const cards = {
  pro: { img: () => webp('src/assets/hero/3.webp'), overlay: () => `<svg viewBox="0 0 682 720">${boxes.map(box).join('')}</svg>`, hud: 'OBB · done', tag: 'AI R&amp;D Engineer 0.94' },
  ailab: { img: () => webp('src/assets/og/ailab-card.webp'), overlay: () => '', hud: 'WebGPU · running', tag: 'on your device' },
  // Night sea: indigo instead of the site's navy, lavender instead of cyan, a moonlit dot.
  personal: {
    img: () => webp('src/assets/og/personal-card.webp'),
    overlay: () => '',
    hud: '52 Hz · listening',
    tag: 'beyond work',
    style: `
      .bg { background:
        radial-gradient(55% 75% at 15% 15%, rgb(147 169 255 / 0.22), transparent 60%),
        radial-gradient(50% 70% at 88% 92%, rgb(196 181 253 / 0.2), transparent 60%),
        linear-gradient(160deg, #0a1238 0%, #1a1f5c 55%, #2b2569 100%); }
      .kicker { color: #c4b5fd; }
      .role { background: linear-gradient(90deg, #c7d2fe, #e9d5ff 60%, #fbcfe8); -webkit-background-clip: text; }
      .panel { background: rgb(12 16 48 / 0.78); border-color: rgb(199 210 254 / 0.16); }
      .hud b { background: #fef3c7; box-shadow: 0 0 10px #fde68a; }
      .hud em { color: #c4b5fd; }`,
  },
};

const html = (c, card) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'SG'; src: url('${font('@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2')}') format('woff2'); font-weight: 300 700; }
@font-face { font-family: 'IN'; src: url('${font('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')}') format('woff2'); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; overflow: hidden; background: #060a14; color: #fff;
  font-family: 'IN', ${c.cjk || 'sans-serif'}, sans-serif; }
.bg { position: absolute; inset: 0;
  background:
    radial-gradient(60% 80% at 12% 20%, rgb(92 198 255 / 0.22), transparent 60%),
    radial-gradient(50% 70% at 90% 90%, rgb(167 139 250 / 0.22), transparent 60%),
    linear-gradient(rgb(255 255 255 / 0.035) 1px, transparent 1px) 0 0 / 40px 40px,
    linear-gradient(90deg, rgb(255 255 255 / 0.035) 1px, transparent 1px) 0 0 / 40px 40px,
    #060a14; }
.wrap { position: relative; display: grid; grid-template-columns: 1fr 380px; gap: 48px; align-items: center; height: 100%; padding: 0 72px; }
.kicker { display: inline-flex; gap: 10px; align-items: center; font: 600 20px 'SG', ${c.cjk || 'sans-serif'}, sans-serif; letter-spacing: 0.06em; color: #7dd3fc; text-transform: uppercase; }
h1 { margin-top: 22px; font: 700 ${c.cjk ? 58 : 56}px/1.08 'SG', ${c.cjk || 'sans-serif'}, sans-serif; letter-spacing: -0.02em; }
.role { margin-top: 18px; font: 600 32px/1.2 'SG', ${c.cjk || 'sans-serif'}, sans-serif;
  background: linear-gradient(90deg, #7dd3fc, #c4b5fd 60%, #f0abfc); -webkit-background-clip: text; color: transparent; }
.line { margin-top: 14px; font-size: 24px; color: rgb(255 255 255 / 0.72); }
.tags { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 30px; }
.tags span { padding: 8px 16px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.16); background: rgb(255 255 255 / 0.06); font-size: 19px; color: rgb(255 255 255 / 0.88); }
.url { position: absolute; left: 72px; bottom: 40px; font: 600 20px 'SG', sans-serif; color: rgb(255 255 255 / 0.5); letter-spacing: 0.04em; }
.panel { position: relative; padding: 14px; border-radius: 22px; border: 1px solid rgb(255 255 255 / 0.12); background: rgb(7 11 22 / 0.8); box-shadow: 0 30px 80px -30px #000; }
.view { position: relative; width: 352px; aspect-ratio: 682 / 720; border-radius: 12px; overflow: hidden; }
.view img, .view svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.hud { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; font: 600 14px ui-monospace, Consolas, monospace; color: rgb(255 255 255 / 0.8); letter-spacing: 0.08em; text-transform: uppercase; }
.hud b { width: 8px; height: 8px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 10px #4ade80; }
.hud em { margin-left: auto; font-style: normal; color: #7dd3fc; }
${card.style ?? ''}
</style></head><body><div class="bg"></div>
<div class="wrap">
  <div>
    <div class="kicker">${c.kicker}</div>
    <h1>${c.name}</h1>
    <div class="role">${c.role}</div>
    <div class="line">${c.line}</div>
    <div class="tags">${c.tags.map((t) => `<span>${t}</span>`).join('')}</div>
  </div>
  <div class="panel">
    <div class="hud"><b></b>${card.hud}<em>${card.tag}</em></div>
    <div class="view"><img src="${card.img()}">${card.overlay()}</div>
  </div>
</div>
<div class="url">${c.url ?? '52hzfan.com'}</div>
</body></html>`;

const out = join(root, 'public/og');
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: browserPath, headless: 'new', args: ['--allow-file-access-from-files'] });
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
const sets = {
  pro: { copy, file: (lang) => `${lang}.png` },
  ailab: { copy: Object.fromEntries(Object.entries(labCopy).map(([l, c]) => [l, { ...c, cjk: copy[l].cjk, url: '52hzfan.com/ailab' }])), file: (lang) => `ailab-${lang}.png` },
  personal: { copy: Object.fromEntries(Object.entries(personalCopy).map(([l, c]) => [l, { ...c, cjk: copy[l].cjk, url: '52hzfan.com/personal' }])), file: (lang) => `personal-${lang}.png` },
};
const only = process.argv[2];
for (const [name, set] of Object.entries(sets)) {
  if (only && only !== name) continue;
  for (const [lang, c] of Object.entries(set.copy)) {
    const file = join(tmpdir(), 'og-render.html');
    writeFileSync(file, html(c, cards[name]));
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    // The card image is a large data: URL; make sure it is decoded (a first render can miss it).
    const ok = await page.evaluate(async () => {
      await document.fonts.ready;
      const img = document.querySelector('.view img');
      for (let i = 0; i < 3 && !(img.complete && img.naturalWidth); i++) {
        img.src = img.src;
        await img.decode().catch(() => {});
      }
      return img.naturalWidth > 0;
    });
    if (!ok) throw new Error(`The card image did not load for ${name}/${lang}`);
    await page.screenshot({ path: join(out, set.file(lang)), type: 'png' });
    console.log(`public/og/${set.file(lang)}`);
  }
}
await browser.close();
