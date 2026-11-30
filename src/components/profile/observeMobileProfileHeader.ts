/** Keep the document's flow height constant while its sticky header contracts. */
export function observeMobileProfileHeader(viewport: HTMLElement): () => void {
  const content = viewport.firstElementChild as HTMLElement | null;
  const header = viewport.closest<HTMLElement>('.profile-header-region');
  const profile = header?.closest<HTMLElement>('[data-profile-page]');
  if (!content || !header || !profile) return () => undefined;
  let frame = 0;
  const previousInert = viewport.inert;
  const previousHidden = viewport.getAttribute('aria-hidden');
  const update = () => {
    frame = 0;
    if (profile.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit')) return;
    const height = content.offsetHeight;
    const top = parseFloat(getComputedStyle(header).top) || 0;
    const collapse = Math.min(height, Math.max(0, top - profile.getBoundingClientRect().top));
    header.style.setProperty('--profile-details-height', `${height}px`);
    header.style.setProperty('--profile-details-collapse', `${collapse}px`);
    header.style.setProperty('--profile-details-opacity', height ? `${1 - collapse / height}` : '0');
    header.dataset.mobileProfileCollapse = '';
    if (collapse > 0) header.dataset.mobileProfileContracting = '';
    else delete header.dataset.mobileProfileContracting;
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
    profile.scrollIntoView({ block: 'start', behavior: 'instant' });
    schedule();
  };
  update();
  const observer = new ResizeObserver(schedule);
  observer.observe(content);
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule);
  viewport.addEventListener('focusin', revealKeyboardControl);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', schedule);
    viewport.removeEventListener('focusin', revealKeyboardControl);
    delete header.dataset.mobileProfileCollapse;
    delete header.dataset.mobileProfileContracting;
    for (const property of ['--profile-details-height', '--profile-details-collapse', '--profile-details-opacity']) header.style.removeProperty(property);
    viewport.inert = previousInert;
    if (previousHidden === null) viewport.removeAttribute('aria-hidden');
    else viewport.setAttribute('aria-hidden', previousHidden);
  };
}
