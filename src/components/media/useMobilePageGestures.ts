import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

const SETTLE_MS = 180;
const DOUBLE_TAP_MS = 300;
const CONTROL_SELECTOR = 'button, a, input, textarea, select, [contenteditable="true"], [data-media-interaction], [role="dialog"], [role="menu"], [data-mobile-focused-controls]';

type Gesture = {
  id: number;
  x: number;
  y: number;
  time: number;
  width: number;
  draggable: boolean;
  tapEligible: boolean;
  axis?: 'x' | 'y';
  moved: boolean;
};

/** One fitted page follows the finger; zoomed content keeps its native pan. */
export function useMobilePageGestures(options: {
  current: number;
  total: number;
  zoom: number;
  onSelect: (page: number) => void;
  onExit?: () => void;
  isTapTarget?: (target: Element) => boolean;
  onSingleTap: () => void;
  onDoubleTap?: (x: number, y: number) => void;
}) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const startRef = useRef<Gesture | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const multitouchRef = useRef(false);
  const settlingRef = useRef<'turn' | 'return' | null>(null);
  const offsetRef = useRef(0);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const [motion, setMotion] = useState({ offset: 0, dragging: false, settling: false });

  const pauseTap = () => {
    if (tapTimerRef.current !== null) clearTimeout(tapTimerRef.current);
    tapTimerRef.current = null;
  };
  const cancelTap = () => {
    pauseTap();
    lastTapRef.current = null;
  };
  const isTapTarget = (target: Element) => !target.closest(CONTROL_SELECTOR) && (optionsRef.current.isTapTarget?.(target) ?? true);
  const trackInputStart = (target: EventTarget | null) => {
    // A single tap waits for the double-tap window. The next contact owns that
    // time, even before it moves far enough to become a swipe or scrub.
    pauseTap();
    if (!(target instanceof Element) || !stageRef.current?.contains(target) || !isTapTarget(target)) lastTapRef.current = null;
  };
  const reset = () => {
    startRef.current = null;
    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = null;
    settlingRef.current = null;
    offsetRef.current = 0;
    setMotion({ offset: 0, dragging: false, settling: false });
  };
  const settleDuration = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SETTLE_MS;
  const returnToPage = () => {
    if (Math.abs(offsetRef.current) < 0.5) { reset(); return; }
    startRef.current = null;
    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    settlingRef.current = 'return';
    offsetRef.current = 0;
    setMotion({ offset: 0, dragging: false, settling: true });
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      if (settlingRef.current !== 'return') return;
      settlingRef.current = null;
      setMotion({ offset: 0, dragging: false, settling: false });
    }, settleDuration());
  };

  useLayoutEffect(() => {
    reset();
    cancelTap();
    // External jumps also discard an unfinished swipe before it can commit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.current, options.total]);

  useLayoutEffect(() => {
    const trackPointerDown = (event: globalThis.PointerEvent) => {
      trackInputStart(event.target);
      if (!event.isPrimary || event.button > 0) cancelTap();
    };
    const trackTouches = (event: TouchEvent) => {
      if (event.type === 'touchstart') trackInputStart(event.target);
      if (event.touches.length >= 2) {
        multitouchRef.current = true;
        reset();
        cancelTap();
      } else if (event.type === 'touchcancel') {
        reset();
        cancelTap();
        if (event.touches.length === 0) multitouchRef.current = false;
      } else if (event.touches.length === 0) {
        multitouchRef.current = false;
      }
    };
    const events = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    document.addEventListener('pointerdown', trackPointerDown, { capture: true, passive: true });
    for (const type of events) document.addEventListener(type, trackTouches, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', trackPointerDown, true);
      for (const type of events) document.removeEventListener(type, trackTouches, true);
      if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
      if (tapTimerRef.current !== null) clearTimeout(tapTimerRef.current);
      startRef.current = null;
      stageRef.current = null;
      multitouchRef.current = false;
    };
    // The listeners use current refs so they remain installed throughout a pinch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const target = event.target;
    stageRef.current = event.currentTarget;
    trackInputStart(target);
    if (settlingRef.current === 'turn' || multitouchRef.current || !event.isPrimary ||
      !(target instanceof Element) || target.closest(CONTROL_SELECTOR) || event.button > 0) {
      startRef.current = null;
      cancelTap();
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    // Browser/OS back gestures keep the edge of the screen.
    if (event.pointerType === 'touch' && (event.clientX - bounds.left < 20 || bounds.right - event.clientX < 20)) {
      startRef.current = null;
      cancelTap();
      return;
    }
    // A rejected drag never locks out the next deliberate gesture.
    if (settlingRef.current === 'return') reset();
    startRef.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now(),
      width: Math.max(1, bounds.width), draggable: event.pointerType !== 'mouse', moved: false,
      tapEligible: isTapTarget(target),
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const start = startRef.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 10) {
      start.moved = true;
      cancelTap();
      if (!start.axis) start.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y';
    }
    if (!start.draggable || start.axis !== 'x' || optionsRef.current.zoom > 1.01 || multitouchRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.setPointerCapture?.(event.pointerId);
    const { current, total } = optionsRef.current;
    const atBoundary = dx > 0 ? current <= 1 : current >= total;
    const offset = Math.max(-start.width, Math.min(start.width, atBoundary ? dx * 0.24 : dx));
    offsetRef.current = offset;
    setMotion({ offset, dragging: true, settling: false });
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = startRef.current;
    if (!start || start.id !== event.pointerId) return;
    startRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (multitouchRef.current) { reset(); cancelTap(); return; }
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    const elapsed = Math.max(1, performance.now() - start.time);
    const { current, total, zoom, onExit } = optionsRef.current;
    const horizontal = start.axis !== 'y' && Math.abs(dx) > Math.abs(dy) * 1.25;
    const threshold = Math.min(80, Math.max(48, start.width * 0.18));
    const turn = Math.abs(dx) >= threshold || (Math.abs(dx) >= 24 && Math.abs(dx) / elapsed > 0.5);
    if (start.draggable && zoom <= 1.01 && horizontal && turn) {
      event.preventDefault();
      event.stopPropagation();
      cancelTap();
      const next = Math.max(1, Math.min(total, current + (dx < 0 ? 1 : -1)));
      if (next === current) { returnToPage(); return; }
      settlingRef.current = 'turn';
      offsetRef.current = dx < 0 ? -start.width : start.width;
      setMotion({ offset: offsetRef.current, dragging: false, settling: true });
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        // A jump, pinch, cancellation or unmount clears the timer.
        if (settlingRef.current !== 'turn') return;
        optionsRef.current.onSelect(next);
      }, settleDuration());
      return;
    }
    returnToPage();
    if (start.draggable && zoom <= 1.01 && onExit && start.axis !== 'x' && dy > 80 && dy > Math.abs(dx) * 1.4) {
      event.preventDefault();
      event.stopPropagation();
      reset();
      cancelTap();
      onExit();
      return;
    }
    if (!start.tapEligible || start.moved || Math.max(Math.abs(dx), Math.abs(dy)) > 10 || elapsed > 350) { cancelTap(); return; }
    event.stopPropagation();
    const now = performance.now();
    const previous = lastTapRef.current;
    if (previous && now - previous.time <= DOUBLE_TAP_MS && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 24) {
      event.preventDefault();
      cancelTap();
      optionsRef.current.onDoubleTap?.(event.clientX, event.clientY);
    } else {
      cancelTap();
      lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };
      tapTimerRef.current = setTimeout(() => {
        tapTimerRef.current = null;
        lastTapRef.current = null;
        optionsRef.current.onSingleTap();
      }, DOUBLE_TAP_MS);
    }
  };

  const onPointerCancel = () => { reset(); cancelTap(); };
  return {
    ...motion,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => {
        // Touch starts with implicit capture on the image/canvas. Its capture
        // loss bubbles here when the stage takes over the drag; only losing
        // the stage's own capture cancels an unfinished swipe.
        if (event.target === event.currentTarget && startRef.current?.id === event.pointerId) onPointerCancel();
      },
    },
  };
}
