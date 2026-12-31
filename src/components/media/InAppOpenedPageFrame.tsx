import React, { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from 'lucide-react';
import { useDialogViewport } from '../../hooks/useDialogViewport';
import { useModalFocus } from '../../hooks/useModalFocus';
import { usePresentation } from '../../presentation/usePresentation';
import { useMobileScreenActive } from '../../presentation/mobile/MobileBackNavigation';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { ModalPortal } from '../ui/ModalPortal';
import './in-app-opened-page-frame.css';
import '../../features/media-interactions/opened-page-actions.css';
import type { MobileFocusedPagePreview } from './MobileFocusedPageSequence';

type Props = {
  projectTitle: string;
  showTextTooltips?: boolean;
  /** Only image renderers opt into chrome-free public desktop zoom. */
  imageZoomed?: boolean;
  current: number;
  total: number;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  children: React.ReactNode;
  actions?: React.ReactNode;
  commentsPanel?: React.ReactNode;
  onCloseComments?: () => void;
  commentsPanelWidth?: number;
  previews?: readonly MobileFocusedPagePreview[];
  /** Native zoom listeners must attach inside the portal, around the actual page. */
  surfaceRef?: React.Ref<HTMLDivElement>;
  surfaceProps?: Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>;
};

/** Account for the letterboxing in an image whose element fills the stage. */
function containsArtwork(surface: HTMLElement, x: number, y: number) {
  const bounds = surface.getBoundingClientRect();
  let left = bounds.left, top = bounds.top, width = bounds.width, height = bounds.height;
  if (surface.tagName === 'IMG' && getComputedStyle(surface).objectFit === 'contain') {
    const image = surface as HTMLImageElement;
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
      const fittedWidth = image.naturalWidth * scale, fittedHeight = image.naturalHeight * scale;
      left += (width - fittedWidth) / 2; top += (height - fittedHeight) / 2;
      width = fittedWidth; height = fittedHeight;
    }
  }
  return width > 0 && height > 0 && x >= left && x <= left + width && y >= top && y <= top + height;
}

