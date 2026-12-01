import type { WallItem, WallRow } from './ImageWallLayout';

const EPSILON = 0.0001;

/** Share the complete card height while leaving each artwork at its real ratio. */
export function packProjectCardRows(items: WallItem[], width: number, columns: number, trailingRowHeight: number,
  metadataHeights: Readonly<Record<string, number>> = {}, gap = 4): WallRow[] {
  const rows: WallRow[] = [];
  const count = Math.max(1, Math.floor(columns));
  const extra = (key: string) => {
    const height = metadataHeights[key];
    return Number.isFinite(height) && height > 0 ? height : 0;
  };
  for (let index = 0; index < items.length; index += count) {
    const entries = items.slice(index, index + count);
    const ratioSum = entries.reduce((sum, item) => sum + item.ratio, 0);
    const available = Math.max(0, width - gap * (entries.length - 1));
    const weightedMetadata = entries.reduce((sum, item) => sum + item.ratio * extra(item.key), 0);
    const maximumMetadata = Math.max(0, ...entries.map(item => extra(item.key)));
    const fittingHeight = (available + weightedMetadata) / ratioSum;
    const justified = entries.length === count;
    const inherited = rows[rows.length - 1]?.height ?? trailingRowHeight;
    const height = justified ? fittingHeight : Math.min(Math.max(inherited, maximumMetadata + EPSILON), fittingHeight);
    const condensed = height <= maximumMetadata + EPSILON || !Number.isFinite(height);
    // Even one-line titles can leave dated and undated footers too different
    // for a positive ratio-preserving solution. A single natural text line for
    // title and secondary removes that difference without padding a footer.
    // Keep a safe frame until that condensed presentation is measured.
    const fallbackArtwork = available / ratioSum;
    rows.push({
      justified,
      condensed,
      height: condensed ? fallbackArtwork + maximumMetadata : height,
      items: entries.map(item => {
        const artworkHeight = condensed ? fallbackArtwork : Math.max(0, height - extra(item.key));
        return { ...item, height: artworkHeight, width: artworkHeight * item.ratio };
      }),
    });
  }
  return rows;
}
