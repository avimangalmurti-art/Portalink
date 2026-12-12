import React, { useEffect, useRef, useState, type RefObject } from 'react';
import { usePresentation } from '../../presentation/usePresentation';
import { useMobileScreenActive } from '../../presentation/mobile/MobileBackNavigation';
import { timelinePointerProgress, timelineScrollProgress, timelineScrollRange, timelineScrollTarget, timelineWaveScale, type TimelineScrollRange } from './timelineFastScrollGeometry';
import './timeline-fast-scroll.css';

type Props = {
  enabled: boolean;
  paused?: boolean;
  rootRef: RefObject<HTMLElement>;
  toolbarRef: RefObject<HTMLElement>;
  contentKey: string;
  onAvailabilityChange?: (available: boolean) => void;
};
type Geometry = { top: number; left: number; height: number; range: TimelineScrollRange; scroller: HTMLElement; nested: boolean };
type View = { top: number; left: number; height: number; progress: number; rootId: string };
type Controller = {
  down: (event: React.PointerEvent<HTMLDivElement>) => void;
  move: (event: React.PointerEvent<HTMLDivElement>) => void;
  up: (event: React.PointerEvent<HTMLDivElement>) => void;
  key: (event: React.KeyboardEvent<HTMLDivElement>) => void;
};
const THUMB_HEIGHT = 28;
const TICK_COUNT = 41;
const inactive = '[hidden], [inert], [aria-hidden="true"], .screen-exit, [data-mobile-screen-retained]';

