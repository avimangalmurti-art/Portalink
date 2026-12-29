import type { ImagePosition } from '../../types/imageCrop';

/** Canonical crop metadata never changes or rasterizes the saved source image. */
export function isValidBannerPosition(value: unknown): value is ImagePosition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const position = value as Record<string, unknown>;
  if (Object.keys(position).length !== 3 || !['x', 'y', 'zoom'].every(key => Object.prototype.hasOwnProperty.call(position, key))) return false;
  return typeof position.x === 'number' && Number.isFinite(position.x) && position.x >= 0 && position.x <= 1
    && typeof position.y === 'number' && Number.isFinite(position.y) && position.y >= 0 && position.y <= 1
    && typeof position.zoom === 'number' && Number.isFinite(position.zoom) && position.zoom >= 1 && position.zoom <= 3;
}

/** Ignore obsolete or malformed framing rather than applying it to another image. */
export function readBannerPosition(value: unknown, sourceUrl: string | null | undefined): ImagePosition | null {
  if (!sourceUrl || !value || typeof value !== 'object' || Array.isArray(value)) return null;
  const framing = value as Record<string, unknown>;
  if (Object.keys(framing).length !== 4 || !['sourceUrl', 'x', 'y', 'zoom'].every(key => Object.prototype.hasOwnProperty.call(framing, key))
    || framing.sourceUrl !== sourceUrl) return null;
  const position = { x: framing.x, y: framing.y, zoom: framing.zoom };
  return isValidBannerPosition(position) ? position : null;
}
