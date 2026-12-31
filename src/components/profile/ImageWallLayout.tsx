import React from 'react';
import { positionImageWallRows, type PositionedWallCell } from './projectCardRows';

export const WALL_GAP = 4;
export type WallItem = {
  key: string;
  /** width / height. The frame's own proportion — never modified here. */
  ratio: number;
  content: React.ReactNode;
};
export type ReorderMode = {
  enabled: boolean;
  disabled?: boolean;
  onStart?: () => void;
  onMove: (sourceKey: string, targetKey: string) => void;
  onMoveByOffset: (key: string, offset: -1 | 1) => void;
};
export type WallRow = {
  items: (WallItem & { width: number; height: number })[];
  height: number;
  justified: boolean;
  compact?: boolean;
  condensed?: boolean;
};
export type ImageWallCardProps = {
  item: WallRow['items'][number] & { height: number };
  itemIndex: number;
  itemCount: number;
  rowJustified: boolean;
  isReordering: boolean;
  isDisabled: boolean;
  shouldReduceMotion: boolean;
  reorderMode?: ReorderMode;
};
export type ImageWallRowsProps = {
  rows: WallRow[];
  items: WallItem[];
  itemIndexByKey: Map<string, number>;
  reorderMode?: ReorderMode;
};

/** Keep the browsing frames identical to a stationary sortable card. */
function StaticWallCard({ item, rowJustified, placement }: ImageWallCardProps & { placement?: PositionedWallCell }) {
  return <div role="listitem" data-project-preview-cell="" data-project-card-key={item.key}
    data-stable-catalogue-ratio={placement ? item.ratio : undefined}
    data-project-row-compact={placement?.compact || undefined} data-project-row-condensed={placement?.condensed || undefined}
    className="min-w-0" style={{
    ...(placement ? { position: 'absolute', left: placement.x, top: placement.y, width: item.width }
      : { flex: rowJustified ? `1 1 ${item.width}px` : `0 0 ${item.width}px`, alignSelf: 'flex-start' }),
    '--project-cover-height': `${item.height}px`,
  } as React.CSSProperties & { '--project-cover-height': string }}>
    <div className="w-full min-w-0"><div className="relative w-full"><div className="w-full">{item.content}</div></div></div>
  </div>;
}

/** Shared row geometry for plain browsing, lazy fallback and active ordering. */
export function ImageWallRows({ rows, items, itemIndexByKey, reorderMode, Card = StaticWallCard, shouldReduceMotion = false, stableCards = false }: ImageWallRowsProps & {
  Card?: React.ComponentType<ImageWallCardProps>;
  shouldReduceMotion?: boolean;
  stableCards?: boolean;
}) {
  if (stableCards && !reorderMode?.enabled && !reorderMode?.onStart && Card === StaticWallCard) {
    const layout = positionImageWallRows(rows);
    return <div data-stable-catalogue-wall="" className="relative w-full" style={{ height: layout.height }}>
      {layout.cells.map(cell => <StaticWallCard key={cell.item.key} item={cell.item} placement={cell}
        itemIndex={itemIndexByKey.get(cell.item.key) ?? 0} itemCount={items.length} rowJustified={cell.justified}
        isReordering={false} isDisabled={false} shouldReduceMotion={shouldReduceMotion} />)}
    </div>;
  }
  return <>{rows.map((row, rowIndex) => <div key={row.items[0]?.key ?? rowIndex} data-project-row-compact={row.compact || undefined} data-project-row-condensed={row.condensed || undefined} className="flex w-full" style={{
    gap: WALL_GAP,
    marginBottom: rowIndex === rows.length - 1 ? 0 : WALL_GAP,
  }}>
    {row.items.map(item => <Card key={item.key} item={item}
      itemIndex={itemIndexByKey.get(item.key) ?? 0} itemCount={items.length} rowJustified={row.justified}
      isReordering={Boolean(reorderMode?.enabled)} isDisabled={Boolean(reorderMode?.disabled)}
      shouldReduceMotion={shouldReduceMotion} reorderMode={reorderMode} />)}
  </div>)}</>;
}
