import {createPageRenderQueue, queuePageRender, type PageRenderTask} from './pageRenderQueue';
import { rememberPageHeading } from '../../features/reads/pageHeadings';
import { useDocumentReadingScroll } from './useDocumentReadingScroll';
import { useDesktopPagePacking } from './useDesktopPagePacking';
import React, { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, RotateCcwIcon } from 'lucide-react';
import { loadPdfJs, pdfSourceOptions } from './PdfPage';
import { pdfRangeOptions } from './pdfRangeTransport';
import type { PdfDocument, PdfLoadingTask, PdfPageProxy } from './PdfPage';
import type { ProjectAttachment } from '../../types/domain';
import { MAX_PAGES_PER_ROW, MOBILE_MAX_PAGES_PER_ROW, normalizeMobilePagesPerRow, normalizePagesPerRow } from '../../features/projects/pageLayout';
import { useSinglePageZoom } from './useSinglePageZoom';
import { useFocusedPageSwipe } from './useFocusedPageSwipe';
import { readViewerMemory, updateViewerMemory } from './viewerMemory';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { MediaInteractionBar } from '../../features/media-interactions/MediaInteractionBar';
import { FocusedPageExitControl } from './FocusedPageExitControl';
import { FocusedPageCounter } from './FocusedPageCounter';
import { markRumPdf, rumViewToken } from '../../features/performance/rum';
import { useMobileMediaRecovery } from './useMobileMediaRecovery';
import { MobileFocusedPageViewer } from './MobileFocusedPageViewer';
import { useMobileFocusedPageSequence } from './MobileFocusedPageSequence';
import { installInAppPageEntry, restoreInAppPageFocus } from './inAppPageEntry';
import { InAppOpenedPageFrame } from './InAppOpenedPageFrame';
import { InAppOpenedPageContext, useInAppOpenedPage } from './InAppOpenedPageContext';
import { usePresentation } from '../../presentation/usePresentation';

const MAX_RENDER_DIMENSION = 2048;
const PDF_LOAD_TIMEOUT_MS = 30_000;
const PAGE_RENDER_TIMEOUT_MS = 20_000;
// Keep desktop overview raster work bounded without occupying mobile's queue.
const queueDesktopOverviewRender = createPageRenderQueue();
type ObserveOverviewPage = (host: HTMLDivElement, onNearViewport: (near: boolean) => void) => (() => void) | undefined;

type PdfImageDocumentProps = {
  projectId: string;
  attachmentId: string;
  source: string | null;
  openPdfRanges?: ProjectAttachment['openPdfRanges'];
  label: string;
  columns?: number;
  inAppPageGrid?: boolean;
  onError: () => void;
  /** The PDF's immutable total, resolved from its own document catalog. */
  onPageCount?: (pageCount: number) => void;
  onPreviewDocument?: (document: PdfDocument | null) => void;
  onFocusModeChange?: (focused: boolean) => void;
  memoryKey: string;
  controlsVisible?: boolean;
  showMediaInteractions?: boolean;
  showTextTooltips?: boolean;
  isOwner?: boolean;
  pageViewToggleRequest?: number;
  openedPageTitle?: string;
  readingMode?: boolean;
  verticalReading?: boolean;
  manageReadingScroll?: boolean;
  readerPageRequest?: {page:number; sequence:number} | null;
  onReaderRequestHandled?: (sequence:number) => void;
};

type PdfImagePageProps = {
  projectId: string;
  attachmentId: string;
  document: PdfDocument;
  pageNumber: number;
  label: string;
  observeOverviewPage?: ObserveOverviewPage;
  isFocused: boolean;
  openedPage?: boolean;
  inAppPageGrid?: boolean;
  readingMode?: boolean;
  retainCanvasWhileLoading: boolean;
  zoom: number;
  showMediaInteractions: boolean;
  isOwner: boolean;
  focusMemoryKey?: string;
  onToggleFocus: (pageNumber: number) => void;
  onRecoverDocument?: () => void;
  recoveryKey?: string;
  presentedPages: Set<number>;
};

