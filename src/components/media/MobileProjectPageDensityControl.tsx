import React, { startTransition, useEffect, useLayoutEffect, useRef } from 'react';
import { MOBILE_MAX_PAGES_PER_ROW, MIN_PAGES_PER_ROW, normalizeMobilePagesPerRow } from '../../features/projects/pageLayout';

/** Keep native finger motion independent of the more expensive whole-page reflow. */
export function MobileProjectPageDensityControl({ value, saving, onPreview, onChange, onCommit }: {
  value: number;
  saving: boolean;
  onPreview?: (value: number) => void;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
}) {
  const columns = normalizeMobilePagesPerRow(value);
  const initial = useRef(columns);
  const input = useRef<HTMLInputElement>(null);
  const frame = useRef<number | null>(null);
  const pending = useRef<number | null>(null);
  const magneticStop = useRef<number | null>(null);
  const gesture = useRef<{ value: number; previewed: boolean } | null>(null);
  const touch = useRef<{ id: number; x: number; y: number; axis: 'pending' | 'horizontal' | 'vertical' } | null>(null);
  const callbacks = useRef({ onPreview, onChange, onCommit });
  callbacks.current = { onPreview, onChange, onCommit };
  const fill = (raw: number) => `${(raw - MIN_PAGES_PER_ROW) / (MOBILE_MAX_PAGES_PER_ROW - MIN_PAGES_PER_ROW) * 100}%`;
  const syncThumb = (element: HTMLInputElement, raw: number) => {
    const bounded = Number.isFinite(raw) ? Math.max(MIN_PAGES_PER_ROW, Math.min(MOBILE_MAX_PAGES_PER_ROW, raw)) : columns;
    element.value = String(bounded);
    element.style.setProperty('--reader-density-fill', fill(bounded));
    const whole = normalizeMobilePagesPerRow(bounded);
    element.setAttribute('aria-valuetext', `${whole} ${whole === 1 ? 'page' : 'pages'} per row`);
    const label = element.parentElement?.querySelector('[data-pages-per-row-label]');
    if (label) label.textContent = `${whole} per row`;
  };
  const clearFrame = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };
  const begin = () => { gesture.current ??= { value: columns, previewed: false }; };
  const preview = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const origin = gesture.current, next = pending.current;
      if (!origin || next === null) return;
      origin.previewed = true;
      startTransition(() => callbacks.current.onPreview?.(next));
    });
  };
  const cancel = () => {
    const origin = gesture.current;
    clearFrame();
    pending.current = null; magneticStop.current = null; gesture.current = null; touch.current = null;
    if (origin?.previewed) startTransition(() => callbacks.current.onPreview?.(origin.value));
    if (input.current) syncThumb(input.current, origin?.value ?? columns);
  };
  const commit = () => {
    if (touch.current?.axis === 'vertical') { cancel(); return; }
    clearFrame();
    const next = pending.current;
    pending.current = null; magneticStop.current = null; gesture.current = null; touch.current = null;
    if (next === null) return;
    if (input.current) syncThumb(input.current, next);
    callbacks.current.onChange(next);
    callbacks.current.onCommit?.(next);
  };
  useLayoutEffect(() => {
    if (!gesture.current && input.current) syncThumb(input.current, columns);
    // Live parent previews must never reset the native thumb mid-gesture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns]);
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    const origin = gesture.current;
    if (origin?.previewed) callbacks.current.onPreview?.(origin.value);
  }, []);
  return <label className="mobile-project-density" data-mobile-reader-density="" data-project-reading-control="">
    <span data-pages-per-row-endpoint="minimum" aria-hidden="true">{MIN_PAGES_PER_ROW}</span>
    <input ref={input} data-pages-per-row-slider="" type="range" min={MIN_PAGES_PER_ROW} max={MOBILE_MAX_PAGES_PER_ROW} step="any" defaultValue={columns} disabled={saving}
      style={{ '--reader-density-fill': fill(initial.current) } as React.CSSProperties}
      onChange={event => {
        begin();
        const origin = gesture.current;
        if (touch.current?.axis === 'vertical' && origin) { syncThumb(event.currentTarget, origin.value); return; }
        let raw = Number(event.currentTarget.value);
        if (magneticStop.current !== null && Math.abs(raw - magneticStop.current) <= .2 + 1e-6) raw = magneticStop.current;
        else {
          const nearest = Math.round(raw);
          magneticStop.current = Math.abs(raw - nearest) <= .12 + 1e-6 ? nearest : null;
          raw = magneticStop.current ?? raw;
        }
        syncThumb(event.currentTarget, raw);
        const next = normalizeMobilePagesPerRow(raw);
        if (pending.current === next) return;
        pending.current = next;
        if (touch.current?.axis !== 'pending') preview();
      }}
      onPointerDown={event => {
        begin(); magneticStop.current = null; event.stopPropagation();
        if (event.pointerType === 'touch') touch.current = { id: event.pointerId, x: event.clientX, y: event.clientY, axis: 'pending' };
      }}
      onPointerMove={event => {
        const origin = touch.current;
        if (!origin || origin.id !== event.pointerId || origin.axis !== 'pending') return;
        const dx = Math.abs(event.clientX - origin.x), dy = Math.abs(event.clientY - origin.y);
        if (Math.max(dx, dy) < 8) return;
        if (dy >= dx) {
          origin.axis = 'vertical'; clearFrame(); pending.current = null; magneticStop.current = null;
          if (gesture.current) syncThumb(event.currentTarget, gesture.current.value);
        } else { origin.axis = 'horizontal'; if (pending.current !== null) preview(); }
      }}
      onPointerUp={event => { event.stopPropagation(); commit(); }}
      onPointerCancel={cancel}
      onKeyDown={event => {
        magneticStop.current = null;
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault(); begin();
        const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1;
        const rtl = (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && getComputedStyle(event.currentTarget).direction === 'rtl';
        const current = normalizeMobilePagesPerRow(Number(event.currentTarget.value));
        const next = normalizeMobilePagesPerRow(current + (rtl ? -direction : direction));
        if (next === current) return;
        syncThumb(event.currentTarget, next);
        if (pending.current !== next) { pending.current = next; preview(); }
      }}
      onKeyUp={commit}
      onBlur={() => { if (touch.current) cancel(); else commit(); }}
      onClick={event => event.stopPropagation()}
      aria-label="Pages per row" aria-valuetext={`${columns} ${columns === 1 ? 'page' : 'pages'} per row`} />
    <span data-pages-per-row-endpoint="maximum" aria-hidden="true">{MOBILE_MAX_PAGES_PER_ROW}</span>
    <span data-pages-per-row-label="" aria-hidden="true">{`${columns} per row`}</span>
  </label>;
}
