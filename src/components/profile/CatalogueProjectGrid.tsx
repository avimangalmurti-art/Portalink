import React from 'react';
import { JustifiedImageWall, type WallItem } from './JustifiedImageWall';
import type { ReorderMode } from './ImageWallLayout';

/** The two catalogues share one fixed desktop layout, independent of saved zoom. */
function catalogueColumnsForWidth(_columns: number, width: number): number {
  if (width >= 800) return 5;
  if (width >= 640) return 4;
  if (width >= 480) return 3;
  if (width >= 280) return 2;
  return 1;
}

export function CatalogueProjectGrid({ items, label, reorderMode }: {
  items: WallItem[]; label: string; reorderMode?: ReorderMode;
}) {
  return <div className="catalogue-project-grid">
    <JustifiedImageWall items={items} columns={5} fitColumns={catalogueColumnsForWidth}
      label={label} reorderMode={reorderMode} allowLayoutControls={false}
      showDensityControl={false} allowZoom={false} />
  </div>;
}
