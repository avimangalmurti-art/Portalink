/** Geometry shared by the touch rail and its non-browser tests. */
export type TimelineScrollRange = { minimum: number; maximum: number };

const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

/** Profile top through the last Timeline item, bounded by the actual scroller. */
export function timelineScrollRange({ scrollTop, maximum, scopeTop, contentBottom, viewportTop, viewportBottom }: {
  scrollTop: number; maximum: number; scopeTop: number; contentBottom: number; viewportTop: number; viewportBottom: number;
}): TimelineScrollRange {
  const limit = Math.max(0, maximum);
  const minimum = clamp(scrollTop + scopeTop - viewportTop, 0, limit);
  return { minimum, maximum: clamp(scrollTop + contentBottom - viewportBottom, minimum, limit) };
}

export function timelineScrollProgress(scrollTop: number, range: TimelineScrollRange): number {
  return range.maximum > range.minimum ? clamp((scrollTop - range.minimum) / (range.maximum - range.minimum), 0, 1) : 0;
}

export function timelineScrollTarget(progress: number, range: TimelineScrollRange): number {
  return range.minimum + clamp(progress, 0, 1) * Math.max(0, range.maximum - range.minimum);
}

/** Preserve the finger's grip inside the thumb instead of snapping its centre. */
export function timelinePointerProgress(clientY: number, trackTop: number, trackHeight: number, thumbHeight: number, grabOffset = thumbHeight / 2): number {
  const travel = trackHeight - thumbHeight;
  return travel > 0 ? clamp((clientY - trackTop - grabOffset) / travel, 0, 1) : 0;
}

/** A continuous local wave, with an equal baseline beyond four nearby ticks. */
export function timelineWaveScale(tick: number, center: number): number {
  const distance = Math.abs(tick - center);
  return distance < 4 ? 1 + 2.5 * (1 + Math.cos(Math.PI * distance / 4)) / 2 : 1;
}
