/**
 * In-place language switch, on every page that does not opt out with
 * <main data-lang-swap="off"> (pages whose scripts keep translated text of their own).
 *
 * Every locale of a page is rendered from the same template, so the DOM has
 * the same shape and only text and a few attributes differ. Instead of
 * navigating, fetch the translated page, walk both trees in parallel and
 * patch just those differences: canvases, running animations, scroll
 * position and component state are left alone, so nothing flashes.
 *
 * Translated prose often differs in inline markup (a link in one language, a
 * bold word in another, one more list item). Where the trees stop lining up
 * inside static content (no ids, no script hooks, no controls), that element's
 * children are replaced wholesale. Anything else that does not line up makes
 * the caller fall back to a normal navigation. Each locale keeps its own real
 * URL, so crawlers and direct visits are unaffected.
 */

/** Containers that are compared and patched. */
const ROOTS = ['[data-nav]', '#main', 'footer.footer'];
/** Attributes owned by scripts at runtime, never copied from the fetched page. */
const RUNTIME_ATTRS = new Set(['class', 'style', 'open', 'aria-expanded', 'aria-pressed', 'hidden', 'width', 'height', 'data-state', 'data-id', 'data-ai-illustrations', 'data-view']);
/** Localised attributes that may be present in one locale and absent in another. */
const OPTIONAL_ATTRS = new Set(['aria-current', 'title', 'aria-label', 'lang', 'hreflang']);
/**
 * Subtrees not compared: their content is script-generated or locale-independent.
 * NOSCRIPT: the live page holds its content as text, DOMParser (scripting off) as elements.
 */
const OPAQUE_TAGS = new Set(['SCRIPT', 'STYLE', 'CANVAS', 'TEMPLATE', 'IFRAME', 'NOSCRIPT']);

type Patch = () => void;

/** Elements that carry state or behaviour: content holding one is never replaced wholesale. */
const LIVE_TAGS = new Set([...OPAQUE_TAGS, 'VIDEO', 'AUDIO', 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'DETAILS', 'DIALOG', 'FORM']);

/** True if nothing under `el` could be referenced by a script: no ids, no data-* hooks, no controls. */
function isStatic(el: Element): boolean {
  for (const d of Array.from(el.querySelectorAll('*'))) {
    if (LIVE_TAGS.has(d.tagName.toUpperCase()) || d.id) return false;
    for (const name of d.getAttributeNames()) if (name.startsWith('data-') && !name.startsWith('data-astro-')) return false;
  }
  return true;
}

function syncAttrs(cur: Element, next: Element, patches: Patch[]) {
  for (const { name, value } of Array.from(next.attributes)) {
    if (!RUNTIME_ATTRS.has(name) && cur.getAttribute(name) !== value) patches.push(() => cur.setAttribute(name, value));
  }
  for (const name of cur.getAttributeNames()) {
    if (OPTIONAL_ATTRS.has(name) && !next.hasAttribute(name)) patches.push(() => cur.removeAttribute(name));
  }
}

/** The innermost element where the last swap gave up, for the console. */
let mismatch: Element | null = null;

/** Collects patches turning `cur` into `next`; false if their structure differs. */
function diff(cur: Node, next: Node, patches: Patch[]): boolean {
  if (cur.nodeType !== next.nodeType) return false;
  if (cur.nodeType === Node.TEXT_NODE) {
    if (cur.nodeValue !== next.nodeValue) patches.push(() => (cur.nodeValue = next.nodeValue));
    return true;
  }
  if (cur.nodeType !== Node.ELEMENT_NODE) return true;
  const a = cur as Element;
  const b = next as Element;
  if (a.tagName !== b.tagName) return false;
  if (OPAQUE_TAGS.has(a.tagName) || a.hasAttribute('data-swap-skip')) return true;
  // The same icon: astro-icon defines each <symbol> at its first use on the page, which can fall
  // elsewhere in another locale; the icon itself never changes, so keep ours untouched.
  if (a.hasAttribute('data-icon') && a.getAttribute('data-icon') === b.getAttribute('data-icon')) return true;
  syncAttrs(a, b, patches);
  // Copies a script made of real content (e.g. a looping carousel's) are not in the fetched page.
  const ac = Array.from(a.childNodes).filter((n) => !(n instanceof Element && n.hasAttribute('data-swap-clone')));
  const bc = b.childNodes;
  const mark = patches.length;
  let same = ac.length === bc.length;
  for (let i = 0; same && i < ac.length; i++) same = diff(ac[i], bc[i], patches);
  if (same) return true;
  // The children differ in shape: take the translated ones as they are, if nothing in either is live.
  patches.length = mark;
  if (!isStatic(a) || !isStatic(b)) {
    mismatch ??= a;
    return false;
  }
  patches.push(() => a.replaceChildren(...Array.from(bc, (n) => document.importNode(n, true))));
  return true;
}

