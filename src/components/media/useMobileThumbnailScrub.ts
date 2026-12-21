import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

type ScrubOptions = { current: number; total: number; onSelect: (page: number) => void };
type Binding = { host: HTMLElement; options: () => ScrubOptions; notify: (active: boolean) => void };
type Drag = { id: number; startX: number; startY: number; x: number; dragging: boolean; lastPage: number; scrollLeft: number };

/** Owned by the project sequence, so replacing a file's renderer does not end a scrub. */
export function createMobileThumbnailScrubSession() {
  let binding: Binding | null = null;
  let drag: Drag | null = null;
  let cleanup: (() => void) | null = null;
  let frame: number | null = null;
  let frameWindow: Window | null = null;
  let previousFrame = 0;
  let suppressClickUntil: number | null = null;

  const cancelFrame = () => {
    if (frame !== null) frameWindow?.cancelAnimationFrame(frame);
    frame = null;
    previousFrame = 0;
  };
  const stop = () => {
    const wasDragging = drag?.dragging;
    drag = null;
    cleanup?.();
    cleanup = null;
    cancelFrame();
    if (wasDragging) suppressClickUntil = performance.now() + 400;
    binding?.notify(false);
  };
  const cancel = () => {
    // A rejected movement or second finger must not become a thumbnail tap.
    if (drag) drag.dragging = true;
    stop();
  };
  const selectAtFinger = () => {
    if (!drag?.dragging || !binding?.host.isConnected) return;
    const { host } = binding;
    const bounds = host.getBoundingClientRect();
    const x = Math.max(bounds.left, Math.min(bounds.right, drag.x));
    let nearest: HTMLButtonElement | null = null, distance = Infinity;
    for (const button of host.querySelectorAll<HTMLButtonElement>('[data-focused-thumbnail-page]')) {
      const rect = button.getBoundingClientRect();
      const nextDistance = Math.abs(x - (rect.left + rect.width / 2));
      if (nextDistance < distance) { nearest = button; distance = nextDistance; }
    }
    const page = Number(nearest?.dataset.focusedThumbnailPage);
    const options = binding.options();
    if (!Number.isSafeInteger(page) || page < 1 || page > options.total || page === drag.lastPage) return;
    drag.lastPage = page;
    if (page !== options.current) options.onSelect(page);
  };
  const edgeVelocity = () => {
    if (!drag?.dragging || !binding?.host.isConnected) return 0;
    const { left, right, width } = binding.host.getBoundingClientRect();
    const edge = Math.min(40, width / 4);
    if (drag.x < left + edge) return -600 * Math.min(1, (left + edge - drag.x) / edge);
    if (drag.x > right - edge) return 600 * Math.min(1, (drag.x - right + edge) / edge);
    return 0;
  };
  const queueFrame = () => {
    const host = binding?.host;
    if (frame !== null || !drag?.dragging || !host?.isConnected || !edgeVelocity()) return;
    frameWindow = host.ownerDocument.defaultView;
    frame = frameWindow?.requestAnimationFrame(time => {
      frame = null;
      if (!drag?.dragging || !binding?.host.isConnected) return;
      const strip = binding.host;
      const oldLeft = strip.scrollLeft;
      const elapsed = previousFrame ? Math.min(32, time - previousFrame) : 16;
      previousFrame = time;
      strip.scrollLeft = Math.max(0, Math.min(strip.scrollWidth - strip.clientWidth, oldLeft + edgeVelocity() * elapsed / 1000));
      drag.scrollLeft = strip.scrollLeft;
      selectAtFinger();
      if (strip.scrollLeft !== oldLeft) queueFrame();
    }) ?? null;
  };

  return {
    isScrubbing: () => Boolean(drag?.dragging),
    bind(next: Binding) {
      binding = next;
      if (drag) {
        // The incoming file has an identical global strip. Preserve the finger's
        // position before its selected-page centering effect can run.
        next.host.scrollLeft = drag.scrollLeft;
        next.notify(drag.dragging);
        queueFrame();
      }
      return () => {
        if (binding !== next) return;
        if (drag) drag.scrollLeft = next.host.scrollLeft;
        binding = null;
        cancelFrame();
      };
    },
    start(event: ReactPointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button > 0) { cancel(); return; }
      if (!binding || binding.host !== event.currentTarget) return;
      stop();
      suppressClickUntil = null;
      const doc = binding.host.ownerDocument;
      const win = doc.defaultView;
      // A preceding main-page swipe may still be smoothly centering the strip.
      // Freeze that animation before the finger takes ownership of its position.
      binding.host.scrollTo({ left: binding.host.scrollLeft, behavior: 'instant' });
      drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX,
        dragging: false, lastPage: binding.options().current, scrollLeft: binding.host.scrollLeft };
      event.stopPropagation();
      const move = (next: PointerEvent) => {
        if (!drag || next.pointerId !== drag.id) return;
        drag.x = next.clientX;
        if (!drag.dragging) {
          const dx = Math.abs(next.clientX - drag.startX), dy = Math.abs(next.clientY - drag.startY);
          if (dy > 8 && dy > dx) { cancel(); return; }
          if (dx < 6 || dx < dy * 1.15) return;
          drag.dragging = true;
          binding?.notify(true);
        }
        next.preventDefault();
        next.stopPropagation();
        selectAtFinger();
        if (edgeVelocity()) queueFrame(); else cancelFrame();
      };
      const up = (next: PointerEvent) => {
        if (!drag || next.pointerId !== drag.id) return;
        if (drag.dragging) { drag.x = next.clientX; selectAtFinger(); next.preventDefault(); next.stopPropagation(); }
        stop();
      };
      const pointerCancel = (next: PointerEvent) => { if (next.pointerId === drag?.id) cancel(); };
      const anotherPointer = (next: PointerEvent) => { if (drag && next.pointerId !== drag.id) cancel(); };
      const multipleTouches = (next: TouchEvent) => { if (next.touches.length > 1) cancel(); };
      const visibility = () => { if (doc.hidden) cancel(); };
      doc.addEventListener('pointermove', move, { capture: true, passive: false });
      doc.addEventListener('pointerup', up, true);
      doc.addEventListener('pointercancel', pointerCancel, true);
      doc.addEventListener('pointerdown', anotherPointer, true);
      doc.addEventListener('touchstart', multipleTouches, { capture: true, passive: true });
      doc.addEventListener('visibilitychange', visibility);
      win?.addEventListener('blur', cancel);
      cleanup = () => {
        doc.removeEventListener('pointermove', move, true);
        doc.removeEventListener('pointerup', up, true);
        doc.removeEventListener('pointercancel', pointerCancel, true);
        doc.removeEventListener('pointerdown', anotherPointer, true);
        doc.removeEventListener('touchstart', multipleTouches, true);
        doc.removeEventListener('visibilitychange', visibility);
        win?.removeEventListener('blur', cancel);
      };
      // Document listeners deliberately survive child replacement. Relying on
      // capture on a thumbnail would lose the gesture when its file unmounts.
    },
    click(event: MouseEvent<HTMLElement>) {
      if (event.detail === 0 || suppressClickUntil === null || performance.now() > suppressClickUntil) return;
      suppressClickUntil = null;
      event.preventDefault();
      event.stopPropagation();
    },
    destroy() { stop(); binding = null; suppressClickUntil = null; },
  };
}

export type MobileThumbnailScrubSession = ReturnType<typeof createMobileThumbnailScrubSession>;

export function useMobileThumbnailScrub(stripRef: React.RefObject<HTMLElement>, options: ScrubOptions,
  sharedSession?: MobileThumbnailScrubSession) {
  const [localSession] = useState(createMobileThumbnailScrubSession);
  const session = sharedSession ?? localSession;
  const latest = useRef(options);
  latest.current = options;
  const [scrubbing, setScrubbing] = useState(false);
  const hasFilmstrip = options.total > 1;
  useLayoutEffect(() => {
    const host = stripRef.current;
    if (!host) return;
    return session.bind({ host, options: () => latest.current, notify: setScrubbing });
  }, [session, stripRef, hasFilmstrip]);
  useLayoutEffect(() => () => localSession.destroy(), [localSession]);
  return { scrubbing, isScrubbing: session.isScrubbing, handlers: {
    onPointerDown: session.start, onClickCapture: session.click,
    onDragStart: (event: React.DragEvent<HTMLElement>) => event.preventDefault(),
  } };
}
