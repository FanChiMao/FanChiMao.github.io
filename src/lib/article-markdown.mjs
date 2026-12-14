/**
 * A Sätteri HAST plugin that shapes the HTML of the technical articles (src/content/articles/**), and only those:
 *
 * - Tables: each becomes a block with its title (a bold-only line right before it) and a scroll
 *   box, so it can run the full width of the text and still scroll on a phone. Two narrow tables
 *   in a row sit side by side.
 * - Math: $...$ and $$...$$ (parsed by Sätteri's math feature) are typeset with KaTeX at build
 *   time, so the page needs no script; the article page loads KaTeX's stylesheet.
 * - Sources: links at the very end of a paragraph or list item, after a space and joined by " · ",
 *   are the paragraph's sources ("... results. [Paper §IV](...) · [Code](...)"). They become chips.
 */

import katex from 'katex';

/** Below this estimated width (px) a table fits in half the text column, beside another. */
const HALF = 350;

const isEl = (n, tag) => n?.type === 'element' && (!tag || n.tagName === tag);
const isBlank = (n) => n?.type === 'text' && !n.value.trim();
const textOf = (n) => (n.type === 'text' ? n.value : (n.children ?? []).map(textOf).join(''));
const addClass = (n, cls) => {
  const c = n.properties.className;
  n.properties.className = [...(Array.isArray(c) ? c : c ? [String(c)] : []), cls];
};

/** A paragraph whose only element is <strong>: the title of the table after it. */
const isTableTitle = (n) => isEl(n, 'p') && n.children.filter((c) => c.type === 'element').length === 1 && isEl(n.children.find((c) => c.type === 'element'), 'strong') && n.children.indexOf(n.children.find((c) => c.type === 'element')) === 0;

/** Rough rendered width: per column the longest cell (CJK counts double) plus its padding. */
function tableWidth(table) {
  const rows = [];
  const walk = (n) => (isEl(n, 'tr') ? rows.push(n.children.filter((c) => isEl(c))) : (n.children ?? []).forEach(walk));
  walk(table);
  const cols = [];
  for (const cells of rows)
    cells.forEach((cell, i) => {
      const t = textOf(cell).trim();
      const w = [...t].reduce((s, ch) => s + (/[⺀-鿿가-힯＀-￯]/.test(ch) ? 2 : 1), 0);
      cols[i] = Math.max(cols[i] ?? 0, w);
    });
  return cols.reduce((s, w) => s + w * 7.6 + 32, 0);
}

function tables(parent) {
  const kids = parent.children;
  const out = [];
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i];
    if (!isEl(n, 'table')) {
      out.push(n);
      continue;
    }
    // Take back the title paragraph (and the blank text between them) already pushed.
    let title;
    let j = out.length - 1;
    while (j >= 0 && isBlank(out[j])) j--;
    if (j >= 0 && isTableTitle(out[j])) {
      title = out[j];
      out.length = j;
      addClass(title, 'tbl__title');
    }
    const block = {
      type: 'element',
      tagName: 'div',
      properties: { className: ['tbl'] },
      children: [...(title ? [title] : []), { type: 'element', tagName: 'div', properties: { className: ['tbl__scroll'] }, children: [n] }],
      narrow: tableWidth(n) <= HALF,
    };
    // Pair it with the table block just before it, if both are narrow and nothing else is between.
    let k = out.length - 1;
    while (k >= 0 && isBlank(out[k])) k--;
    const prev = out[k];
    if (block.narrow && prev?.narrow && !prev.paired) {
      out.length = k;
      out.push({ type: 'element', tagName: 'div', properties: { className: ['tbl-pair'] }, children: [prev, block] });
      prev.paired = block.paired = true;
    } else out.push(block);
  }
  parent.children = out;
}

const SEP = /^\s*·\s*$/;

