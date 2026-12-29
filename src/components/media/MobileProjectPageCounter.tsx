import { useMobileScreenActions } from '../../presentation/mobile/MobileContextActions';
import { contextActions } from '../../presentation/mobile/contextActions';
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { MobilePageThumbnails, type ReadingPartPreviews } from './MobilePageThumbnails';
import { projectPageSelector, projectReadingParts, type ProjectReadingPart } from './projectPageScroll';
import type { PdfDocument } from './PdfPage';
import { MobileProjectPageDensityControl } from './MobileProjectPageDensityControl';

export type PagePosition = { scope: string; current: number; total: number; ready?: boolean;
  attachmentId?: string; attachmentPage?: number; attachmentTotal?: number };

type ReadingMeasurement = { position: PagePosition; parts: ProjectReadingPart[] };

/** Read the pages actually displayed by the current renderer, including lazy PDF pages. */
export function MobileProjectPageCounter({ surfaceRef, scope, previewSources = [], pdfDocument = null, readingPartPreviews, onPositionChange, showControl = true, readingMode = false, showProgress = readingMode, onSelectPage, density, inHeader = false, closeRequest, densityInPreviews = false }: {
  density?: { value: number; saving: boolean; onPreview?: (value: number) => void; onChange: (value: number) => void; onCommit?: (value: number) => void };
  onPositionChange?: (position: PagePosition | null) => void;
  showControl?: boolean;
  inHeader?: boolean;
  /** A different surrounding panel state dismisses previews without moving the reader. */
  closeRequest?: string;
  densityInPreviews?: boolean;
  readingMode?: boolean;
  /** Images and documents share scroll-based reading progress. */
  showProgress?: boolean;
  onSelectPage?: (page: number) => void;
  surfaceRef: React.RefObject<HTMLDivElement>;
  scope: string;
  previewSources?: readonly (string | null | undefined)[];
  pdfDocument?: PdfDocument | null;
  readingPartPreviews?: ReadingPartPreviews;
}) {
  const measurement = useProjectPageMeasurement(surfaceRef, scope, inHeader);
  const position = measurement?.position ?? null;
  const [openScope, setOpenScope] = useState<string | null>(null);
  const open = showControl && openScope === scope && position?.scope === scope;
  const navigatorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (event.target instanceof Node && !navigatorRef.current?.contains(event.target)) setOpenScope(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation();
      setOpenScope(null);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  useEffect(() => { setOpenScope(null); }, [closeRequest]);

  useEffect(() => { onPositionChange?.(position); }, [position, onPositionChange]);
  useEffect(() => () => onPositionChange?.(null), [onPositionChange]);
  useMobileScreenActions(showControl && position?.scope === scope ? contextActions('project', { signedIn: true }, { handlers: { pageIndex: () => setOpenScope(scope) } }) : null, 12);
  if (!position || position.scope !== scope) return null;
  const showDensity = Boolean(density && showControl && position.total > 1);
  const densityControl = showDensity && density && <MobileProjectPageDensityControl key={scope} {...density} />;
  return <div ref={navigatorRef} data-mobile-page-navigator="" data-page-counter-inline={inHeader ? '' : undefined} data-page-density-enabled={showDensity || undefined} data-document-reader-header={readingMode || showProgress || undefined} data-project-reading-control={readingMode || showProgress || undefined}>
    {!densityInPreviews && densityControl}
    <button hidden={!showControl} ref={triggerRef} type="button" data-mobile-project-page-count="" data-ui-shape="capsule" className="mobile-project-page-counter"
    aria-label={`Page ${position.current} of ${position.total}. ${open ? 'Hide' : 'Show'} page previews`}
    aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpenScope(open ? null : scope)}>
    <span>{`${position.current} / ${position.total}`}</span>
    </button>
    {showProgress && <progress aria-label="Reading progress" aria-valuetext={`Page ${position.current} of ${position.total}`} value={position.current} max={position.total} />}
    {open && <MobilePageThumbnails beforeContent={densityInPreviews ? densityControl : undefined} onSelectPage={onSelectPage} id={panelId} current={position.current} total={position.total} surfaceRef={surfaceRef}
      previewSources={previewSources} pdfDocument={pdfDocument} readingParts={measurement?.parts} readingPartPreviews={readingPartPreviews} />}
  </div>;
}

