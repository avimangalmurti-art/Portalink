import { ConfirmationDialog } from '../ui/ConfirmationDialog';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircleIcon, ArrowDownIcon, ArrowUpIcon, BoxIcon, CheckIcon, CodeIcon, FileIcon, FileTextIcon, GripVerticalIcon, ImageIcon, InfoIcon, Loader2Icon, MoreHorizontalIcon, MusicIcon, PlusIcon, RulerIcon, TableIcon, VideoIcon, XIcon } from 'lucide-react';
import { Button } from '../ui/Button';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { formatFileSize } from '../../features/publishing/mediaRules';
import { canBeCover, processingLabel, supportedFormatGroups } from '../../features/publishing/assetTypes';
import type { MediaPreparation } from '../../features/publishing/useMediaPreparation';
import type { MediaUpload } from '../../features/publishing/useMediaUpload';
import type { AssetFamily, PreparedMedia, UploadItemState } from '../../types/publishing';
import { ResponsiveImage } from '../ui/ResponsiveImage';
import { imageDimensionsLabel, imageResolutionNotice } from '../../utils/imageMetadata';
import { ProjectFilesMenu } from './ProjectFilesMenu';
import { ModalPortal } from '../ui/ModalPortal';
import { useModalFocus } from '../../hooks/useModalFocus';
import { positionAnchoredMenu } from '../../utils/anchoredMenu';
import { usePresentation } from '../../presentation/usePresentation';
import { MobileReorderList, type MobileReorderActivator } from '../../presentation/mobile/MobileReorderList';
import './onboarding-files-manager.css';
import './mobile-upload-picker.css';

const WEB_MEDIA_REORDER_TYPE = 'application/x-portalink-media-index';
const hasFileDrop = (transfer: DataTransfer) => transfer.files.length > 0 || Array.from(transfer.types).includes('Files');

/**
 * Project files — the universal asset list.
 *
 * A project is whatever the work is made of, so this never asks the creator to
 * pick a format first: files are dropped or chosen, Portalink identifies each
 * one, and the list becomes the order visitors will experience.
 *
 * Transport is reported, never invented. Progress, uploading, uploaded, failure,
 * and cancellation come from the `upload` prop, which relays what `MediaService`
 * actually emitted — so with the current unavailable implementation none of those
 * states can appear, and the list reads exactly as it did before. Each row still
 * states the real preview capability of its asset, and `processing` (server-side
 * conversion afterwards) stays a separate line from `uploading` (bytes moving).
 */
