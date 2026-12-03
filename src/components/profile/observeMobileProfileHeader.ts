/** Keep the document's flow height constant while its sticky header contracts. */
export function observeMobileProfileHeader(viewport: HTMLElement): () => void {
  const content = viewport.firstElementChild as HTMLElement | null;
  const header = viewport.closest<HTMLElement>('.profile-header-region');
  const profile = header?.closest<HTMLElement>('[data-profile-page]');
  if (!content || !header || !profile) return () => undefined;
  const stopTopBoundary = observeMobileProfileTopBoundary(profile, header);
  if (profile.hasAttribute('data-mobile-visitor-header')) {
    const leading = header.querySelector<HTMLElement>('[data-mobile-profile-leading-controls]');
    const leadingContent = leading?.firstElementChild as HTMLElement | null;
    const tabs = header.querySelector<HTMLElement>('[data-mobile-profile-tabs-viewport]');
    const tabsContent = tabs?.firstElementChild as HTMLElement | null;
    const identity = header.querySelector<HTMLElement>('.profile-identity-main');
    const avatar = identity?.querySelector<HTMLElement>('.profile-identity-avatar');
    if (leading && leadingContent && tabs && tabsContent && identity && avatar) {
      const stopVisitor = observeMobileVisitorProfileHeader(viewport, content, header, profile, leading, leadingContent, tabs, tabsContent, identity, avatar);
      return () => { stopTopBoundary(); stopVisitor(); };
    }
  }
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
    stopTopBoundary();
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

/** Repair only an invalid document offset after the native gesture has ended. */
function observeMobileProfileTopBoundary(profile: HTMLElement, header: HTMLElement): () => void {
  const mobileShell = '.codex-shell[data-presentation="mobile"]';
  const shell = profile.closest<HTMLElement>(mobileShell);
  if (!profile.isConnected || !shell || shell.matches('[data-public-portfolio], .shared-portalink-shell')) return () => undefined;
  let stopped = false;
  const repair = (event: Event) => {
    if (stopped || event.target !== document || !profile.isConnected || !header.isConnected || !shell.isConnected
      || profile.closest(mobileShell) !== shell || shell.matches('[data-public-portfolio], .shared-portalink-shell')
      || header.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit, [data-profile-pulling]')
      || header.matches('.hidden, [hidden], [data-mobile-project-header-preview]')
      || profile.querySelector(':scope > #profile-content[data-mobile-project-selected]')
      || document.querySelector('[aria-modal="true"], dialog[open]')
      || Math.abs((window.visualViewport?.scale ?? 1) - 1) > 0.01) return;
    const layer = profile.closest<HTMLElement>('.app-screen-layer.screen-active');
    if (!layer || layer.hasAttribute('data-mobile-screen-retained')) return;
    const documentTop = document.scrollingElement?.scrollTop ?? 0;
    if (window.scrollY < -1 || documentTop < -1) window.scrollTo({ top: 0, behavior: 'instant' });
  };
  document.addEventListener('scrollend', repair, { passive: true });
  return () => { stopped = true; document.removeEventListener('scrollend', repair); };
}

/** Collapse the visitor's controls around one persistent identity footprint. */
function observeMobileVisitorProfileHeader(
  viewport: HTMLElement,
  content: HTMLElement,
  header: HTMLElement,
  profile: HTMLElement,
  leading: HTMLElement,
  leadingContent: HTMLElement,
  tabs: HTMLElement,
  tabsContent: HTMLElement,
  identity: HTMLElement,
  avatar: HTMLElement,
): () => void {
  let frame = 0;
  let focusFrame = 0;
  let stopped = false;
  const state = new Map<HTMLElement, { inert: boolean; hidden: string | null; controlsHidden: string | null }>();
  const previousMarkers = {
    mobileProfileCollapse: header.dataset.mobileProfileCollapse,
    mobileProfileContracting: header.dataset.mobileProfileContracting,
    mobileVisitorProfileCollapse: header.dataset.mobileVisitorProfileCollapse,
  };
  const properties = [
    '--profile-leading-height', '--profile-leading-collapse',
    '--profile-tabs-height', '--profile-tabs-collapse',
    '--profile-details-height', '--profile-details-collapse', '--profile-details-opacity',
    '--profile-controls-collapse', '--profile-controls-progress',
  ];
  const previousProperties = properties.map(property => ({
    property,
    value: header.style.getPropertyValue(property),
    priority: header.style.getPropertyPriority(property),
  }));
  const restoreAttribute = (element: HTMLElement, name: string, value: string | null) => {
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  };
  const remember = (element: HTMLElement) => {
    const previous = state.get(element);
    if (previous) return previous;
    const initial = {
      inert: element.inert,
      hidden: element.getAttribute('aria-hidden'),
      controlsHidden: element.getAttribute('data-mobile-profile-controls-hidden'),
    };
    state.set(element, initial);
    return initial;
  };
  const regions = () => {
    const menu = identity.querySelector<HTMLElement>('[data-inline-screen-actions]');
    return menu ? [leading, tabs, viewport, menu] : [leading, tabs, viewport];
  };
  const inactive = () => Boolean(profile.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit'));
  const observed = new Set<HTMLElement>();
  const observer = new ResizeObserver(() => schedule());
  const observeNaturalContent = () => {
    const natural = new Set([leadingContent, content, tabsContent, avatar]);
    const heading = identity.querySelector<HTMLElement>('h1');
    const location = identity.querySelector<HTMLElement>('.profile-identity-copy > p');
    if (heading) natural.add(heading);
    if (location) natural.add(location);
    for (const element of observed) if (!natural.has(element)) {
      observer.unobserve(element);
      observed.delete(element);
    }
    for (const element of natural) if (!observed.has(element)) {
      observer.observe(element);
      observed.add(element);
    }
  };
  const update = () => {
    frame = 0;
    if (stopped || inactive()) return;
    observeNaturalContent();
    const leadingHeight = leadingContent.offsetHeight;
    const detailsHeight = content.offsetHeight;
    const tabsHeight = tabsContent.offsetHeight;
    const nameCityHeight = Math.max(0, tabs.getBoundingClientRect().top - identity.getBoundingClientRect().top);
    const avatarHeight = avatar.offsetHeight;
    const expandedIdentityHeight = Math.max(avatarHeight, nameCityHeight + tabsHeight);
    const compactIdentityHeight = Math.max(avatarHeight, nameCityHeight);
    const distance = leadingHeight + detailsHeight + expandedIdentityHeight - compactIdentityHeight;
    const top = parseFloat(getComputedStyle(header).top) || 0;
    const scroll = Math.max(0, top - profile.getBoundingClientRect().top);
    const progress = distance > 0 ? Math.min(1, scroll / distance) : 0;
    const leadingCollapse = leadingHeight * progress;
    const tabsCollapse = tabsHeight * progress;
    const detailsCollapse = detailsHeight * progress;
    const identityCollapse = expandedIdentityHeight - Math.max(avatarHeight, nameCityHeight + tabsHeight - tabsCollapse);
    const values: Record<string, number> = {
      '--profile-leading-height': leadingHeight,
      '--profile-leading-collapse': leadingCollapse,
      '--profile-tabs-height': tabsHeight,
      '--profile-tabs-collapse': tabsCollapse,
      '--profile-details-height': detailsHeight,
      '--profile-details-collapse': detailsCollapse,
      '--profile-controls-collapse': leadingCollapse + detailsCollapse + identityCollapse,
    };
    for (const [property, value] of Object.entries(values)) header.style.setProperty(property, `${value}px`);
    header.style.setProperty('--profile-controls-progress', `${progress}`);
    header.style.setProperty('--profile-details-opacity', `${1 - progress}`);
    header.dataset.mobileProfileCollapse = '';
    header.dataset.mobileVisitorProfileCollapse = '';
    if (progress > 0) header.dataset.mobileProfileContracting = '';
    else delete header.dataset.mobileProfileContracting;
    const hidden = progress >= 1;
    for (const region of regions()) {
      const previous = remember(region);
      region.inert = hidden || previous.inert;
      if (hidden) {
        region.setAttribute('aria-hidden', 'true');
        region.setAttribute('data-mobile-profile-controls-hidden', '');
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && region.contains(focused)) focused.blur();
      } else {
        restoreAttribute(region, 'aria-hidden', previous.hidden);
        restoreAttribute(region, 'data-mobile-profile-controls-hidden', previous.controlsHidden);
      }
    }
  };
  const schedule = () => { if (!stopped && !frame) frame = requestAnimationFrame(update); };
  const revealKeyboardControl = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
    const region = regions().find(element => element.contains(target));
    if (!region) return;
    const bounds = region.getBoundingClientRect(), control = target.getBoundingClientRect();
    if (control.top >= bounds.top && control.bottom <= bounds.bottom) return;
    cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(() => {
      focusFrame = 0;
      if (stopped || inactive() || !target.matches(':focus-visible')) return;
      profile.scrollIntoView({ block: 'start', behavior: 'instant' });
      schedule();
    });
  };
  const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule);
  mutations?.observe(identity, { childList: true, subtree: true });
  update();
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule);
  header.addEventListener('focusin', revealKeyboardControl);
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    cancelAnimationFrame(focusFrame);
    observer.disconnect();
    mutations?.disconnect();
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', schedule);
    header.removeEventListener('focusin', revealKeyboardControl);
    for (const { property, value, priority } of previousProperties) {
      if (value) header.style.setProperty(property, value, priority);
      else header.style.removeProperty(property);
    }
    for (const [marker, value] of Object.entries(previousMarkers)) {
      if (value === undefined) delete header.dataset[marker];
      else header.dataset[marker] = value;
    }
    for (const [region, previous] of state) {
      region.inert = previous.inert;
      restoreAttribute(region, 'aria-hidden', previous.hidden);
      restoreAttribute(region, 'data-mobile-profile-controls-hidden', previous.controlsHidden);
    }
  };
}
