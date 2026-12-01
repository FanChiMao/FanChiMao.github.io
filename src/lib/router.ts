/**
 * Client-side navigation inside the personal world (Astro ClientRouter, enabled by PersonalLayout).
 *
 * Pages are swapped in without a reload so the background music never stops. This module adapts
 * the router to the site:
 * - the theme and the script-set classes on <html> survive each swap (the router copies <html>
 *   attributes from the new page, which carries the server defaults);
 * - links out of the personal world load normally, without a wasted fetch first (those pages do
 *   not use the router);
 * - other scripts can ask for a client-side navigation with a `pw:navigate` event, without
 *   importing the router themselves (importing it would install it on every page).
 */
import { navigate } from 'astro:transitions/client';

const PERSONAL = /^\/(?:(?:zh-tw|zh-cn|ja)\/)?personal(?:\/|$)/;
const KEEP_CLASSES = ['js', 'has-overlay-scrollbar'];

/** Installs the adaptations above. Called once, by PersonalLayout. */
export function setupRouter() {
  document.addEventListener('astro:before-preparation', (e) => {
    if (!PERSONAL.test(e.to.pathname)) e.preventDefault(); // the router then does a full load
  });

  document.addEventListener('astro:before-swap', (e) => {
    const now = document.documentElement;
    const next = e.newDocument.documentElement;
    if (now.dataset.theme) next.dataset.theme = now.dataset.theme;
    for (const c of KEEP_CLASSES) if (now.classList.contains(c)) next.classList.add(c);
  });

  document.addEventListener('pw:navigate', (e) => {
    const { href, replace } = (e as CustomEvent<{ href: string; replace?: boolean }>).detail;
    navigate(href, { history: replace ? 'replace' : 'auto' });
  });
}