const FAMILY_ICONS: Record<AssetFamily, typeof FileIcon> = {
  image: ImageIcon,
  document: FileTextIcon,
  presentation: FileTextIcon,
  data: TableIcon,
  video: VideoIcon,
  audio: MusicIcon,
  model: BoxIcon,
  cad: RulerIcon,
  design: ImageIcon,
  code: CodeIcon,
  archive: FileIcon
};
type MediaPickerProps = {
  media: MediaPreparation;
  /**
   * The live transport, when there is one. Absent — or reporting `idle` — means
   * no bytes are moving, and no progress or uploaded state is shown. With the
   * current unavailable implementation this never leaves `idle`, so the picker
   * looks exactly as it did.
   */
  upload?: MediaUpload;
  disabled?: boolean;
  /** File management is disclosed separately from the mobile project details. */
  compact?: boolean;
  /** The guided file step exposes its list without another disclosure. */
  expanded?: boolean;
  /** Opt in to touch reorder controls inside the mobile file-management sheet. */
  mobileFileManager?: boolean;
  /** Show image tiles when reordering from Files & cover. */
  reorderGrid?: boolean;
  /** Scoped control geometry for the first-idea file manager and its portals. */
  onboardingFiles?: boolean;
  /** Preview-first presentation for the mobile unified upload's file step. */
  previewFirst?: boolean;
};
export function MediaPicker({
  media,
  upload,
  disabled = false,
  compact = false,
  expanded = false,
  mobileFileManager = false,
  reorderGrid = false,
  onboardingFiles = false,
  previewFirst = false
}: MediaPickerProps) {
  const presentation = usePresentation();
  const isWeb = presentation === 'web';
  const fileManager = mobileFileManager && !isWeb;
  const previewPicker = fileManager && previewFirst;
  const showReorderGrid = fileManager && (reorderGrid || previewPicker);
  const filesLabelId = showReorderGrid ? 'mobile-publish-reorder-label' : 'publish-files-label';
  const addRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showsFiles, setShowsFiles] = useState(false);
  const [showsFormats, setShowsFormats] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const fileOptionsRef = useRef<HTMLButtonElement>(null);
  const requirementsRef = useRef<HTMLDivElement>(null);
  const {
    items,
    error,
    state,
    capability,
  } = media;
  // Selection is local presentation state; reordering never changes which file
  // is being previewed. Removing it selects the next neighbour, or the previous
  // neighbour when the selected item was last in the order.
  const previewItem = items.find(item => item.id === previewId) ?? items[0];
  const [isRemovingAll, setIsRemovingAll] = useState(false);
  useEffect(() => {
    if (!showsFormats) return;
    const frame = requestAnimationFrame(() => requirementsRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [showsFormats]);
  // Editing the list is impossible while its bytes are being sent.
  const isTransferring = upload?.phase === 'uploading' || upload?.phase === 'cancelling';
  const isLocked = disabled || isTransferring || upload?.phase === 'uploaded';
  const removePreviewItem = () => {
    if (isLocked || !previewItem) return;
    const selectedIndex = items.indexOf(previewItem);
    setPreviewId((items[selectedIndex + 1] ?? items[selectedIndex - 1])?.id ?? null);
    media.remove(previewItem.id);
  };
  const reorderPreviewFiles = (from: number, to: number) => {
    if (isLocked || from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    // Preserve the initial first-file preview as well as explicit tap selection.
    setPreviewId(previewItem?.id ?? null);
    media.reorder(from, to);
  };
  const percent = upload?.fraction === null || upload?.fraction === undefined ? null : Math.round(upload.fraction * 100);
  const requestReplace = (mediaId: string) => {
    replaceTargetRef.current = mediaId;
    replaceRef.current?.click();
  };
  const collapsed = !previewPicker && compact && !expanded && items.length > 0 && !showsFiles;
  const renderAsset = (item: PreparedMedia, index: number, gridActivator?: MobileReorderActivator) => <AssetRow key={item.id}
    asset={item} index={index} total={items.length} disabled={isLocked} webDragEnabled={isWeb} mobileFileManager={fileManager} gridActivator={gridActivator}
    onboardingFiles={onboardingFiles} presentation={presentation} previewFirst={previewPicker} selected={previewPicker && previewItem?.id === item.id}
    onPreview={previewPicker ? () => setPreviewId(item.id) : undefined} transport={upload ? {
      phase: upload.phase,
      item: upload.itemProgress[item.id] ?? null
    } : null} onReorder={previewPicker ? reorderPreviewFiles : media.reorder}
    onSetCover={() => { if (!previewPicker || !isLocked) media.setCoverPage(item.id, item.metadata?.coverPageNumber ?? 1, item.metadata?.pageCount); }}
    onReplace={() => { if (!previewPicker || !isLocked) requestReplace(item.id); }} onRename={title => { if (!previewPicker || !isLocked) media.rename(item.id, title); }} onRemove={() => { if (!previewPicker || !isLocked) media.remove(item.id); }} />;
  return <section aria-label={previewPicker ? 'Project files' : undefined} aria-labelledby={previewPicker ? undefined : filesLabelId} data-compact-files={compact || undefined} data-mobile-file-manager={fileManager || undefined}
    data-mobile-file-grid={showReorderGrid || undefined} data-mobile-upload-picker={previewPicker || undefined} data-onboarding-files-manager={onboardingFiles || undefined} data-presentation={onboardingFiles || previewPicker ? presentation : undefined}
    data-web-file-picker={isWeb ? '' : undefined} data-file-drag-over={isWeb && isDragOver && !isLocked && !media.isFull ? '' : undefined}
    onDragOverCapture={isWeb ? (event) => {
      if (!hasFileDrop(event.dataTransfer)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = isLocked || media.isFull ? 'none' : 'copy';
      setIsDragOver(!isLocked && !media.isFull);
    } : undefined}
    onDragLeaveCapture={isWeb ? (event) => {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      setIsDragOver(false);
    } : undefined}
    onDropCapture={isWeb ? (event) => {
      if (!hasFileDrop(event.dataTransfer)) return;
      // OS file drops are additions, never row reorder indices. Capture before
      // a row can interpret them, even when this list is temporarily locked.
      event.preventDefault();
      event.stopPropagation();
      setIsDragOver(false);
      if (!isLocked && !media.isFull && event.dataTransfer.files.length > 0) media.select(event.dataTransfer.files);
    } : undefined}
    className={`project-form-media ${items.length > 0 ? 'project-form-media--populated' : ''}`}>
      {previewPicker && <div className="mobile-upload-preview" data-empty={!previewItem || undefined} data-preview-family={previewItem?.family}>
        {previewItem && <LocalAssetPreview key={`${previewItem.id}:${previewItem.previewUrl}`} asset={previewItem} />}
      </div>}
      {previewPicker && <div className="mobile-upload-files-toolbar">
        <Button id="publish-add-files" type="button" variant={previewItem ? 'secondary' : 'primary'} size={previewItem ? 'sm' : 'lg'} fullWidth={!previewItem} className={previewItem ? undefined : 'mobile-upload-select-files'} disabled={isLocked || media.isFull} onClick={() => addRef.current?.click()}>{previewItem && <PlusIcon size={18} aria-hidden="true" />}{previewItem ? 'Add more files' : 'Select files'}</Button>
        {previewItem && <Button type="button" variant="ghost" size="sm" disabled={isLocked} aria-label={`Remove ${previewItem.displayTitle}`} onClick={removePreviewItem}>Remove</Button>}
        {previewItem && items.length > 1 && <>
          <button type="button" className="sr-only focus:not-sr-only" disabled={isLocked || items.indexOf(previewItem) === 0} aria-label={`Move ${previewItem.displayTitle} earlier`} onClick={() => reorderPreviewFiles(items.indexOf(previewItem), items.indexOf(previewItem) - 1)}>Move earlier</button>
          <button type="button" className="sr-only focus:not-sr-only" disabled={isLocked || items.indexOf(previewItem) === items.length - 1} aria-label={`Move ${previewItem.displayTitle} later`} onClick={() => reorderPreviewFiles(items.indexOf(previewItem), items.indexOf(previewItem) + 1)}>Move later</button>
        </>}
      </div>}
      {previewPicker && !previewItem && <p className="mobile-upload-select-hint">Images, videos, audio, documents and more.</p>}
      {!previewPicker && compact && !expanded && items.length > 0 ? <div className="flex items-center justify-between gap-3">
        <span id={collapsed ? filesLabelId : undefined} className="text-[13px] text-[var(--text-secondary)]">{items.length} {items.length === 1 ? 'file' : 'files'} selected</span>
        <button id="publish-add-files" type="button" aria-expanded={showsFiles} onClick={() => setShowsFiles((open) => !open)} className="shape-compact min-h-11 px-3 text-[14px] font-medium text-[var(--accent-text)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">{showsFiles ? 'Done' : disabled ? 'View files' : 'Edit files'}</button>
      </div> : null}
      {!collapsed && <>
      {!previewPicker && <div className="flex items-center justify-between gap-3" data-file-manager-header={fileManager || undefined}>
        <h3 id={filesLabelId} className="text-[13px] font-semibold text-[var(--text-primary)]">{showReorderGrid ? `${items.length} ${items.length === 1 ? 'file' : 'files'} selected` : 'Project files'}</h3>
        <div className="flex items-center gap-1" data-onboarding-files-header-actions={onboardingFiles || undefined}>
          {items.length > 0 && <Button variant="secondary" size="sm" disabled={isLocked || media.isFull} onClick={() => addRef.current?.click()}><InterfaceIcon icon={PlusIcon} size="sm" weight="medium" />Add</Button>}
          <ProjectFilesMenu triggerRef={fileOptionsRef} hasFiles={items.length > 0} locked={isLocked} showsRequirements={showsFormats} onRequirements={() => setShowsFormats((open) => !open)} onRemoveAll={() => setIsRemovingAll(true)} onboardingFiles={onboardingFiles} reorderGrid={showReorderGrid} presentation={presentation}/>
        </div>
      </div>}
      {showReorderGrid && !previewPicker && items.length > 1 && <p className="mobile-file-grid-hint">Hold and drag to reorder.</p>}
      {isRemovingAll && <ConfirmationDialog title="Remove all files?" description="All selected files will be removed from this draft. Your published projects will stay unchanged." confirmLabel="Remove all files" cancelLabel="Keep files" variant="destructive" confirmDisabled={isLocked} onCancel={()=>setIsRemovingAll(false)} onConfirm={()=>{if (previewPicker && isLocked) return; media.clear();setIsRemovingAll(false);}}/>}

      {/* One hidden input for adding, one for replacing a specific row. */}
      <input ref={addRef} type="file" multiple className="sr-only" aria-label={previewPicker ? 'Add project files' : undefined} aria-labelledby={previewPicker ? undefined : filesLabelId} disabled={previewPicker ? isLocked || media.isFull : disabled} onChange={(event) => {
      if (previewPicker && (isLocked || media.isFull)) return;
      media.select(event.target.files);
      event.target.value = '';
    }} />
      <input ref={replaceRef} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" disabled={previewPicker ? isLocked : disabled} onChange={(event) => {
      if (previewPicker && isLocked) return;
      media.select(event.target.files, replaceTargetRef.current ?? undefined);
      replaceTargetRef.current = null;
      event.target.value = '';
    }} />

      {items.length === 0 ? previewPicker ? null : <div onDragOver={(event) => {
      event.preventDefault();
      setIsDragOver(true);
    }} onDragLeave={() => setIsDragOver(false)} onDrop={(event) => {
      event.preventDefault();
      setIsDragOver(false);
      if (!disabled) {
        media.select(event.dataTransfer.files);
      }
    }} className={`project-media-dropzone flex flex-col items-center justify-center gap-2 rounded-[12px] border px-4 py-3 text-center transition-colors duration-[var(--m-fast)] motion-reduce:transition-none ${isDragOver ? 'border-[var(--accent-color)] bg-[var(--surface-sunken)]' : 'border-[var(--hairline-strong)] bg-[var(--surface-inset)]'}`}>
          <Button id="publish-add-files" variant="secondary" size="sm" disabled={disabled} onClick={() => addRef.current?.click()}>
            <InterfaceIcon icon={PlusIcon} size="sm" weight="medium" />
            Choose files
          </Button>
          <p className="text-[13px] text-[var(--text-secondary)]">{compact ? 'Choose photos, videos or documents from your device.' : 'or drop files here'}</p>
        </div> : <div className="project-media-selection">
          {showReorderGrid ? <MobileReorderList items={items} label="Project files, in presentation order" layout="grid" disabled={isLocked}
            className="mobile-file-reorder-grid scrollbar-slim" itemClassName="mobile-file-grid-item"
            onReorder={(_reordered, { from, to }) => { if (previewPicker) reorderPreviewFiles(from, to); else media.reorder(from, to); }}
            renderItem={(item, activator) => renderAsset(item, items.indexOf(item), activator)} /> :
          <ul aria-label="Project files, in presentation order" className="project-media-list scrollbar-slim m-0 flex list-none flex-col gap-1.5 p-0">
            {items.map((item, index) => renderAsset(item, index))}
          </ul>}
          {isWeb && !isLocked && !media.isFull && <p className="mt-2 text-[13px] text-[var(--text-secondary)]">Drop more files here, or choose Add.</p>}
        </div>}
      {previewPicker && items.length > 1 && <p className="mobile-upload-grid-hint">Hold to reorder</p>}

      {showsFormats && <div ref={requirementsRef} tabIndex={-1} role="group" aria-label="File requirements" className="rounded-[10px] border border-[var(--hairline)] bg-[var(--surface-inset)] p-3 outline-none">
        <div className="mb-2 flex items-center justify-between gap-2"><p className="text-[12px] font-semibold text-[var(--text-secondary)]">File requirements</p><button type="button" aria-label="Close file requirements" data-ui-shape={onboardingFiles ? 'icon' : undefined} data-control-size={onboardingFiles ? 'sm' : undefined} onClick={() => { setShowsFormats(false); fileOptionsRef.current?.focus(); }} className="shape-compact flex h-6 w-6 items-center justify-center text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"><XIcon className="h-3.5 w-3.5" aria-hidden="true" /></button></div>
        <p className="mb-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">File size follows your current storage allowance. Large files upload in resumable parts. For sharp full-screen covers, use images at least 1600 px on the longest edge. Original files and their embedded colour profiles are preserved.</p>
        <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-1.5 text-[12px] leading-relaxed sm:grid-cols-2">
          {supportedFormatGroups.map((group) => <div key={group.title} className="min-w-0">
              <dt className="font-semibold text-[var(--text-secondary)]">{group.title}</dt>
              <dd className="m-0 text-[var(--text-tertiary)]">{group.formats}</dd>
            </div>)}
        </dl>
      </div>}

      </>}
      {/* The honest state of the transport, never a fake upload. */}
      {state === 'upload-unavailable' && capability && !upload?.isBusy && <p role="status" className="flex items-start gap-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          <InfoIcon className="mt-[1px] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {capability.reason}
        </p>}

      {/* Real transport states. Every one of these is driven by a service event,
         so none of them can appear with an unavailable implementation. */}
      {(upload?.phase === 'uploading' || upload?.phase === 'cancelling') && <div className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--hairline)] bg-[var(--surface-inset)] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p role="status" aria-live="polite" className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-[var(--text-primary)]">
              <Loader2Icon className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span className="min-w-0">
                {upload.phase === 'cancelling' ? 'Cancelling the upload…' : percent === null ? 'Uploading your files…' : `Uploading your files — ${percent}%`}
              </span>
            </p>
            <Button variant="ghost" size="sm" disabled={upload.phase === 'cancelling'} onClick={() => void upload.cancel()}>
              {upload.phase === 'cancelling' ? 'Cancelling…' : 'Cancel upload'}
            </Button>
          </div>
          {/* The value is the service's, and the text alongside it carries the
           same information for anyone not seeing the bar. */}
          <div role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} aria-valuetext={percent === null ? 'Progress not reported yet' : `${percent}%`} className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-sunken)]">
            <div className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-[var(--m-base)] ease-[var(--m-enter)] motion-reduce:transition-none" style={{
          width: `${percent ?? 0}%`
        }} />
          </div>
        </div>}

      {upload?.phase === 'uploaded' && <p role="status" aria-live="polite" className="flex items-start gap-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          <InterfaceIcon icon={CheckIcon} size="sm" weight="medium" className="mt-[1px]" />
          Your files are stored. Publishing will not upload them again.
        </p>}

      {upload?.phase === 'cancelled' && <p role="status" aria-live="polite" className="flex items-start gap-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          <InfoIcon className="mt-[1px] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Upload cancelled. Your details and files are exactly as you left them.
        </p>}

      {upload?.cleanupError && <div role="alert" className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--status-danger)]/40 bg-[var(--surface-inset)] p-2.5">
          <p className="flex items-start gap-1.5 text-[12px] font-medium leading-relaxed text-[var(--text-primary)]">
            <AlertCircleIcon className="mt-[1px] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {upload.cleanupError}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="secondary" size="sm" disabled={upload.isCleaningUp} onClick={() => void upload.cleanupPersisted()}>
              {upload.isCleaningUp ? 'Removing…' : 'Try again'}
            </Button>
            <Button variant="ghost" size="sm" onClick={upload.dismissCleanupError}>Dismiss</Button>
          </div>
        </div>}
      {error && <p role="alert" className="flex items-start gap-1.5 text-[12px] font-medium leading-relaxed text-[var(--text-primary)]">
          <AlertCircleIcon className="mt-[1px] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>}
    </section>;
}
/** Render only previews the browser can actually decode; originals stay intact. */
function LocalAssetPreview({ asset }: { asset: PreparedMedia }) {
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    // Detached audio can outlive its element. Pause the exact mounted player
    // when changing files or leaving this screen.
    const player = video.current ?? audio.current;
    return () => player?.pause();
  }, []);
  const Icon = FAMILY_ICONS[asset.family] ?? FileIcon;
  if (asset.previewUrl && !failed) {
    if (asset.family === 'image') return <ResponsiveImage src={asset.previewUrl} alt={`Local preview of ${asset.displayTitle}`} className="mobile-upload-preview-image" onError={() => setFailed(true)} />;
    if (asset.family === 'video') return <video ref={video} className="mobile-upload-preview-video" src={asset.previewUrl} aria-label={`Local preview of ${asset.displayTitle}`} controls playsInline preload="metadata" onError={() => setFailed(true)} />;
    if (asset.family === 'audio') return <div className="mobile-upload-audio-preview"><MusicIcon size={48} aria-hidden="true" /><strong>{asset.displayTitle}</strong><audio ref={audio} src={asset.previewUrl} aria-label={`Local preview of ${asset.displayTitle}`} controls preload="metadata" onError={() => setFailed(true)} /></div>;
  }
  return <div className="mobile-upload-file-preview"><Icon size={48} strokeWidth={1.5} aria-hidden="true" /><strong>{asset.displayTitle}</strong><span>{asset.typeLabel} · {formatFileSize(asset.sizeBytes)}</span><p>Preview unavailable here.<br />Your original file is kept.</p></div>;
}

