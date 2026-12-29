import { projectPageSelector } from './projectPageScroll';
import { motionMs, motionEase, reducedMotion } from '../../presentation/motion/motion';

export type GridPoint = { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type PagePose = { element: HTMLElement; key: string; box: Box };
export type InAppGridAnchor = {
  surface: HTMLElement; page: HTMLElement; key: string; point: GridPoint; fraction: GridPoint;
  pageNumber: number; attachmentId: string; partId: string;
};
export type InAppGridSnapshot = { anchor: InAppGridAnchor; pages: PagePose[] };

function pageIdentity(page: HTMLElement) {
  const attachmentId = page.dataset.reachAttachment ?? page.dataset.attachmentId ?? '';
  const partId = page.closest<HTMLElement>('[data-project-reading-part]')?.dataset.projectReadingPart ?? '';
  const pageNumber = Number(page.dataset.projectPageNumber);
  return { attachmentId, partId, pageNumber, key: JSON.stringify([partId, attachmentId, pageNumber]) };
}

function readingBounds(surface: HTMLElement) {
  const box = surface.getBoundingClientRect();
  const mobileReader = surface.closest('[data-mobile-page-reader]');
  const header = mobileReader?.querySelector('[data-document-reader-header]');
  const desktopHeader = surface.closest('[data-project-work-column]')?.querySelector('[data-project-page-bar]');
  const safeTop = mobileReader ? Number.parseFloat(getComputedStyle(surface).getPropertyValue('--mobile-content-safe-top')) || 0 : 0;
  return {
    top: Math.max(0, box.top, safeTop, header?.getBoundingClientRect().bottom ?? 0, desktopHeader?.getBoundingClientRect().bottom ?? 0),
    bottom: Math.min(window.innerHeight, box.bottom),
    left: Math.max(0, box.left), right: Math.min(window.innerWidth, box.right),
  };
}

/** Use the counter's visible-area rule unless the gesture supplies a focal point. */
export function captureInAppGridSnapshot(surface: HTMLElement | null, point?: GridPoint, activatedPage?: HTMLElement): InAppGridSnapshot | null {
  if (!surface?.isConnected) return null;
  const bounds = readingBounds(surface);
  if (bounds.bottom <= bounds.top || bounds.right <= bounds.left) return null;
  let selected: { page: HTMLElement; box: Box; area: number; distance: number; preferred: boolean } | undefined;
  let atReadingEnd: boolean | undefined;
  const preferredPage = Number(surface.getAttribute('data-in-app-anchor-page'));
  const pages: PagePose[] = [];
  for (const page of surface.querySelectorAll<HTMLElement>(projectPageSelector)) {
    const box = page.getBoundingClientRect();
    if (!page.isConnected || box.width <= 0 || box.height <= 0) continue;
    const area = Math.max(0, Math.min(bounds.bottom, box.bottom) - Math.max(bounds.top, box.top))
      * Math.max(0, Math.min(bounds.right, box.right) - Math.max(bounds.left, box.left));
    if (area <= 0) continue;
    if (atReadingEnd === undefined) {
      const scroller = pageScroller(page, surface);
      atReadingEnd = scroller
        ? scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
        : typeof document !== 'undefined' && window.scrollY > 0
          && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    }
    const identity = pageIdentity(page);
    const preferred = !point && identity.pageNumber === preferredPage
      && identity.attachmentId === (surface.getAttribute('data-in-app-anchor-attachment') ?? '')
      && identity.partId === (surface.getAttribute('data-in-app-anchor-part') ?? '');
    pages.push({ element: page, key: identity.key, box });
    if (activatedPage && page !== activatedPage) continue;
    const distance = point ? Math.hypot(Math.max(box.left - point.x, 0, point.x - box.right),
      Math.max(box.top - point.y, 0, point.y - box.bottom)) : 0;
    const tolerance = Math.max(0.5, (selected?.area ?? 0) / 1000);
    if (!selected || (point ? distance < selected.distance : preferred && !selected.preferred
      || preferred === selected.preferred && (atReadingEnd || area > selected.area + tolerance))) selected = { page, box, area, distance, preferred };
  }
  if (!selected) return null;
  const { page, box } = selected;
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const focal = {
    x: clamp(point?.x ?? (Math.max(bounds.left, box.left) + Math.min(bounds.right, box.right)) / 2, box.left, box.right),
    y: clamp(point?.y ?? Math.max(bounds.top, box.top), box.top, box.bottom),
  };
  return { anchor: { surface, page, ...pageIdentity(page), point: focal,
    fraction: { x: (focal.x - box.left) / box.width, y: (focal.y - box.top) / box.height } }, pages };
}

/** A page activation owns its exact tile, including a smaller final PDF page. */
export function captureActivatedInAppGridSnapshot(surface: HTMLElement | null, target: EventTarget | null, point?: GridPoint): InAppGridSnapshot | null {
  if (!surface?.isConnected) return null;
  const page = (target as HTMLElement | null)?.closest?.<HTMLElement>(projectPageSelector);
  if (!page || !surface.contains(page)) return null;
  const bounds = readingBounds(surface), box = page.getBoundingClientRect();
  const left = Math.max(bounds.left, box.left), right = Math.min(bounds.right, box.right);
  const top = Math.max(bounds.top, box.top), bottom = Math.min(bounds.bottom, box.bottom);
  if (right <= left || bottom <= top) return null;
  const focal = { x: Math.max(left, Math.min(right, point?.x ?? (left + right) / 2)),
    y: Math.max(top, Math.min(bottom, point?.y ?? (top + bottom) / 2)) };
  return captureInAppGridSnapshot(surface, focal, page);
}

function resolvePage(anchor: InAppGridAnchor) {
  if (anchor.page.isConnected && anchor.surface.contains(anchor.page)) return anchor.page;
  return Array.from(anchor.surface.querySelectorAll<HTMLElement>(projectPageSelector))
    .find(page => pageIdentity(page).key === anchor.key);
}

/** Re-resolve the scroll host: changing grid modes can replace the old one. */
function pageScroller(page: HTMLElement, surface: HTMLElement): HTMLElement | null {
  for (let current: HTMLElement | null = page.parentElement; current && surface.contains(current); current = current.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(current).overflowY)) return current;
    if (current === surface) break;
  }
  return surface.closest('[data-mobile-page-reader], [data-mobile-project-view]') ? null : surface;
}

