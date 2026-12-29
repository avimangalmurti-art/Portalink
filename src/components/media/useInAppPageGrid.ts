import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { beginContentPinch, touchMidpoint, type ContentPinchMotion } from './contentPinchMotion';
import { animateInAppGridChange, captureActivatedInAppGridSnapshot, captureInAppGridSnapshot, restoreInAppGridAnchor, type GridPoint, type InAppGridSnapshot } from './inAppPageGridAnchor';
import { motionMs } from '../../presentation/motion/motion';
import { projectPageSelector } from './projectPageScroll';

export const IN_APP_GRID_MAX_COLUMNS = 6;
/** A view preference yields before a page becomes approximately narrower than 120 CSS pixels. */
export const IN_APP_GRID_MIN_PAGE_WIDTH = 120;
export const normalizeInAppGridColumns = (value: number) => Math.min(IN_APP_GRID_MAX_COLUMNS, Math.max(1, Math.round(Number.isFinite(value) ? value : 1)));
export const defaultInAppGridColumns = (width: number) => width <= 0 || width >= 750 ? 3 : width >= 480 ? 2 : 1;
export const inAppGridCapacity = (width: number) => width <= 0 ? IN_APP_GRID_MAX_COLUMNS
  : Math.min(IN_APP_GRID_MAX_COLUMNS, Math.max(1, Math.floor(width / IN_APP_GRID_MIN_PAGE_WIDTH)));
export const effectiveInAppGridColumns = (width: number, requested: number | null) =>
  Math.min(inAppGridCapacity(width), requested === null ? defaultInAppGridColumns(width) : normalizeInAppGridColumns(requested));

const controlSelector = 'button, a, input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]';
const isControl = (target: EventTarget | null) => Boolean((target as HTMLElement | null)?.closest?.(controlSelector));
const hasFocusedPage = (surface: HTMLElement | null) => Boolean(surface?.querySelector('[data-focused-page-scroll], [data-mobile-focused-view]'));
const anchorAttributes = ['data-in-app-anchor-attachment', 'data-in-app-anchor-part', 'data-in-app-anchor-page'] as const;
const clearPreferredPage = (surface: HTMLElement | null) => anchorAttributes.forEach(name => surface?.removeAttribute(name));
const preferPage = (snapshot: InAppGridSnapshot) => {
  const { surface, attachmentId, partId, pageNumber } = snapshot.anchor;
  surface.setAttribute(anchorAttributes[0], attachmentId);
  surface.setAttribute(anchorAttributes[1], partId);
  surface.setAttribute(anchorAttributes[2], String(pageNumber));
};
const distance = (touches: TouchList) => touches.length === 2
  ? Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY) : 0;
type Pinch = { source: 'touch' | 'gesture'; startDistance: number; base: number; next: number; origin: GridPoint; point: GridPoint; motion: ContentPinchMotion | null; snapshot: InAppGridSnapshot | null };
type NativeGesture = Event & { scale: number; clientX?: number; clientY?: number };

