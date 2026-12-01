/**
 * Page lifecycle for client scripts.
 *
 * The personal world uses Astro's client-side router (see lib/router.ts) so the background music
 * keeps playing between pages. Under the router a bundled script runs once per visit, not once per
 * page: later pages are swapped in without a reload. `onPage(setup)` runs `setup` for the page on
 * screen now, and again for every page the router swaps in.
 *
 * `setup` gets an AbortSignal that fires just before its page is swapped out. Pass it to
 * addEventListener for anything on window or document, and hang everything else that outlives the
 * page's DOM (observers, timers, animation loops, WebGL) on `onLeave`.
 *
 * Pages without the router (the professional site) never swap: setup runs once, as before.
 */
type Setup = (signal: AbortSignal) => void;

const setups: Setup[] = [];
let page = new AbortController();

const run = (setup: Setup) => {
  try {
    setup(page.signal);
  } catch (err) {
    // One broken component must not take the rest of the page down with it.
    console.error(err);
  }
};

document.addEventListener('astro:before-swap', () => {
  page.abort();
  page = new AbortController();
});
// Scripts that ran before keep their setup and run it on the new DOM here; scripts the new page
// brings run for the first time just after this, through onPage itself.
document.addEventListener('astro:after-swap', () => setups.forEach(run));

export function onPage(setup: Setup) {
  setups.push(setup);
  run(setup);
}

/** Run `fn` when the page this signal belongs to is left. */
export function onLeave(signal: AbortSignal, fn: () => void) {
  if (signal.aborted) fn();
  else signal.addEventListener('abort', fn, { once: true });
}
