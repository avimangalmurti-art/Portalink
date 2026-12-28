import { useLayoutEffect, useMemo, useRef, useState } from 'react';

export const CATALOGUE_ZOOM_MIN = 3;
export const CATALOGUE_ZOOM_MAX = 13;
export const CATALOGUE_ZOOM_DEFAULT = 5;
export const clampCatalogueZoom = (value: number) => Math.max(CATALOGUE_ZOOM_MIN, Math.min(CATALOGUE_ZOOM_MAX, Number.isFinite(value) ? value : CATALOGUE_ZOOM_DEFAULT));

type Listener = (value: number, adjusting: boolean) => void;
type AnimationHost = {
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (id: number) => void;
  now: () => number;
  reducedMotion: () => boolean;
};
export type CatalogueZoomController = {
  readonly columns: number;
  readonly value: number;
  preview: (value: number) => void;
  settle: (value?: number) => void;
  choose: (value: number) => void;
  cancel: () => void;
  subscribe: (listener: Listener) => () => void;
  sync: (value: number) => void;
  dispose: () => void;
};

/** Fractional movement never writes a layout. Only a completed whole step commits. */
export function createCatalogueZoomController(initial: number, onCommit: (value: number) => void, host: AnimationHost = {
  requestFrame: callback => window.requestAnimationFrame(callback),
  cancelFrame: id => window.cancelAnimationFrame(id),
  now: () => performance.now(),
  reducedMotion: () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
}, isEnabled = () => true): CatalogueZoomController {
  let columns = Math.round(clampCatalogueZoom(initial));
  let value = columns;
  let frame: number | null = null;
  let disposed = false;
  const listeners = new Set<Listener>();
  const stop = () => { if (frame !== null) host.cancelFrame(frame); frame = null; };
  const publish = (adjusting: boolean) => listeners.forEach(listener => listener(value, adjusting));
  const commit = (next: number) => {
    stop();
    const changed = next !== columns;
    columns = next; value = next;
    publish(false);
    if (changed && !disposed && isEnabled()) onCommit(next);
  };
  const settle = (requested = value) => {
    stop();
    if (disposed || !isEnabled()) return;
    const target = Math.round(clampCatalogueZoom(requested));
    const start = value;
    if (host.reducedMotion() || Math.abs(target - start) < .001) { commit(target); return; }
    const started = host.now();
    const animate = (time: number) => {
      frame = null;
      if (disposed || !isEnabled()) return;
      const progress = Math.min(1, Math.max(0, (time - started) / 160));
      value = start + (target - start) * (1 - Math.pow(1 - progress, 3));
      if (progress === 1) commit(target);
      else { publish(true); frame = host.requestFrame(animate); }
    };
    frame = host.requestFrame(animate);
  };
  return {
    get columns() { return columns; },
    get value() { return value; },
    preview(next) {
      if (disposed || !isEnabled()) return;
      stop(); value = clampCatalogueZoom(next);
      frame = host.requestFrame(() => { frame = null; if (!disposed && isEnabled()) publish(true); });
    },
    settle,
    choose: next => settle(clampCatalogueZoom(next)),
    cancel() { stop(); value = columns; if (!disposed) publish(false); },
    subscribe(listener) { listeners.add(listener); listener(value, false); return () => { listeners.delete(listener); }; },
    sync(next) { stop(); columns = Math.round(clampCatalogueZoom(next)); value = columns; if (!disposed) publish(false); },
    dispose() { disposed = true; stop(); listeners.clear(); },
  };
}

/** Scoped to one profile; retained/inactive catalogues cannot finish old gestures. */
export function useCatalogueZoom({ columns, onCommit, active = true, scope }: {
  columns: number; onCommit: (value: number) => void; active?: boolean; scope: string;
}) {
  const latest = useRef({ onCommit, active });
  latest.current = { onCommit, active };
  const [, render] = useState(0);
  const controller = useMemo(() => createCatalogueZoomController(columns, value => {
    render(revision => revision + 1);
    latest.current.onCommit(value);
  }, undefined, () => latest.current.active), [scope]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const next = Math.round(clampCatalogueZoom(columns));
    if (next !== controller.columns) { controller.sync(next); render(revision => revision + 1); }
  }, [columns, controller]);
  useLayoutEffect(() => { if (!active) controller.cancel(); }, [active, controller]);
  // StrictMode replays effects with the same memoized controller. Cancel owned
  // work without permanently disabling the controller during that replay.
  useLayoutEffect(() => () => controller.cancel(), [controller]);
  return controller;
}
