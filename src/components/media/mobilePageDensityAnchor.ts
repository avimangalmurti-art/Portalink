import { projectPageSelector } from './projectPageScroll';

export type MobilePageDensityAnchor = {
  surface: HTMLElement;
  page: HTMLElement;
  attachmentId: string;
  partId: string;
  pageNumber: string;
  fraction: number;
  viewportY: number;
};

function identity(page: HTMLElement) {
  return {
    attachmentId: page.dataset.reachAttachment ?? '',
    partId: page.closest<HTMLElement>('[data-project-reading-part]')?.dataset.projectReadingPart ?? '',
    pageNumber: page.dataset.projectPageNumber ?? '',
  };
}

/** Capture a point in the visible page before changing the mobile column count. */
export function captureMobilePageDensityAnchor(surface: HTMLElement | null): MobilePageDensityAnchor | null {
  if (!surface?.isConnected || window.innerHeight <= 0) return null;
  const safeTop = parseFloat(getComputedStyle(surface).getPropertyValue('--mobile-content-safe-top')) || 0;
  const header = surface.closest('[data-mobile-page-reader]')?.querySelector('[data-document-reader-header]');
  const readingTop = Math.min(window.innerHeight - 1, Math.max(0, safeTop, header?.getBoundingClientRect().bottom ?? 0));
  let selected: { page: HTMLElement; rect: DOMRect; distance: number } | null = null;
  for (const page of surface.querySelectorAll<HTMLElement>(projectPageSelector)) {
    const rect = page.getBoundingClientRect();
    if (!page.isConnected || rect.height <= 0 || rect.width <= 0 || rect.bottom <= readingTop ||
      rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) continue;
    const distance = Math.max(0, rect.top - readingTop);
    if (!selected || distance < selected.distance) selected = { page, rect, distance };
  }
  if (!selected) return null;
  const { page, rect } = selected;
  const viewportY = Math.max(readingTop, rect.top);
  return { surface, page, ...identity(page), fraction: (viewportY - rect.top) / rect.height, viewportY };
}

/** A column change can remount image pages; recover the same page by its identity. */
export function restoreMobilePageDensityAnchor(anchor: MobilePageDensityAnchor | null): boolean {
  if (!anchor?.surface.isConnected) return false;
  const { surface } = anchor;
  const page = anchor.page.isConnected && surface.contains(anchor.page) ? anchor.page
    : Array.from(surface.querySelectorAll<HTMLElement>(projectPageSelector)).find(candidate => {
      const candidateIdentity = identity(candidate);
      return candidateIdentity.pageNumber === anchor.pageNumber && candidateIdentity.attachmentId === anchor.attachmentId &&
        candidateIdentity.partId === anchor.partId;
    });
  if (!page?.isConnected) return false;
  const rect = page.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const top = Math.max(0, window.scrollY + rect.top + rect.height * anchor.fraction - anchor.viewportY);
  window.scrollTo({ top, behavior: 'instant' });
  return true;
}
