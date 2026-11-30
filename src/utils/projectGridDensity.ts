/** Shared project-card density limits; each surface chooses its own persistence. */
export const MIN_PROJECT_GRID_COLUMNS = 1;
export const MAX_PROJECT_GRID_COLUMNS = 13;
export const DEFAULT_PROJECT_GRID_COLUMNS = 2;
export const MIN_WEB_PROJECT_GRID_COLUMNS = 3;
export const DEFAULT_WEB_PROJECT_GRID_COLUMNS = MIN_WEB_PROJECT_GRID_COLUMNS;

export function normalizeProjectGridColumns(value: unknown, minimum = MIN_PROJECT_GRID_COLUMNS): number {
  const columns = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_PROJECT_GRID_COLUMNS;
  return Math.max(minimum, Math.min(MAX_PROJECT_GRID_COLUMNS, columns));
}
