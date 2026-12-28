const BANNER_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_BANNER_BYTES = 4 * 1024 * 1024;

export const BANNER_UNREADABLE = 'That banner could not be read. Choose another image.';

/** Validate the original before decoding or sending any bytes to Storage. */
export function validateBannerFile(file: Pick<File, 'type' | 'size'>): string | null {
  if (!BANNER_TYPES.has(file.type)) return 'Choose a PNG, JPEG, WebP, or GIF image.';
  if (!Number.isFinite(file.size) || file.size <= 0) return BANNER_UNREADABLE;
  if (file.size > MAX_BANNER_BYTES) return 'Choose a banner no larger than 4 MB.';
  return null;
}