/** How one file's transport state reads. Empty while nothing is being sent. */
function transportLabel(phase: MediaUpload['phase'] | undefined, item: {
  fraction: number;
  state: UploadItemState;
} | null): string {
  if (!phase || phase === 'idle') {
    return '';
  }
  if (item) {
    switch (item.state) {
      case 'uploading':
        return `Uploading ${Math.round(item.fraction * 100)}%`;
      case 'uploaded':
        return 'Stored';
      case 'failed':
        return 'Upload failed';
      case 'cancelled':
        return 'Cancelled';
      default:
        return phase === 'uploading' ? 'Waiting to upload' : '';
    }
  }
  // No per-file attribution from the transport: the row reports the operation's
  // state rather than inventing a figure of its own.
  switch (phase) {
    case 'uploading':
      return 'Uploading';
    case 'cancelling':
      return 'Cancelling';
    case 'uploaded':
      return 'Stored';
    case 'failed':
      return 'Upload failed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return '';
  }
}
function AssetRow({
  asset,
  index,
  total,
  disabled,
  webDragEnabled,
  mobileFileManager,
  gridActivator,
  previewFirst = false,
  selected = false,
  onPreview,
  onboardingFiles,
  presentation,
  transport,
  onReorder,
  onSetCover,
  onReplace,
  onRename,
  onRemove

















}: {asset: PreparedMedia;index: number;total: number;disabled: boolean;webDragEnabled: boolean;mobileFileManager: boolean;gridActivator?: MobileReorderActivator;previewFirst?: boolean;selected?: boolean;onPreview?: () => void;onboardingFiles: boolean;presentation: 'mobile' | 'web';transport: {phase: MediaUpload['phase'];item: {fraction: number;state: UploadItemState;} | null;} | null;onReorder: (fromIndex: number, toIndex: number) => void;onSetCover: () => void;onReplace: () => void;onRename: (title: string) => void;onRemove: () => void;}) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const tileRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menuPosition, setMenuPosition] = useState<ReturnType<typeof positionAnchoredMenu> | null>(null);
  useModalFocus(isMenuOpen, menuRef, () => setIsMenuOpen(false));
  useLayoutEffect(() => {
    if (!isMenuOpen) return;
    const position = () => {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;
      const viewport = window.visualViewport;
      const offsetTop = viewport?.offsetTop ?? 0;
      const anchor = trigger.getBoundingClientRect();
      const next = positionAnchoredMenu({ right: anchor.right, top: anchor.top - offsetTop, bottom: anchor.bottom - offsetTop }, menu.offsetWidth, menu.scrollHeight, viewport?.width ?? window.innerWidth, viewport?.height ?? window.innerHeight);
      setMenuPosition({ ...next, top: next.top + offsetTop });
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    window.visualViewport?.addEventListener('resize', position);
    window.visualViewport?.addEventListener('scroll', position);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      window.visualViewport?.removeEventListener('resize', position);
      window.visualViewport?.removeEventListener('scroll', position);
    };
  }, [isMenuOpen]);
  const Icon = FAMILY_ICONS[asset.family] ?? FileIcon;
  const status = processingLabel(asset.processingState);
  const transportState = transportLabel(transport?.phase, transport?.item ?? null);
  const coverEligible = canBeCover(asset.family, asset.capability);
  const dimensions = asset.metadata?.widthPixels && asset.metadata.heightPixels ? {
    widthPixels: asset.metadata.widthPixels,
    heightPixels: asset.metadata.heightPixels
  } : null;
  const dimensionsLabel = imageDimensionsLabel(dimensions);
  const resolutionNotice = asset.family === 'image' ? imageResolutionNotice(dimensions, 'artwork', asset.mimeType === 'image/svg+xml') : null;
  useEffect(() => {
    if (!isMenuOpen) {
      return undefined;
    }
    const close = (event: MouseEvent) => {
      if (!(rowRef.current ?? tileRef.current)?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [isMenuOpen]);
  const optionsLabel = `Options for ${asset.displayTitle}`;
  const isGridTile = Boolean(gridActivator);
  const usesMenuShapes = onboardingFiles || isGridTile;
  const options = <>
    <button ref={triggerRef} type="button" disabled={disabled} data-ui-control={isGridTile ? 'icon' : undefined} data-control-variant={isGridTile ? 'secondary' : undefined}
      data-ui-shape={onboardingFiles && !isGridTile ? 'icon' : undefined} data-control-size={usesMenuShapes ? 'sm' : undefined}
      onClick={() => setIsMenuOpen(open => !open)} aria-haspopup="menu" aria-expanded={isMenuOpen} aria-label={optionsLabel}
      className={isGridTile ? 'mobile-file-grid-options' : 'flex h-8 w-8 items-center justify-center rounded-[7px] text-[var(--text-tertiary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-sunken)] hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50 motion-reduce:transition-none'}>
      {isGridTile
        ? <span className="mobile-file-grid-options-icon"><InterfaceIcon icon={MoreHorizontalIcon} size="sm" weight="medium" /></span>
        : <InterfaceIcon icon={MoreHorizontalIcon} weight="medium" />}
    </button>
    {isMenuOpen && <ModalPortal><div ref={menuRef} tabIndex={-1} role="menu" aria-label={optionsLabel} data-onboarding-files-manager={onboardingFiles || undefined} data-mobile-upload-picker={previewFirst || undefined}
      data-presentation={usesMenuShapes ? presentation : undefined} data-ui-shape={usesMenuShapes ? 'popup' : undefined} style={menuPosition ?? { visibility: 'hidden' }}
      className={`fixed z-[100] w-[184px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface-raised)] py-1 shadow-[0_12px_28px_rgba(15,23,42,0.2)] outline-none ${isGridTile ? 'mobile-file-options-menu' : ''}`}>
      {isGridTile && index > 0 && <MenuAction label="Move earlier" useRowShape={usesMenuShapes} onSelect={() => { onReorder(index, index - 1); setIsMenuOpen(false); }} />}
      {isGridTile && index < total - 1 && <MenuAction label="Move later" useRowShape={usesMenuShapes} onSelect={() => { onReorder(index, index + 1); setIsMenuOpen(false); }} />}
      {coverEligible && !asset.isCover && <MenuAction label="Set as cover" useRowShape={usesMenuShapes} onSelect={() => { onSetCover(); setIsMenuOpen(false); }} />}
      <MenuAction label="Rename" useRowShape={usesMenuShapes} onSelect={() => {
        setIsMenuOpen(false);
        const next = window.prompt('Display title', asset.displayTitle);
        if (next !== null) onRename(next);
      }} />
      <MenuAction label="Replace" useRowShape={usesMenuShapes} onSelect={() => { setIsMenuOpen(false); onReplace(); }} />
      <MenuAction label="Remove" useRowShape={usesMenuShapes} onSelect={() => { setIsMenuOpen(false); onRemove(); }} />
    </div></ModalPortal>}
  </>;

  if (gridActivator) return <div ref={tileRef} className="mobile-file-grid-tile" data-preview-selected={previewFirst && selected || undefined}>
    <button {...gridActivator} type="button" className="mobile-file-grid-preview" disabled={disabled || (!previewFirst && total < 2)}
      onClick={previewFirst ? onPreview : gridActivator.onClick} aria-pressed={previewFirst ? selected : undefined}
      aria-label={`${previewFirst ? 'Preview ' : ''}${index + 1} of ${total}: ${asset.displayTitle}`}>
      {asset.previewUrl && asset.family === 'image' ? <ResponsiveImage src={asset.previewUrl} decorative /> : previewFirst ? <span className="mobile-upload-file-tile" data-asset-family={asset.family}>
        <Icon aria-hidden="true" size={24} />
        <strong title={asset.fileName}>{asset.fileName}</strong>
        <span>{asset.typeLabel}</span>
      </span> : <Icon aria-hidden="true" size={28} />}
      <span className="mobile-file-grid-position" aria-hidden="true">{!previewFirst && <InterfaceIcon icon={GripVerticalIcon} size="xs" weight="medium" />}{index + 1}</span>
    </button>
    {!previewFirst && options}
  </div>;

  return <li ref={rowRef} data-media-file-row={mobileFileManager || undefined} data-onboarding-file-row={onboardingFiles || undefined} data-ui-shape={onboardingFiles ? 'row' : undefined} draggable={!disabled} onDragStart={(event) => {
    if (webDragEnabled) {
      if (disabled) { event.preventDefault(); return; }
      event.dataTransfer.setData(WEB_MEDIA_REORDER_TYPE, String(index));
    }
    event.dataTransfer.setData('text/plain', String(index));
    event.dataTransfer.effectAllowed = 'move';
  }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
    event.preventDefault();
    const value = event.dataTransfer.getData(webDragEnabled ? WEB_MEDIA_REORDER_TYPE : 'text/plain');
    if (webDragEnabled && (disabled || hasFileDrop(event.dataTransfer) || !/^\d+$/.test(value))) return;
    const from = Number(value);
    if (webDragEnabled && (!Number.isSafeInteger(from) || from >= total)) return;
    if (!Number.isNaN(from) && from !== index) {
      onReorder(from, index);
    }
  }} className="relative flex items-center gap-2.5 rounded-[10px] border border-transparent bg-[var(--surface-inset)] p-2">
      {/* Reorder: drag, or arrow keys for anyone not using a pointer. */}
      <span aria-hidden="true" data-file-order={mobileFileManager ? index + 1 : undefined} className={`shrink-0 text-[var(--text-tertiary)] ${disabled ? '' : 'cursor-grab active:cursor-grabbing'}`}>
        {mobileFileManager ? index + 1 : <GripVerticalIcon className="h-4 w-4" />}
      </span>
      {!mobileFileManager && <><button type="button" data-ui-shape={onboardingFiles ? 'action' : undefined} disabled={disabled || index === 0} onClick={() => onReorder(index, index - 1)} aria-label={`Move ${asset.displayTitle} earlier`} className="sr-only focus:not-sr-only focus:relative focus:rounded-[6px] focus:px-1.5 focus:py-1 focus:text-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Up</button>
      <button type="button" data-ui-shape={onboardingFiles ? 'action' : undefined} disabled={disabled || index === total - 1} onClick={() => onReorder(index, index + 1)} aria-label={`Move ${asset.displayTitle} later`} className="sr-only focus:not-sr-only focus:relative focus:rounded-[6px] focus:px-1.5 focus:py-1 focus:text-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Down</button></>}

      {asset.previewUrl && asset.family === 'image' ? <ResponsiveImage src={asset.previewUrl} alt={`Local preview of ${asset.fileName}`} width={40} height={40} sizes="40px" className="h-10 w-10 shrink-0 rounded-[7px] object-cover" /> : <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[7px] bg-[var(--surface-sunken)] text-[var(--text-tertiary)]">
          <Icon className="h-4 w-4" />
        </span>}

      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-[var(--text-primary)]" title={asset.displayTitle}>{asset.displayTitle}</span>
        </p>
        <p className="truncate text-[12px] text-[var(--text-secondary)]">
          {asset.typeLabel} · {formatFileSize(asset.sizeBytes)}
          {dimensionsLabel ? ` · ${dimensionsLabel}` : ''}
          {status ? ` · ${status}` : ''}
          {/* Transport, kept distinct from processing: this is about bytes
             moving, not about server-side conversion afterwards. */}
          {transportState ? ` · ${transportState}` : ''}
        </p>
        {resolutionNotice && !mobileFileManager && <p role="status" className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">{resolutionNotice}</p>}
        {/* A per-file bar only when the service attributes bytes to this file. */}
        {transport?.item?.state === 'uploading' && <span role="progressbar" aria-label={`Upload progress for ${asset.displayTitle}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(transport.item.fraction * 100)} className="mt-1 block h-[3px] w-full overflow-hidden rounded-full bg-[var(--surface-sunken)]">
            <span className="block h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-[var(--m-base)] ease-[var(--m-enter)] motion-reduce:transition-none" style={{
          width: `${Math.round(transport.item.fraction * 100)}%`
        }} />
          </span>}
      </div>

      <div className="shrink-0">{options}</div>
      {mobileFileManager && <div className="mobile-file-row-actions">
        {resolutionNotice && <details className="mobile-file-quality">
          <summary>Check resolution</summary>
          <p>{resolutionNotice}</p>
        </details>}
        <div className="mobile-file-reorder-controls">
          <button type="button" disabled={disabled || index === 0} data-ui-shape={onboardingFiles ? 'icon' : undefined} data-control-size={onboardingFiles ? 'sm' : undefined} onClick={() => onReorder(index, index - 1)} aria-label={`Move ${asset.displayTitle} earlier`}>{onboardingFiles ? <InterfaceIcon icon={ArrowUpIcon} size="sm"/> : <ArrowUpIcon size={18} aria-hidden="true" />}</button>
          <button type="button" disabled={disabled || index === total - 1} data-ui-shape={onboardingFiles ? 'icon' : undefined} data-control-size={onboardingFiles ? 'sm' : undefined} onClick={() => onReorder(index, index + 1)} aria-label={`Move ${asset.displayTitle} later`}>{onboardingFiles ? <InterfaceIcon icon={ArrowDownIcon} size="sm"/> : <ArrowDownIcon size={18} aria-hidden="true" />}</button>
        </div>
      </div>}
    </li>;
}
function MenuAction({
  label,
  onSelect,
  useRowShape
}: {label: string;onSelect: () => void;useRowShape: boolean;}) {
  return <button type="button" role="menuitem" data-ui-shape={useRowShape ? 'row' : undefined} onClick={onSelect} className="flex w-full items-center px-3 py-2 text-left text-[13px] text-[var(--text-primary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-sunken)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)] motion-reduce:transition-none">
      {label}
    </button>;
}
