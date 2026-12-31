import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { readViewerMemory, updateViewerMemory } from './viewerMemory';
import { usePresentation } from '../../presentation/usePresentation';
import { beginContentPinch, touchMidpoint, type ContentPinchMotion } from './contentPinchMotion';
import { installOverviewPageTaps, installPageZoomEntry } from './pageZoomEntry';
import { inAppPageEntryCoolingDown } from './inAppPageEntry';

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const WHEEL_ZOOM_SENSITIVITY = 0.0022;
const WHEEL_EXIT_PULL = 56;
const PINCH_EXIT_THRESHOLD = 0.9;

type PendingZoomAnchor = {
  element: HTMLElement;
  viewportX: number;
  viewportY: number;
  contentX: number;
  contentY: number;
  scrollWidth: number;
  scrollHeight: number;
  clientPoint?: { x: number; y: number };
};

/**
 * Natural, control-free zoom for an isolated page.
 *
 * Trackpad pinches arrive as modified wheel input, while ordinary mouse-wheel
 * and two-finger vertical movement arrive without a modifier. Only the former
 * is captured for zoom. Plain vertical movement remains native scrolling; at
 * the fitted size it also releases the isolated page back to the page overview.
 * Touchscreen pinch remains a two-touch gesture.
 */
export function useSinglePageZoom({
  surfaceRef,
  active,
  onEnter,
  entryReady = true,
  inlineOverviewZoom = true,
  overviewGesturesDisabled = false,
  stayFocused = false,
  openedPage = false,
  onExit,
  memoryKey,
  doubleTapRef,
  preserveClientPoint
}: {
  surfaceRef: RefObject<HTMLElement | null>;
  active: boolean;
  onEnter?: (pageNumber: number, zoom?: number) => void;
  entryReady?: boolean;
  /** Flattened ordered parts enter focused zoom instead of sizing a boxless wrapper. */
  inlineOverviewZoom?: boolean;
  /** The in-app grid owns overview taps and density; focused zoom remains here. */
  overviewGesturesDisabled?: boolean;
  stayFocused?: boolean;
  /** Private full-window pages enter fitted and let their dialog own dismissal. */
  openedPage?: boolean;
  onExit: () => void;
  memoryKey?: string;
  /** The MOBILE focused shell owns tap recognition; zoom owns focal anchoring. */
  doubleTapRef?: MutableRefObject<((x: number, y: number) => void) | null>;
  /** Some image frames release their chrome space while zooming. */
  preserveClientPoint?: (surface: HTMLElement) => boolean;
}) {
  const isMobile = usePresentation() === 'mobile';
  const mobileOverview = !overviewGesturesDisabled && isMobile && !active && inlineOverviewZoom;
  const initialZoom = !openedPage && memoryKey ? readViewerMemory(memoryKey).zoom ?? MIN_ZOOM : MIN_ZOOM;
  const [zoom, setZoomState] = useState(() => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, initialZoom)));
  const zoomRef = useRef(MIN_ZOOM);
  const exitPullRef = useRef(0);
  const pinchStartRef = useRef<{ distance: number; zoom: number; next: number; motion: ContentPinchMotion | null } | null>(null);
  const settlingMotionRef = useRef<ContentPinchMotion | null>(null);
  const pendingAnchorRef = useRef<PendingZoomAnchor | null>(null);
  const onExitRef = useRef(onExit);
  const onEnterRef = useRef(onEnter);
  const preserveClientPointRef = useRef(preserveClientPoint);

  onExitRef.current = onExit;
  onEnterRef.current = onEnter;
  preserveClientPointRef.current = preserveClientPoint;

  useEffect(() => {
    const surface = surfaceRef.current;
    if (overviewGesturesDisabled || active || !entryReady || !surface || !onEnterRef.current) return;
    if (mobileOverview) return installOverviewPageTaps(surface, page => onEnterRef.current?.(page));
    const stopTaps = isMobile ? installOverviewPageTaps(surface, page => onEnterRef.current?.(page)) : undefined;
    const stopZoomEntry = installPageZoomEntry(surface, (page, nextZoom) => onEnterRef.current?.(page, nextZoom));
    return () => { stopTaps?.(); stopZoomEntry(); };
  }, [active, entryReady, isMobile, memoryKey, mobileOverview, surfaceRef, overviewGesturesDisabled]);

  const setZoom = useCallback((next: number, clientX?: number, clientY?: number) => {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    const surface = surfaceRef.current;
    const scrollElement = surface?.querySelector<HTMLElement>('[data-focused-page-scroll]') ?? surface;
    if (settlingMotionRef.current) {
      pendingAnchorRef.current = null; // The pinch focal point owns this commit.
    } else if (scrollElement && Math.abs(clamped - zoomRef.current) > 0.0001) {
      const bounds = scrollElement.getBoundingClientRect();
      const viewportX = Math.min(scrollElement.clientWidth, Math.max(0, clientX === undefined ? scrollElement.clientWidth / 2 : clientX - bounds.left));
      const viewportY = Math.min(scrollElement.clientHeight, Math.max(0, clientY === undefined ? scrollElement.clientHeight / 2 : clientY - bounds.top));
      pendingAnchorRef.current = {
        element: scrollElement,
        viewportX,
        viewportY,
        contentX: scrollElement.scrollLeft + viewportX,
        contentY: scrollElement.scrollTop + viewportY,
        scrollWidth: Math.max(1, scrollElement.scrollWidth),
        scrollHeight: Math.max(1, scrollElement.scrollHeight),
        ...(surface && preserveClientPointRef.current?.(surface)
          ? { clientPoint: { x: bounds.left + viewportX, y: bounds.top + viewportY } } : {})
      };
    }
    zoomRef.current = clamped;
    setZoomState(clamped);
    if (memoryKey) updateViewerMemory(memoryKey, { zoom: clamped });
  }, [memoryKey, surfaceRef]);

  useLayoutEffect(() => {
    if (!doubleTapRef || !isMobile || !active || !entryReady) return;
    const toggleZoom = (x: number, y: number) => {
      if (overviewGesturesDisabled && inAppPageEntryCoolingDown(surfaceRef.current?.ownerDocument)) return;
      if (pinchStartRef.current) return;
      setZoom(zoomRef.current > MIN_ZOOM + 0.01 ? MIN_ZOOM : 2.5, x, y);
    };
    doubleTapRef.current = toggleZoom;
    return () => {
      if (doubleTapRef.current === toggleZoom) doubleTapRef.current = null;
    };
  }, [active, doubleTapRef, entryReady, isMobile, setZoom, overviewGesturesDisabled, surfaceRef]);

  useLayoutEffect(() => {
    if (settlingMotionRef.current) {
      settlingMotionRef.current.settle();
      settlingMotionRef.current = null;
      return;
    }
    const anchor = pendingAnchorRef.current;
    if (!anchor || !anchor.element.isConnected) {
      if (mobileOverview && entryReady && memoryKey && surfaceRef.current) {
        surfaceRef.current.scrollLeft = readViewerMemory(memoryKey).scrollLeft ?? 0;
      }
      return;
    }
    pendingAnchorRef.current = null;
    const widthRatio = anchor.element.scrollWidth / anchor.scrollWidth;
    const heightRatio = anchor.element.scrollHeight / anchor.scrollHeight;
    const bounds = anchor.clientPoint ? anchor.element.getBoundingClientRect() : null;
    const viewportX = bounds && anchor.clientPoint
      ? Math.min(anchor.element.clientWidth, Math.max(0, anchor.clientPoint.x - bounds.left)) : anchor.viewportX;
    const viewportY = bounds && anchor.clientPoint
      ? Math.min(anchor.element.clientHeight, Math.max(0, anchor.clientPoint.y - bounds.top)) : anchor.viewportY;
    anchor.element.scrollLeft = anchor.contentX * widthRatio - viewportX;
    anchor.element.scrollTop = anchor.contentY * heightRatio - viewportY;
  }, [zoom, mobileOverview, entryReady, memoryKey, surfaceRef]);

  useLayoutEffect(() => {
    pinchStartRef.current?.motion?.cancel();
    settlingMotionRef.current?.cancel();
    settlingMotionRef.current = null;
    const remembered = !openedPage && (active || mobileOverview) && memoryKey ? readViewerMemory(memoryKey).zoom ?? MIN_ZOOM : MIN_ZOOM;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, remembered));
    zoomRef.current = next;
    setZoomState(next);
    exitPullRef.current = 0;
    pinchStartRef.current = null;
    pendingAnchorRef.current = null;
    if (openedPage && active) {
      const element = surfaceRef.current?.querySelector<HTMLElement>('[data-focused-page-scroll]');
      if (element) { element.scrollLeft = 0; element.scrollTop = 0; }
    }
  }, [active, memoryKey, mobileOverview, openedPage, surfaceRef]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!openedPage || !active || !surface) return;
    let lastTouch: { time: number; x: number; y: number } | null = null;
    let touchToggle = -Infinity;
    let drag: { id: number; x: number; y: number; left: number; top: number; element: HTMLElement } | null = null;
    const page = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('[data-media-page-surface]'));
    const toggle = (x: number, y: number) => {
      if (pinchStartRef.current || inAppPageEntryCoolingDown(surface.ownerDocument)) return;
      setZoom(zoomRef.current > 1.01 ? 1 : 2.5, x, y);
    };
    const double = (event: MouseEvent) => {
      if (!page(event.target) || performance.now() - touchToggle < 500) return;
      event.preventDefault(); event.stopPropagation(); toggle(event.clientX, event.clientY);
    };
    const down = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.button !== 0 || zoomRef.current <= 1.01 || !page(event.target)) return;
      const element = surface.querySelector<HTMLElement>('[data-focused-page-scroll]') ?? surface;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop, element };
      surface.setPointerCapture?.(event.pointerId); event.preventDefault();
    };
    const move = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      drag.element.scrollLeft = drag.left - event.clientX + drag.x;
      drag.element.scrollTop = drag.top - event.clientY + drag.y;
      event.preventDefault();
    };
    const up = (event: PointerEvent) => {
      if (drag?.id === event.pointerId) { drag = null; return; }
      if (event.pointerType !== 'touch' || !event.isPrimary || !page(event.target)) return;
      const time = performance.now();
      if (lastTouch && time - lastTouch.time < 320 && Math.hypot(event.clientX - lastTouch.x, event.clientY - lastTouch.y) < 24) {
        lastTouch = null; touchToggle = time; toggle(event.clientX, event.clientY);
      } else lastTouch = { time, x: event.clientX, y: event.clientY };
    };
    const cancel = () => { drag = null; lastTouch = null; };
    const preventDrag = (event: DragEvent) => event.preventDefault();
    surface.addEventListener('dblclick', double); surface.addEventListener('pointerdown', down);
    surface.addEventListener('pointermove', move); surface.addEventListener('pointerup', up);
    surface.addEventListener('pointercancel', cancel); surface.addEventListener('dragstart', preventDrag);
    return () => {
      surface.removeEventListener('dblclick', double); surface.removeEventListener('pointerdown', down);
      surface.removeEventListener('pointermove', move); surface.removeEventListener('pointerup', up);
      surface.removeEventListener('pointercancel', cancel); surface.removeEventListener('dragstart', preventDrag);
    };
  }, [openedPage, active, memoryKey, setZoom, surfaceRef]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if ((!active && !mobileOverview) || !entryReady || !surface) {
      return undefined;
    }

    const exit = () => {
      pinchStartRef.current?.motion?.cancel();
      zoomRef.current = MIN_ZOOM;
      setZoomState(MIN_ZOOM);
      if (memoryKey) updateViewerMemory(memoryKey, { zoom: MIN_ZOOM });
      exitPullRef.current = 0;
      pinchStartRef.current = null;
      if (active && !stayFocused) onExitRef.current();
    };
    const distanceBetween = (first: Touch, second: Touch) => Math.hypot(
      second.clientX - first.clientX,
      second.clientY - first.clientY
    );
    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;

      // Hardware detection is unreliable in browsers, but gesture intent is
      // not: trackpad pinch and explicit keyboard zoom carry a modifier. Never
      // consume an unmodified wheel event as zoom, so a mouse wheel and a
      // two-finger vertical swipe keep their native scrolling behavior.
      const isZoomGesture = event.ctrlKey || event.metaKey;
      if (!isZoomGesture) {
        exitPullRef.current = 0;
        if (active && !stayFocused && zoomRef.current <= MIN_ZOOM + 0.005) exit();
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const deltaScale = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? 90
          : 1;
      const delta = Math.max(-120, Math.min(120, event.deltaY * deltaScale));

      // Once the page is fully fitted, continuing the same zoom-out gesture
      // gently releases back to the overview. A small accumulated pull prevents
      // trackpad noise from dismissing the focused page accidentally.
      if (delta > 0 && zoomRef.current <= MIN_ZOOM + 0.005) {
        exitPullRef.current += delta;
        if (exitPullRef.current >= WHEEL_EXIT_PULL) {
          exit();
        }
        return;
      }

      exitPullRef.current = 0;
      const requestedZoom = zoomRef.current * Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY);
      setZoom(delta > 0 && requestedZoom <= MIN_ZOOM + 0.012 ? MIN_ZOOM : requestedZoom, event.clientX, event.clientY);
    };
    const handleTouchStart = (event: TouchEvent) => {
      pinchStartRef.current?.motion?.cancel();
      pinchStartRef.current = null;
      if (event.touches.length !== 2) return;
      const distance = distanceBetween(event.touches[0], event.touches[1]);
      if (distance <= 0) return;
      const motion = isMobile ? beginContentPinch(surface, touchMidpoint(event.touches), active ? 'page' : 'overview') : null;
      if (mobileOverview && !motion) return;
      pinchStartRef.current = {
        distance, zoom: zoomRef.current, next: zoomRef.current,
        motion
      };
    };
    const handleTouchMove = (event: TouchEvent) => {
      const start = pinchStartRef.current;
      if (!start || event.touches.length !== 2) return;
      event.preventDefault();
      event.stopPropagation();
      const ratio = distanceBetween(event.touches[0], event.touches[1]) / start.distance;
      const requestedZoom = start.zoom * ratio;
      if (isMobile && start.motion) {
        start.next = requestedZoom;
        start.motion.update(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, requestedZoom)) / start.zoom, touchMidpoint(event.touches));
        return;
      }
      if (active && start.zoom <= MIN_ZOOM && requestedZoom < PINCH_EXIT_THRESHOLD) {
        exit();
        return;
      }
      const clientX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
      const clientY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
      setZoom(requestedZoom, clientX, clientY);
    };
    const handleTouchEnd = (event: TouchEvent) => {
      if (event.type !== 'touchcancel' && event.touches.length >= 2) return;
      const start = pinchStartRef.current;
      pinchStartRef.current = null;
      if (!start?.motion) return;
      if (event.type === 'touchcancel') { start.motion.settle(false); return; }
      if (active && start.zoom <= MIN_ZOOM && start.next < PINCH_EXIT_THRESHOLD) {
        start.motion.cancel(); exit(); return;
      }
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, start.next));
      if (Math.abs(next - zoomRef.current) < 0.0001) { start.motion.settle(); return; }
      settlingMotionRef.current = start.motion;
      setZoom(next);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') exit();
    };

    surface.addEventListener('wheel', handleWheel, { passive: false });
    surface.addEventListener('touchstart', handleTouchStart, { passive: true });
    surface.addEventListener('touchmove', handleTouchMove, { passive: false });
    surface.addEventListener('touchend', handleTouchEnd, { passive: true });
    surface.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    if (active && !openedPage) document.addEventListener('keydown', handleKeyDown);
    return () => {
      pinchStartRef.current?.motion?.cancel();
      pinchStartRef.current = null;
      settlingMotionRef.current?.cancel();
      settlingMotionRef.current = null;
      surface.removeEventListener('wheel', handleWheel);
      surface.removeEventListener('touchstart', handleTouchStart);
      surface.removeEventListener('touchmove', handleTouchMove);
      surface.removeEventListener('touchend', handleTouchEnd);
      surface.removeEventListener('touchcancel', handleTouchEnd);
      if (active && !openedPage) document.removeEventListener('keydown', handleKeyDown);
    };
  }, [active, entryReady, memoryKey, setZoom, surfaceRef, isMobile, mobileOverview, stayFocused, openedPage]);

  return zoom;
}