function syncHead(doc: Document) {
  document.title = doc.title;
  document.documentElement.lang = doc.documentElement.lang;
  const sel = ['meta[name="description"]', 'link[rel="canonical"]', 'meta[property^="og:"]', 'meta[name^="twitter:"]'];
  for (const s of sel) {
    for (const el of doc.head.querySelectorAll(s)) {
      const key = el.getAttribute('property') ? `meta[property="${el.getAttribute('property')}"]` : el.getAttribute('name') ? `meta[name="${el.getAttribute('name')}"]` : s;
      const here = document.head.querySelector(key);
      if (!here) continue;
      for (const attr of ['content', 'href']) {
        const v = el.getAttribute(attr);
        if (v !== null) here.setAttribute(attr, v);
      }
    }
  }
}

/** Element just below the nav, used to keep what the reader is looking at in place. */
function anchorAtTop(): Element | null {
  const navH = document.querySelector('[data-nav]')?.getBoundingClientRect().bottom ?? 0;
  return document.elementFromPoint(innerWidth / 2, Math.min(innerHeight - 1, navH + 24));
}

const pages = new Map<string, Promise<Document | null>>();
function load(url: string) {
  let p = pages.get(url);
  if (!p) {
    p = fetch(url, { credentials: 'same-origin' })
      .then(async (r) => (r.ok ? new DOMParser().parseFromString(await r.text(), 'text/html') : null))
      .catch(() => null);
    pages.set(url, p);
    p.then((d) => d || pages.delete(url));
  }
  return p;
}

/** Fetch and parse ahead of a likely switch. */
export function warm(url: string) {
  void load(url);
}

/**
 * Swap the current page to the locale at `url` in place.
 * Resolves false (having changed nothing) when an in-place swap is not possible.
 */
export async function swapLanguage(url: string, { push = true } = {}): Promise<boolean> {
  const doc = await load(url);
  if (!doc) return false;
  const patches: Patch[] = [];
  for (const sel of ROOTS) {
    const cur = document.querySelector(sel);
    const next = doc.querySelector(sel);
    mismatch = null;
    if (!cur || !next || !diff(cur, next, patches)) {
      console.info('[lang-swap] this page differs from its translation here, so it is loaded instead:', mismatch ?? sel);
      return false;
    }
  }

  const anchor = anchorAtTop();
  const before = anchor?.getBoundingClientRect().top ?? 0;
  if (push) {
    // Mark the entry we leave so Back can swap back instead of reloading.
    history.replaceState({ ...(history.state ?? {}), langSwap: true }, '');
    // Keep in-page state carried by the hash (e.g. a gallery filter).
    const to = new URL(url, location.href);
    if (!to.hash) to.hash = location.hash;
    // Same page, so keep the client-side router's fields (index, scroll) on the new entry too.
    history.pushState({ ...(history.state ?? {}), langSwap: true }, '', to);
  }
  syncHead(doc);
  for (const p of patches) p();
  // Translations change line lengths: keep the element under the nav where it was.
  if (anchor?.isConnected) {
    const shift = anchor.getBoundingClientRect().top - before;
    if (Math.abs(shift) > 0.5) scrollBy({ top: shift, behavior: 'instant' });
  }
  document.dispatchEvent(new CustomEvent('langswap', { detail: { lang: document.documentElement.lang } }));
  return true;
}

/** A path without its locale prefix: '/zh-tw/personal/journey/' -> '/personal/journey/'. */
const bare = (path: string) => path.replace(/^\/(?:zh-tw|zh-cn|ja)(?=\/|$)/, '').replace(/\/+$/, '') || '/';

/**
 * Back/Forward between swapped locales. `fallback` loads the entry's page when it cannot be
 * swapped in place (default: reload).
 *
 * With the personal world's client-side router, Back can also lead to another page that was left
 * after a language switch: only this page in another language is handled here (in the capture
 * phase, ahead of the router); the router loads any other page.
 */
export function handleHistory(fallback: (href: string) => void = () => location.reload()) {
  addEventListener(
    'popstate',
    (ev) => {
      if (!ev.state?.langSwap) return;
      const shown = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
      if (shown && bare(new URL(shown).pathname) !== bare(location.pathname)) return;
      ev.stopImmediatePropagation();
      swapLanguage(location.href, { push: false }).then((ok) => ok || fallback(location.href));
    },
    true,
  );
}