/** A touch scrubber for the existing Timeline scroller, never another scrollport. */
export function MobileTimelineFastScroll({ enabled, paused = false, rootRef, toolbarRef, contentKey, onAvailabilityChange }: Props) {
  const isMobile = usePresentation() === 'mobile';
  const screenActive = useMobileScreenActive();
  const availableHere = isMobile && screenActive && enabled && !paused;
  const callbackRef = useRef(onAvailabilityChange);
  callbackRef.current = onAvailabilityChange;
  const control = useRef<Controller | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [dragging, setDragging] = useState(false);

  // These refs belong to parent host nodes. Wait until the complete commit has
  // attached them, including when Timeline is opened after MOBILE is ready.
  useEffect(() => {
    const root = rootRef.current, toolbar = toolbarRef.current;
    if (!availableHere || !root || !toolbar) {
      setView(null);
      if (!isMobile) callbackRef.current?.(false);
      return;
    }
    const shell = root.closest<HTMLElement>('.codex-shell[data-presentation="mobile"]');
    if (!shell) { setView(null); callbackRef.current?.(false); return; }
    const viewport = window.visualViewport;
    let geometry: Geometry | null = null, frame = 0, reported: boolean | undefined, stopped = false;
    let observer: ResizeObserver | null = null;
    const observed = new Set<HTMLElement>();
    const observe = (element: HTMLElement) => {
      if (!observed.has(element)) { observed.add(element); observer?.observe(element); }
    };
    let gesture: { id: number; target: HTMLDivElement; geometry: Geometry; grabOffset: number;
      clientY: number; ticks: HTMLElement[]; thumb: HTMLElement | null } | null = null;
    const announce = (next: boolean) => {
      if (reported === next) return;
      reported = next;
      callbackRef.current?.(next);
    };
    const finish = () => {
      const previous = gesture;
      gesture = null;
      if (!previous) return;
      for (const tick of previous.ticks) tick.style.removeProperty('--timeline-tick-scale');
      previous.thumb?.style.removeProperty('--timeline-tick-scale');
      setDragging(false);
      // Losing a captured pointer (including after DOM removal) is harmless.
      try {
        if (previous.target.hasPointerCapture(previous.id)) previous.target.releasePointerCapture(previous.id);
      } catch { /* The browser may have released capture before cleanup. */ }
    };
    // Availability owns layout clearance. Transient overlays, retained screens
    // and zoom hide the control without reflowing the saved reading position.
    const hide = (layoutUnavailable = false) => { finish(); geometry = null; setView(null); if (layoutUnavailable) announce(false); };
    const blocked = () => {
      if (stopped || document.visibilityState === 'hidden' || !root.isConnected || !toolbar.isConnected
        || rootRef.current !== root || toolbarRef.current !== toolbar || root.closest(inactive)
        || !root.getClientRects().length || (viewport && Math.abs(viewport.scale - 1) > .01)) return true;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.matches('input, textarea, select, [contenteditable="true"]') && !focused.closest(inactive)) return true;
      return [...document.querySelectorAll<HTMLElement>('[aria-modal="true"], dialog[open], [role="menu"]')]
        .some(element => !element.closest(inactive) && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden');
    };
    const publish = (current: Geometry) => {
      const next = { top: current.top, left: current.left, height: current.height,
        progress: timelineScrollProgress(current.scroller.scrollTop, current.range), rootId: root.id };
      setView(previous => previous && previous.top === next.top && previous.left === next.left && previous.height === next.height
        && previous.progress === next.progress && previous.rootId === next.rootId ? previous : next);
      announce(true);
    };
    const paintWave = () => {
      if (!gesture) return;
      const { geometry: current, clientY, ticks, thumb } = gesture;
      // Follow the raw finger position, independently of where it grabbed the
      // scroll thumb. Transform-only paint shares the existing animation frame.
      const center = timelinePointerProgress(clientY, current.top, current.height, THUMB_HEIGHT) * (TICK_COUNT - 1);
      ticks.forEach((tick, index) => tick.style.setProperty('--timeline-tick-scale', String(timelineWaveScale(index, center))));
      thumb?.style.setProperty('--timeline-tick-scale', String(timelineWaveScale(
        timelineScrollProgress(current.scroller.scrollTop, current.range) * (TICK_COUNT - 1), center)));
    };
    const measure = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (blocked()) { hide(); return; }
      // A changing sticky header must not move the control from under a held
      // finger. The same track and bounded range own the entire gesture.
      if (gesture) { publish(gesture.geometry); paintWave(); return; }
      let owner: HTMLElement | null = null;
      const clips: HTMLElement[] = [];
      for (let parent = root.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
        const overflow = getComputedStyle(parent).overflowY;
        if (!owner && /^(auto|scroll|overlay)$/.test(overflow)) owner = parent;
        if (/^(auto|scroll|overlay|hidden|clip)$/.test(overflow)) clips.push(parent);
      }
      const scroller = owner ?? (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
      const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const visualTop = viewport?.offsetTop ?? 0;
      const visualBottom = visualTop + (viewport?.height ?? window.innerHeight);
      const header = root.closest('[data-profile-page]')?.querySelector<HTMLElement>(':scope > .profile-header-region');
      const shellStyle = getComputedStyle(shell);
      const safeBottom = parseFloat(shellStyle.getPropertyValue('--safe-area-bottom')) || 0;
      const safeLeft = Math.max(0, parseFloat(shellStyle.getPropertyValue('--safe-area-left')) || 0);
      let top = Math.max(visualTop, toolbar.getBoundingClientRect().bottom, header?.getBoundingClientRect().bottom ?? visualTop) + 12;
      let bottom = visualBottom - Math.max(16, safeBottom + 8);
      let left = Math.max(16, (viewport?.offsetLeft ?? 0) + safeLeft + 16);
      for (const clip of clips) {
        observe(clip);
        const bounds = clip.getBoundingClientRect();
        top = Math.max(top, bounds.top + 12); bottom = Math.min(bottom, bounds.bottom - 12);
        left = Math.max(left, bounds.left + 16);
      }
      // Keep clearance even while the dock is temporarily tucked away; its
      // return cannot change the track or obscure the bottom of a drag.
      const dock = shell.querySelector<HTMLElement>('.mobile-floating-navigation');
      if (dock && dock.getClientRects().length) { observe(dock); bottom = Math.min(bottom, dock.getBoundingClientRect().top - 12); }
      const bounds = root.getBoundingClientRect();
      const scope = root.closest<HTMLElement>('[data-profile-page]') ?? root;
      const range = timelineScrollRange({ scrollTop: Math.max(0, scroller.scrollTop), maximum,
        scopeTop: scope.getBoundingClientRect().top, contentBottom: bounds.bottom,
        viewportTop: owner?.getBoundingClientRect().top ?? visualTop, viewportBottom: bottom });
      if (maximum <= 1 || range.maximum - range.minimum <= 1) { hide(true); return; }
      if (bottom - top < 96 || bounds.bottom <= top || bounds.height <= 0) { hide(); return; }
      geometry = { top, left, height: bottom - top, range, scroller, nested: Boolean(owner) };
      publish(geometry);
    };
    const schedule = () => { if (!stopped && !frame) frame = requestAnimationFrame(measure); };
    const write = (progress: number, current: Geometry) => {
      if (blocked()) { hide(); return; }
      // Content may have changed while held. The captured range stays stable,
      // but writes always respect the scroller's current reachable bounds.
      const maximum = Math.max(0, current.scroller.scrollHeight - current.scroller.clientHeight);
      const top = Math.min(maximum, Math.max(0, timelineScrollTarget(progress, current.range)));
      if (current.nested) current.scroller.scrollTo({ top, behavior: 'instant' });
      else window.scrollTo({ top, behavior: 'instant' });
      publish(current);
      schedule();
    };
    const position = (clientY: number) => {
      if (!gesture) return;
      gesture.clientY = clientY;
      const { geometry: current, grabOffset } = gesture;
      write(timelinePointerProgress(clientY, current.top, current.height, THUMB_HEIGHT, grabOffset), current);
    };
    control.current = {
      down(event) {
        if (!event.isPrimary || event.button !== 0 || gesture) return;
        measure();
        if (!geometry) return;
        const current = geometry;
        const thumbTop = current.top + timelineScrollProgress(current.scroller.scrollTop, current.range) * (current.height - THUMB_HEIGHT);
        const onThumb = event.clientY >= thumbTop && event.clientY <= thumbTop + THUMB_HEIGHT;
        event.preventDefault(); event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        gesture = { id: event.pointerId, target: event.currentTarget, geometry: current, grabOffset: onThumb ? event.clientY - thumbTop : THUMB_HEIGHT / 2,
          clientY: event.clientY, ticks: [...event.currentTarget.querySelectorAll<HTMLElement>('.mobile-timeline-fast-scroll-ticks > i')],
          thumb: event.currentTarget.querySelector<HTMLElement>('.mobile-timeline-fast-scroll-thumb') };
        try { event.currentTarget.setPointerCapture(event.pointerId); }
        catch { finish(); return; }
        setDragging(true);
        position(event.clientY);
      },
      move(event) {
        if (gesture?.id !== event.pointerId) return;
        event.preventDefault(); event.stopPropagation();
        position(event.clientY);
      },
      up(event) {
        if (gesture?.id !== event.pointerId) return;
        if (event.type === 'pointerup') position(event.clientY);
        finish(); schedule();
      },
      key(event) {
        if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) return;
        measure();
        if (!geometry) return;
        event.preventDefault(); event.stopPropagation();
        const current = geometry, range = current.range;
        const page = Math.max(44, current.height * .9);
        const target = event.key === 'Home' ? range.minimum : event.key === 'End' ? range.maximum
          : current.scroller.scrollTop + (event.key === 'ArrowUp' ? -44 : event.key === 'ArrowDown' ? 44 : event.key === 'PageUp' ? -page : page);
        write(timelineScrollProgress(target, range), current);
      },
    };
    // Safari's browser chrome can resize the visual viewport during the very
    // scroll this rail is driving. Keep capture; the held geometry is stable.
    const resize = () => schedule();
    const visibility = () => { if (document.visibilityState === 'hidden') hide(); else schedule(); };
    const extraPointer = (event: PointerEvent) => { if (gesture && gesture.id !== event.pointerId) { finish(); schedule(); } };
    observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observe(root); observe(toolbar);
    const header = root.closest('[data-profile-page]')?.querySelector<HTMLElement>(':scope > .profile-header-region');
    if (header) observe(header);
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule);
    mutations?.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['class', 'hidden', 'inert', 'aria-hidden', 'aria-modal', 'open'] });
    document.addEventListener('scroll', schedule, { capture: true, passive: true });
    document.addEventListener('pointerdown', extraPointer, { capture: true, passive: true });
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    window.addEventListener('resize', resize);
    window.addEventListener('pageshow', resize);
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', schedule);
    measure(); schedule();
    return () => {
      stopped = true; finish(); control.current = null;
      cancelAnimationFrame(frame); observer?.disconnect(); mutations?.disconnect();
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('pointerdown', extraPointer, true);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pageshow', resize);
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', schedule);
      setView(null);
    };
  }, [availableHere, isMobile, contentKey, rootRef, toolbarRef]);

  if (!availableHere || !view) return null;
  const percent = Math.round(view.progress * 100);
  return <div className="mobile-timeline-fast-scroll" role="scrollbar" tabIndex={0}
    aria-label="Timeline fast scroll" aria-orientation="vertical" aria-controls={view.rootId || undefined}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percent}% through Timeline`}
    data-dragging={dragging || undefined} title="Drag to move quickly through Timeline"
    style={{ top: view.top, left: view.left, height: view.height }}
    onPointerDown={event => control.current?.down(event)} onPointerMove={event => control.current?.move(event)}
    onPointerUp={event => control.current?.up(event)} onPointerCancel={event => control.current?.up(event)}
    onLostPointerCapture={event => control.current?.up(event)} onKeyDown={event => control.current?.key(event)}>
    <span className="mobile-timeline-fast-scroll-ticks" aria-hidden="true">{Array.from({ length: TICK_COUNT }, (_, index) => <i key={index} style={{ top: `${index * 100 / (TICK_COUNT - 1)}%` }} />)}</span>
    <span className="mobile-timeline-fast-scroll-thumb" aria-hidden="true" style={{ top: view.progress * (view.height - THUMB_HEIGHT) }} />
  </div>;
}
