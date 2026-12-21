import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { PageThumbnail } from './MobilePageThumbnails';
import type { PdfDocument } from './PdfPage';
import { useMobilePageGestures } from './useMobilePageGestures';
import { useMobileThumbnailScrub, type MobileThumbnailScrubSession } from './useMobileThumbnailScrub';
import './mobile-focused-page-viewer.css';

type MobileFocusedPageViewerProps = {
  current: number;
  total: number;
  zoom: number;
  onSelect: (page: number) => void;
  onExit?: () => void;
  onDoubleTap?: (x: number, y: number) => void;
  previewSources: readonly (string | null | undefined)[];
  previewPages?: readonly { source?: string | null; pdfDocument?: PdfDocument | null; documentPage: number }[];
  pdfDocument?: PdfDocument | null;
  children: React.ReactNode;
  actions?: React.ReactNode;
  controlsVisible?: boolean;
  onControlsVisibleChange?: (visible: boolean) => void;
  thumbnailScrubSession?: MobileThumbnailScrubSession;
};

/** MOBILE-only presentation. The renderer still owns page identity, zoom and memory. */
export function MobileFocusedPageViewer({ current, total, zoom, onSelect, onExit, onDoubleTap,
  previewSources, previewPages, pdfDocument = null, children, actions,
  controlsVisible: controlledControlsVisible, onControlsVisibleChange, thumbnailScrubSession }: MobileFocusedPageViewerProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const previewDocumentIds = useRef(new WeakMap<PdfDocument, number>());
  const nextPreviewDocumentId = useRef(0);
  const stripRef = useRef<HTMLElement>(null);
  const counterRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const initialStripPosition = useRef(true);
  const [localControlsVisible, setLocalControlsVisible] = useState(true);
  const controlsVisible = controlledControlsVisible ?? localControlsVisible;
  const setControlsVisible = useCallback((visible: boolean) => {
    if (controlledControlsVisible !== undefined) onControlsVisibleChange?.(visible);
    else setLocalControlsVisible(visible);
  }, [controlledControlsVisible, onControlsVisibleChange]);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [pageValue, setPageValue] = useState(String(current));
  const [jumpError, setJumpError] = useState('');
  const [activeReadState, setActiveReadState] = useState<'pending' | 'ready' | 'error'>('pending');
  const jumpId = useId();

  const { handlers, offset, dragging, settling } = useMobilePageGestures({
    current, total, zoom, onSelect, onExit,
    onSingleTap: () => setControlsVisible(!controlsVisible), onDoubleTap,
  });
  const { scrubbing, isScrubbing: isThumbnailScrubbing, handlers: thumbnailScrubHandlers } =
    useMobileThumbnailScrub(stripRef, { current, total, onSelect }, thumbnailScrubSession);

  useLayoutEffect(() => {
    const active = activeRef.current;
    if (!active) return;
    const measure = () => {
      // A retained PDF canvas may still show the previous page. The already
      // warmed preview owns that frame until the new active artwork is ready.
      // Observe only the active renderer; neighbours never own reader state.
      const failed = active.querySelector('[data-reader-media-state="error"]');
      const pending = active.querySelector('[data-project-page-ready="false"], [data-focused-page-loading], [data-reader-media-state="pending"]');
      setActiveReadState(failed ? 'error' : pending ? 'pending' : 'ready');
    };
    measure();
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(measure);
    observer.observe(active, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-project-page-ready', 'data-focused-page-loading', 'data-reader-media-state'] });
    return () => observer.disconnect();
  }, [current]);

  useLayoutEffect(() => {
    if (isThumbnailScrubbing()) return;
    const strip = stripRef.current;
    const selected = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !selected) return;
    const left = selected.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    strip.scrollTo({ left, behavior: initialStripPosition.current || reducedMotion ? 'instant' : 'smooth' });
    initialStripPosition.current = false;
  }, [current, total, scrubbing, isThumbnailScrubbing]);

  useEffect(() => {
    // Warm only immediate image neighbours. PDF neighbours reuse the already-open document below.
    const images = [current - 2, current].map(index => previewPages?.[index]?.source ?? previewSources[index]).filter((source): source is string => Boolean(source));
    for (const source of images) { const image = new Image(); image.decoding = 'async'; image.src = source; }
  }, [current, previewPages, previewSources]);

  useLayoutEffect(() => {
    if (!jumpOpen) return;
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, [jumpOpen]);

  const closeJump = useCallback(() => {
    setJumpOpen(false);
    setJumpError('');
    counterRef.current?.focus({ preventScroll: true });
  }, []);
  const openJump = () => {
    setControlsVisible(true);
    setPageValue(String(current));
    setJumpError('');
    setJumpOpen(true);
  };
  const selectPage = (page: number) => {
    if (page >= 1 && page <= total && page !== current) onSelect(page);
  };
  const submitJump = (event: React.FormEvent) => {
    event.preventDefault();
    const value = pageValue.trim();
    const page = /^\d+$/.test(value) ? Number(value) : NaN;
    if (!Number.isSafeInteger(page) || page < 1 || page > total) {
      setJumpError(`Enter a page number from 1 to ${total}.`);
      inputRef.current?.focus();
      return;
    }
    selectPage(page);
    closeJump();
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!jumpOpen) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeJump(); }
    if (event.key !== 'Tab') return;
    const controls = dialogRef.current?.querySelectorAll<HTMLElement>('input, button');
    if (!controls?.length) return;
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  const handlePageKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('button, a, input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
    const page = event.key === 'ArrowLeft' ? current - 1 : event.key === 'ArrowRight' ? current + 1
      : event.key === 'Home' ? 1 : event.key === 'End' ? total : null;
    if (page === null) return;
    event.preventDefault();
    event.stopPropagation();
    selectPage(page);
  };
  const pagePreview = (page: number) => previewPages?.[page - 1] ?? { source: previewSources[page - 1], pdfDocument, documentPage: page };
  const previewPanels = [current - 1, current, current + 1].filter(page => page >= 1 && page <= total).map(page => {
    const preview = pagePreview(page);
    const side = page < current ? 'previous' : page > current ? 'next' : 'current';
    const pdf = preview.pdfDocument;
    if (pdf && !previewDocumentIds.current.has(pdf)) previewDocumentIds.current.set(pdf, ++nextPreviewDocumentId.current);
    const previewKey = `${page}:${preview.source ?? ''}:${pdf ? previewDocumentIds.current.get(pdf) : ''}:${preview.documentPage}`;
    return <div key={previewKey} className={side === 'current' ? 'mobile-focused-page-loading-preview mobile-focused-page-preview'
      : `mobile-focused-page-neighbour mobile-focused-page-preview mobile-focused-page-neighbour--${side}`} aria-hidden="true">
      <PageThumbnail key={previewKey} number={page} source={preview.source} documentPage={preview.documentPage}
        pdfDocument={pdf ?? null} eager maxPreviewWidth={1000} maxPreviewHeight={1600} loadingIndicator />
    </div>;
  });

  return <div ref={shellRef} data-mobile-focused-shell="" data-controls-hidden={!controlsVisible ? 'true' : 'false'}
    data-active-read-state={activeReadState}
    data-has-actions={actions ? 'true' : 'false'} data-has-filmstrip={total > 1 ? 'true' : 'false'}
    className="mobile-focused-page-viewer" onKeyDown={handleKeyDown} onKeyDownCapture={() => setControlsVisible(true)}
    onFocusCapture={event => {
      // Touch focus is part of the tap being recognized below. Revealing here
      // would make that same tap immediately hide the controls again.
      if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) setControlsVisible(true);
    }}>
    <div className="mobile-focused-page-stage" {...handlers} onKeyDown={handlePageKeys} tabIndex={0} role="group"
      aria-roledescription="page viewer" aria-label={`Page ${current} of ${total}. Swipe to change page. Double-tap to zoom. Tap to show or hide controls.`}
      style={{ touchAction: zoom > 1.01 ? 'pan-x pan-y' : 'none', '--focused-page-touch-action': zoom > 1.01 ? 'pan-x pan-y' : 'none' } as React.CSSProperties}>
      <div className="mobile-focused-page-track" data-dragging={dragging ? 'true' : 'false'} data-settling={settling ? 'true' : 'false'}
        style={{ transform: `translate3d(${offset}px, 0, 0)` }}>
        <div key="active" ref={activeRef} className="mobile-focused-page-active">{children}</div>
        {previewPanels}
      </div>
    </div>
    <header className="mobile-focused-page-header mobile-focused-page-chrome">
      {onExit && <button type="button" data-ui-shape="icon" className="mobile-focused-page-close" aria-label="Exit single-page view" onClick={onExit}>
        <InterfaceIcon icon={XIcon} size="lg" weight="medium" />
      </button>}
      <button ref={counterRef} type="button" data-ui-shape="capsule" className="mobile-focused-page-count" onClick={openJump}
        aria-label={`Page ${current} of ${total}. Jump to page`} aria-haspopup="dialog" aria-expanded={jumpOpen} aria-controls={`${jumpId}-dialog`}>
        {current} / {total}
      </button>
    </header>
    <footer className="mobile-focused-page-footer mobile-focused-page-chrome">
      {total > 1 && <nav ref={stripRef} className="mobile-focused-page-filmstrip" data-mobile-page-thumbnails="" aria-label="Page thumbnails"
        {...thumbnailScrubHandlers} data-scrubbing={scrubbing ? 'true' : 'false'}>
        {Array.from({ length: total }, (_, index) => {
          const page = index + 1;
          const preview = pagePreview(page);
          return <button key={page} type="button" className="mobile-focused-page-thumbnail" aria-label={`Go to page ${page}`}
            data-focused-thumbnail-page={page}
            aria-current={page === current ? 'page' : undefined} onClick={() => selectPage(page)}>
            <PageThumbnail key={`${page}:${preview.source ?? ''}`} number={page} documentPage={preview.documentPage} source={preview.source} pdfDocument={preview.pdfDocument ?? null} />
            <span className="mobile-focused-page-thumbnail-number" aria-hidden="true">{page}</span>
          </button>;
        })}
      </nav>}
      {actions && <div className="mobile-focused-page-actions">{actions}</div>}
    </footer>
    <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">Page {current} of {total}</span>
    {jumpOpen && <div className="mobile-focused-page-jump-layer">
      <button type="button" className="mobile-focused-page-jump-backdrop" aria-label="Cancel page jump" onClick={closeJump} tabIndex={-1} />
      <form ref={dialogRef} id={`${jumpId}-dialog`} className="mobile-focused-page-jump" role="dialog" aria-modal="true"
        aria-labelledby={`${jumpId}-title`} onSubmit={submitJump}>
        <h2 id={`${jumpId}-title`}>Go to page</h2>
        <label htmlFor={`${jumpId}-input`}>Page number</label>
        <input ref={inputRef} id={`${jumpId}-input`} type="text" inputMode="numeric" autoComplete="off" enterKeyHint="go"
          value={pageValue} onChange={event => { setPageValue(event.target.value); setJumpError(''); }}
          aria-invalid={jumpError ? true : undefined} aria-describedby={`${jumpId}-range${jumpError ? ` ${jumpId}-error` : ''}`} />
        <p id={`${jumpId}-range`}>Choose a page from 1 to {total}.</p>
        {jumpError && <p id={`${jumpId}-error`} role="alert" className="mobile-focused-page-jump-error">{jumpError}</p>}
        <div className="mobile-focused-page-jump-actions"><button type="button" onClick={closeJump}>Cancel</button><button type="submit">Go</button></div>
      </form>
    </div>}
  </div>;
}
