import React, { useMemo, useRef } from 'react';
import { useElementSize } from '../../hooks/useElementSize';
import { useContentZoom } from '../../hooks/useContentZoom';
import { ZoomReadout } from '../ui/ZoomReadout';
import { usePresentation } from '../../presentation/usePresentation';
import { WebGalleryControls } from '../../presentation/web/WebGalleryControls';
import { ImageWallRows, WALL_GAP as GAP, type WallItem, type ReorderMode } from './ImageWallLayout';
import { ProjectPageBrowsingProvider } from './ProjectPageBrowsingContext';
import { packProjectCardRows } from './projectCardRows';
import { useProjectCardMetadata } from './useProjectCardMetadata';
export type { WallItem } from './ImageWallLayout';

const ReorderableImageWall = React.lazy(() => import('./ReorderableImageWall').then(module => ({ default: module.ReorderableImageWall })));

/**
 * A justified wall of complete cards. Every full row receives the exact chosen
 * count and fills the width. Natural metadata remains compact; artwork sizing
 * absorbs its varying height so the complete cards share one bottom edge.
 *
 * Crucially this leaves every frame at its own proportions — widths differ
 * within a row precisely BECAUSE the ratios differ. Nothing is cropped or
 * stretched to fit.
 *
 * A trailing row inherits the preceding row's height whenever its contents fit.
 * That keeps the last projects from appearing visually less important merely
 * because the collection does not divide evenly. If the inherited height would
 * overflow, it is reduced only as far as needed. DOM order is source order
 * throughout.
 */

export function JustifiedImageWall({ items, columns, label, onColumnsChange, reorderMode, allowLayoutControls = true, showDensityControl = true, allowZoom = true, fitColumns, stableCards = false }: {
  items: WallItem[];
  /** Exact card count for every complete row. */
  columns: number;
  label: string;
  /** Responsive density bound; never persists its fallback. */
  fitColumns?: (columns:number,width:number)=>number;
  onColumnsChange?: (columns: number) => void;
  reorderMode?: ReorderMode;
  /** Hides layout chrome on public shares while retaining local card zoom. */
  allowLayoutControls?: boolean;
  /** A profile header can host density selection while keeping zoom feedback. */
  showDensityControl?: boolean;
  /** Fixed guest previews retain native browser zoom without changing density. */
  allowZoom?: boolean;
  /** Desktop catalogue density keeps every cover mounted while rows regroup. */
  stableCards?: boolean;
}) {
  const isMobile = usePresentation() === 'mobile';
  const canReorder = Boolean(reorderMode?.enabled || reorderMode?.onStart);
  const stableLayout = stableCards && !isMobile && !canReorder;
  // Direct preview changes height without asking React to regroup the cards.
  const { ref, width: measuredWidth } = useElementSize<HTMLDivElement>({ widthOnly: stableLayout });
  // Retained phone catalogues must keep their cards while display:none reports
  // zero. Their existing scroll/focus restoration and return snapshot use them.
  const retainedWidth = useRef(0);
  if (!isMobile) retainedWidth.current = 0;
  else if (measuredWidth > 0) retainedWidth.current = measuredWidth;
  const width = measuredWidth || (isMobile ? retainedWidth.current : 0);
  // Measurement and pinch selection survive loading/entering/exiting reorder.
  const view = useContentZoom<HTMLDivElement>(columns, allowZoom && !reorderMode?.enabled, columns, onColumnsChange, fitColumns ? value => fitColumns(value,width) : undefined);
  // Fixed responsive catalogues may fit fewer than WEB's gesture minimum.
  const effectiveColumns = !allowZoom && fitColumns ? fitColumns(columns, width) : view.columns;
  const metadataScope = JSON.stringify([isMobile, effectiveColumns, items.map(item => item.key)]);
  const metadata = useProjectCardMetadata(ref, items, metadataScope);
  const condensedRows = useRef({ scope: metadataScope, keys: new Set<string>() });
  if (condensedRows.current.scope !== metadataScope) condensedRows.current = { scope: metadataScope, keys: new Set() };
  const rows = useMemo(() => {
    if (width === 0) return [];
    const trailingRowHeight = width / effectiveColumns / 0.82;
    return packProjectCardRows(items, width, effectiveColumns, trailingRowHeight, metadata.heights, GAP).map(row => {
      const key = row.items[0]?.key;
      if (row.condensed && key) condensedRows.current.keys.add(key);
      return { ...row, compact: row.items.some(item => metadata.compactKeys.has(item.key)), condensed: Boolean(key && condensedRows.current.keys.has(key)) };
    });
  }, [items, width, effectiveColumns, metadata.heights, metadata.compactKeys]);
  const itemIndexByKey = useMemo(() => new Map(items.map((item, index) => [item.key, index])), [items]);
  const rowProps = { rows, items, itemIndexByKey, reorderMode };
  return <div ref={view.ref} className="relative w-full">
    <ProjectPageBrowsingProvider columns={effectiveColumns} reordering={reorderMode?.enabled} surfaceRef={view.ref}>
    {allowLayoutControls && showDensityControl && !isMobile && items.length > 0 && !reorderMode?.enabled && <WebGalleryControls columns={effectiveColumns} onChange={view.chooseColumns} />}
    {allowLayoutControls && <ZoomReadout view={view} />}
    {reorderMode?.enabled ? <p id="profile-project-reorder-instructions" className="sr-only">{isMobile ? 'Swipe to scroll. Hold a project briefly, then drag to move it. Hold near the top or bottom edge to scroll while dragging. ' : ''}Drag a project card toward the space where it belongs and the nearby cards will make room. For keyboard reordering, press Space, use the arrow keys, and press Space again; Alt plus an arrow also moves one position.</p> : null}
    <div ref={ref} role="list" aria-label={label} data-profile-wall-columns={effectiveColumns} className="w-full">
      {canReorder ? <React.Suspense fallback={<ImageWallRows {...rowProps} />}>
        <ReorderableImageWall {...rowProps} />
      </React.Suspense> : <ImageWallRows {...rowProps} stableCards={stableLayout} />}
    </div>
    </ProjectPageBrowsingProvider>
  </div>;
}
