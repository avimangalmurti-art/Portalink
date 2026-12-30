import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ProjectAttachment } from '../../types/domain';
import { loadPdfJs, pdfSourceOptions, type PdfDocument, type PdfLoadingTask } from './PdfPage';
import { pdfRangeOptions } from './pdfRangeTransport';
import { PdfImagePage } from './PdfImageDocument';

type Props = {
  projectId: string;
  attachmentId: string;
  source: string | null;
  openPdfRanges?: ProjectAttachment['openPdfRanges'];
  page: number;
  label: string;
  zoom: number;
  isOwner?: boolean;
  fallback: React.ReactNode;
};
type Loaded = {
  projectId: string;
  attachmentId: string;
  source: Props['source'] | Props['openPdfRanges'];
  document: PdfDocument;
};
const ignoreToggle = () => { /* The surrounding frame owns navigation. */ };

/** An opened stored-page preview upgrades to its original without blanking the bitmap. */
export function OpenedOriginalPdfPage({ projectId, attachmentId, source, openPdfRanges, page, label, zoom,
  isOwner = false, fallback }: Props) {
  const pdfSource = openPdfRanges ?? source;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [painted, setPainted] = useState<{ document: PdfDocument; page: number; ready: boolean } | null>(null);
  const originalHost = useRef<HTMLDivElement>(null);
  const presentedPages = useRef(new Set<number>());
  const document = loaded?.projectId === projectId && loaded.attachmentId === attachmentId && loaded.source === pdfSource
    ? loaded.document : null;
  const validPage = document && Number.isInteger(page) && page >= 1 && page <= document.numPages ? page : null;
  const ready = document !== null && painted?.document === document && painted.page === page && painted.ready;

  useEffect(() => {
    let cancelled = false;
    let task: PdfLoadingTask | null = null;
    let destroyed = false;
    const destroy = () => {
      if (!task || destroyed) return;
      destroyed = true;
      // The loading task owns the adopted document and its range transport.
      try { void task.destroy().catch(() => undefined); } catch { /* Already released. */ }
    };
    setLoaded(null);
    presentedPages.current.clear();
    if (!pdfSource) return;
    const fail = () => {
      if (cancelled) return;
      cancelled = true;
      window.clearTimeout(timeout);
      setLoaded(null);
      destroy();
    };
    const timeout = window.setTimeout(fail, 30_000);
    void (async () => {
      const pdfjs = await loadPdfJs(true);
      if (cancelled) return;
      const options = typeof pdfSource === 'function'
        ? pdfRangeOptions(pdfjs, await pdfSource(), fail)
        : pdfSourceOptions(pdfSource);
      if (cancelled) return;
      task = pdfjs.getDocument(options);
      const next = await task.promise;
      if (cancelled) {
        // A late result from an already cancelled loader never reaches the page.
        destroy();
        return;
      }
      window.clearTimeout(timeout);
      setLoaded({ projectId, attachmentId, source: pdfSource, document: next });
    })().catch(fail);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      destroy();
    };
  }, [projectId, attachmentId, pdfSource]);

  useEffect(() => {
    if (!document || validPage === null) return;
    for (const neighbour of [validPage - 1, validPage + 1]) {
      if (neighbour >= 1 && neighbour <= document.numPages) void document.getPage(neighbour).catch(() => undefined);
    }
  }, [document, validPage]);

  useLayoutEffect(() => {
    const host = originalHost.current;
    if (!host || !document || validPage === null) return;
    const inspect = () => {
      const artwork = host.querySelector<HTMLElement>('[data-project-page-number]');
      const paintedPage = Number(artwork?.dataset.projectPageNumber);
      const hasPaint = paintedPage === validPage && artwork?.dataset.projectPageReady === 'true';
      const failed = artwork?.dataset.readerMediaState === 'error';
      setPainted(previous => {
        const samePage = previous?.document === document && previous.page === validPage;
        // The child retains its completed canvas during a sharper zoom render.
        const nextReady = !failed && (hasPaint || Boolean(samePage && previous.ready));
        return samePage && previous.ready === nextReady ? previous : { document, page: validPage, ready: nextReady };
      });
    };
    inspect();
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(inspect);
    observer.observe(host, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['data-project-page-number', 'data-project-page-ready', 'data-reader-media-state'] });
    return () => observer.disconnect();
  }, [document, validPage]);

  return <div data-opened-original-pdf="" data-original-ready={ready || undefined} className="relative h-full min-h-0 w-full">
    {!ready && <div data-opened-original-fallback="" className="absolute inset-0">{fallback}</div>}
    {document && validPage !== null && <div ref={originalHost} aria-hidden={!ready || undefined}
      className="h-full min-h-0 w-full" style={{ opacity: ready ? 1 : 0, pointerEvents: ready ? undefined : 'none' }}>
      <PdfImagePage projectId={projectId} attachmentId={attachmentId} document={document} pageNumber={validPage}
        label={label} isFocused retainCanvasWhileLoading openedPage zoom={zoom} showMediaInteractions={false} isOwner={isOwner}
        onToggleFocus={ignoreToggle} presentedPages={presentedPages.current} />
    </div>}
  </div>;
}
