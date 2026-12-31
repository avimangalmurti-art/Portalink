import React, { useEffect, useRef, useState } from 'react';
import { JustifiedImageWall, type WallItem } from './JustifiedImageWall';
import type { ReorderMode } from './ImageWallLayout';
import { usePresentation } from '../../presentation/usePresentation';
import { pinchDistance } from '../../utils/pinchGesture';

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
    const visible = (element: HTMLElement) => element.isConnected && !element.closest(unavailable)
      && element.getBoundingClientRect().width > 0;
    const owns = (event: Event) => {
      const target = event.target as Element | null;
      if (!visible(profile) || !visible(grid) || !target?.closest || !surface.contains(target)
        || target.closest(unavailable) || target.closest('[role="dialog"], [aria-modal="true"]')) return false;
      const owner = target.closest('[data-profile-page]');
      if (owner) return owner === profile;
      if (profile === grid || profile.contains(target)) return true;
      const profiles = [...surface.querySelectorAll<HTMLElement>('[data-profile-page]')].filter(visible);
      return profiles.length === 1 && profiles[0] === profile;
    };
    const prevent = (event: Event) => { if (event.cancelable) event.preventDefault(); };
    const choose = (next: number) => {
      const value = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, next));
      columnsRef.current = value;
      setColumns(value);
    };
    let accumulated = 0, lastEventTime = 0;
    let lastWheelStepTime = -Infinity, ignoreWheelUntil = -Infinity;
    let native: { kind: 'gesture' | 'touch'; start: number; columns: number } | null = null;
    const wheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || !owns(event)) return;
      prevent(event);
      if (native || performance.now() < ignoreWheelUntil) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(1, surface.clientHeight) : 1;
      const delta = event.deltaY * unit;
      if (!Number.isFinite(delta) || delta === 0) return;
      if (event.timeStamp - lastEventTime > 220 || Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
      lastEventTime = event.timeStamp;
      accumulated += delta;
      const steps = Math.trunc(accumulated / WHEEL_STEP);
      if (!steps) return;
      lastWheelStepTime = performance.now();
      accumulated -= steps * WHEEL_STEP;
      choose(columnsRef.current + steps);
    };
    const start = (kind: 'gesture' | 'touch', value: number, event: Event) => {
      if (!owns(event) || !Number.isFinite(value) || value <= 0) return;
      prevent(event);
      // Some browsers emit two representations of the same physical pinch.
      if (native || performance.now() - lastWheelStepTime < 220) return;
      accumulated = 0;
      native = { kind, start: value, columns: columnsRef.current };
    };
    const move = (kind: 'gesture' | 'touch', value: number, event: Event) => {
      if (native?.kind !== kind || !owns(event) || !Number.isFinite(value) || value <= 0) return;
      prevent(event);
      const steps = Math.round(Math.log(value / native.start) / Math.log(1.1));
      choose(native.columns - steps);
    };
    const end = (kind: 'gesture' | 'touch') => {
      if (native?.kind !== kind) return;
      native = null;
      ignoreWheelUntil = performance.now() + 220;
    };
    const gestureStart = (event: Event) => start('gesture', (event as Event & { scale?: number }).scale ?? 1, event);
    const gestureMove = (event: Event) => move('gesture', (event as Event & { scale?: number }).scale ?? NaN, event);
    const gestureEnd = () => end('gesture');
    const touchStart = (event: TouchEvent) => {
      const distance = pinchDistance(event.touches);
      if (distance === null) { end('touch'); return; }
      start('touch', distance, event);
    };
    const touchMove = (event: TouchEvent) => {
      const distance = pinchDistance(event.touches);
      if (distance === null) { end('touch'); return; }
      move('touch', distance, event);
    };
    const touchEnd = (event: TouchEvent) => { if (event.type === 'touchcancel' || event.touches.length < 2) end('touch'); };
    const options = { passive: false };
    surface.addEventListener('wheel', wheel, options);
    surface.addEventListener('gesturestart', gestureStart, options);
    surface.addEventListener('gesturechange', gestureMove, options);
    surface.addEventListener('gestureend', gestureEnd, options);
    surface.addEventListener('touchstart', touchStart, options);
    surface.addEventListener('touchmove', touchMove, options);
    surface.addEventListener('touchend', touchEnd);
    surface.addEventListener('touchcancel', touchEnd);
    return () => {
      surface.removeEventListener('wheel', wheel);
      surface.removeEventListener('gesturestart', gestureStart);
      surface.removeEventListener('gesturechange', gestureMove);
      surface.removeEventListener('gestureend', gestureEnd);
      surface.removeEventListener('touchstart', touchStart);
      surface.removeEventListener('touchmove', touchMove);
      surface.removeEventListener('touchend', touchEnd);
      surface.removeEventListener('touchcancel', touchEnd);
    };
  }, [reordering, presentation]);

  return <div ref={surfaceRef} className="catalogue-project-grid">
    <JustifiedImageWall items={items} columns={columns} fitColumns={catalogueColumnsForWidth}
      label={label} reorderMode={reorderMode} allowLayoutControls={false}
      showDensityControl={false} allowZoom={false} />
  </div>;
}
