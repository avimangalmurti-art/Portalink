import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { JustifiedImageWall, type WallItem } from './JustifiedImageWall';
import type { ReorderMode } from './ImageWallLayout';
import { usePresentation } from '../../presentation/usePresentation';
import { pinchDistance } from '../../utils/pinchGesture';
import { createCatalogueGridGesture } from './catalogueGridGesture';
import { captureCatalogueDensityAnchor, restoreCatalogueDensityAnchor } from './ProjectPageBrowsingContext';

const MIN_COLUMNS = 3;
const MAX_COLUMNS = 13;
const DEFAULT_COLUMNS = 5;
const WHEEL_STEP = 10;
const unavailable = '[hidden], [inert], [aria-hidden="true"], .screen-exit';

/** Narrow scrollports fit the viewer's choice without replacing it. */
function catalogueColumnsForWidth(columns: number, width: number): number {
  const requested = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Math.round(columns)));
  return Math.min(requested, Math.max(1, Math.floor(width / 60)));
}

/** Desktop-only viewing zoom, independent of authored layouts and phone density. */
export function CatalogueProjectGrid({ items, label, reorderMode }: {
  items: WallItem[]; label: string; reorderMode?: ReorderMode;
}) {
  const [columns, setColumns] = useState(DEFAULT_COLUMNS);
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const itemKeys = items.map(item => item.key).join('|');
  const surfaceRef = useRef<HTMLDivElement>(null);
  const presentation = usePresentation();
  const reordering = reorderMode?.enabled === true;
  useEffect(() => {
    const grid = surfaceRef.current;
    const profile = grid?.closest<HTMLElement>('[data-profile-page]') ?? grid;
    if (!grid || !profile || reordering || presentation !== 'web') return;
    // The scrollport also owns blank canvas beside/under an inset profile.
    let surface: HTMLElement = profile;
    if (profile !== grid) {
      for (let parent = profile.parentElement; parent; parent = parent.parentElement) {
        if (/(auto|scroll|overlay)/.test(getComputedStyle(parent).overflowY)) { surface = parent; break; }
      }
    }
    let idle: number | undefined;
    let native: { kind: 'gesture' | 'touch'; start: number; columns: number } | null = null;
    let canvasOwned: boolean | undefined;
    const preview = createCatalogueGridGesture({ grid, scrollport: surface, getItems: () => itemsRef.current, getColumns: () => columnsRef.current,
      commit: value => { columnsRef.current = value; flushSync(() => setColumns(value)); },
      captureAnchor: () => captureCatalogueDensityAnchor(grid), restoreAnchor: anchor => restoreCatalogueDensityAnchor(grid, anchor),
      onCancel: () => { window.clearTimeout(idle); idle = undefined; native = null; canvasOwned = undefined; } });
    const visible = (element: HTMLElement) => element.isConnected && !element.closest(unavailable)
      && (preview.active || element.getBoundingClientRect().width > 0);
    const owns = (event: Event) => {
      const target = event.target as Element | null;
      if (!visible(profile) || !visible(grid) || !target?.closest || !surface.contains(target)
        || target.closest(unavailable) || target.closest('[role="dialog"], [aria-modal="true"]')) return false;
      const owner = target.closest('[data-profile-page]');
      if (owner) return owner === profile;
      if (profile === grid || profile.contains(target)) return true;
      if (!preview.active || canvasOwned === undefined) {
        const profiles = [...surface.querySelectorAll<HTMLElement>('[data-profile-page]')].filter(visible);
        canvasOwned = profiles.length === 1 && profiles[0] === profile;
      }
      return canvasOwned;
    };
    const prevent = (event: Event) => { if (event.cancelable) event.preventDefault(); };
    let pageHeight = 1;
    const begin = () => {
      if (!preview.active) pageHeight = Math.max(1, surface.clientHeight);
      return preview.begin();
    };
    const finish = () => { window.clearTimeout(idle); idle = undefined; preview.finish(); canvasOwned = undefined; };
    const yieldInput = () => { native = null; finish(); preview.cancel(); };
    let lastWheelStepTime = -Infinity, ignoreWheelUntil = -Infinity;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) { yieldInput(); return; }
      if (!owns(event)) return;
      prevent(event);
      if (native || performance.now() < ignoreWheelUntil) return;
      if (!Number.isFinite(event.deltaY) || event.deltaY === 0 || !begin()) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageHeight : 1;
      const delta = event.deltaY * unit;
      if (!Number.isFinite(delta) || delta === 0) return;
      preview.update(preview.value + delta / WHEEL_STEP);
      if (Math.round(preview.value) !== columnsRef.current) lastWheelStepTime = performance.now();
      window.clearTimeout(idle);
      idle = window.setTimeout(finish, 160);
    };
    const start = (kind: 'gesture' | 'touch', value: number, event: Event) => {
      if (!owns(event) || !Number.isFinite(value) || value <= 0) return;
      prevent(event);
      // Some browsers emit two representations of the same physical pinch.
      if (native || performance.now() - lastWheelStepTime < 220) return;
      if (!begin()) return;
      window.clearTimeout(idle); idle = undefined;
      native = { kind, start: value, columns: columnsRef.current };
    };
    const move = (kind: 'gesture' | 'touch', value: number, event: Event) => {
      if (native?.kind !== kind || !owns(event) || !Number.isFinite(value) || value <= 0) return;
      prevent(event);
      const steps = Math.log(value / native.start) / Math.log(1.1);
      preview.update(native.columns - steps);
    };
    const end = (kind: 'gesture' | 'touch') => {
      if (native?.kind !== kind) return;
      native = null;
      ignoreWheelUntil = performance.now() + 220;
      finish();
    };
    const gestureStart = (event: Event) => start('gesture', (event as Event & { scale?: number }).scale ?? 1, event);
    const gestureMove = (event: Event) => move('gesture', (event as Event & { scale?: number }).scale ?? NaN, event);
    const gestureEnd = () => end('gesture');
    const touchStart = (event: TouchEvent) => {
      const distance = pinchDistance(event.touches);
      if (distance === null) { yieldInput(); return; }
      start('touch', distance, event);
    };
    const touchMove = (event: TouchEvent) => {
      const distance = pinchDistance(event.touches);
      if (distance === null) { yieldInput(); return; }
      move('touch', distance, event);
    };
    const touchEnd = (event: TouchEvent) => { if (event.type === 'touchcancel' || event.touches.length < 2) end('touch'); };
    const pointerIntent = (event: PointerEvent) => { if (event.pointerType !== 'touch') yieldInput(); };
    const keyIntent = () => yieldInput();
    const options = { passive: false };
    surface.addEventListener('wheel', wheel, options);
    surface.addEventListener('gesturestart', gestureStart, options);
    surface.addEventListener('gesturechange', gestureMove, options);
    surface.addEventListener('gestureend', gestureEnd, options);
    surface.addEventListener('touchstart', touchStart, options);
    surface.addEventListener('touchmove', touchMove, options);
    surface.addEventListener('touchend', touchEnd);
    surface.addEventListener('touchcancel', touchEnd);
    surface.addEventListener('pointerdown', pointerIntent, true);
    surface.addEventListener('keydown', keyIntent, true);
    const resize = () => { window.clearTimeout(idle); native = null; canvasOwned = undefined; preview.cancel(); };
    window.addEventListener('resize', resize);
    return () => {
      window.clearTimeout(idle); preview.cancel();
      window.removeEventListener('resize', resize);
      surface.removeEventListener('wheel', wheel);
      surface.removeEventListener('gesturestart', gestureStart);
      surface.removeEventListener('gesturechange', gestureMove);
      surface.removeEventListener('gestureend', gestureEnd);
      surface.removeEventListener('touchstart', touchStart);
      surface.removeEventListener('touchmove', touchMove);
      surface.removeEventListener('touchend', touchEnd);
      surface.removeEventListener('touchcancel', touchEnd);
      surface.removeEventListener('pointerdown', pointerIntent, true);
      surface.removeEventListener('keydown', keyIntent, true);
    };
  }, [reordering, presentation, itemKeys]);

  return <div ref={surfaceRef} className="catalogue-project-grid">
    <JustifiedImageWall items={items} columns={columns} fitColumns={catalogueColumnsForWidth}
      label={label} reorderMode={reorderMode} allowLayoutControls={false}
      showDensityControl={false} allowZoom={false} stableCards />
  </div>;
}
