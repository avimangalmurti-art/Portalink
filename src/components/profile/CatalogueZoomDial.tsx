import React, { useEffect, useId, useRef } from 'react';
import type { CatalogueZoomController } from '../../features/profile/useCatalogueZoom';
import { CATALOGUE_ZOOM_MIN, CATALOGUE_ZOOM_MAX } from '../../features/profile/useCatalogueZoom';
import './catalogue-zoom.css';

const STEP_PIXELS = 20;

/** One ruler and one fixed needle; the accessible value describes project density. */
export function CatalogueZoomDial({ zoom, disabled = false }: { zoom: CatalogueZoomController; disabled?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  const drag = useRef<{ id: number; x: number; lastX: number; value: number; time: number; speed: number; moved: boolean } | null>(null);
  useEffect(() => zoom.subscribe(value => {
    ruler.current?.style.setProperty('--catalogue-ruler-shift', `${(value - 8) * STEP_PIXELS}px`);
    root.current?.setAttribute('aria-valuenow', String(Number((CATALOGUE_ZOOM_MAX - value).toFixed(2))));
    root.current?.setAttribute('aria-valuetext', `${Math.round(value)} projects per row`);
  }), [zoom]);
  useEffect(() => {
    const element = root.current;
    if (!element || disabled) return;
    let timer: number | undefined;
    let pinch: { distance: number; value: number } | null = null;
    const wheel = (event: WheelEvent) => {
      event.preventDefault(); event.stopPropagation();
      const delta = (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? -event.deltaX : event.deltaY) * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1);
      zoom.preview(zoom.value + delta * (event.ctrlKey ? .015 : .008));
      window.clearTimeout(timer); timer = window.setTimeout(() => zoom.settle(), 150);
    };
    const distance = (event: TouchEvent) => event.touches.length === 2 ? Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY) : null;
    const start = (event: TouchEvent) => { const d = distance(event); if (d !== null) { drag.current = null; pinch = { distance: d, value: zoom.value }; } };
    const move = (event: TouchEvent) => {
      const d = distance(event); if (!pinch || d === null) return;
      if (event.cancelable) event.preventDefault();
      zoom.preview(pinch.value - Math.log(d / Math.max(1, pinch.distance)) * 5);
    };
    const end = () => { if (pinch) { pinch = null; zoom.settle(); } };
    const cancel = () => { pinch = null; zoom.cancel(); };
    element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('touchstart', start, { passive: true });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end, { passive: true });
    element.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      window.clearTimeout(timer); drag.current = null;
      element.removeEventListener('wheel', wheel); element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move); element.removeEventListener('touchend', end); element.removeEventListener('touchcancel', cancel);
    };
  }, [zoom, disabled]);
  const cancel = () => { drag.current = null; zoom.cancel(); };
  return <div className="catalogue-zoom-dial-slot">
    <div ref={root} className="catalogue-zoom-dial" role="slider" tabIndex={disabled ? -1 : 0} aria-label="Zoom projects" title="Zoom projects"
      aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={CATALOGUE_ZOOM_MAX - CATALOGUE_ZOOM_MIN}
      aria-valuenow={CATALOGUE_ZOOM_MAX - zoom.columns} aria-valuetext={`${zoom.columns} projects per row`} aria-disabled={disabled || undefined} aria-describedby={descriptionId}
      onPointerDown={event => {
        if (disabled || event.button !== 0 || !event.isPrimary) return;
        event.preventDefault(); event.stopPropagation(); event.currentTarget.focus({ preventScroll: true });
        drag.current = { id: event.pointerId, x: event.clientX, lastX: event.clientX, value: zoom.value, time: event.timeStamp, speed: 0, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const state = drag.current; if (!state || state.id !== event.pointerId) return;
        const dx = event.clientX - state.x;
        if (Math.abs(dx) > 3) state.moved = true;
        if (!state.moved) return;
        const elapsed = Math.max(1, event.timeStamp - state.time);
        state.speed = Math.max(-.025, Math.min(.025, -(event.clientX - state.lastX) / STEP_PIXELS / elapsed));
        state.lastX = event.clientX; state.time = event.timeStamp;
        zoom.preview(state.value - dx / STEP_PIXELS);
      }}
      onPointerUp={event => {
        const state = drag.current; if (!state || state.id !== event.pointerId) return;
        drag.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (state.moved) zoom.settle(zoom.value + (event.timeStamp - state.time < 80 ? state.speed * 75 : 0));
        else {
          const rect = event.currentTarget.getBoundingClientRect();
          zoom.choose(zoom.value - (event.clientX - rect.left - rect.width / 2) / STEP_PIXELS);
        }
      }}
      onPointerCancel={cancel} onLostPointerCapture={() => { if (drag.current) cancel(); }}
      onKeyDown={event => {
        if (disabled) return;
        const current = Math.round(zoom.value);
        const values: Record<string, number> = { ArrowRight: current - 1, ArrowUp: current - 1, ArrowLeft: current + 1, ArrowDown: current + 1, PageUp: current - 2, PageDown: current + 2, Home: CATALOGUE_ZOOM_MAX, End: CATALOGUE_ZOOM_MIN };
        if (event.key === 'Escape') { event.preventDefault(); cancel(); return; }
        if (!(event.key in values)) return;
        event.preventDefault(); event.stopPropagation(); zoom.choose(values[event.key]);
      }}
      onBlur={() => { if (drag.current) cancel(); }}>
      <div className="catalogue-zoom-window" aria-hidden="true"><div ref={ruler} className="catalogue-zoom-ruler" style={{ '--catalogue-ruler-shift': `${(zoom.columns - 8) * STEP_PIXELS}px` } as React.CSSProperties}>
        {Array.from({ length: 81 }, (_, index) => <i key={index} data-major={index % 4 === 0 || undefined} style={{ left: `${(index - 40) * 5}px` }} />)}
      </div></div>
      <span className="catalogue-zoom-needle" aria-hidden="true" />
    </div>
    <span id={descriptionId} className="sr-only">Move right to show fewer, larger projects. Use arrow keys, drag, scroll, or pinch. Home zooms out; End zooms in.</span>
  </div>;
}
