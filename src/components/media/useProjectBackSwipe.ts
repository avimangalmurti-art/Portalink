import { useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { usePresentation } from '../../presentation/usePresentation';
import { navigationSwipe } from '../../presentation/mobile/useNavigationSwipe';
import { markMobileBackNavigation } from '../../presentation/mobile/backNavigationTransition';
import { createProjectBackSwipeMotion, type ProjectBackSwipeUnderlay } from './projectBackSwipeMotion';

type Gesture = { id: number; x: number; y: number; time: number; horizontal: boolean };
const controls = 'button, a, input, textarea, select, [contenteditable="true"], audio, iframe, model-viewer, [role="slider"], [role="menu"], [role="dialog"], [role="alertdialog"], [data-media-interaction], [data-mobile-focused-view], [data-focused-page-scroll]';

/** Overview content swipes Back; focused pages, scrolling and media controls own their gestures. */
export function useProjectBackSwipe(surfaceRef: RefObject<HTMLElement>, { enabled, scope, onBack, getBackSwipeUnderlay, interactive = true }: {
  enabled: boolean;
  scope: string;
  onBack?: () => void;
  getBackSwipeUnderlay?: () => ProjectBackSwipeUnderlay | null;
  interactive?: boolean;
}) {
  const active = usePresentation() === 'mobile' && enabled && Boolean(onBack);
  const latest = useRef({ active, scope, onBack, getBackSwipeUnderlay, interactive });
  latest.current = { active, scope, onBack, getBackSwipeUnderlay, interactive };
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const resetMotion = useRef<(() => void) | null>(null);

  useEffect(() => {
    const surface = surfaceRef.current;
    gesture.current = null;
    suppressClick.current = false;
    if (!active || !surface) return;
    let motion: ReturnType<typeof createProjectBackSwipeMotion> = null;
    let frame: number | undefined;
    let offset = 0, revision = 0;
    const available = () => latest.current.active && latest.current.scope === scope;
    const clearFrame = () => { if (frame !== undefined) cancelAnimationFrame(frame); frame = undefined; };
    const cancel = () => { ++revision; gesture.current = null; clearFrame(); motion?.cancel(); };
    const reset = () => { ++revision; gesture.current = null; clearFrame(); motion?.dispose(); motion = null; };
    resetMotion.current = reset;
    const start = (event: TouchEvent) => {
      reset();
      suppressClick.current = false;
      if (!available() || event.touches.length !== 1) return;
      const target = event.target;
      if (!(target instanceof Element) || !surface.contains(target) || target.closest(controls)) return;
      const touch = event.touches[0];
      // Leave native back/forward edge gestures to the browser, without firing Back twice.
      if (touch.clientX < 20 || window.innerWidth - touch.clientX < 20) return;
      const video = target.closest('video');
      // Do not turn a drag on the native transport/seek controls into navigation.
      if (video?.controls && touch.clientY >= video.getBoundingClientRect().bottom - 64) return;
      for (let element: Element | null = target; element && element !== surface; element = element.parentElement) {
        if (element.scrollWidth > element.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(element).overflowX)) return;
      }
      gesture.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: event.timeStamp, horizontal: false };
    };
    const move = (event: TouchEvent) => {
      const current = gesture.current;
      if (!available() || event.touches.length !== 1) { cancel(); return; }
      const touch = event.touches[0];
      if (!current) return;
      if (current.id !== touch.identifier) { cancel(); return; }
      const dx = touch.clientX - current.x, dy = Math.abs(touch.clientY - current.y);
      if (!current.horizontal && Math.max(Math.abs(dx), dy) > 10) {
        if (dx <= dy * 1.5) { cancel(); return; }
        if (!event.cancelable) { cancel(); return; }
        current.horizontal = true;
        if (latest.current.interactive) motion = createProjectBackSwipeMotion(surface, () => latest.current.getBackSwipeUnderlay?.() ?? null);
      }
      if (!current.horizontal) return;
      if (!event.cancelable) { cancel(); return; }
      // A non-passive touch listener reserves just this rightward drag. A blanket
      // touch-action on the stage would also restrict zoomed pages and scrollers.
      event.preventDefault();
      suppressClick.current = true;
      offset = Math.max(0, dx);
      if (motion && frame === undefined) frame = requestAnimationFrame(() => { frame = undefined; motion?.update(offset); });
    };
    const end = (event: TouchEvent) => {
      const current = gesture.current;
      if (!current) return;
      gesture.current = null;
      clearFrame();
      if (!available() || !current?.horizontal || event.touches.length !== 0) { cancel(); return; }
      const touch = Array.from(event.changedTouches).find(item => item.identifier === current.id);
      if (touch && navigationSwipe(current, { x: touch.clientX, y: touch.clientY, time: event.timeStamp }) === 'right') {
        const currentRevision = ++revision;
        const isCurrent = () => available() && revision === currentRevision;
        const navigate = () => {
          if (!isCurrent()) return;
          markMobileBackNavigation();
          latest.current.onBack?.();
        };
        if (motion) {
          motion.update(Math.max(0, touch.clientX - current.x));
          motion.commit(navigate, isCurrent);
        } else navigate();
      } else cancel();
    };
    surface.addEventListener('touchstart', start, { capture: true, passive: true });
    surface.addEventListener('touchmove', move, { capture: true, passive: false });
    surface.addEventListener('touchend', end, { capture: true, passive: true });
    surface.addEventListener('touchcancel', cancel, { capture: true, passive: true });
    return () => {
      reset();
      resetMotion.current = null;
      surface.removeEventListener('touchstart', start, true);
      surface.removeEventListener('touchmove', move, true);
      surface.removeEventListener('touchend', end, true);
      surface.removeEventListener('touchcancel', cancel, true);
    };
  }, [active, scope, surfaceRef, interactive]);

  return {
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      if (event.pointerType !== 'touch') {
        resetMotion.current?.();
        gesture.current = null;
        suppressClick.current = false;
      }
    },
    onPointerUpCapture(event: PointerEvent<HTMLElement>) {
      // Page tiles interpret touch pointer-up as double-tap. Consume the drag
      // before their handlers, even on browsers that deliver it before touchend.
      if (active && event.pointerType === 'touch' && suppressClick.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (event.detail === 0) { suppressClick.current = false; return; }
      if (!active || !suppressClick.current) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
