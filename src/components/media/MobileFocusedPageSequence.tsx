import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ProjectAttachment } from '../../types/domain';
import { usePresentation } from '../../presentation/usePresentation';
import type { PdfDocument } from './PdfPage';
import type { ReadingPartPreviews } from './MobilePageThumbnails';
import { readViewerMemory, updateViewerMemory } from './viewerMemory';
import { FocusedPageExitControl } from './FocusedPageExitControl';
import { createMobileThumbnailScrubSession, type MobileThumbnailScrubSession } from './useMobileThumbnailScrub';

export type MobileFocusedPagePreview = {
  source?: string | null;
  pdfDocument?: PdfDocument | null;
  documentPage: number;
};

type SequencePart = { attachmentId: string; firstPage: number; count: number };
type SequenceRequest = { scope: string; serial: number; attachmentId: string | null; page: number };
type Sequence = {
  scope: string;
  parts: readonly SequencePart[];
  previewPages: readonly MobileFocusedPagePreview[];
  request: SequenceRequest | null;
  select: (page: number) => void;
  exit: () => void;
  remember: (attachmentId: string, page: number) => void;
  complete: (request: SequenceRequest) => void;
  controlsVisible: boolean;
  onControlsVisibleChange: (visible: boolean) => void;
  thumbnailScrubSession: MobileThumbnailScrubSession;
};

const MobileFocusedPageSequenceContext = createContext<Sequence | null>(null);
const positiveCount = (value: number | undefined): number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;

/** Ordered MOBILE projects remain one sequence even when pages belong to different files. */
export function MobileFocusedPageSequenceProvider({ scope, attachments, resolvedDocumentPageCounts, readingPartPreviews, onFocusAttachment, children }: {
  scope: string;
  attachments: readonly ProjectAttachment[];
  resolvedDocumentPageCounts?: Readonly<Record<string, number>>;
  readingPartPreviews?: ReadingPartPreviews;
  onFocusAttachment: (attachmentId: string | null) => void;
  children: React.ReactNode;
}) {
  // A different project must not inherit a still-held finger from the old one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const thumbnailScrubSession = useMemo(createMobileThumbnailScrubSession, [scope]);
  useLayoutEffect(() => () => thumbnailScrubSession.destroy(), [thumbnailScrubSession]);
  const model = useMemo(() => {
    const parts: SequencePart[] = [];
    const previewPages: MobileFocusedPagePreview[] = [];
    for (const attachment of [...attachments].sort((first, second) => first.order - second.order)) {
      if (attachment.kind !== 'image' && attachment.kind !== 'document') continue;
      const preview = readingPartPreviews?.[attachment.id];
      const renderedSources = attachment.metadata?.renderedPages?.filter(page => Boolean(page.sourceUrl)).map(page => page.sourceUrl) ?? [];
      // The rendered-image reader exposes available sources in this same order.
      // A partial manifest must not create unreachable slots in its filmstrip.
      const count = attachment.kind === 'image' ? 1
        : renderedSources.length || positiveCount(resolvedDocumentPageCounts?.[attachment.id]) || positiveCount(preview?.document?.numPages)
          || Math.max(positiveCount(attachment.metadata?.pageCount), attachment.metadata?.renderedPages?.length ?? 0);
      parts.push({ attachmentId: attachment.id, firstPage: previewPages.length + 1, count });
      for (let index = 0; index < count; index++) {
        previewPages.push({
          source: attachment.kind === 'image' ? preview?.sources[index] ?? attachment.sourceUrl
            : renderedSources[index] ?? preview?.sources[index],
          pdfDocument: preview?.document,
          documentPage: index + 1,
        });
      }
    }
    return { parts, previewPages };
  }, [attachments, readingPartPreviews, resolvedDocumentPageCounts]);
  const [request, setRequest] = useState<SequenceRequest | null>(() => {
    const stored = readViewerMemory(`${scope}:focused-pages`);
    const part = model.parts.find(candidate => candidate.attachmentId === stored.activeAttachmentId);
    const page = positiveCount(stored.focusedPageNumber ?? undefined);
    return part && page > 0 && (part.count === 0 || page <= part.count)
      ? { scope, serial: 1, attachmentId: part.attachmentId, page } : null;
  });
  const [controlsState, setControlsState] = useState({ scope, visible: true });
  const controlsVisible = controlsState.scope === scope ? controlsState.visible : true;
  const serialRef = useRef(1);
  const ownedAttachmentRef = useRef<string | null>(null);
  const latest = useRef({ scope, model, request, onFocusAttachment, thumbnailScrubSession });
  latest.current = { scope, model, request: request?.scope === scope ? request : null, onFocusAttachment, thumbnailScrubSession };
  const onControlsVisibleChange = useCallback((visible: boolean) => {
    setControlsState({ scope: latest.current.scope, visible });
  }, []);
  const select = useCallback((page: number) => {
    const current = latest.current;
    if (!Number.isSafeInteger(page)) return;
    const part = current.model.parts.find(candidate => page >= candidate.firstPage && page < candidate.firstPage + candidate.count);
    if (!part) return;
    // Transfer the visible owner before outgoing renderer cleanups report false.
    ownedAttachmentRef.current = part.attachmentId;
    current.onFocusAttachment(part.attachmentId);
    setRequest({ scope: current.scope, serial: ++serialRef.current, attachmentId: part.attachmentId, page: page - part.firstPage + 1 });
  }, []);
  const exit = useCallback(() => {
    const current = latest.current;
    current.thumbnailScrubSession.destroy();
    ownedAttachmentRef.current = null;
    current.onFocusAttachment(null);
    setControlsState({ scope: current.scope, visible: true });
    updateViewerMemory(`${current.scope}:focused-pages`, { activeAttachmentId: null, focusedPageNumber: null });
    setRequest({ scope: current.scope, serial: ++serialRef.current, attachmentId: null, page: 0 });
  }, []);
  const remember = useCallback((attachmentId: string, page: number) => {
    const current = latest.current;
    const part = current.model.parts.find(candidate => candidate.attachmentId === attachmentId);
    if (!part || !positiveCount(page) || (part.count > 0 && page > part.count)) return;
    if (current.request && (current.request.attachmentId !== attachmentId || current.request.page !== page)) return;
    const key = `${current.scope}:focused-pages`;
    const stored = readViewerMemory(key);
    if (stored.activeAttachmentId !== attachmentId || stored.focusedPageNumber !== page) {
      updateViewerMemory(key, { activeAttachmentId: attachmentId, focusedPageNumber: page });
    }
    if (ownedAttachmentRef.current !== attachmentId) {
      ownedAttachmentRef.current = attachmentId;
      current.onFocusAttachment(attachmentId);
    }
  }, []);
  const complete = useCallback((finished: SequenceRequest) => {
    if (latest.current.request === finished) setRequest(null);
  }, []);
  useLayoutEffect(() => {
    if (!request || request.scope !== scope || !request.attachmentId) return;
    const part = model.parts.find(candidate => candidate.attachmentId === request.attachmentId);
    if (!part || (part.count > 0 && request.page > part.count)) { exit(); return; }
    if (part.count > 0 && ownedAttachmentRef.current !== part.attachmentId) {
      ownedAttachmentRef.current = part.attachmentId;
      onFocusAttachment(part.attachmentId);
    }
  }, [exit, model, onFocusAttachment, request, scope]);
  const value = useMemo<Sequence>(() => ({
    scope, ...model, request: request?.scope === scope ? request : null, select, exit, remember, complete,
    controlsVisible, onControlsVisibleChange, thumbnailScrubSession,
  }), [scope, model, request, select, exit, remember, complete, controlsVisible, onControlsVisibleChange, thumbnailScrubSession]);
  return <MobileFocusedPageSequenceContext.Provider value={value}>{children}</MobileFocusedPageSequenceContext.Provider>;
}