/** Trailing source links of a paragraph or list item become chips. */
function sources(n) {
  const kids = n.children;
  let i = kids.length;
  while (i > 0 && isBlank(kids[i - 1])) i--;
  const end = i;
  let links = 0;
  // Walk back over "link (· link)*".
  while (i > 0) {
    const c = kids[i - 1];
    if (isEl(c, 'a')) {
      links++;
      i--;
      if (i > 0 && kids[i - 1].type === 'text' && SEP.test(kids[i - 1].value)) {
        i--;
        continue;
      }
      break;
    }
    break;
  }
  if (!links) return;
  const before = kids[i - 1];
  // The sources follow the sentence after a space (a link that ends a sentence is just a link).
  // (The space may be a text node of its own, after bold or code; something must come before it.)
  if (!before || before.type !== 'text' || !/\s$/.test(before.value) || (!before.value.trim() && i - 1 === 0)) return;
  before.value = before.value.replace(/\s+$/, '');
  const chips = kids.slice(i, end).filter((c) => isEl(c, 'a'));
  chips.forEach((a) => addClass(a, 'cite__link'));
  kids.splice(i, kids.length - i, { type: 'element', tagName: 'span', properties: { className: ['cite'] }, children: chips });
}

const hasClass = (n, cls) => isEl(n) && [].concat(n.properties.className ?? []).includes(cls);

/** KaTeX HTML for a math node, as a raw node. */
function typeset(tex, display) {
  const html = katex.renderToString(tex, { displayMode: display, output: 'htmlAndMathml', throwOnError: false, strict: false });
  return { type: 'raw', value: display ? `<div class="math-display">${html}</div>` : html };
}

/** <pre><code class="math-display"> and <code class="math-inline"> become typeset math. */
function math(n) {
  if (!n.children) return;
  n.children = n.children.map((c) => {
    if (isEl(c, 'pre') && c.children.length === 1 && hasClass(c.children[0], 'math-display')) return typeset(textOf(c.children[0]), true);
    if (isEl(c, 'code') && hasClass(c, 'math-inline')) return typeset(textOf(c), false);
    math(c);
    return c;
  });
  // Keep inline math and the punctuation right after it on one line (「估計出 X。」 should not
  // leave the 。 alone at the start of the next line).
  for (let i = 0; i < n.children.length - 1; i++) {
    const c = n.children[i], next = n.children[i + 1];
    if (c.type !== 'raw' || c.value.startsWith('<div') || next.type !== 'text') continue;
    const m = next.value.match(/^[，。、；：！？）」』,.;:!?)]+/);
    if (!m) continue;
    n.children[i] = { type: 'raw', value: `<span class="math-nowrap">${c.value}${m[0]}</span>` };
    next.value = next.value.slice(m[0].length);
  }
}

function walk(n) {
  if (!n.children) return;
  // A table already wrapped (its scroll box) is done.
  if (isEl(n, 'div') && n.properties.className?.includes?.('tbl__scroll')) return;
  if (n.children.some((c) => isEl(c, 'table'))) tables(n);
  for (const c of n.children) {
    if (isEl(c, 'p') || (isEl(c, 'li') && !c.children.some((x) => isEl(x, 'p')))) sources(c);
    walk(c);
  }
}

/** A plain, mutable copy of the (read-only) tree Sätteri hands over. */
function clone(n) {
  const c = { type: n.type };
  if ('tagName' in n) c.tagName = n.tagName;
  if ('value' in n) c.value = n.value;
  if (n.properties) c.properties = JSON.parse(JSON.stringify(n.properties));
  if (n.children) c.children = n.children.map(clone);
  return c;
}

/** The HAST plugin for Astro's Markdown processor, Sätteri (markdown.processor in astro.config.mjs). */
export const articleHast = {
  name: 'article-tables-and-sources',
  after(root, ctx) {
    const path = ctx.fileURL ? decodeURIComponent(ctx.fileURL.pathname) : '';
    if (!path.includes('/src/content/articles/')) return;
    const tree = clone(root);
    math(tree);
    walk(tree);
    const strip = (n) => {
      delete n.narrow;
      delete n.paired;
      (n.children ?? []).forEach(strip);
    };
    strip(tree);
    ctx.replaceNode(root, tree);
  },
};
