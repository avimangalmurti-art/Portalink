export const CATALOGUE_COLLAPSE_DISTANCE = 120;
export const CATALOGUE_COMPACT_FLOW = 112;
export const CATALOGUE_HEADER_CLEARANCE = 42;

const clamp = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

export function catalogueHeaderProgress(scroll: number, enabled = true) {
  return enabled ? clamp(scroll / CATALOGUE_COLLAPSE_DISTANCE) : 0;
}

export function catalogueHeaderPaintProgress(progress: number, reducedMotion: boolean) {
  return reducedMotion ? Number(clamp(progress) >= 1) : clamp(progress);
}

export function catalogueHeaderPhases(value: number) {
  const progress = clamp(value);
  return {
    progress,
    locationOpacity: 1 - clamp(progress * 3),
    gapClose: clamp((progress - 1 / 3) * 1.5),
    linksOpacity: progress <= 0.5 ? 1 - clamp((progress - 1 / 3) * 6) : clamp((progress - 2 / 3) * 3),
    linksRightStage: clamp((progress - 0.5) * 6),
  };
}

export function catalogueHeaderFlow(expandedHeight: number, progress: number) {
  return expandedHeight + (CATALOGUE_COMPACT_FLOW - expandedHeight) * clamp(progress);
}

/** Evaluate the fully compact document, independently of its changing painted height. */
export function catalogueHeaderCapacity(profileExtent: number, headerFlow: number, viewportHeight: number) {
  return Math.max(0, profileExtent - headerFlow + CATALOGUE_COMPACT_FLOW - viewportHeight);
}

export function catalogueHeaderCanCollapse(profileExtent: number, headerFlow: number, viewportHeight: number) {
  return catalogueHeaderCapacity(profileExtent, headerFlow, viewportHeight) >= CATALOGUE_COLLAPSE_DISTANCE;
}