/** Private project reader chrome; the existing renderer still owns page identity and zoom. */
export function InAppOpenedPageFrame({ projectTitle, showTextTooltips = true, imageZoomed = false, current, total, onClose, onPrevious, onNext,
  children, actions, commentsPanel, onCloseComments, commentsPanelWidth = 304, previews, surfaceRef, surfaceProps = {} }: Props) {
  const presentation = usePresentation();
  const screenActive = useMobileScreenActive();
  const viewport = useDialogViewport();
  const dialog = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<{ x: number; y: number; id: number } | null>(null);
  const panelWasOpen = useRef(false);
  const panelOpener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const commentsOpen = commentsPanel !== undefined && commentsPanel !== null && commentsPanel !== false;
  const closeTop = commentsOpen && onCloseComments ? onCloseComments : onClose;
  useModalFocus(screenActive, dialog, closeTop, true);
  useLayoutEffect(() => {
    if (!screenActive) { panelWasOpen.current = false; panelOpener.current = null; return; }
    if (commentsOpen && !panelWasOpen.current) {
      const active = document.activeElement;
      panelOpener.current = active instanceof HTMLElement && dialog.current?.contains(active) ? active : null;
    } else if (!commentsOpen && panelWasOpen.current) {
      const opener = panelOpener.current;
      if (opener?.isConnected && dialog.current?.contains(opener)) opener.focus({ preventScroll: true });
      panelOpener.current = null;
    }
    panelWasOpen.current = commentsOpen;
  }, [commentsOpen, screenActive]);
  useLayoutEffect(() => {
    const root = dialog.current;
    if (!screenActive || !imageZoomed || presentation !== 'web' || !root?.closest('.codex-shell[data-public-portfolio]')) return;
    if (root.querySelector('[data-in-app-opened-page-actions]')?.contains(document.activeElement)) {
      root.querySelector<HTMLButtonElement>('.in-app-opened-page-close')?.focus({ preventScroll: true });
    }
  }, [imageZoomed, presentation, screenActive]);
  useEffect(() => {
    for (const index of [current - 2, current]) {
      const preview = previews?.[index];
      if (preview?.source && typeof Image !== 'undefined') {
        const image = new Image(); image.decoding = 'async'; image.src = preview.source;
      } else if (preview?.pdfDocument) void preview.pdfDocument.getPage(preview.documentPage).catch(() => undefined);
    }
  }, [current, previews]);

  useEffect(() => {
    if (!screenActive) return;
    const overlay = viewport.current, host = overlay?.parentElement;
    if (!overlay || !host) return;
    // Only the background already present at opening is inert. Subsequent child
    // comment/citation/share portals remain available above this dialog.
    const background = Array.from(host.children).filter((node): node is HTMLElement => node instanceof HTMLElement && node !== overlay);
    const previous = background.map(node => ({ node, inert: node.inert, hidden: node.getAttribute('aria-hidden') }));
    for (const { node } of previous) { node.inert = true; node.setAttribute('aria-hidden', 'true'); }
    return () => {
      for (const { node, inert, hidden } of previous) {
        node.inert = inert;
        if (hidden === null) node.removeAttribute('aria-hidden'); else node.setAttribute('aria-hidden', hidden);
      }
    };
  }, [viewport, screenActive]);

  const backgroundClick = (event: React.MouseEvent<HTMLElement>) => {
    const start = pointer.current; pointer.current = null;
    // The click that opened this portal had no pointer-down inside it. Never
    // reinterpret that trailing event, a drag, or a page double-click as Close.
    if (!start || event.defaultPrevented || event.detail !== 1 || event.altKey || event.ctrlKey || event.metaKey
      || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('button, a, input, textarea, select, [contenteditable="true"], [data-media-interaction], [data-page-loading], [data-reader-media-state="error"]')) return;
    const surfaces = Array.from(content.current?.querySelectorAll<HTMLElement>('[data-media-page-surface]') ?? []);
    if (surfaces.some(surface => containsArtwork(surface, event.clientX, event.clientY))) return;
    // An unloaded page contributes no reliable hit bounds yet.
    if (!surfaces.length && target !== event.currentTarget && target !== content.current) return;
    onClose();
  };
  const pageKeys = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !event.currentTarget.contains(event.target as Node)) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const move = event.key === 'ArrowLeft' && current > 1 ? onPrevious : event.key === 'ArrowRight' && current < total ? onNext : undefined;
    if (!move) return;
    event.preventDefault(); event.stopPropagation(); move();
  };
  const { className = '', ...stageProps } = surfaceProps;

  if (!screenActive) return null;
  return <ModalPortal><div ref={viewport} data-presentation={presentation} data-in-app-opened-page-layer="" className="in-app-opened-page-layer">
    <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
      data-in-app-opened-page="" data-in-app-opened-comments={commentsOpen || undefined}
      data-in-app-opened-image-zoomed={imageZoomed || undefined}
      className="in-app-opened-page" onKeyDown={pageKeys}
      style={{ '--opened-page-comments-width': `${Number.isFinite(commentsPanelWidth) ? Math.max(0, commentsPanelWidth) : 304}px` } as React.CSSProperties}>
      <div data-in-app-opened-page-main="" className="in-app-opened-page-main">
      <header data-in-app-opened-page-header="" className="in-app-opened-page-header">
        <h2 id={titleId} title={presentation === 'mobile' || showTextTooltips ? projectTitle : undefined} className="in-app-opened-page-title">{projectTitle}</h2>
        <span className="in-app-opened-page-counter" aria-label={`Page ${current} of ${total}`}>{current} / {total}</span>
        <button type="button" data-ui-shape="icon" data-keep-color="" aria-label="Close page" className="in-app-opened-page-close" onClick={onClose}>
          <InterfaceIcon icon={XIcon} size="lg" weight="regular" />
        </button>
      </header>
      <div className="in-app-opened-page-body" data-in-app-opened-page-body="" data-has-page-arrows={total > 1 || undefined}
        onPointerDown={event => { pointer.current = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null; }}
        onPointerCancel={() => { pointer.current = null; }} onClick={backgroundClick}>
        {current > 1 && onPrevious && <button type="button" data-ui-shape="icon" data-keep-color="" data-in-app-opened-page-arrow="previous"
          aria-label="Previous page" disabled={current <= 1 || !onPrevious} onClick={onPrevious} className="in-app-opened-page-arrow in-app-opened-page-previous">
          <InterfaceIcon icon={ChevronLeftIcon} size="lg" weight="regular" />
        </button>}
        <div ref={node => {
          content.current = node;
          if (typeof surfaceRef === 'function') surfaceRef(node);
          else if (surfaceRef) (surfaceRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
        }} {...stageProps} data-in-app-opened-page-stage="" className={`in-app-opened-page-stage ${className}`}>{children}</div>
        {current < total && onNext && <button type="button" data-ui-shape="icon" data-keep-color="" data-in-app-opened-page-arrow="next"
          aria-label="Next page" disabled={current >= total || !onNext} onClick={onNext} className="in-app-opened-page-arrow in-app-opened-page-next">
          <InterfaceIcon icon={ChevronRightIcon} size="lg" weight="regular" />
        </button>}
      </div>
      {actions && <footer data-in-app-opened-page-actions="" className="in-app-opened-page-footer">{actions}</footer>}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">Page {current} of {total}</span>
      </div>
      {commentsOpen && <div data-in-app-opened-page-comments="" className="in-app-opened-page-comments">{commentsPanel}</div>}
    </section>
  </div></ModalPortal>;
}