/** Preserve a point in the same attachment/page, rather than an old pixel scroll. */
export function restoreInAppGridAnchor(anchor: InAppGridAnchor): boolean {
  if (!anchor.surface.isConnected) return false;
  const page = resolvePage(anchor);
  if (!page?.isConnected) return false;
  const box = page.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return false;
  const bounds = readingBounds(anchor.surface);
  if (bounds.bottom <= bounds.top || bounds.right <= bounds.left) return false;
  const point = { x: Math.max(bounds.left, Math.min(bounds.right, anchor.point.x)),
    y: Math.max(bounds.top, Math.min(bounds.bottom - Math.min(24, (bounds.bottom - bounds.top) / 4), anchor.point.y)) };
  const dx = box.left + anchor.fraction.x * box.width - point.x;
  const dy = box.top + anchor.fraction.y * box.height - point.y;
  const scroller = pageScroller(page, anchor.surface);
  if (scroller) {
    if (Math.abs(dx) > 0.5) scroller.scrollLeft += dx;
    if (Math.abs(dy) > 0.5) scroller.scrollTop += dy;
  } else if (Math.abs(dy) > 0.5) {
    window.scrollTo({ top: Math.max(0, window.scrollY + dy), behavior: 'instant' });
  }
  return true;
}

/** Animate only painted pages; controls, focus and page DOM remain in place. */
export function animateInAppGridChange(snapshot: InAppGridSnapshot): () => void {
  if (reducedMotion()) return () => undefined;
  const previous = new Map(snapshot.pages.map(page => [page.key, page.box]));
  const running: Animation[] = [];
  for (const page of snapshot.anchor.surface.querySelectorAll<HTMLElement>(projectPageSelector)) {
    const before = previous.get(pageIdentity(page).key);
    if (!before || typeof page.animate !== 'function') continue;
    const after = page.getBoundingClientRect();
    if (!after.width || !after.height) continue;
    const dx = before.left - after.left, dy = before.top - after.top;
    const scaleX = before.width / after.width, scaleY = before.height / after.height;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(scaleX - 1) < 0.005 && Math.abs(scaleY - 1) < 0.005) continue;
    running.push(page.animate([
      { transformOrigin: '0 0', transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scaleX}, ${scaleY})` },
      { transformOrigin: '0 0', transform: 'none' },
    ], { duration: motionMs('base'), easing: motionEase() }));
  }
  return () => running.forEach(animation => animation.cancel());
}