export function DesktopProjectPageCounter({ surfaceRef, scope, fallbackTotal }: {
  surfaceRef: React.RefObject<HTMLDivElement>;
  scope: string;
  /** Canonical metadata keeps the header stable while rendered pages mount. */
  fallbackTotal?: number | null;
}) {
  const position = useProjectPageMeasurement(surfaceRef, scope, true)?.position;
  const measured = position?.scope === scope ? position : null;
  const total = measured?.total ?? (Number.isSafeInteger(fallbackTotal) && (fallbackTotal ?? 0) > 0 ? fallbackTotal : null);
  if (!total) return null;
  const current = measured?.current ?? 1;
  return <div data-desktop-project-page-count="">
    <span aria-hidden="true">{current} / {total}</span>
    <span className="sr-only">Page {current} of {total}</span>
  </div>;
}

function useProjectPageMeasurement(surfaceRef: React.RefObject<HTMLDivElement>, scope: string, desktop = false) {
  const [measurement, setMeasurement] = useState<ReadingMeasurement | null>(null);
  useLayoutEffect(() => {
    let surface: HTMLDivElement | null = null;
    let scroller: Element | null = null;
    let frame: number | null = null;
    let stopped = false;
    const observedPages = new Set<HTMLElement>();
    const measure = () => {
      frame = null;
      if (stopped) return;
      if (!surface) {
        surface = surfaceRef.current;
        if (!surface) return;
        surface.addEventListener('scroll', onSurfaceScroll, { passive: true, capture: true });
        surface.addEventListener('load', schedule, true);
        mutations?.observe(surface, { childList: true, subtree: true, attributes: true,
          attributeFilter: ['data-project-page-number', 'data-project-page-total', 'data-project-page-ready', 'data-project-reading-part', 'data-project-reading-count',
            'data-in-app-anchor-attachment', 'data-in-app-anchor-part', 'data-in-app-anchor-page', 'data-in-app-page-grid'] });
        resize?.observe(surface);
      }
      const bounds = surface.getBoundingClientRect();
      const inAppHeader = surface.hasAttribute('data-in-app-page-grid')
        ? surface.closest('[data-project-work-column]')?.querySelector('[data-project-page-bar]') : null;
      const top = Math.max(0, bounds.top, inAppHeader?.getBoundingClientRect().bottom ?? 0);
      const bottom = Math.min(window.innerHeight, bounds.bottom);
      const left = Math.max(0, bounds.left);
      const right = Math.min(window.innerWidth, bounds.right);
      const sections = projectReadingParts(surface);
      const parts = sections.map(({ attachmentId, firstPage, count }) => ({ attachmentId, firstPage, count }));
      const totalPages = parts.reduce((sum, part) => sum + part.count, 0);
      const complete = parts.every(part => part.count > 0);
      const pages = sections.length
        ? sections.flatMap(({ element, ...part }) => Array.from(element.querySelectorAll<HTMLElement>(projectPageSelector), page => ({ page, part })))
        : Array.from(surface.querySelectorAll<HTMLElement>(projectPageSelector), page => ({ page, part: undefined }));
      const presentPages = new Set(pages.map(({ page }) => page));
      for (const previous of observedPages) {
        if (!presentPages.has(previous)) {
          resize?.unobserve(previous);
          observedPages.delete(previous);
        }
      }
      let visible: PagePosition | null = null;
      let anchored: PagePosition | null = null;
      let largestArea = 0;
      // At the end of a vertical document, a short final page can occupy less
      // area than the preceding portrait page. It is still the current page.
      const atReadingEnd = desktop
        ? scroller && surface.contains(scroller) && scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
        : window.scrollY > 0 && surface.closest('[data-mobile-page-reader]')
          && !surface.querySelector('[data-mobile-focused-view]')
          && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      for (const { page, part } of pages) {
        if (!observedPages.has(page)) {
          resize?.observe(page);
          observedPages.add(page);
        }
        const attachmentPage = Number(page.dataset.projectPageNumber);
        const attachmentTotal = Number(page.dataset.projectPageTotal);
        if (!complete || !Number.isInteger(attachmentPage) || !Number.isInteger(attachmentTotal) || attachmentPage < 1 || attachmentTotal < attachmentPage) continue;
        const current = part ? part.firstPage + attachmentPage - 1 : attachmentPage;
        const total = part ? totalPages : attachmentTotal;
        const rect = page.getBoundingClientRect();
        const area = Math.max(0, Math.min(bottom, rect.bottom) - Math.max(top, rect.top))
          * Math.max(0, Math.min(right, rect.right) - Math.max(left, rect.left));
        if (area > 0 && surface.hasAttribute('data-in-app-page-grid') && surface.dataset.inAppAnchorPage
          && page.dataset.projectPageNumber === surface.dataset.inAppAnchorPage
          && (page.dataset.reachAttachment ?? '') === surface.dataset.inAppAnchorAttachment
          && (page.closest<HTMLElement>('[data-project-reading-part]')?.dataset.projectReadingPart ?? '') === surface.dataset.inAppAnchorPart) {
          anchored = { scope, current, total, ready: page.dataset.projectPageReady !== 'false',
            ...(part && { attachmentId: part.attachmentId, attachmentPage, attachmentTotal }) };
        }
        // Fractional desktop column widths can differ slightly in the same row.
        const tieTolerance = desktop ? Math.max(0.5, largestArea / 1000) : 0.5;
        // Equivalent coverage follows page order rather than DOM column order.
        if (area > 0 && (atReadingEnd ? !visible || current > visible.current
          : area > largestArea + tieTolerance || (Math.abs(area - largestArea) <= tieTolerance && (!visible || current < visible.current)))) {
          largestArea = area;
          visible = { scope, current, total, ready: page.dataset.projectPageReady !== 'false',
            ...(part && { attachmentId: part.attachmentId, attachmentPage, attachmentTotal }) };
        }
      }
      // A reflow can put the retained page beside an equally visible earlier
      // page. Keep its identity until the next deliberate reading movement.
      visible = anchored ?? visible;
      setMeasurement(previous => {
        if (!visible) return null;
        if (!previous) return { position: visible, parts };
        const current = previous.position;
        return current.scope === visible.scope && current.current === visible.current && current.total === visible.total && current.ready === visible.ready
          && current.attachmentId === visible.attachmentId && current.attachmentPage === visible.attachmentPage && current.attachmentTotal === visible.attachmentTotal
          && previous.parts.length === parts.length && previous.parts.every((part, index) => part.attachmentId === parts[index].attachmentId && part.count === parts[index].count)
          ? previous : { position: visible, parts };
      });
    };
    const schedule = () => {
      if (!stopped && frame === null) frame = requestAnimationFrame(measure);
    };
    const onSurfaceScroll = (event: Event) => {
      if (desktop && event.target instanceof Element) scroller = event.target;
      schedule();
    };
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule);
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    // A child layout effect can precede assignment of its parent's surface ref.
    schedule();
    return () => {
      stopped = true;
      if (frame !== null) cancelAnimationFrame(frame);
      surface?.removeEventListener('scroll', onSurfaceScroll, true);
      surface?.removeEventListener('load', schedule, true);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      mutations?.disconnect();
      resize?.disconnect();
    };
  }, [desktop, scope, surfaceRef]);
  return measurement;
}
