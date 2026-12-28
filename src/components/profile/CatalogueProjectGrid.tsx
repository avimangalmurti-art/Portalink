import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { JustifiedImageWall, type WallItem } from './JustifiedImageWall';
import { packProjectCardRows } from './projectCardRows';
import type { CatalogueZoomController } from '../../features/profile/useCatalogueZoom';
import type { ReorderMode } from './ImageWallLayout';
import './catalogue-zoom.css';

type Point = { x: number; y: number; width: number };
type Layout = { points: Map<string, Point>; height: number };

/** Reuses the established wall/cards; fractional movement paints transforms only. */
export function CatalogueProjectGrid({ zoom, items, label, active: visible = true, reorderMode }: {
  zoom: CatalogueZoomController; items: WallItem[]; label: string; active?: boolean; reorderMode?: ReorderMode;
}) {
  const active = visible && !reorderMode?.enabled;
  const root = useRef<HTMLDivElement>(null);
  const snapshot = useRef<{ cells: Map<string, { element: HTMLElement; point: Point }>; layouts: Map<number, Layout>; height: number; range: string } | null>(null);
  const metadataCache = useRef(new Map<string, number>());
  const pendingSettle = useRef<{ columns: number; points: Map<string, Point> } | null>(null);
  const settleFrame = useRef<number | null>(null);
  const settleTimer = useRef<number | undefined>(undefined);
  const settlingCells = useRef<HTMLElement[]>([]);
  const held = useRef<HTMLElement | null>(null);
  const clearSettle = () => {
    if (settleFrame.current !== null) window.cancelAnimationFrame(settleFrame.current);
    settleFrame.current = null; window.clearTimeout(settleTimer.current);
    settlingCells.current.forEach(cell => {
      cell.style.removeProperty('transition'); cell.style.removeProperty('transform');
      cell.style.removeProperty('transform-origin'); cell.style.removeProperty('will-change');
    });
    settlingCells.current = [];
  };
  const clearTransforms = () => {
    snapshot.current?.cells.forEach(({ element }) => { element.style.removeProperty('transform'); element.style.removeProperty('transform-origin'); element.style.removeProperty('will-change'); });
    snapshot.current = null;
    root.current?.style.removeProperty('height');
    root.current?.removeAttribute('data-adjusting');
  };
  useLayoutEffect(() => {
    clearSettle(); clearTransforms();
    const pending = pendingSettle.current;
    pendingSettle.current = null;
    const element = root.current;
    if (!element || !pending || pending.columns !== zoom.columns || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const bounds = element.getBoundingClientRect();
    element.querySelectorAll<HTMLElement>('[data-project-card-key]').forEach(cell => {
      const previous = pending.points.get(cell.dataset.projectCardKey ?? '');
      const next = cell.getBoundingClientRect();
      if (!previous || next.width <= 0) return;
      cell.style.transition = 'none'; cell.style.transformOrigin = 'top left'; cell.style.willChange = 'transform';
      cell.style.transform = `translate3d(${previous.x - (next.left - bounds.left)}px, ${previous.y - (next.top - bounds.top)}px, 0) scale(${previous.width / next.width})`;
      settlingCells.current.push(cell);
    });
    // Establish the inverse pose before the following frame removes it.
    void element.offsetWidth;
    // Correct wrapping/metadata using the actual settled DOM geometry, rather
    // than making an estimated footer height jump at the dense-grid threshold.
    settleFrame.current = window.requestAnimationFrame(() => {
      settleFrame.current = null;
      settlingCells.current.forEach(cell => { cell.style.transition = 'transform 140ms cubic-bezier(.2,.8,.2,1)'; cell.style.transform = 'none'; });
      settleTimer.current = window.setTimeout(clearSettle, 160);
    });
  }, [zoom.columns, items]);
  useEffect(() => zoom.subscribe((value, adjusting) => {
    const element = root.current;
    if (!element || !active) return;
    if (!adjusting) {
      if (snapshot.current && Number(element.dataset.columns) !== zoom.columns) {
        const bounds = element.getBoundingClientRect();
        const points = new Map<string, Point>();
        snapshot.current.cells.forEach(({ element: cell }, key) => {
          const rect = cell.getBoundingClientRect();
          points.set(key, { x: rect.left - bounds.left, y: rect.top - bounds.top, width: rect.width });
        });
        pendingSettle.current = { columns: zoom.columns, points };
      }
      clearTransforms(); return;
    }
    if (!snapshot.current) {
      clearSettle();
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0) return;
      const cells = new Map<string, { element: HTMLElement; point: Point }>();
      const metadata: Record<string, number> = {};
      element.querySelectorAll<HTMLElement>('[data-project-card-key]').forEach(cell => {
        const key = cell.dataset.projectCardKey;
        if (!key) return;
        const rect = cell.getBoundingClientRect();
        cells.set(key, { element: cell, point: { x: rect.left - bounds.left, y: rect.top - bounds.top, width: rect.width } });
        const footer = cell.querySelector<HTMLElement>('[data-project-card-metadata]');
        const natural = footer ? footer.getBoundingClientRect().height + (parseFloat(getComputedStyle(footer).marginTop) || 0) : 0;
        if (natural > 0) metadataCache.current.set(key, natural);
        // A first visit can already be dense, so no earlier normal-height
        // measurement exists. The visually hidden overlay retains natural
        // copy geometry; use it as a starting estimate, then FLIP the measured
        // settled layout below for exact wrapping.
        const copy = footer?.querySelector<HTMLElement>('.mobile-project-info-copy');
        metadata[key] = natural || metadataCache.current.get(key) || (copy ? copy.getBoundingClientRect().height : 0);
      });
      const layouts = new Map<number, Layout>();
      for (let columns = 3; columns <= 13; columns++) {
        const rows = packProjectCardRows(items, bounds.width, columns, bounds.width / columns / .82, columns >= 9 ? {} : metadata);
        const points = new Map<string, Point>();
        let y = 0;
        rows.forEach(row => {
          let x = 0;
          row.items.forEach(item => { points.set(item.key, { x, y, width: item.width }); x += item.width + 4; });
          y += row.height + 4;
        });
        layouts.set(columns, { points, height: Math.max(0, y - 4) });
      }
      snapshot.current = { cells, layouts, height: bounds.height, range: '' };
    }
    const measured = snapshot.current;
    const lower = measured.layouts.get(Math.floor(value));
    const upper = measured.layouts.get(Math.ceil(value));
    if (!lower || !upper) return;
    const fraction = value - Math.floor(value);
    const interpolate = (a: number, b: number) => a + (b - a) * fraction;
    element.dataset.adjusting = '';
    // Reserve the adjacent whole layouts, changing flow only when that pair
    // changes. Fractional frames then update compositor transforms exclusively.
    const range = `${Math.floor(value)}:${Math.ceil(value)}`;
    if (range !== measured.range) {
      measured.range = range;
      element.style.height = `${Math.max(measured.height, lower.height, upper.height)}px`;
    }
    measured.cells.forEach(({ element: cell, point: base }, key) => {
      const a = lower.points.get(key), b = upper.points.get(key);
      if (!a || !b || base.width <= 0) return;
      cell.style.transformOrigin = 'top left';
      cell.style.willChange = 'transform';
      cell.style.transform = `translate3d(${interpolate(a.x, b.x) - base.x}px, ${interpolate(a.y, b.y) - base.y}px, 0) scale(${interpolate(a.width, b.width) / base.width})`;
    });
  }), [zoom, items, active]);

  useEffect(() => {
    const element = root.current;
    if (!element || !active) return;
    let timeout: number | undefined;
    let pressTimeout: number | undefined;
    let pointer: { id: number; x: number; y: number; card: HTMLElement } | null = null;
    let suppressClick = false;
    let pinch: { distance: number; value: number } | null = null;
    const resetHeld = () => { held.current?.removeAttribute('data-catalogue-revealed'); held.current = null; };
    const stopPress = () => { window.clearTimeout(pressTimeout); pointer = null; };
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault(); event.stopPropagation();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1);
      zoom.preview(zoom.value + delta * .015);
      window.clearTimeout(timeout); timeout = window.setTimeout(() => zoom.settle(), 150);
    };
    const distance = (event: TouchEvent) => event.touches.length === 2 ? Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY) : null;
    const touchStart = (event: TouchEvent) => { const d = distance(event); if (d !== null) { stopPress(); pinch = { distance: d, value: zoom.value }; } };
    const touchMove = (event: TouchEvent) => {
      const d = distance(event); if (!pinch || d === null) return;
      if (event.cancelable) event.preventDefault();
      zoom.preview(pinch.value - Math.log(d / Math.max(1, pinch.distance)) * 5);
    };
    const touchEnd = () => { if (pinch) { pinch = null; suppressClick = true; zoom.settle(); } };
    const touchCancel = () => { pinch = null; stopPress(); zoom.cancel(); };
    const down = (event: PointerEvent) => {
      stopPress(); suppressClick = false;
      const card = (event.target as Element).closest<HTMLElement>('[data-project-preview]');
      if (held.current !== card) resetHeld();
      if (zoom.columns < 9 || event.pointerType !== 'touch' || !card || !event.isPrimary) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, card };
      pressTimeout = window.setTimeout(() => {
        if (!pointer) return;
        held.current = pointer.card; held.current.dataset.catalogueRevealed = '';
        suppressClick = true;
      }, 500);
    };
    const move = (event: PointerEvent) => { if (pointer && (event.pointerId !== pointer.id || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8)) stopPress(); };
    const click = (event: MouseEvent) => { if (suppressClick) { event.preventDefault(); event.stopPropagation(); suppressClick = false; } };
    const context = (event: Event) => { if (held.current) event.preventDefault(); };
    const outside = (event: PointerEvent) => { if (!held.current?.contains(event.target as Node)) resetHeld(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') resetHeld(); };
    const resize = () => { zoom.cancel(); clearTransforms(); };
    element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('touchstart', touchStart, { passive: true }); element.addEventListener('touchmove', touchMove, { passive: false });
    element.addEventListener('touchend', touchEnd, { passive: true }); element.addEventListener('touchcancel', touchCancel, { passive: true });
    element.addEventListener('pointerdown', down, true); element.addEventListener('pointermove', move, true);
    element.addEventListener('pointerup', stopPress, true); element.addEventListener('pointercancel', stopPress, true);
    element.addEventListener('click', click, true); element.addEventListener('contextmenu', context); element.addEventListener('keydown', key);
    document.addEventListener('pointerdown', outside); window.addEventListener('resize', resize);
    return () => {
      window.clearTimeout(timeout); stopPress(); resetHeld(); clearSettle(); clearTransforms(); pendingSettle.current = null;
      element.removeEventListener('wheel', wheel); element.removeEventListener('touchstart', touchStart); element.removeEventListener('touchmove', touchMove);
      element.removeEventListener('touchend', touchEnd); element.removeEventListener('touchcancel', touchCancel);
      element.removeEventListener('pointerdown', down, true); element.removeEventListener('pointermove', move, true);
      element.removeEventListener('pointerup', stopPress, true); element.removeEventListener('pointercancel', stopPress, true);
      element.removeEventListener('click', click, true); element.removeEventListener('contextmenu', context); element.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', resize);
    };
  }, [zoom, active]);

  return <div ref={root} className="catalogue-project-grid" data-columns={zoom.columns} data-catalogue-condensed={!reorderMode?.enabled && zoom.columns >= 9 || undefined}>
    <JustifiedImageWall items={items} columns={zoom.columns} label={label} reorderMode={reorderMode} allowLayoutControls={false} showDensityControl={false} allowZoom={false} />
  </div>;
}
