/**
 * "Load more" lists: items marked [data-extra] inside a [data-more-list] are hidden by CSS once
 * <html> has .js (set before paint, so no layout shift); without JS everything stays visible.
 * The button is the [data-more] element whose value names its list. A language switch may
 * arrive pre-expanded, and writes the fetched page's label back, so the label is re-synced.
 */
export function initMore(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('button[data-more]')) {
    const list = document.querySelector<HTMLElement>(`[data-more-list="${btn.dataset.more}"]`);
    // Every section with a list calls this; wire each button once.
    if (!list || btn.dataset.moreReady) continue;
    btn.dataset.moreReady = '1';
    const sync = () => {
      const expanded = list.classList.contains('is-expanded');
      btn.setAttribute('aria-expanded', String(expanded));
      btn.querySelector('[data-label]')!.textContent = (expanded ? btn.dataset.less : btn.dataset.moreLabel) ?? '';
    };
    sync();
    document.addEventListener('langswap', sync);
    btn.addEventListener('click', () => {
      const expand = !list.classList.contains('is-expanded');
      list.classList.toggle('is-expanded', expand);
      sync();
      // Newly shown items are revealed by the global IntersectionObserver.
      if (!expand) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}
