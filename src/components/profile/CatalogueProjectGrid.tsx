import React, { useEffect, useRef, useState } from 'react';
import { JustifiedImageWall, type WallItem } from './JustifiedImageWall';
import type { ReorderMode } from './ImageWallLayout';

const MIN_COLUMNS = 3;
const MAX_COLUMNS = 13;
const DEFAULT_COLUMNS = 5;
const WHEEL_STEP = 40;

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
  const surfaceRef = useRef<HTMLDivElement>(null);
  const reordering = reorderMode?.enabled === true;
  useEffect(() => {
    const grid = surfaceRef.current;
    // Keep the next pinch available over canvas exposed by a shorter grid.
    const surface = grid?.closest<HTMLElement>('[data-profile-page]') ?? grid;
    if (!surface || reordering) return;
    let accumulated = 0, lastEventTime = 0;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(1, surface.clientHeight) : 1;
      const delta = event.deltaY * unit;
      if (!Number.isFinite(delta) || delta === 0) return;
      if (event.timeStamp - lastEventTime > 220 || Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
      lastEventTime = event.timeStamp;
      accumulated += delta;
      const steps = Math.trunc(accumulated / WHEEL_STEP);
      if (!steps) return;
      accumulated -= steps * WHEEL_STEP;
      setColumns(current => Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, current + steps)));
    };
    surface.addEventListener('wheel', wheel, { passive: false });
    return () => surface.removeEventListener('wheel', wheel);
  }, [reordering]);

  return <div ref={surfaceRef} className="catalogue-project-grid">
    <JustifiedImageWall items={items} columns={columns} fitColumns={catalogueColumnsForWidth}
      label={label} reorderMode={reorderMode} allowLayoutControls={false}
      showDensityControl={false} allowZoom={false} />
  </div>;
}