export function PdfImagePage({
  projectId,
  attachmentId,
  document,
  pageNumber,
  label,
  observeOverviewPage,
  isFocused, readingMode = false, openedPage = false,
  inAppPageGrid = false,
  retainCanvasWhileLoading,
  zoom,
  showMediaInteractions,
  isOwner,
  focusMemoryKey,
  onToggleFocus,
  onRecoverDocument,
  recoveryKey,
  presentedPages
}: PdfImagePageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastTouchRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastTouchToggleAtRef = useRef(0);
  const [page, setPage] = useState<PdfPageProxy | null>(null);
  const [aspectRatio, setAspectRatio] = useState(8.5 / 11);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'waiting' | 'loading' | 'ready' | 'failed'>('waiting');
  const [baseCanvasSize, setBaseCanvasSize] = useState<{ width: number; height: number } | null>(null);
  const [paintedPageNumber, setPaintedPageNumber] = useState<number | null>(null);
  const [revealPaint, setRevealPaint] = useState(false);
  const [nearViewport, setNearViewport] = useState(false);
  const enabled = isFocused || nearViewport;
  const retainPaint = openedPage || retainCanvasWhileLoading || inAppPageGrid;
  const rasterZoom = openedPage && isFocused ? zoom : 1;
  const recoveryIdentity = useRef({ document, pageNumber });
  if (recoveryIdentity.current.document !== document || recoveryIdentity.current.pageNumber !== pageNumber) {
    recoveryIdentity.current = { document, pageNumber };
  }
  const retry = () => {
    // PDF.js retains rejected page/range promises in its transport. A fresh
    // mobile document read clears those failures without replacing this reader.
    if (retainCanvasWhileLoading && onRecoverDocument) {
      onRecoverDocument();
      return;
    }
    setPage(null);
    setStatus('loading');
    setAttempt(current => current + 1);
  };
  const cancelRecovery = useMobileMediaRecovery({
    hostRef, identity: recoveryKey ?? recoveryIdentity.current, enabled: retainCanvasWhileLoading && enabled,
    failed: status === 'failed', loading: status === 'loading' || status === 'waiting', onRetry: retry,
  });
  useEffect(() => {
    const host = hostRef.current;
    if (isFocused || !host) return;
    if (observeOverviewPage) return observeOverviewPage(host, setNearViewport);
    if (!retainCanvasWhileLoading) {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setNearViewport(entry.isIntersecting), { rootMargin: '120px 0px' });
    observer.observe(host);
    return () => observer.disconnect();
  }, [isFocused, observeOverviewPage, retainCanvasWhileLoading]);
  useLayoutEffect(() => {
    if (!isFocused || !focusMemoryKey) return;
    const remembered = readViewerMemory(focusMemoryKey);
    if (hostRef.current) {
      hostRef.current.scrollTop = remembered.scrollTop ?? 0;
      hostRef.current.scrollLeft = remembered.scrollLeft ?? 0;
    }
  }, [focusMemoryKey, isFocused, status]);

  useEffect(() => {
    if (!enabled) {
      setPage(null);
      setPaintedPageNumber(null);
      if (observeOverviewPage) setBaseCanvasSize(null);
      setStatus('waiting');
      return undefined;
    }

    let cancelled = false;
    let loadedPage: PdfPageProxy | null = null;
    setStatus('loading');

    void document.getPage(pageNumber).then((nextPage) => {
      loadedPage = nextPage;
      if (cancelled) {
        nextPage.cleanup();
        return;
      }
      const nativeViewport = nextPage.getViewport({ scale: 1 });
      const nextAspectRatio = nativeViewport.width / nativeViewport.height;
      setAspectRatio(nextAspectRatio);
      setPage(nextPage);
    }).catch(() => {
      if (!cancelled) {
        setStatus('failed');
      }
    });

    return () => {
      cancelled = true;
      loadedPage?.cleanup();
    };
  }, [attempt, document, enabled, observeOverviewPage, pageNumber]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !enabled) {
      return undefined;
    }

    let resizeTimer: number | undefined;
    const scheduleRender = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        setLayoutRevision((revision) => revision + 1);
      }, 120);
    };
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(scheduleRender);
    resizeObserver?.observe(host);
    window.addEventListener('resize', scheduleRender, { passive: true });

    return () => {
      window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', scheduleRender);
    };
  }, [enabled]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!enabled || !page || page.pageNumber !== pageNumber || !host || !canvas) {
      if (canvas && !enabled) { canvas.width = 0; canvas.height = 0; }
      return undefined;
    }

    // Paint at the committed layout size, never an in-flight pinch transform.
    const bounds = retainCanvasWhileLoading ? { width: host.clientWidth, height: host.clientHeight } : host.getBoundingClientRect();
    const availableWidth = bounds.width;
    const availableHeight = bounds.height;
    if (!Number.isFinite(availableWidth) || availableWidth <= 0) {
      return undefined;
    }

    const nativeViewport = page.getViewport({ scale: 1 });
    const widthScale = availableWidth / nativeViewport.width;
    const heightScale = availableHeight > 0 ? availableHeight / nativeViewport.height : widthScale;
    // Focused zoom is applied with CSS below rather than repainting the PDF on
    // every wheel or pinch frame. The canvas is rendered once at the fitted
    // device resolution, which keeps the gesture responsive and removes the
    // render queue that previously made zoom feel delayed.
    const cssScale = isFocused && !readingMode ? Math.min(widthScale, heightScale) : widthScale;
    const cssViewport = page.getViewport({ scale: cssScale });
    const deviceScale = Math.max(1, window.devicePixelRatio || 1);
    const dimensionScale = MAX_RENDER_DIMENSION / Math.max(cssViewport.width, cssViewport.height);
    const outputScale = Math.min(deviceScale * rasterZoom, dimensionScale);
    const renderViewport = page.getViewport({ scale: cssScale * outputScale });

    // Keep mobile pages painted during pinch settling and page replacement.
    // Resizing the visible canvas first clears it and exposes a blank frame.
    const renderCanvas = retainPaint ? canvas.ownerDocument.createElement('canvas') : canvas;
    const sizeRenderCanvas = () => {
      renderCanvas.width = Math.max(1, Math.ceil(renderViewport.width));
      renderCanvas.height = Math.max(1, Math.ceil(renderViewport.height));
    };
    if (!observeOverviewPage) sizeRenderCanvas();
    const nextCanvasSize = {
      width: Math.max(1, Math.floor(cssViewport.width)),
      height: Math.max(1, Math.floor(cssViewport.height))
    };
    if (!retainPaint) setBaseCanvasSize(nextCanvasSize);
    setStatus('loading');

    let cancelled = false;
    let settled = false;
    const viewToken = rumViewToken();
    let renderTask: PageRenderTask;
    let renderTimeout: number | undefined;
    const startRender = () => {
      if (observeOverviewPage) sizeRenderCanvas();
      const task = page.render({canvas:renderCanvas,viewport:renderViewport,background:'#ffffff'});
      renderTimeout = window.setTimeout(() => {
        if (settled || cancelled) return;
        settled = true; task.cancel(); setStatus('failed');
      }, PAGE_RENDER_TIMEOUT_MS);
      return task;
    };
    try {
      renderTask = observeOverviewPage ? queueDesktopOverviewRender(startRender)
        : retainCanvasWhileLoading && !isFocused ? queuePageRender(startRender) : startRender();
    }
    catch {
      if (renderCanvas !== canvas) {renderCanvas.width=0;renderCanvas.height=0;}
      setStatus('failed');return undefined;
    }

    void renderTask.promise.then(() => {
      if (!cancelled && !settled) {
        window.clearTimeout(renderTimeout);
        if (retainPaint) {
          const context = canvas.getContext('2d');
          if (!context) {
            settled = true;
            setStatus('failed');
            return;
          }
          // Copy the completed page before the browser can paint another frame.
          canvas.width = renderCanvas.width;
          canvas.height = renderCanvas.height;
          context.drawImage(renderCanvas, 0, 0);
          renderCanvas.width = 0; renderCanvas.height = 0;
          setBaseCanvasSize(nextCanvasSize);
        }
        settled = true;
        const firstPresentation = retainCanvasWhileLoading && !presentedPages.has(pageNumber);
        if (retainCanvasWhileLoading) presentedPages.add(pageNumber);
        setRevealPaint(firstPresentation);
        setPaintedPageNumber(pageNumber);
        // Release decoded PDF artwork before background heading extraction.
        if (retainCanvasWhileLoading && !isFocused) page.cleanup();
        void page.getTextContent().then(content => {
          const items=content.items.filter((item): item is Extract<typeof item,{str:string}> => 'str' in item && Boolean(item.str.trim()));
          const first=items[0];if(first)rememberPageHeading(attachmentId,pageNumber-1,items.filter(item=>Math.abs(item.transform[5]-first.transform[5])<3).map(item=>item.str).join(' '));
        }).catch(()=>undefined).finally(()=>{if(retainCanvasWhileLoading && !isFocused) page.cleanup();});
        setStatus('ready');
        markRumPdf(viewToken);
      }
    }).catch((error: unknown) => {
      if (!cancelled && !settled && !(error instanceof Error && error.name === 'RenderingCancelledException')) {
        settled = true;
        window.clearTimeout(renderTimeout);
        setStatus('failed');
      }
    }).finally(() => {
      if (renderCanvas !== canvas) { renderCanvas.width = 0; renderCanvas.height = 0; }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(renderTimeout);
      renderTask.cancel();
      if (renderCanvas !== canvas) void renderTask.promise.catch(() => undefined).then(() => {
        renderCanvas.width = 0; renderCanvas.height = 0;
      });
    };
  }, [attachmentId, enabled, isFocused, readingMode, layoutRevision, observeOverviewPage, page, pageNumber, presentedPages, retainCanvasWhileLoading, retainPaint, rasterZoom]);

  return <div
    ref={hostRef}
    data-in-app-page-cell={inAppPageGrid && !isFocused ? '' : undefined}
    data-project-page-number={pageNumber}
    data-reach-attachment={attachmentId} data-project-page-ready={status === 'ready' && paintedPageNumber === pageNumber}
    data-reader-media-state={status === 'failed' ? 'error' : status === 'ready' && paintedPageNumber === pageNumber ? undefined : 'pending'}
    data-project-page-total={document.numPages}
    data-focused-page-scroll={isFocused ? '' : undefined}
    data-focused-page-loading={retainCanvasWhileLoading && paintedPageNumber !== pageNumber ? '' : undefined}
    role={isFocused ? undefined : 'button'}
    tabIndex={isFocused ? undefined : 0}
    aria-pressed={isFocused ? undefined : false}
    aria-label={`${label}, page ${pageNumber}. ${isFocused ? 'Single-page view' : inAppPageGrid ? 'Open single-page view' : retainCanvasWhileLoading ? 'Pinch to zoom in place. Double-tap to open single-page view' : 'Pinch or Control plus wheel to zoom into single-page view. Double-click or double-tap also opens it'}`}
    aria-busy={status === 'waiting' || status === 'loading' || (retainCanvasWhileLoading && paintedPageNumber !== pageNumber)}
    onScroll={!isFocused || !focusMemoryKey ? undefined : (event) => {
      if (retainCanvasWhileLoading && status !== 'ready') return;
      updateViewerMemory(focusMemoryKey, { scrollTop: event.currentTarget.scrollTop, scrollLeft: event.currentTarget.scrollLeft });
    }}
    onDoubleClick={isFocused || inAppPageGrid ? undefined : (event) => {
      event.preventDefault();
      if (performance.now() - lastTouchToggleAtRef.current < 500) return;
      onToggleFocus(pageNumber);
    }}
    onPointerUp={isFocused || inAppPageGrid ? undefined : (event) => {
      if (event.pointerType !== 'touch') return;
      const now = performance.now();
      const previous = lastTouchRef.current;
      const isDoubleTap = previous && now - previous.time < 320 && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 24;
      lastTouchRef.current = { time: now, x: event.clientX, y: event.clientY };
      if (isDoubleTap) {
        event.preventDefault();
        lastTouchRef.current = null;
        lastTouchToggleAtRef.current = now;
        onToggleFocus(pageNumber);
      }
    }}
    onKeyDown={isFocused ? undefined : (event) => {
      if (inAppPageGrid && event.target !== event.currentTarget) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onToggleFocus(pageNumber);
      }
    }}
    className={`${isFocused ? 'flex h-full w-full items-start justify-start overflow-auto overscroll-contain' : 'w-full touch-manipulation overflow-hidden'} group/media relative ${openedPage && isFocused ? '' : 'bg-white'} focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]`}
    style={isFocused ? undefined : { aspectRatio }}
  >
    {(status === 'waiting' || status === 'loading') && (!observeOverviewPage || enabled) && !(retainPaint && paintedPageNumber !== null) ? <span data-initial-page-loading={pageNumber === 1 ? '' : undefined} aria-hidden="true" className="premium-media-placeholder absolute inset-0 flex items-center justify-center text-[var(--text-tertiary)]">
      <span className="premium-media-loading-mark" />
    </span> : null}
    {retainCanvasWhileLoading && paintedPageNumber !== null && paintedPageNumber !== pageNumber && status === 'loading' ? <span role="status" className="absolute bottom-3 right-3 z-10 flex items-center gap-2 rounded-[var(--control-radius)] bg-[var(--surface-raised)] px-3 py-2 text-sm text-[var(--text-secondary)]">
      <span aria-hidden="true" className="premium-media-loading-mark" />
      Loading page {pageNumber}
    </span> : null}
    {status === 'failed' ? <span className="absolute inset-0 flex items-center justify-center bg-[var(--surface-sunken)]">
      <button
        type="button"
        onClick={() => {
          cancelRecovery();
          retry();
        }}
        aria-label={`Retry ${label}, page ${pageNumber}`}
        className="inline-flex items-center justify-center rounded-[var(--control-radius)] p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        <RotateCcwIcon aria-hidden="true" className="h-4 w-4" />
      </button>
    </span> : null}
    <canvas
      data-media-page-surface=""
      data-mobile-media-reveal={retainCanvasWhileLoading && status === 'ready' && revealPaint ? '' : undefined}
      ref={canvasRef}
      aria-hidden="true"
      className={`block ${isFocused ? 'premium-focused-media m-auto max-w-none' : 'max-w-full'} bg-white ${retainPaint ? (status === 'ready' || paintedPageNumber !== null ? 'opacity-100' : 'opacity-0') : `transition-opacity duration-[var(--m-base)] ${status === 'ready' ? 'premium-media-ready opacity-100' : 'opacity-0'}`}`}
      style={baseCanvasSize ? {
        width: `${baseCanvasSize.width * (isFocused ? zoom : 1)}px`,
        height: `${baseCanvasSize.height * (isFocused ? zoom : 1)}px`
      } : undefined}
    />
    {showMediaInteractions && (!inAppPageGrid || isFocused) && <MediaInteractionBar placement={isFocused ? 'focused' : 'page'} pageCount={document.numPages} isOwner={isOwner} target={{
      projectId,
      attachmentId,
      pageIndex: pageNumber - 1,
      label: `${label}, page ${pageNumber}`
    }} />}
    {status === 'failed' && <span className="sr-only">Page image unavailable</span>}
  </div>;
}

