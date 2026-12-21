import { interruptNavigationMotion, motionEase, motionMs } from '../../presentation/motion/motion';
import { finishPullDismiss, preparePullSurface, revealPullUnderlay } from '../../presentation/mobile/pullDismissMotion';

export type ProjectBackSwipeUnderlay = { element: HTMLElement; x: number; y: number };
export type ProjectBackSwipeMotion = {
  update: (offset: number) => void;
  commit: (onBack: () => void, isCurrent?: () => boolean) => void;
  cancel: () => void;
  dispose: () => void;
};

let owner: ProjectBackSwipeMotion | null = null;

/** Move the current reader over an actual mounted predecessor; never invent one. */
export function createProjectBackSwipeMotion(surface: HTMLElement,
  getBackSwipeUnderlay?: () => ProjectBackSwipeUnderlay | null): ProjectBackSwipeMotion | null {
  const frame = surface.closest<HTMLElement>('.app-screen-layer[data-mobile-back-underlay]');
  const previousFrame = frame?.parentElement?.querySelector<HTMLElement>(':scope > .app-screen-layer[data-mobile-screen-underlay]');
  const local = previousFrame ? null : getBackSwipeUnderlay?.();
  const localReader = local ? surface.closest<HTMLElement>('[data-mobile-project-view]') : null;
  const underlay = previousFrame ?? local?.element;
  if (!surface.isConnected || !underlay?.isConnected || !previousFrame && !localReader?.isConnected) return null;
  const stillAvailable = () => {
    if (!surface.isConnected || !underlay.isConnected) return false;
    if (previousFrame) return Boolean(frame?.isConnected &&
      surface.closest('.app-screen-layer[data-mobile-back-underlay]') === frame &&
      frame.parentElement?.querySelector(':scope > .app-screen-layer[data-mobile-screen-underlay]') === underlay);
    const current = getBackSwipeUnderlay?.();
    return Boolean(localReader?.isConnected && surface.closest('[data-mobile-project-view]') === localReader &&
      current?.element === underlay && current.x === local?.x && current.y === local?.y);
  };
  if (!stillAvailable()) return null;
  // The vertical profile return owns its own interactive dismissal.
  if (document.documentElement.dataset.mobilePullDismiss && !owner) return null;
  owner?.dispose();

  let foreground: HTMLElement, restoreForeground: () => void;
  let placeholder: HTMLElement | null = null;
  const underlayScroll = { top: underlay.scrollTop, left: underlay.scrollLeft, inert: underlay.inert };
  if (previousFrame) {
    const prepared = preparePullSurface(surface);
    if (!stillAvailable() || prepared.surface !== frame) { prepared.restore(); return null; }
    foreground = prepared.surface;
    restoreForeground = prepared.restore;
  } else {
    interruptNavigationMotion();
    if (!stillAvailable()) return null;
    foreground = localReader as HTMLElement;
    const bounds = foreground.getBoundingClientRect();
    const scroll = { top: foreground.scrollTop, left: foreground.scrollLeft };
    placeholder = document.createElement('div');
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.style.height = `${bounds.height}px`;
    placeholder.style.width = `${bounds.width}px`;
    placeholder.style.flex = '0 0 auto';
    foreground.before(placeholder);
    foreground.setAttribute('data-reader-back-swipe-local', '');
    const viewportTop = window.visualViewport?.offsetTop ?? 0;
    foreground.scrollTop = scroll.top + Math.max(0, viewportTop - bounds.top);
    underlay.setAttribute('data-reader-back-swipe-underlay', '');
    underlay.scrollTop = local?.y ?? 0;
    underlay.scrollLeft = local?.x ?? 0;
    restoreForeground = () => {
      foreground.removeAttribute('data-reader-back-swipe-local');
      foreground.scrollTop = scroll.top; foreground.scrollLeft = scroll.left;
      placeholder?.remove(); placeholder = null;
      underlay.removeAttribute('data-reader-back-swipe-underlay');
    };
  }
  const savedOffset = foreground.style.getPropertyValue('--reader-back-swipe-offset');
  const savedPriority = foreground.style.getPropertyPriority('--reader-back-swipe-offset');
  const savedMarker = foreground.getAttribute('data-reader-back-swipe');
  const savedScrollOffset = foreground.style.getPropertyValue('--reader-back-swipe-scroll-y');
  const savedScrollPriority = foreground.style.getPropertyPriority('--reader-back-swipe-scroll-y');
  const content: Array<[HTMLElement, string | null]> = [];
  const frozenScroll = foreground.scrollTop;
  // A transformed scroller also scrolls its fixed reader buttons. Keep that
  // scroller at zero and offset only normal flow, so artwork retains its exact
  // reading point while fixed Back/counter/actions remain viewport anchored.
  for (const child of foreground.children) {
    if (!(child instanceof HTMLElement) || /^(fixed|absolute)$/.test(getComputedStyle(child).position)) continue;
    content.push([child, child.getAttribute('data-reader-back-swipe-content')]);
    child.setAttribute('data-reader-back-swipe-content', '');
  }
  foreground.style.setProperty('--reader-back-swipe-scroll-y', `${frozenScroll}px`);
  foreground.scrollTop = 0;
  let offset = 0, revision = 0, timer: number | undefined;
  let animation: Animation | undefined;
  let phase: 'tracking' | 'canceling' | 'committing' | 'committed' | 'disposed' = 'tracking';
  const current = () => owner === motion && phase !== 'disposed';
  const stopAnimation = () => {
    ++revision;
    const running = animation; animation = undefined;
    running?.cancel();
  };
  const dispose = () => {
    if (phase === 'disposed') return;
    const owned = owner === motion;
    phase = 'disposed'; stopAnimation(); window.clearTimeout(timer);
    content.forEach(([element, marker]) => {
      if (marker === null) element.removeAttribute('data-reader-back-swipe-content');
      else element.setAttribute('data-reader-back-swipe-content', marker);
    });
    if (savedScrollOffset) foreground.style.setProperty('--reader-back-swipe-scroll-y', savedScrollOffset, savedScrollPriority);
    else foreground.style.removeProperty('--reader-back-swipe-scroll-y');
    restoreForeground();
    if (savedMarker === null) foreground.removeAttribute('data-reader-back-swipe');
    else foreground.setAttribute('data-reader-back-swipe', savedMarker);
    if (savedOffset) foreground.style.setProperty('--reader-back-swipe-offset', savedOffset, savedPriority);
    else foreground.style.removeProperty('--reader-back-swipe-offset');
    underlay.scrollTop = underlayScroll.top; underlay.scrollLeft = underlayScroll.left; underlay.inert = underlayScroll.inert;
    if (owned) { owner = null; finishPullDismiss(); }
  };
  const animate = (destination: number, duration: number, easing: string, done: () => void) => {
    const version = ++revision;
    if (!duration || typeof foreground.animate !== 'function') { done(); return; }
    animation = foreground.animate([
      { transform: `translate3d(${offset}px, 0, 0)` },
      { transform: `translate3d(${destination}px, 0, 0)` },
    ], { duration, easing, fill: 'forwards' });
    void animation.finished.then(() => {
      if (current() && version === revision) done();
    }, () => { if (current() && version === revision) dispose(); });
  };
  const motion: ProjectBackSwipeMotion = {
    update(value) {
      if (!current() || phase !== 'tracking') return;
      if (!foreground.isConnected || !stillAvailable()) { dispose(); return; }
      offset = Number.isFinite(value) ? Math.max(0, Math.min(window.innerWidth, value)) : 0;
      foreground.style.setProperty('--reader-back-swipe-offset', `${offset}px`);
    },
    commit(onBack, isCurrent = () => true) {
      if (!current() || phase !== 'tracking') return;
      if (!foreground.isConnected || !stillAvailable()) { dispose(); return; }
      phase = 'committing';
      document.documentElement.dataset.mobilePullDismiss = 'committing';
      animate(window.innerWidth, motionMs('slow'), motionEase('exit'), () => {
        if (!isCurrent() || !foreground.isConnected || !stillAvailable()) { dispose(); return; }
        phase = 'committed';
        onBack();
        // A leave guard may reject Back. Return the still-active reader rather
        // than leaving it offscreen; a real navigation owns its own cleanup.
        if (current()) timer = window.setTimeout(() => {
          if (current() && isCurrent() && foreground.isConnected && !foreground.closest('.screen-exit, [inert], [aria-hidden="true"]')) dispose();
        }, 300);
      });
    },
    cancel() {
      if (!current() || phase !== 'tracking') return;
      phase = 'canceling';
      animate(0, motionMs('base'), motionEase(), dispose);
    },
    dispose,
  };
  owner = motion;
  underlay.inert = true;
  foreground.setAttribute('data-reader-back-swipe', '');
  foreground.style.setProperty('--reader-back-swipe-offset', '0px');
  revealPullUnderlay();
  if (!foreground.isConnected || !stillAvailable()) { dispose(); return null; }
  return motion;
}
