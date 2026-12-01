/** Contract only the title row while preserving the document's scroll geometry. */
export function observePortalSearchHeader(viewport: HTMLElement): () => void {
  const content = viewport.firstElementChild as HTMLElement | null;
  const header = viewport.closest<HTMLElement>('.public-portal-search-header');
  const page = header?.closest<HTMLElement>('[data-public-portal-search]');
  if (!content || !header || !page) return () => undefined;
  let frame = 0;
  let focusFrame = 0;
  const previousInert = viewport.inert;
  const previousHidden = viewport.getAttribute('aria-hidden');
  const update = () => {
    frame = 0;
    if (page.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit')) return;
    const height = content.offsetHeight;
    const top = parseFloat(getComputedStyle(header).top) || 0;
    const collapse = Math.min(height, Math.max(0, top - page.getBoundingClientRect().top));
    header.style.setProperty('--portal-heading-height', `${height}px`);
    header.style.setProperty('--portal-heading-collapse', `${collapse}px`);
    header.style.setProperty('--portal-heading-opacity', height ? `${1 - collapse / height}` : '0');
    header.dataset.portalHeadingCollapse = '';
    const hidden = height > 0 && collapse >= height;
    viewport.inert = hidden;
    if (hidden) viewport.setAttribute('aria-hidden', 'true');
    else viewport.removeAttribute('aria-hidden');
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
  const revealKeyboardControl = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
    const bounds = viewport.getBoundingClientRect(), control = target.getBoundingClientRect();
    if (control.top >= bounds.top && control.bottom <= bounds.bottom) return;
    cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(() => {
      focusFrame = 0;
      // Reveal after the browser finishes its own keyboard focus scrolling.
      if (!target.matches(':focus-visible')) return;
      page.scrollIntoView({ block: 'start', behavior: 'instant' });
      schedule();
    });
  };
  update();
  const observer = new ResizeObserver(schedule);
  observer.observe(content);
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule);
  viewport.addEventListener('focusin', revealKeyboardControl);
  return () => {
    cancelAnimationFrame(frame);
    cancelAnimationFrame(focusFrame);
    observer.disconnect();
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', schedule);
    viewport.removeEventListener('focusin', revealKeyboardControl);
    delete header.dataset.portalHeadingCollapse;
    for (const name of ['--portal-heading-height', '--portal-heading-collapse', '--portal-heading-opacity']) header.style.removeProperty(name);
    viewport.inert = previousInert;
    if (previousHidden === null) viewport.removeAttribute('aria-hidden');
    else viewport.setAttribute('aria-hidden', previousHidden);
  };
}
