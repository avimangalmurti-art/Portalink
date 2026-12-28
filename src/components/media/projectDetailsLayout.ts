/** Scroll only this panel, respecting the existing translucent header underlap. */
export function scrollProjectDetailsTo(container: HTMLElement, target: HTMLElement) {
  const padding = typeof getComputedStyle === 'function'
    ? Number.parseFloat(getComputedStyle(container).scrollPaddingTop) || 0 : 0;
  const top = container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top - padding - 8;
  container.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
}

export function projectDetailsMetadata(pageCount: number | null, publishedAt?: string): string {
  const pages = pageCount !== null && Number.isFinite(pageCount) ? `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : '';
  const date = publishedAt ? new Date(publishedAt) : null;
  const published = date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date) : '';
  return [pages, published].filter(Boolean).join(', ');
}