/** One mounted project owns its temporary grid choice; no design or browser storage is written. */
export function useInAppPageGrid({ surfaceRef, projectId, enabled, focused, active, screenActive = true }: {
  surfaceRef: RefObject<HTMLElement | null>; projectId: string; enabled: boolean; focused: boolean; active: boolean; screenActive?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [choice, setChoice] = useState<{ projectId: string; requested: number | null }>(() => ({ projectId, requested: null }));
  const requestedColumns = screenActive && choice.projectId === projectId ? choice.requested : null;
  const columns = effectiveInAppGridColumns(width, requestedColumns);
  const current = useRef({ width, projectId, requested: requestedColumns, columns, enabled, focused, active });
  current.current = { width, projectId, requested: requestedColumns, columns, enabled, focused, active };
  const pending = useRef<{ projectId: string; snapshot: InAppGridSnapshot } | null>(null);
  const baseline = useRef<InAppGridSnapshot | null>(null);
  const overviewReturn = useRef<{ projectId: string; snapshot: InAppGridSnapshot } | null>(null);
  const pausedForFocus = useRef(false);
  const restoreFrame = useRef<number | null>(null);
  const baselineFrame = useRef<number | null>(null);
  const stopAnimation = useRef<(() => void) | null>(null);
  const animationUntil = useRef(0);
  const pinch = useRef<Pinch | null>(null);

  const stopMotion = useCallback(() => {
    stopAnimation.current?.(); stopAnimation.current = null; animationUntil.current = 0;
  }, []);
  const cancelRestore = useCallback((clear = true) => {
    if (restoreFrame.current !== null) cancelAnimationFrame(restoreFrame.current);
    restoreFrame.current = null; pending.current = null;
    stopMotion();
    if (clear) clearPreferredPage(surfaceRef.current);
  }, [stopMotion, surfaceRef]);
  const remember = useCallback((snapshot: InAppGridSnapshot | null) => {
    const visual = performance.now() < animationUntil.current ? captureInAppGridSnapshot(surfaceRef.current) : null;
    cancelRestore(false);
    if (!snapshot) return;
    pending.current = { projectId: current.current.projectId, snapshot: visual ? { ...snapshot, pages: visual.pages } : snapshot };
    preferPage(snapshot);
  }, [cancelRestore, surfaceRef]);
  const saveOverview = useCallback(() => {
    if (current.current.focused || hasFocusedPage(surfaceRef.current)) return;
    const snapshot = captureInAppGridSnapshot(surfaceRef.current);
    if (snapshot) baseline.current = snapshot;
  }, [surfaceRef]);
  const saveActivatedPage = useCallback((target: EventTarget | null, point?: GridPoint) => {
    if (current.current.focused || hasFocusedPage(surfaceRef.current) || isControl(target)) return false;
    const snapshot = captureActivatedInAppGridSnapshot(surfaceRef.current, target, point);
    if (!snapshot) return false;
    cancelRestore(false);
    baseline.current = snapshot;
    preferPage(snapshot);
    return true;
  }, [cancelRestore, surfaceRef]);
  const suspendOverview = useCallback(() => {
    if (!pausedForFocus.current) {
      const snapshot = pending.current?.snapshot ?? baseline.current;
      overviewReturn.current = snapshot ? { projectId: current.current.projectId, snapshot } : null;
      pausedForFocus.current = true;
    }
    if (baselineFrame.current !== null) cancelAnimationFrame(baselineFrame.current);
    baselineFrame.current = null;
    pinch.current?.motion?.cancel(); pinch.current = null;
    cancelRestore();
  }, [cancelRestore]);
  const resumeOverview = useCallback(() => {
    if (!pausedForFocus.current) return false;
    pausedForFocus.current = false;
    const saved = overviewReturn.current;
    overviewReturn.current = null;
    if (!saved || saved.projectId !== current.current.projectId) return false;
    remember(saved.snapshot);
    return true;
  }, [remember]);
  const adoptOverview = useCallback((page?: HTMLElement) => {
    // An explicitly returned reader page supersedes the pre-entry grid anchor.
    cancelRestore();
    overviewReturn.current = null;
    pausedForFocus.current = false;
    if (page && baselineFrame.current !== null) {
      cancelAnimationFrame(baselineFrame.current);
      baselineFrame.current = null;
    }
    const snapshot = page
      ? captureActivatedInAppGridSnapshot(surfaceRef.current, page) ?? captureInAppGridSnapshot(surfaceRef.current)
      : captureInAppGridSnapshot(surfaceRef.current);
    baseline.current = snapshot;
    if (page && snapshot) preferPage(snapshot);
  }, [cancelRestore, surfaceRef]);
  const change = useCallback((value: number, point?: GridPoint, snapshot?: InAppGridSnapshot | null) => {
    const state = current.current;
    const next = normalizeInAppGridColumns(value);
    if (!state.enabled || !state.active || state.focused || hasFocusedPage(surfaceRef.current) || state.requested === next) return;
    const effective = effectiveInAppGridColumns(state.width, next);
    if (effective !== state.columns) {
      const visual = captureInAppGridSnapshot(surfaceRef.current, point);
      stopMotion();
      // A painted transform is linear, so its fractional content point is also
      // the correct logical anchor when an unfinished animation is interrupted.
      const logical = snapshot ?? visual ?? captureInAppGridSnapshot(surfaceRef.current, point);
      remember(logical && visual ? { ...logical, pages: visual.pages } : logical);
    }
    state.requested = next; state.columns = effective;
    setChoice({ projectId: state.projectId, requested: next });
  }, [remember, stopMotion, surfaceRef]);

  useLayoutEffect(() => {
    setChoice(previous => screenActive && previous.projectId === projectId ? previous : { projectId, requested: null });
    baseline.current = null;
    overviewReturn.current = null; pausedForFocus.current = false;
    cancelRestore();
    return () => { pinch.current?.motion?.cancel(); pinch.current = null; cancelRestore(); };
  }, [projectId, screenActive, cancelRestore]);

  useLayoutEffect(() => {
    const state = current.current;
    if (!enabled || !active || !screenActive) { pinch.current?.motion?.cancel(); pinch.current = null; cancelRestore(); return; }
    // Child renderers expose focused DOM before their passive callback updates
    // the parent flag. Neither half of that handoff may replace the overview.
    if (focused || hasFocusedPage(surfaceRef.current)) { suspendOverview(); return; }
    resumeOverview();
    const request = pending.current;
    if (!request || request.projectId !== projectId) { baseline.current = captureInAppGridSnapshot(surfaceRef.current); return; }
    if (restoreFrame.current !== null) cancelAnimationFrame(restoreFrame.current);
    const apply = (from: InAppGridSnapshot) => {
      stopMotion();
      restoreInAppGridAnchor(request.snapshot.anchor);
      baseline.current = captureInAppGridSnapshot(surfaceRef.current);
      stopAnimation.current = animateInAppGridChange(from);
      animationUntil.current = performance.now() + motionMs('base');
    };
    apply(request.snapshot);
    // Apply before paint, then cover child layout effects with two bounded
    // frames. An interrupted FLIP starts from its current painted pose.
    let passes = 0;
    const restore = () => {
      restoreFrame.current = null;
      if (pending.current !== request || state.projectId !== current.current.projectId) return;
      if (current.current.focused || hasFocusedPage(surfaceRef.current)) { suspendOverview(); return; }
      const visual = captureInAppGridSnapshot(surfaceRef.current);
      apply(visual ? { ...request.snapshot, pages: visual.pages } : request.snapshot);
      if (++passes < 2) { restoreFrame.current = requestAnimationFrame(restore); return; }
      pending.current = null;
    };
    restoreFrame.current = requestAnimationFrame(restore);
  }, [columns, width, layoutRevision, projectId, enabled, active, focused, screenActive, cancelRestore, stopMotion, surfaceRef, suspendOverview, resumeOverview]);

  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !enabled || !active || !screenActive) return;
    let wheelDelta = 0, wheelDirection = 0, lastStep = -Infinity, suppressClickUntil = 0;
    let entryPointer: { id: number; page: HTMLElement; x: number; y: number } | null = null;
    let readyEntry: { page: HTMLElement; time: number } | null = null;
    const pageOf = (target: EventTarget | null) => isControl(target) ? null
      : (target as HTMLElement | null)?.closest?.<HTMLElement>(projectPageSelector) ?? null;
    const cancelEntry = () => { entryPointer = null; readyEntry = null; };
    const consume = (event: Event) => { if (event.cancelable) event.preventDefault(); event.stopPropagation(); };
    const scheduleBaseline = () => {
      if (current.current.focused || hasFocusedPage(surface)) { suspendOverview(); return; }
      if (pending.current || pinch.current || performance.now() < animationUntil.current || baselineFrame.current !== null) return;
      baselineFrame.current = requestAnimationFrame(() => {
        baselineFrame.current = null;
        if (current.current.focused || hasFocusedPage(surface)) { suspendOverview(); return; }
        if (!pending.current && !pinch.current) baseline.current = captureInAppGridSnapshot(surface);
      });
    };
    const userIntent = () => {
      cancelEntry();
      if (current.current.focused || hasFocusedPage(surface)) { suspendOverview(); return; }
      saveOverview(); cancelRestore(); scheduleBaseline();
    };
    const measure = (next = surface.clientWidth) => {
      const state = current.current;
      if (!Number.isFinite(next) || next <= 0 || Math.abs(next - state.width) < 0.5) return;
      if (!state.focused && !hasFocusedPage(surface)) remember(baseline.current ?? captureInAppGridSnapshot(surface));
      state.width = next;
      state.columns = effectiveInAppGridColumns(next, state.requested);
      setWidth(next);
    };
    const wheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.deltaY === 0) {
        wheelDelta = wheelDirection = 0;
        if (event.deltaX || event.deltaY) userIntent();
        return;
      }
      if (current.current.focused || hasFocusedPage(surface) || isControl(event.target)) return;
      consume(event);
      if (pinch.current) return;
      const direction = Math.sign(event.deltaY);
      if (direction !== wheelDirection) wheelDelta = 0;
      wheelDirection = direction;
      wheelDelta += event.deltaY * (event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 120 : 1);
      if (Math.abs(wheelDelta) < 24 || performance.now() - lastStep < 120) return;
      wheelDelta = 0; lastStep = performance.now();
      change(current.current.columns + direction, { x: event.clientX, y: event.clientY });
    };
    const start = (source: Pinch['source'], origin: GridPoint, startDistance = 1) => {
      pinch.current?.motion?.cancel();
      userIntent();
      pinch.current = { source, origin, point: origin, startDistance, base: current.current.columns,
        next: current.current.columns, snapshot: captureInAppGridSnapshot(surface, origin), motion: beginContentPinch(surface, origin, 'overview') };
    };
    const move = (ratio: number, point: GridPoint) => {
      const gesture = pinch.current;
      if (!gesture || !Number.isFinite(ratio) || ratio <= 0) return;
      gesture.point = point;
      gesture.next = normalizeInAppGridColumns(gesture.base / ratio);
      gesture.motion?.update(Math.min(gesture.base, Math.max(gesture.base / IN_APP_GRID_MAX_COLUMNS, ratio)), point);
    };
    const end = (cancelled = false) => {
      const gesture = pinch.current;
      pinch.current = null;
      if (!gesture) return;
      gesture.motion?.cancel();
      suppressClickUntil = performance.now() + 400;
      if (!cancelled && gesture.next !== gesture.base) {
        const snapshot = gesture.snapshot ? { ...gesture.snapshot, anchor: { ...gesture.snapshot.anchor, point: gesture.point } } : null;
        change(gesture.next, gesture.point, snapshot);
      }
      else scheduleBaseline();
    };
    const touchStart = (event: TouchEvent) => {
      if (current.current.focused || hasFocusedPage(surface) || isControl(event.target)) return;
      const length = distance(event.touches);
      if (event.touches.length !== 2 || length <= 0) {
        end(true);
        if (event.touches.length !== 1 || !entryPointer) userIntent();
        return;
      }
      consume(event); start('touch', touchMidpoint(event.touches), length);
    };
    const touchMove = (event: TouchEvent) => {
      if (pinch.current?.source !== 'touch') return;
      if (event.touches.length !== 2) { end(true); return; }
      consume(event);
      move(distance(event.touches) / pinch.current.startDistance, touchMidpoint(event.touches));
    };
    const touchEnd = (event: TouchEvent) => {
      if (pinch.current?.source !== 'touch' || event.type !== 'touchcancel' && event.touches.length >= 2) return;
      consume(event); end(event.type === 'touchcancel');
    };
    const gestureStart = (input: Event) => {
      const event = input as NativeGesture;
      if (current.current.focused || hasFocusedPage(surface) || isControl(event.target) || pinch.current?.source === 'touch') return;
      consume(event);
      const bounds = surface.getBoundingClientRect();
      start('gesture', { x: event.clientX ?? bounds.left + bounds.width / 2, y: event.clientY ?? bounds.top + Math.min(bounds.height, window.innerHeight) / 2 });
    };
    const gestureMove = (input: Event) => {
      const event = input as NativeGesture;
      if (pinch.current?.source !== 'gesture') return;
      consume(event); move(event.scale, { x: event.clientX ?? pinch.current.point.x, y: event.clientY ?? pinch.current.point.y });
    };
    const gestureEnd = (event: Event) => { if (pinch.current?.source === 'gesture') { consume(event); end(); } };
    const keyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || current.current.focused || hasFocusedPage(surface) || event.ctrlKey || event.metaKey || event.altKey || isControl(event.target)) return;
      if (!surface.contains(document.activeElement)) return;
      if ((event.key === 'Enter' || event.key === ' ') && saveActivatedPage(event.target)) return;
      const direction = event.key === '+' || event.key === '=' ? -1 : event.key === '-' || event.key === '_' ? 1 : 0;
      if (!direction) { userIntent(); return; }
      consume(event); change(current.current.columns + direction);
    };
    const pointerDown = (event: PointerEvent) => {
      if (!pinch.current && event.isPrimary) userIntent();
      const page = pageOf(event.target);
      entryPointer = event.isPrimary && event.button === 0 && page && surface.contains(page)
        ? { id: event.pointerId, page, x: event.clientX, y: event.clientY } : null;
      readyEntry = null;
    };
    const pointerMove = (event: PointerEvent) => {
      if (entryPointer?.id === event.pointerId && Math.hypot(event.clientX - entryPointer.x, event.clientY - entryPointer.y) > 8) cancelEntry();
    };
    const pointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && (pinch.current || performance.now() < suppressClickUntil)) { cancelEntry(); consume(event); return; }
      if (entryPointer?.id === event.pointerId && pageOf(event.target) === entryPointer.page
        && Math.hypot(event.clientX - entryPointer.x, event.clientY - entryPointer.y) <= 8) {
        readyEntry = { page: entryPointer.page, time: performance.now() };
      }
      entryPointer = null;
    };
    const click = (event: MouseEvent) => {
      if (event.detail > 0 && performance.now() < suppressClickUntil) consume(event);
      else if (!event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        const stationary = readyEntry !== null && readyEntry.page === pageOf(event.target) && performance.now() - readyEntry.time <= 700;
        if (event.detail === 0 || stationary) saveActivatedPage(event.target,
          event.detail === 0 ? undefined : { x: event.clientX, y: event.clientY });
      }
      readyEntry = null;
    };
    const options = { capture: true, passive: false } as const;
    surface.addEventListener('wheel', wheel, options);
    surface.addEventListener('touchstart', touchStart, options);
    surface.addEventListener('touchmove', touchMove, options);
    surface.addEventListener('touchend', touchEnd, options);
    surface.addEventListener('touchcancel', touchEnd, options);
    surface.addEventListener('gesturestart', gestureStart, options);
    surface.addEventListener('gesturechange', gestureMove, options);
    surface.addEventListener('gestureend', gestureEnd, options);
    surface.addEventListener('keydown', keyDown, true);
    surface.addEventListener('pointerdown', pointerDown, true);
    surface.addEventListener('pointermove', pointerMove, true);
    surface.addEventListener('pointerup', pointerUp, true);
    surface.addEventListener('pointercancel', cancelEntry, true);
    surface.addEventListener('click', click, true);
    const scrolled = () => { cancelEntry(); scheduleBaseline(); };
    surface.addEventListener('scroll', scrolled, { capture: true, passive: true });
    window.addEventListener('scroll', scheduleBaseline, { passive: true });
    const dimensions = new WeakMap<Element, { width: number; height: number }>();
    let observedPages = new Set<HTMLElement>();
    let viewport = { width: window.innerWidth, height: window.innerHeight };
    const restoreLayout = () => {
      if (current.current.focused || hasFocusedPage(surface)) { suspendOverview(); return; }
      if (resumeOverview()) { setLayoutRevision(value => value + 1); return; }
      if (pending.current) return;
      remember(baseline.current ?? captureInAppGridSnapshot(surface));
      if (pending.current) setLayoutRevision(value => value + 1);
    };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
      let changed = false;
      for (const entry of entries) {
        const target: Element = entry.target ?? surface;
        const next = { width: entry.contentRect.width, height: entry.contentRect.height };
        const previous = dimensions.get(target);
        dimensions.set(target, next);
        if (previous && (Math.abs(next.width - previous.width) >= 0.5 || Math.abs(next.height - previous.height) >= 0.5)) changed = true;
        if (target === surface) measure(surface.clientWidth);
      }
      if (changed) restoreLayout();
    });
    const watchPages = () => {
      const next = new Set(surface.querySelectorAll<HTMLElement>(projectPageSelector));
      let changed = false;
      for (const page of observedPages) if (!next.has(page)) { resize?.unobserve(page); changed = true; }
      for (const page of next) if (!observedPages.has(page)) { resize?.observe(page); changed = true; }
      observedPages = next;
      return changed;
    };
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
      if (watchPages()) restoreLayout();
    });
    const viewportResize = () => {
      if (viewport.width === window.innerWidth && viewport.height === window.innerHeight) return;
      viewport = { width: window.innerWidth, height: window.innerHeight };
      restoreLayout(); measure();
    };
    resize?.observe(surface); watchPages();
    mutations?.observe(surface, { childList: true, subtree: true });
    window.addEventListener('resize', viewportResize);
    measure(); scheduleBaseline();
    return () => {
      resize?.disconnect();
      mutations?.disconnect();
      window.removeEventListener('resize', viewportResize);
      for (const [name, callback] of [['wheel', wheel], ['touchstart', touchStart], ['touchmove', touchMove], ['touchend', touchEnd], ['touchcancel', touchEnd],
        ['gesturestart', gestureStart], ['gesturechange', gestureMove], ['gestureend', gestureEnd], ['keydown', keyDown], ['pointerdown', pointerDown], ['pointermove', pointerMove], ['pointerup', pointerUp], ['pointercancel', cancelEntry], ['click', click]] as const) {
        surface.removeEventListener(name, callback as EventListener, true);
      }
      surface.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('scroll', scheduleBaseline);
      if (baselineFrame.current !== null) cancelAnimationFrame(baselineFrame.current);
      baselineFrame.current = null;
      pinch.current?.motion?.cancel(); pinch.current = null;
      cancelRestore();
    };
  }, [enabled, active, screenActive, projectId, surfaceRef, change, remember, cancelRestore, saveOverview, saveActivatedPage, suspendOverview, resumeOverview]);

  return { columns, width, requestedColumns, adoptOverview };
}