/**
 * Loads a PDF once, then lazily paints each real page as a standalone image.
 * There is intentionally no PDF toolbar, iframe, pagination chrome, or browser
 * plug-in UI: the document reads like a vertical sequence of uploaded artwork.
 */
export function PdfImageDocument({ projectId, attachmentId, source, openPdfRanges, label, openedPageTitle, columns = 1, inAppPageGrid = false, onError, onPageCount, onPreviewDocument, onFocusModeChange, memoryKey, controlsVisible = true, showMediaInteractions = true, showTextTooltips = true, isOwner = false, pageViewToggleRequest = 0, readingMode = false, verticalReading = false, manageReadingScroll = true, readerPageRequest = null, onReaderRequestHandled }: PdfImageDocumentProps) {
  const mobilePresentation = usePresentation() === 'mobile';
  // Private pages receive their opened-page title; public grids retain the
  // existing reader and scroll inside the public workspace's stage.
  const publicAudience = useContext(InAppOpenedPageContext)?.audience === 'public';
  const mobilePublicGrid = inAppPageGrid && mobilePresentation && (publicAudience || openedPageTitle === undefined);
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const pageGridRef = useRef<HTMLOListElement>(null);
  const onErrorRef = useRef(onError);
  const onPageCountRef = useRef(onPageCount);
  const overviewObserver = useRef<IntersectionObserver | null>(null);
  const overviewPages = useRef(new Map<Element, (near: boolean) => void>());
  const observeOverviewPage = useCallback<ObserveOverviewPage>((host, onNearViewport) => {
    if (typeof IntersectionObserver === 'undefined') {
      onNearViewport(true);
      return;
    }
    const callbacks = overviewPages.current;
    const root = inAppPageGrid ? mobilePresentation && !mobilePublicGrid ? null : host.closest('[data-in-app-page-grid]')
      : manageReadingScroll ? scrollRootRef.current : host.closest('[data-web-ordered-reading]') ?? scrollRootRef.current;
    // One observer shares the actual reader scroller, including its preload area.
    const observer = overviewObserver.current ??= new IntersectionObserver(entries => {
      for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
    }, { root, rootMargin: '240px 0px' });
    callbacks.set(host, onNearViewport);
    observer.observe(host);
    return () => {
      callbacks.delete(host);
      observer.unobserve(host);
      if (!callbacks.size) {
        observer.disconnect();
        overviewObserver.current = null;
      }
    };
  }, [manageReadingScroll, inAppPageGrid, mobilePresentation, mobilePublicGrid]);
  // Reader-local presentation history contains page numbers only. Keep it when
  // a transport recovers or a page leaves the viewport, not across documents.
  const presentedPagesRef = useRef(new Set<number>());
  const [document, setDocument] = useState<PdfDocument | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const recoveryInFlight = useRef(false);
  const hasDocument = useRef(false);
  const activeLoadingTask = useRef<PdfLoadingTask | null>(null);
  const mobileImportRecovery = useRef(false);
  useEffect(() => () => {
    void activeLoadingTask.current?.destroy();
    activeLoadingTask.current = null;
  }, []);
  const pdfSource = openPdfRanges ?? source;
  // The private fitted reader survives presentation changes without reopening its PDF.
  const restoreReadingMode = openedPageTitle === undefined && readingMode;
  const restoreVerticalReading = openedPageTitle === undefined && verticalReading;
  const readIdentity = useRef({ pdfSource, memoryKey, readingMode: restoreReadingMode, verticalReading: restoreVerticalReading });
  const recoverDocument = useCallback(() => {
    if (recoveryInFlight.current) return;
    recoveryInFlight.current = true;
    setReadAttempt(current => current + 1);
  }, []);
  useEffect(() => {
    onPreviewDocument?.(document);
    return () => onPreviewDocument?.(null);
  }, [document, onPreviewDocument]);
  const [pageCount, setPageCount] = useState(0);
  const linkedPageNumber = useCallback(() => {
    if (typeof window === 'undefined') return null;
    const query = new URLSearchParams(window.location.search);
    if (query.get('media') !== attachmentId) return null;
    const pageNumber = Number(query.get('page'));
    return Number.isInteger(pageNumber) && pageNumber >= 1 ? pageNumber : null;
  }, [attachmentId]);
  const [focusedPageNumber, setFocusedPageNumber] = useState<number | null>(() => verticalReading ? null : linkedPageNumber()
    ?? readViewerMemory(memoryKey).focusedPageNumber
    ?? (readingMode ? 1 : null));
  const focusReturnRef = useRef<{ scope: string; page: number | null }>({ scope: memoryKey, page: null });
  useLayoutEffect(() => {
    const previous = focusReturnRef.current;
    focusReturnRef.current = { scope: memoryKey, page: focusedPageNumber };
    if (inAppPageGrid && focusedPageNumber === null && previous.scope === memoryKey && previous.page !== null) {
      restoreInAppPageFocus(scrollRootRef.current, previous.page);
    }
  }, [inAppPageGrid, focusedPageNumber, memoryKey]);
  const handledViewToggleRequestRef = useRef(pageViewToggleRequest);
  const exitFocus = useCallback(() => {
    if (readingMode) return;
    setFocusedPageNumber((current) => {
      updateViewerMemory(memoryKey, { focusedPageNumber: null, ...(current !== null ? { lastFocusedPageNumber: current } : {}) });
      return null;
    });
  }, [memoryKey, readingMode]);
  const doubleTapRef = useRef<((x: number, y: number) => void) | null>(null);
  const focusedExitRef = useRef(exitFocus);
  const zoom = useSinglePageZoom({
    surfaceRef: scrollRootRef,
    doubleTapRef,
    active: focusedPageNumber !== null, stayFocused: readingMode || openedPageTitle !== undefined,
    openedPage: openedPageTitle !== undefined,
    inlineOverviewZoom: manageReadingScroll,
    overviewGesturesDisabled: inAppPageGrid,
    entryReady: pageCount > 0,
    onEnter: (pageNumber, nextZoom) => {
      if (pageNumber > pageCount) return;
      if (nextZoom !== undefined) updateViewerMemory(`${memoryKey}:page:${pageNumber}`, { zoom: nextZoom, scrollTop: 0, scrollLeft: 0 });
      focusPage(pageNumber);
    },
    onExit: () => focusedExitRef.current(),
    memoryKey: focusedPageNumber ? `${memoryKey}:page:${focusedPageNumber}` : memoryKey
  });
  useEffect(() => {
    onFocusModeChange?.(!readingMode && focusedPageNumber !== null);
    return () => onFocusModeChange?.(false);
  }, [focusedPageNumber, onFocusModeChange, readingMode]);
  onErrorRef.current = onError;
  onPageCountRef.current = onPageCount;

  useEffect(() => {
    let cancelled = false;
    let loadingTask: PdfLoadingTask | null = null;
    let loadTimeout: number | undefined;
    const previous = readIdentity.current;
    const sameRead = previous.pdfSource === pdfSource && previous.memoryKey === memoryKey &&
      previous.readingMode === restoreReadingMode && previous.verticalReading === restoreVerticalReading;
    const recovering = sameRead && hasDocument.current;
    readIdentity.current = { pdfSource, memoryKey, readingMode: restoreReadingMode, verticalReading: restoreVerticalReading };
    recoveryInFlight.current = true;
    if (!recovering) {
      void activeLoadingTask.current?.destroy();
      activeLoadingTask.current = null;
      hasDocument.current = false;
      presentedPagesRef.current.clear();
      setDocument(null);
      setPageCount(0);
      setFocusedPageNumber(restoreVerticalReading ? null : linkedPageNumber() ?? readViewerMemory(memoryKey).focusedPageNumber ?? (restoreReadingMode ? 1 : null));
    }
    const fail = () => {
      if (cancelled) return;
      cancelled = true;
      window.clearTimeout(loadTimeout);
      recoveryInFlight.current = false;
      const failedActiveDocument = loadingTask !== null && activeLoadingTask.current === loadingTask;
      if (failedActiveDocument) activeLoadingTask.current = null;
      void loadingTask?.destroy();
      loadingTask = null;
      // A failed reconnection keeps the existing canvas and page selection.
      if (!recovering || failedActiveDocument) onErrorRef.current();
    };
    void (async () => {
      const pdfjs = await loadPdfJs(mobileImportRecovery.current);
      if (cancelled) {
        return;
      }
      loadTimeout = window.setTimeout(fail, PDF_LOAD_TIMEOUT_MS);
      const options = typeof pdfSource === 'function'
        ? pdfRangeOptions(pdfjs, await pdfSource(), fail)
        : pdfSource ? pdfSourceOptions(pdfSource) : null;
      if (cancelled) return;
      if (!options) throw new Error('This PDF does not have a readable source.');
      const task = pdfjs.getDocument(options);
      loadingTask = task;
      const nextDocument = await task.promise;
      if (cancelled) return;
      window.clearTimeout(loadTimeout);
      recoveryInFlight.current = false;
      hasDocument.current = true;
      const previousTask = activeLoadingTask.current;
      activeLoadingTask.current = loadingTask;
      setDocument(nextDocument);
      if (previousTask !== loadingTask) void previousTask?.destroy();
      setPageCount(nextDocument.numPages);
      setFocusedPageNumber((current) => current === null ? null : Math.min(nextDocument.numPages, Math.max(1, current)));
      onPageCountRef.current?.(nextDocument.numPages);
    })().catch(fail);

    return () => {
      cancelled = true;
      window.clearTimeout(loadTimeout);
      // Keep an adopted transport alive while its replacement is in flight.
      if (activeLoadingTask.current !== loadingTask) void loadingTask?.destroy();
    };
  }, [linkedPageNumber, memoryKey, pdfSource, restoreReadingMode, restoreVerticalReading, readAttempt]);

  const focusPage = useCallback((pageNumber: number) => {
    setFocusedPageNumber(pageNumber);
    updateViewerMemory(memoryKey, { focusedPageNumber: pageNumber, lastFocusedPageNumber: pageNumber });
  }, [memoryKey]);
  useEffect(() => {
    const surface = scrollRootRef.current;
    if (!inAppPageGrid || focusedPageNumber !== null || !surface || !pageCount) return;
    return installInAppPageEntry(surface, number => { if (number <= pageCount) focusPage(number); });
  }, [inAppPageGrid, focusedPageNumber, pageCount, focusPage]);
  useEffect(() => {
    if (readerPageRequest && pageCount
      && (readingMode && !inAppPageGrid || Number.isSafeInteger(readerPageRequest.page) && readerPageRequest.page >= 1 && readerPageRequest.page <= pageCount)) {
      focusPage(Math.min(pageCount,readerPageRequest.page));
      onReaderRequestHandled?.(readerPageRequest.sequence);
    }
  }, [readingMode, inAppPageGrid, readerPageRequest, pageCount, focusPage, onReaderRequestHandled]);
  useEffect(() => {
    if (readingMode || pageViewToggleRequest <= handledViewToggleRequestRef.current) return;
    handledViewToggleRequestRef.current = pageViewToggleRequest;
    if (focusedPageNumber !== null) {
      exitFocus();
      return;
    }
    const rememberedPage = readViewerMemory(memoryKey).lastFocusedPageNumber;
    const pageToRestore = typeof rememberedPage === 'number' && rememberedPage >= 1 && rememberedPage <= pageCount
      ? rememberedPage
      : pageCount > 0 ? 1 : null;
    if (pageToRestore !== null) focusPage(pageToRestore);
  }, [exitFocus, focusPage, focusedPageNumber, memoryKey, pageCount, pageViewToggleRequest, readingMode]);
  const moveFocusedPage = useCallback((direction: -1 | 1) => {
    if (focusedPageNumber === null) return;
    const next = Math.min(pageCount, Math.max(1, focusedPageNumber + direction));
    if (next !== focusedPageNumber) focusPage(next);
  }, [focusPage, focusedPageNumber, pageCount]);
  const focusedSequence = useMobileFocusedPageSequence({
    sharedSequence: openedPageTitle !== undefined,
    attachmentId, current: focusedPageNumber ?? 0, total: pageCount, pdfDocument: document,
    previewSources: [], onSelect: focusPage, onExit: exitFocus,
  });
  const openedPage = useInAppOpenedPage(openedPageTitle, attachmentId, focusedPageNumber ?? 0, focusedSequence.onExit);
  const { isMobile, swipeStyle, swipeHandlers } = useFocusedPageSwipe({ active: focusedPageNumber !== null, zoom, readingMode,
    openedPage: openedPageTitle !== undefined, onMove: direction => openedPageTitle !== undefined
      ? focusedSequence.onSelect(focusedSequence.current + direction) : moveFocusedPage(direction), onExit: () => focusedExitRef.current() });
  focusedExitRef.current = openedPageTitle !== undefined ? openedPage.close : isMobile ? focusedSequence.onExit : exitFocus;
  useEffect(() => {
    if (openedPageTitle === undefined || !document || focusedPageNumber === null) return;
    for (const page of [focusedPageNumber - 1, focusedPageNumber + 1]) {
      if (page > 0 && page <= pageCount) void document.getPage(page).catch(() => undefined);
    }
  }, [openedPageTitle, document, focusedPageNumber, pageCount]);
  const columnCount = Math.min(isMobile ? normalizeMobilePagesPerRow(columns, 1) : normalizePagesPerRow(columns, 1),
    pageCount || (isMobile ? MOBILE_MAX_PAGES_PER_ROW : MAX_PAGES_PER_ROW));
  // Resizing alone must not replace the active PDF transport.
  mobileImportRecovery.current = isMobile;
  useEffect(() => {
    if (focusedPageNumber !== null && pageCount > 0 && focusedPageNumber > pageCount) exitFocus();
  }, [exitFocus, focusedPageNumber, pageCount]);
  const mobileFocusedStageReady = isMobile && document !== null;
  useEffect(() => {
    const root = scrollRootRef.current;
    if (openedPageTitle !== undefined || !(focusedPageNumber !== null) || !root || (isMobile && root.contains(window.document.activeElement))) return;
    const target = isMobile ? root.querySelector<HTMLElement>('.mobile-focused-page-stage') ?? root : root;
    target.focus({ preventScroll: true });
  }, [focusedPageNumber, isMobile, mobileFocusedStageReady, openedPageTitle]);
  const linkedPage = linkedPageNumber();
  useDocumentReadingScroll(!inAppPageGrid && manageReadingScroll && isMobile && focusedPageNumber === null && pageCount > 0, scrollRootRef, memoryKey, verticalReading && linkedPage !== null ? Math.min(pageCount, linkedPage) : null);
  useLayoutEffect(() => {
    if (inAppPageGrid || isMobile || focusedPageNumber !== null) return;
    const element = scrollRootRef.current;
    if (element) element.scrollTop = readViewerMemory(memoryKey).scrollTop ?? 0;
  }, [document, focusedPageNumber, memoryKey, isMobile, inAppPageGrid]);
  const pageNumbers = focusedPageNumber === null
    ? Array.from({ length: pageCount }, (_, index) => index + 1)
    : [focusedPageNumber];
  const overviewZoom = isMobile && focusedPageNumber === null && zoom > 1;
  const orderedPageWrapper = !manageReadingScroll && focusedPageNumber === null ? '' : undefined;
  const packDesktopPages = !inAppPageGrid && !isMobile && manageReadingScroll && focusedPageNumber === null && Boolean(document) && columnCount > 1;
  useDesktopPagePacking(pageGridRef, packDesktopPages, columnCount);

  const pdfPageGrid = document && <ol ref={pageGridRef} data-in-app-page-list={inAppPageGrid && focusedPageNumber === null ? '' : undefined} aria-label={`${label} pages`} data-ordered-page-wrapper={orderedPageWrapper}
      data-desktop-page-packing={packDesktopPages ? '' : undefined} className={`${focusedPageNumber === null ? 'max-w-[1600px] items-start' : 'h-full max-w-full items-center'} mx-auto grid w-full gap-[2px]`} style={{ gridTemplateColumns: `repeat(${focusedPageNumber === null ? columnCount : 1}, minmax(0, 1fr))`, ...(overviewZoom ? { width: `${zoom * 100}%`, maxWidth: 'none' } : {}) }}>
      {pageNumbers.map((pageNumber) => <li key={isMobile && focusedPageNumber !== null ? 'focused' : pageNumber}
        data-desktop-page-cell={!inAppPageGrid && !isMobile && (packDesktopPages || orderedPageWrapper !== undefined) ? '' : undefined} className={`${focusedPageNumber === pageNumber ? 'h-full min-h-0' : ''} group/media flex w-full justify-center`}>
        <PdfImagePage
          projectId={projectId}
          attachmentId={attachmentId}
          document={document}
          inAppPageGrid={inAppPageGrid}
          pageNumber={pageNumber}
          label={label}
          observeOverviewPage={(!isMobile || mobilePublicGrid) && focusedPageNumber === null ? observeOverviewPage : undefined}
          isFocused={focusedPageNumber === pageNumber} openedPage={openedPageTitle !== undefined}
          readingMode={openedPageTitle !== undefined && focusedPageNumber === pageNumber ? false : readingMode || (verticalReading && !(isMobile && focusedPageNumber === pageNumber))}
          retainCanvasWhileLoading={isMobile}
          zoom={focusedPageNumber === pageNumber ? zoom : 1}
          showMediaInteractions={showMediaInteractions && !isMobile && openedPageTitle === undefined}
          isOwner={isOwner}
          focusMemoryKey={focusedPageNumber === pageNumber ? `${memoryKey}:page:${pageNumber}` : undefined}
          onToggleFocus={focusPage}
          onRecoverDocument={isMobile ? recoverDocument : undefined}
          recoveryKey={`${memoryKey}:${source}:${pageNumber}`}
          presentedPages={presentedPagesRef.current}
        />
      </li>)}
    </ol>;
  if (openedPageTitle !== undefined && document && focusedPageNumber !== null) {
    return <InAppOpenedPageFrame projectTitle={openedPageTitle} showTextTooltips={showTextTooltips} current={focusedSequence.current} total={focusedSequence.total} previews={focusedSequence.previewPages}
      commentsPanel={openedPage.commentsPanel} onCloseComments={openedPage.closeComments} commentsPanelWidth={openedPage.commentsWidth}
      onClose={openedPage.close} onPrevious={focusedSequence.current > 1 ? () => focusedSequence.onSelect(focusedSequence.current - 1) : undefined}
      onNext={focusedSequence.current < focusedSequence.total ? () => focusedSequence.onSelect(focusedSequence.current + 1) : undefined}
      surfaceRef={scrollRootRef} surfaceProps={{ ...swipeHandlers, style: swipeStyle }}
      actions={openedPage.renderActions ? openedPage.renderActions(focusedSequence.current, focusedSequence.total) : showMediaInteractions ? <MediaInteractionBar openedPage pageCount={focusedSequence.total} isOwner={isOwner}
        target={openedPage.target ?? { projectId, attachmentId, pageIndex: focusedPageNumber - 1, label: `Page ${focusedSequence.current}` }} /> : undefined}>
      {pdfPageGrid}
    </InAppOpenedPageFrame>;
  }
  if (isMobile && !readingMode && document && focusedPageNumber !== null) {
    return <div ref={scrollRootRef} tabIndex={-1} data-mobile-focused-view="" className="relative min-h-0 flex-1 overflow-hidden outline-none">
      <MobileFocusedPageViewer {...focusedSequence} zoom={zoom} previewSources={[]} pdfDocument={document}
        onDoubleTap={(x, y) => doubleTapRef.current?.(x, y)}
        actions={showMediaInteractions ? <MediaInteractionBar placement="focused" pageCount={pageCount} isOwner={isOwner} target={{
          projectId, attachmentId, pageIndex: focusedPageNumber - 1, label,
        }} /> : undefined}>
        {pdfPageGrid}
      </MobileFocusedPageViewer>
    </div>;
  }
  return <div key={focusedPageNumber === null ? 'pdf-grid' : isMobile ? 'pdf-focused' : `pdf-page-${focusedPageNumber}`} ref={scrollRootRef} data-in-app-page-overview={inAppPageGrid && focusedPageNumber === null ? '' : undefined} data-ordered-page-wrapper={orderedPageWrapper} tabIndex={focusedPageNumber === null ? undefined : 0} onScroll={!inAppPageGrid && focusedPageNumber === null ? (event) => updateViewerMemory(memoryKey, isMobile ? { scrollLeft: event.currentTarget.scrollLeft } : { scrollTop: event.currentTarget.scrollTop }) : undefined} onKeyDown={focusedPageNumber === null ? undefined : (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      moveFocusedPage(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      moveFocusedPage(1);
    }
  }} {...swipeHandlers} data-mobile-focused-view={isMobile && focusedPageNumber !== null ? '' : undefined} className={`${focusedPageNumber === null ? 'overflow-y-auto p-2 sm:p-4' : 'overflow-hidden p-0 outline-none'} premium-media-mode-enter relative min-h-0 flex-1 bg-[var(--surface-sunken)]`} style={focusedPageNumber !== null ? swipeStyle : overviewZoom ? { overflowX: 'auto' } : undefined}>
    {!readingMode && focusedPageNumber !== null ? <FocusedPageExitControl
      onExit={exitFocus}
    /> : null}
    {!readingMode && focusedPageNumber !== null && pageCount > 1 ? <>
        {!isMobile && focusedPageNumber > 1 ? <button type="button" data-viewer-page-control="" data-ui-shape="icon" tabIndex={controlsVisible ? 0 : -1} onClick={() => moveFocusedPage(-1)} data-side="previous" aria-label="Previous page" className="premium-viewer-page-control side-panel-compact-control absolute left-2 top-1/2 z-30 flex -translate-y-1/2 items-center justify-center text-white">
          <InterfaceIcon icon={ChevronLeftIcon} size="lg" weight="medium" />
        </button> : null}
        {!isMobile && focusedPageNumber < pageCount ? <button type="button" data-viewer-page-control="" data-ui-shape="icon" tabIndex={controlsVisible ? 0 : -1} onClick={() => moveFocusedPage(1)} data-side="next" aria-label="Next page" className="premium-viewer-page-control side-panel-compact-control absolute right-2 top-1/2 z-30 flex -translate-y-1/2 items-center justify-center text-white">
          <InterfaceIcon icon={ChevronRightIcon} size="lg" weight="medium" />
        </button> : null}
        <FocusedPageCounter current={focusedPageNumber} total={pageCount} showMediaInteractions={showMediaInteractions} />
      </> : null}
      {!document && <div data-page-loading="" data-reader-media-state="pending" data-initial-page-loading="" data-ordered-page-notice={orderedPageWrapper} role="status" aria-live="polite" className="premium-media-placeholder flex h-full min-h-48 items-center justify-center text-[var(--text-tertiary)]">
      <span className="premium-media-loading-mark" aria-hidden="true" />
      <span className="sr-only">Preparing page images</span>
    </div>}
    {pdfPageGrid}
    {isMobile && !readingMode && document && focusedPageNumber !== null && showMediaInteractions ? <MediaInteractionBar placement="focused" pageCount={pageCount} isOwner={isOwner} target={{
      projectId,
      attachmentId,
      pageIndex: focusedPageNumber - 1,
      label
    }} /> : null}
  </div>;
}
