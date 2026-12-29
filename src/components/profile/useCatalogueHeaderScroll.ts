import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { CATALOGUE_COLLAPSE_DISTANCE, CATALOGUE_COMPACT_FLOW, CATALOGUE_HEADER_CLEARANCE,
  catalogueHeaderCanCollapse, catalogueHeaderFlow, catalogueHeaderPhases, catalogueHeaderProgress, catalogueHeaderPaintProgress } from './catalogueHeaderScroll';

type Options = { profile: HTMLElement; header: HTMLElement; content: HTMLElement; viewKey: string };
type Controller = { prepareViewChange: () => void; changeView: (key: string) => void; scrollToTop: () => void; destroy: () => void };

/** Shared DOM lifecycle: scrolling does not set React state. */
export function observeCatalogueHeaderScroll({ profile, header, content, viewKey }: Options): Controller {
  const doc = profile.ownerDocument;
  const view = doc.defaultView;
  if (!view) {
    const noop = () => undefined;
    return { prepareViewChange: noop, changeView: noop, scrollToTop: noop, destroy: noop };
  }
  const win = view;
  let owner: HTMLElement | null = profile;
  while (owner && !/(auto|scroll|overlay)/.test(win.getComputedStyle(owner).overflowY)) owner = owner.parentElement;
  const scrollTarget = owner ?? win;
  const expanded = header.querySelector<HTMLElement>('[data-catalogue-header-expanded]');
  const bar = header.querySelector<HTMLElement>('[data-catalogue-header-bar]');
  const links = header.querySelector<HTMLElement>('[data-catalogue-scroll-links]');
  const focusActors = header.querySelector<HTMLElement>('[data-catalogue-combined-actors]') ?? links;
  const topButtons = [...header.querySelectorAll<HTMLButtonElement>('[data-catalogue-scroll-top]')];
  const originalButtons = topButtons.map(button => ({ button, disabled: button.disabled, tabIndex: button.tabIndex, ariaHidden: button.getAttribute('aria-hidden') }));
  const originalInert = links?.inert ?? false;
  const avatar = header.querySelector<HTMLButtonElement>('[data-catalogue-avatar-top]');
  const location = header.querySelector<HTMLElement>('[data-catalogue-header-location]');
  const savedAttributes = [avatar, location].filter((item): item is HTMLElement => Boolean(item)).map(element => ({
    element, attributes: ['aria-label', 'aria-haspopup', 'aria-expanded', 'aria-hidden', 'title'].map(name => [name, element.getAttribute(name)] as const),
  }));
  let avatarCompact = false;
  let locationHidden = false;
  function captureAttributes(element: HTMLElement) {
    const saved = savedAttributes.find(item => item.element === element);
    if (saved) saved.attributes = saved.attributes.map(([name]) => [name, element.getAttribute(name)] as const);
  }
  function restoreAttributes(element: HTMLElement) {
    const saved = savedAttributes.find(item => item.element === element);
    for (const [name, value] of saved?.attributes ?? []) { if (value === null) element.removeAttribute(name); else element.setAttribute(name, value); }
  }
  const phaseProperties = ['--catalogue-collapse-progress', '--catalogue-location-opacity', '--catalogue-gap-close', '--catalogue-links-opacity', '--catalogue-links-right-stage'];
  const savedStyles: { element: HTMLElement; property: string; value: string; priority: string }[] = [];
  function remember(element: HTMLElement, properties: string[]) {
    for (const property of properties) savedStyles.push({ element, property, value: element.style.getPropertyValue(property), priority: element.style.getPropertyPriority(property) });
  }
  remember(header, [...phaseProperties, '--catalogue-flow-progress']);
  remember(profile, ['--catalogue-collapse-progress', '--catalogue-flow-progress', 'overflow-anchor', 'min-height']);
  remember(content, ['padding-top']);
  const anchorOwner = owner ?? doc.documentElement;
  if (anchorOwner !== profile) remember(anchorOwner, ['overflow-anchor']);
  profile.style.setProperty('overflow-anchor', 'none');
  anchorOwner.style.setProperty('overflow-anchor', 'none');
  const savedData = ['collapseEnabled', 'collapsed', 'catalogueHeaderCarry', 'catalogueReducedMotion'].map(key => [key, header.dataset[key]] as const);
  const motionPreference = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const basePadding = parseFloat(win.getComputedStyle(content).paddingTop) || 0;
  const originalPadding = content.style.getPropertyValue('padding-top');
  const originalMinHeight = profile.style.getPropertyValue('min-height');
  const originalPaddingPriority = content.style.getPropertyPriority('padding-top');
  const originalMinHeightPriority = profile.style.getPropertyPriority('min-height');
  let currentKey = viewKey;
  let eligible = false;
  let progress = 0;
  let paintedProgress = 0;
  let carry = false;
  let carryAnchor: number | null = null;
  let pendingProgress: number | null = null;
  let frame: number | null = null;
  let destroyed = false;
  let focusTarget: HTMLElement | null = null;
  let lastFocusedLink: HTMLElement | null = null;
  let lastLinkStage = 0;

  const viewportTop = () => owner ? owner.getBoundingClientRect().top + owner.clientTop : 0;
  const viewportHeight = () => owner?.clientHeight ?? (doc.documentElement.clientHeight || win.innerHeight);
  const scrollTop = () => owner ? owner.scrollTop : win.scrollY;
  const profileOffset = () => profile.getBoundingClientRect().top + scrollTop() - viewportTop();
  const localScroll = () => Math.max(0, scrollTop() - profileOffset());
  const visible = () => !profile.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit') && profile.getBoundingClientRect().width > 0;
  const expandedFlow = () => Math.max(CATALOGUE_COMPACT_FLOW,
    parseFloat(win.getComputedStyle(header).getPropertyValue('--catalogue-expanded-height')) || (expanded?.offsetHeight ?? header.offsetHeight) + 36);

  function writeLocalScroll(top: number) {
    const next = Math.max(0, profileOffset() + top);
    if (owner) owner.scrollTo({ top: next, behavior: 'auto' });
    else win.scrollTo({ top: next, behavior: 'auto' });
  }
  function restoreCarryStyles() {
    if (originalPadding) content.style.setProperty('padding-top', originalPadding, originalPaddingPriority);
    else content.style.removeProperty('padding-top');
    if (originalMinHeight) profile.style.setProperty('min-height', originalMinHeight, originalMinHeightPriority);
    else profile.style.removeProperty('min-height');
  }
  function applyProgress(next: number) {
    progress = next;
    const reduce = motionPreference?.matches === true || Boolean(profile.closest('.reduce-motion, .app-viewport--reduce-motion'));
    paintedProgress = catalogueHeaderPaintProgress(progress, reduce);
    const phases = catalogueHeaderPhases(paintedProgress);
    const active = doc.activeElement;
    const protectedLink = focusActors && active instanceof win.HTMLElement && (focusActors.contains(active)
      || Boolean(lastFocusedLink && active.closest('[role="dialog"], [aria-modal="true"]')));
    if (protectedLink && phases.linksOpacity < 0.001) {
      phases.linksOpacity = 1;
      phases.linksRightStage = lastLinkStage;
    } else if (phases.linksOpacity >= 0.001) lastLinkStage = phases.linksRightStage;
    const values = [paintedProgress, phases.locationOpacity, phases.gapClose, phases.linksOpacity, phases.linksRightStage];
    phaseProperties.forEach((property, index) => header.style.setProperty(property, String(values[index])));
    header.style.setProperty('--catalogue-flow-progress', String(progress));
    profile.style.setProperty('--catalogue-flow-progress', String(progress));
    profile.style.setProperty('--catalogue-collapse-progress', String(paintedProgress));
    header.dataset.collapseEnabled = String(eligible);
    header.dataset.collapsed = String(paintedProgress >= 1);
    header.dataset.catalogueReducedMotion = String(reduce);
    header.dataset.catalogueHeaderCarry = String(carry);
    for (const button of topButtons) {
      button.disabled = paintedProgress < 1; button.tabIndex = paintedProgress >= 1 ? 0 : -1;
      if (paintedProgress < 1) button.setAttribute('aria-hidden', 'true'); else button.removeAttribute('aria-hidden');
    }
    if (avatar) {
      if (paintedProgress >= 1) {
        if (!avatarCompact) captureAttributes(avatar);
        avatarCompact = true;
        avatar.setAttribute('aria-label', 'Back to top'); avatar.setAttribute('title', 'Back to top'); avatar.removeAttribute('aria-haspopup'); avatar.removeAttribute('aria-expanded');
      } else if (avatarCompact) { restoreAttributes(avatar); avatarCompact = false; }
    }
    if (location) {
      if (phases.locationOpacity < 0.001) {
        if (!locationHidden) captureAttributes(location);
        locationHidden = true; location.setAttribute('aria-hidden', 'true');
      } else if (locationHidden) { restoreAttributes(location); locationHidden = false; }
    }
    if (links) links.inert = originalInert || phases.linksOpacity < 0.001;
    if (carry) {
      const padding = CATALOGUE_COLLAPSE_DISTANCE * progress;
      content.style.setProperty('padding-top', `${basePadding + padding}px`);
      profile.style.setProperty('min-height', `${viewportHeight() + padding}px`);
    } else restoreCarryStyles();
  }
  function refresh() {
    if (destroyed || !visible()) return;
    let scroll = localScroll();
    // Lazy replacement and native focus/range clamping can reset the owner
    // after the tab commit. Hold the start until actual scroll intent.
    if (carry && carryAnchor !== null && Math.abs(scroll - carryAnchor) > 0.5) {
      applyProgress(carryAnchor / CATALOGUE_COLLAPSE_DISTANCE);
      writeLocalScroll(carryAnchor);
      scroll = localScroll();
    }
    if (carry && scroll <= 0.5) { carry = false; restoreCarryStyles(); }
    if (!carry) {
      const profileRect = profile.getBoundingClientRect();
      const contentExtent = content.getBoundingClientRect().top - profileRect.top + content.scrollHeight;
      eligible = catalogueHeaderCanCollapse(Math.max(profileRect.height, contentExtent), header.getBoundingClientRect().height, viewportHeight());
    }
    applyProgress(catalogueHeaderProgress(scroll, eligible));
  }
  function revealFocus() {
    const target = focusTarget;
    focusTarget = null;
    if (!target || !content.contains(target) || !visible()) return;
    const project = target.closest<HTMLElement>('[data-project-preview-cell]')
      ?? target.closest<HTMLElement>('.project-preview-card')
      ?? target.closest<HTMLElement>('[data-project-continuity-id]') ?? target;
    const bottom = viewportTop() + viewportHeight() - 8;
    const clearTop = () => Math.max(viewportTop(), (bar?.getBoundingClientRect().bottom ?? viewportTop()) + CATALOGUE_HEADER_CLEARANCE * paintedProgress);
    let bounds = project.getBoundingClientRect();
    if (bounds.top >= clearTop() && bounds.bottom <= bottom) return;
    const delta = bounds.top < clearTop() ? bounds.top - clearTop() : bounds.bottom - bottom;
    writeLocalScroll(Math.max(0, localScroll() + delta));
    refresh();
    bounds = project.getBoundingClientRect();
    if (bounds.top >= clearTop() - 1 && bounds.bottom <= bottom + 1) return;
    const fullTop = bounds.top + expandedFlow() - catalogueHeaderFlow(expandedFlow(), progress)
      - (carry ? CATALOGUE_COLLAPSE_DISTANCE * progress : 0) + localScroll();
    if (fullTop + bounds.height <= bottom && fullTop >= viewportTop()) {
      writeLocalScroll(0); refresh(); return;
    }
    if (eligible) {
      const oldFlow = catalogueHeaderFlow(expandedFlow(), progress);
      const oldPadding = carry ? CATALOGUE_COLLAPSE_DISTANCE * progress : 0;
      const desired = localScroll() + bounds.top - viewportTop() - oldFlow + CATALOGUE_COLLAPSE_DISTANCE - oldPadding;
      carry = true; applyProgress(1);
      writeLocalScroll(Math.max(CATALOGUE_COLLAPSE_DISTANCE, desired)); refresh();
    }
  }
  function schedule() {
    if (destroyed || frame !== null) return;
    frame = win.requestAnimationFrame(() => { frame = null; refresh(); revealFocus(); });
  }
  function onFocus(event: Event) {
    if (event.target instanceof win.HTMLElement) { carryAnchor = null; focusTarget = event.target as HTMLElement; schedule(); }
  }
  function onHeaderFocus(event: Event) {
    const target = event.target;
    if (!(target instanceof win.HTMLElement)) return;
    if (focusActors?.contains(target)) lastFocusedLink = target;
    else if (!target.closest('[role="dialog"], [aria-modal="true"]')) lastFocusedLink = null;
    captureNavigation(event);
    schedule();
  }
  function captureNavigation(event: Event) {
    const target = event.target;
    if (!(target instanceof win.HTMLElement)) return;
    const tab = target.closest('.journey-toggle button[aria-pressed="false"]');
    if (tab && header.contains(tab) && visible() && eligible && progress > 0) pendingProgress = progress;
  }
  function onScrollIntent(event: Event) {
    const target = event.target;
    if (!(target instanceof win.HTMLElement)) return;
    const scrollbar = event.type === 'pointerdown' && target === (owner ?? doc.documentElement);
    const viewportKey = event.type === 'keydown' && (target === doc.documentElement || target === doc.body);
    if (!scrollbar && !viewportKey && !(owner ? owner.contains(target) : profile.contains(target))) return;
    if (event.type === 'pointerdown' && target !== (owner ?? doc.documentElement)) return;
    if (event.type === 'keydown') {
      const key = (event as KeyboardEvent).key;
      if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(key)) return;
      if (target.closest('input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]') || (key === ' ' && target.closest('button'))) return;
    }
    carryAnchor = null;
    pendingProgress = null;
  }
  scrollTarget.addEventListener('scroll', schedule, { passive: true });
  win.addEventListener('resize', schedule);
  motionPreference?.addEventListener('change', schedule);
  content.addEventListener('focusin', onFocus);
  content.addEventListener('load', schedule, true);
  doc.addEventListener('focusin', onHeaderFocus);
  header.addEventListener('pointerdown', captureNavigation, true);
  for (const name of ['wheel', 'touchmove', 'keydown', 'pointerdown']) doc.addEventListener(name, onScrollIntent, { capture: true, passive: true });
  const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
  for (const element of [profile, header, content, expanded]) if (element) resize?.observe(element);
  const mutation = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null;
  mutation?.observe(content, { childList: true, subtree: true });
  const preferenceChanges = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null;
  for (let ancestor: HTMLElement | null = profile; ancestor; ancestor = ancestor.parentElement) preferenceChanges?.observe(ancestor, { attributes: true, attributeFilter: ['class'] });
  refresh();
  return {
    prepareViewChange() { refresh(); pendingProgress ??= visible() && eligible && progress > 0 ? progress : null; },
    changeView(key: string) {
      if (key === currentKey) return;
      currentKey = key;
      if (!visible()) { pendingProgress = null; return; }
      const previous = pendingProgress ?? (eligible && progress > 0 ? progress : null);
      pendingProgress = null;
      if (previous !== null) {
        carryAnchor = CATALOGUE_COLLAPSE_DISTANCE * previous;
        carry = true; eligible = true; applyProgress(previous);
        writeLocalScroll(carryAnchor);
      }
      refresh();
    },
    scrollToTop() { if (visible()) { carryAnchor = null; pendingProgress = null; writeLocalScroll(0); refresh(); } },
    destroy() {
      destroyed = true;
      if (frame !== null) win.cancelAnimationFrame(frame);
      scrollTarget.removeEventListener('scroll', schedule);
      win.removeEventListener('resize', schedule);
      motionPreference?.removeEventListener('change', schedule);
      content.removeEventListener('focusin', onFocus);
      content.removeEventListener('load', schedule, true);
      doc.removeEventListener('focusin', onHeaderFocus);
      header.removeEventListener('pointerdown', captureNavigation, true);
      for (const name of ['wheel', 'touchmove', 'keydown', 'pointerdown']) doc.removeEventListener(name, onScrollIntent, true);
      resize?.disconnect(); mutation?.disconnect(); preferenceChanges?.disconnect();
      for (const { element, property, value, priority } of savedStyles) {
        if (value) element.style.setProperty(property, value, priority); else element.style.removeProperty(property);
      }
      for (const [key, value] of savedData) { if (value === undefined) delete header.dataset[key]; else header.dataset[key] = value; }
      for (const { button, disabled, tabIndex, ariaHidden } of originalButtons) {
        button.disabled = disabled; button.tabIndex = tabIndex;
        if (ariaHidden === null) button.removeAttribute('aria-hidden'); else button.setAttribute('aria-hidden', ariaHidden);
      }
      if (avatar && avatarCompact) restoreAttributes(avatar);
      if (location && locationHidden) restoreAttributes(location);
      if (links) links.inert = originalInert;
    },
  };
}

export function useCatalogueHeaderScroll({ profileRef, headerRef, contentRef, enabled, scope, viewKey }: {
  profileRef: RefObject<HTMLElement>; headerRef: RefObject<HTMLDivElement>; contentRef: RefObject<HTMLElement>;
  enabled: boolean; scope: string; viewKey: string;
}) {
  const controller = useRef<Controller | null>(null);
  const keyRef = useRef(viewKey);
  keyRef.current = viewKey;
  useLayoutEffect(() => {
    if (!enabled || !profileRef.current || !headerRef.current || !contentRef.current) return;
    const current = observeCatalogueHeaderScroll({ profile: profileRef.current, header: headerRef.current, content: contentRef.current, viewKey: keyRef.current });
    controller.current = current;
    return () => { current.destroy(); if (controller.current === current) controller.current = null; };
  }, [enabled, scope, profileRef, headerRef, contentRef]);
  useLayoutEffect(() => { controller.current?.changeView(viewKey); }, [viewKey]);
  const prepareViewChange = useCallback(() => controller.current?.prepareViewChange(), []);
  const onScrollToTop = useCallback(() => controller.current?.scrollToTop(), []);
  return { prepareViewChange, onScrollToTop };
}