/** A pending or failed transport must never strand a cross-file focused selection. */
export function MobileFocusedSequenceExitFallback() {
  const sequence = useContext(MobileFocusedPageSequenceContext);
  const mobile = usePresentation() === 'mobile';
  if (!mobile || !sequence?.request?.attachmentId) return null;
  return <div data-mobile-focused-sequence-fallback=""><FocusedPageExitControl onExit={sequence.exit} /></div>;
}

/** current=0 means overview; a live PDF's empty parent renderer yields to its loaded child. */
// eslint-disable-next-line react-refresh/only-export-components -- The provider and its consumer share this private context.
export function useMobileFocusedPageSequence({ attachmentId, current, total, previewSources, pdfDocument, onSelect, onExit, sharedSequence = false }: {
  attachmentId: string;
  current: number;
  total: number;
  previewSources: readonly (string | null | undefined)[];
  pdfDocument?: PdfDocument | null;
  onSelect: (page: number) => void;
  onExit: () => void;
  sharedSequence?: boolean;
}) {
  const context = useContext(MobileFocusedPageSequenceContext);
  const mobile = usePresentation() === 'mobile';
  const sequence = mobile || sharedSequence ? context : null;
  const callbacksRef = useRef({ onSelect, onExit });
  callbacksRef.current = { onSelect, onExit };
  const request = sequence?.request;
  useLayoutEffect(() => {
    if (!sequence || !request || total < 1) return;
    if (request.attachmentId === attachmentId && request.page > total) return;
    if (request.attachmentId === attachmentId) {
      // A mounting renderer can restore overview in a later passive effect.
      // Keep applying this valid request until the requested focus is observed.
      if (current !== request.page) callbacksRef.current.onSelect(request.page);
      else {
        sequence.remember(attachmentId, current);
        sequence.complete(request);
      }
    } else if (current > 0) {
      callbacksRef.current.onExit();
    } else if (request.attachmentId === null && current === 0) sequence.complete(request);
  }, [sequence, request, attachmentId, current, total]);
  useEffect(() => {
    if (!sequence || !request || total < 1) return;
    // Renderer mount effects restore overview after layout effects. Reapply here
    // too, after those earlier effects, so a batched reset cannot erase focus.
    if (request.attachmentId === attachmentId) {
      if (request.page <= total && current !== request.page) callbacksRef.current.onSelect(request.page);
    } else if (current > 0) callbacksRef.current.onExit();
  }, [sequence, request, attachmentId, current, total]);
  useEffect(() => {
    if (sequence && !request && current > 0 && total > 0) sequence.remember(attachmentId, current);
  }, [sequence, request, attachmentId, current, total]);
  const localPreviews = useMemo(() => Array.from({ length: total }, (_, index): MobileFocusedPagePreview => ({
    source: previewSources[index], pdfDocument, documentPage: index + 1,
  })), [pdfDocument, previewSources, total]);
  const part = sequence?.parts.find(candidate => candidate.attachmentId === attachmentId);
  return part && sequence ? {
    current: current > 0 ? part.firstPage + current - 1 : 0,
    total: sequence.previewPages.length,
    previewPages: sequence.previewPages,
    onSelect: sequence.select,
    onExit: sequence.exit,
    controlsVisible: sequence.controlsVisible,
    onControlsVisibleChange: sequence.onControlsVisibleChange,
    thumbnailScrubSession: sequence.thumbnailScrubSession,
  } : { current, total, previewPages: localPreviews, onSelect, onExit };
}
