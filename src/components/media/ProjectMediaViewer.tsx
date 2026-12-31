import { PUBLIC_ORIGIN } from '../../features/citations/publicOrigin';
import { ExportSheet } from '../../features/references/ExportSheet';
import { FollowContentInfoPopup } from './FollowContentInfoPopup';
import { ProjectPopupOwnerActions } from './MobileProjectPopup';
import { CitationReferences } from '../../features/citations/CitationReferences';
import { useCiteProject } from '../../features/citations/useCiteProject';
import { useInternalContentShare } from '../../features/sharing/InternalContentShare';
import { CreatorAvatar } from '../profile/CreatorAvatar';
import { ProjectDetailsContent } from './ProjectDetailsContent';
import { usePublicProjectShare } from '../../features/sharing/usePublicProjectShare';
import { PublicOpenedPageActions } from './PublicOpenedPageActions';
import { publicOpenedPageUrl, publicOpenedPageTargetStatus } from './publicOpenedProjectPage';
import { ProjectDetailsTabs } from './ProjectDetailsTabs';
import { useProjectDetailsTabs } from './useProjectDetailsTabs';
import { useProjectPageComments } from '../../features/media-interactions/useProjectPageComments';
import { useOpenedPageComments } from '../../features/media-interactions/useOpenedPageComments';
import { OpenedPageCommentsPanel } from './OpenedPageCommentsPanel';
import { useProfileQuery } from '../../contexts/ProfileDataContext';
import { resolveCommentPage, type CommentPageReference } from './projectCommentPage';
import { InAppOpenedPageContext, type OpenedPageHandle, type OpenedPageController } from './InAppOpenedPageContext';
import { useOpenedProjectPageHistory } from './useOpenedProjectPageHistory';
import { isOpenedProjectPageEntry, type OpenedProjectPageTarget } from './openedProjectPageHistory';
import { ProjectDetailsActions } from './ProjectDetailsActions';
import { useProjectReach } from '../../features/reads/useProjectReach';
import { useNavigate } from 'react-router-dom';
import { buildPath } from '../../app/routes';
import { useAuth } from '../../contexts/AuthContext';
import { useModalFocus } from '../../hooks/useModalFocus';
import { useMobileScreenActions } from '../../presentation/mobile/MobileContextActions';
import { useMobileScreenActive } from '../../presentation/mobile/MobileBackNavigation';
import { suspendProfileAudioForMedia, suspendProfileAudioForVideo } from '../../features/profile/profileAudioPlayback';
import { contextActions } from '../../presentation/mobile/contextActions';
import { copyPublicLink } from '../../utils/copyPublicLink';
import { ProjectSharePathContext } from '../../features/media-interactions/ProjectSharePathContext';
import { MobilePageContext } from '../../features/media-interactions/MobilePageContext';
import { MobileFocusedPageSequenceProvider, MobileFocusedSequenceExitFallback } from './MobileFocusedPageSequence';
import { MediaInteractionBar } from '../../features/media-interactions/MediaInteractionBar';
import type { PagePosition } from './MobileProjectPageCounter';
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { UserRoundIcon, AlertCircleIcon, AudioLinesIcon, BoxIcon, ChevronLeftIcon, FileIcon, FileTextIcon, ImageIcon, InfoIcon, MessageCircleIcon, PanelRightCloseIcon, PanelRightOpenIcon, PanelRightIcon, PlayIcon, XIcon } from 'lucide-react';
import { PortalRingIcon } from '../PortalRingIcon';
import { AttachmentRenderer } from './AttachmentRenderer';
import { readProjectPresentation } from '../../features/publishing/projectPresentation';
import { UnifiedProjectContent, UnifiedProjectFiles } from './UnifiedProjectContent';
import { getAudioVisual } from '../../features/media/audioVisual';
import { projectAudioArtwork, type ProjectAudioCover } from '../../features/media/projectAudioArtwork';
import { MobileVideoSequence, type VideoSequenceEntry } from './MobileVideoSequence';
import { MobileVideoFrame, type VideoCreator } from './MobileVideoFrame';
import { useNavigationOutsideTap } from '../../presentation/mobile/useNavigationOutsideTap';
import { MobileProjectIndexPortal } from './MobileProjectIndexPortal';
import { DesktopProjectPageCounter, MobileProjectPageCounter } from './MobileProjectPageCounter';
import { DesktopProjectPageBar, ProjectPanelButton, type DesktopWorkspaceControls } from './DesktopProjectPageBar';
import { jumpToProjectPage, projectPageSelector } from './projectPageScroll';
import { useDocumentReadingScroll } from './useDocumentReadingScroll';
import { useDesktopPagePacking } from './useDesktopPagePacking';
import { useInAppPageGrid } from './useInAppPageGrid';
import './in-app-project-stage.css';

import type { ProjectManagement } from '../../features/projects/useProjectManagement';
import type { PdfDocument } from './PdfPage';
import { useProjectBackSwipe } from './useProjectBackSwipe';
import type { ProjectBackSwipeUnderlay } from './projectBackSwipeMotion';
import type { AssetProcessingState } from '../../features/media/useAssetProcessing';
import { EngagementBar, EngagementFeedback } from '../../features/engagement/EngagementBar';
import { useProjectEngagement } from '../../features/engagement/useProjectEngagement';
import { CommentThreadView } from '../comments/CommentThreadView';
import { MediaCommentsPopover } from '../../features/media-interactions/MediaCommentsPopover';
import { useProjectComments } from '../../features/comments/useProjectComments';
import type { MediaKind, ProjectAttachment, ProjectCredit } from '../../types/domain';
import type { LucideIcon } from 'lucide-react';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { ProjectOpeningLoader } from '../ui/StateViews';
import { MOBILE_MAX_PAGES_PER_ROW, normalizeMobilePagesPerRow, normalizePagesPerRow } from '../../features/projects/pageLayout';
import { captureMobilePageDensityAnchor, restoreMobilePageDensityAnchor } from './mobilePageDensityAnchor';
import { pinchDistance, pinchSteps } from '../../utils/pinchGesture';
import { beginContentPinch, touchMidpoint, type ContentPinchMotion } from './contentPinchMotion';
import { readViewerMemory, updateViewerMemory } from './viewerMemory';
import { projectContinuityStyle } from '../../utils/projectContinuity';
import { preloadProjectMedia } from '../../features/media/preloadProjectMedia';
import { ResizablePanelHandle, type useResizablePanelWidth } from '../ui/ResizablePanelHandle';
const KIND_ICONS: Record<MediaKind, LucideIcon> = {
  image: ImageIcon,
  video: PlayIcon,
  audio: AudioLinesIcon,
  document: FileTextIcon,
  model3d: BoxIcon,
  unknown: FileIcon
};
const FILE_KIND_LABELS: Record<MediaKind, string> = {
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  document: 'Document',
  model3d: '3D model',
  unknown: 'File',
};
const GENERATED_FILE_NAME = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\.[a-z0-9]+)?$/i;

/**
 * A project's files, each rendered by its own renderer.
 *
 * Mixed media is the normal case: a music project may hold a track, a stage
 * model, a photograph, and a rider, and each is presented for what it is.
 */
export function ProjectMediaViewer({
  responseRailWidth,
  singlePanel,
  mobileNavigation,
  videoSequence,
  creator,
  projectId,
  primaryPortalId,
  projectTitle,
  projectCover,
  projectSummary,
  descriptionEditor, onDeleteProject,
  publishedAt,
  credits = [],
  pageCount,
  attachments: allAttachments,
  contentTypefaceStack,
  pagesPerRow = 3,
  desktopMediaColumns,
  resolvedDocumentPageCounts,
  onPagesPerRowChange,
  onPagesPerRowCommit,
  savingPageLayout = false,
  pageViewToggleRequest = 0,
  onPageFocusModeChange,
  processing,
  onDocumentPageCountResolved,
  isRailOpen,
  onRailOpenChange,
  isOwner = false,
  readOnlyShare = false,
  showTextTooltips = true,
  publicViewerLayout = false,
  sharedDesktopRailStyle,
  desktopWorkspaceControls,
  desktopPanelsOverlay = false,
  onClose,
  onTimelineBack










}: {creator?: VideoCreator;videoSequence?: { scope: string; entries: VideoSequenceEntry[]; onSelectProject: (id: string) => void };responseRailWidth: ReturnType<typeof useResizablePanelWidth>;singlePanel: 'index' | 'response' | null;mobileNavigation?: { indexOpener?: React.RefObject<HTMLButtonElement>; index: React.ReactNode; isIndexOpen: boolean; onOpenIndex: () => void; onCloseIndex: () => void; onBack: () => void; getBackSwipeUnderlay?: () => ProjectBackSwipeUnderlay | null };projectId: string;primaryPortalId?: string;projectTitle: string;projectCover?: ProjectAudioCover; /** The project's own words about the work. Absent when it has none. */projectSummary?: string;descriptionEditor?: ProjectManagement['editor'];onDeleteProject?: () => void;publishedAt?: string;credits?: ProjectCredit[];pageCount: number | null;attachments: ProjectAttachment[];contentTypefaceStack?: string; /** Creator-selected initial pages-per-row layout. */pagesPerRow?: number; /** An explicit desktop density also sizes standalone media previews. */desktopMediaColumns?: number; resolvedDocumentPageCounts?: Readonly<Record<string, number>>; /** Viewer-side density changes made directly over the work surface. */onPagesPerRowChange?: (pagesPerRow: number) => void; /** Persists the final density after a pinch settles. Omitted for public, read-only views. */onPagesPerRowCommit?: (pagesPerRow: number) => void; savingPageLayout?: boolean; /** A new value toggles between the page overview and the last focused page. */pageViewToggleRequest?: number;onPageFocusModeChange?: (focused: boolean) => void; /** Canonical processing state is owned by the workspace so the header and renderer read the same fixed total. */processing: AssetProcessingState; /** Reports the PDF catalog's immutable total to the navigation header. */onDocumentPageCountResolved?: (attachmentId: string, pageCount: number) => void; /** Controlled by the profile workspace so it survives project and portal navigation. */isRailOpen: boolean;onRailOpenChange: (open: boolean) => void; /** True when the signed-in creator is looking at their own project. */isOwner?: boolean; /** Public catalogue reading hides engagement and creator editing. */readOnlyShare?: boolean;showTextTooltips?: boolean;publicViewerLayout?: boolean;sharedDesktopRailStyle?: React.CSSProperties;desktopWorkspaceControls?: DesktopWorkspaceControls;desktopPanelsOverlay?: boolean;onTimelineBack?: () => void;onClose: () => void;}) {
  /**
   * How many pages sit side by side. The creator chooses the opening reading for
   * this project and the project record carries it to every visitor. The choice
   * changes only presentation: never page proportions, order, or source files.
   *
   * Three across is the default for a piece that genuinely has pages. Standalone
   * desktop previews open at full width until a density is explicitly chosen.
  */
  const authoredPagesPerRow = normalizePagesPerRow(pagesPerRow);
  const publicLayout = readOnlyShare && publicViewerLayout;
  // A public deep link can mount with the application shell itself. Mount its
  // media after that commit so the shared portal's focus and zoom refs exist
  // when their first effects run.
  const [publicReaderReady, setPublicReaderReady] = useState(() => !publicLayout
    || typeof document === 'undefined' || Boolean(document.querySelector('.app-shell')));
  useLayoutEffect(() => {
    if (publicLayout && !publicReaderReady) setPublicReaderReady(true);
  }, [publicLayout, publicReaderReady]);
  const presentationQuery = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
  const managedPageRoute = typeof window !== 'undefined' && isOpenedProjectPageEntry(window.history.state, projectId);
  const declaredPresentation = readProjectPresentation(allAttachments);
  const linkedPublicFile = publicLayout ? allAttachments.find(file => file.id === presentationQuery?.get('media')) : undefined;
  // Historical page links may address a still/PDF attached to an audio/video or
  // package presentation. Keep that file reader until its public layer closes.
  const legacyPublicFilePage = publicLayout && declaredPresentation && !['images', 'reader'].includes(declaredPresentation.type)
    && (managedPageRoute || presentationQuery?.get('view') === 'page')
    && Number.isSafeInteger(Number(presentationQuery?.get('page'))) && Number(presentationQuery?.get('page')) >= 1
    && (linkedPublicFile?.kind === 'image' || linkedPublicFile?.kind === 'document');
  const directPage = !publicLayout && !managedPageRoute && presentationQuery?.get('view') === 'page' && Number.isSafeInteger(Number(presentationQuery.get('page')))
    && Number(presentationQuery.get('page')) >= 1 && allAttachments.some(file => file.id === presentationQuery.get('media'));
  // Opt-in metadata is never inferred for existing projects; explicit citations retain their original target.
  const projectPresentation = directPage || legacyPublicFilePage ? null : declaredPresentation;
  const pagePresentation = projectPresentation?.type === 'images' || projectPresentation?.type === 'reader';
  const customPresentation = Boolean(projectPresentation && !pagePresentation);
  const attachments = projectPresentation ? allAttachments.filter(file => {
    const role = file.metadata?.projectRole;
    if (pagePresentation) return role === (projectPresentation.type === 'reader' ? 'page' : 'image');
    return ['audio', 'track', 'video', 'model', 'preview', 'section'].includes(role ?? '');
  }) : allAttachments;
  const viewerMemoryScope = readOnlyShare ? 'shared' : 'workspace';
  const viewerMemoryKey = `${viewerMemoryScope}:project:${projectId}`;
  const attachmentIdsKey = attachments.map((attachment) => attachment.id).join('|');
  const mediaQuery = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
  const deepLinkedAttachmentId = mediaQuery?.get('media') ?? null;
  const resolveInitialAttachment = () => deepLinkedAttachmentId && attachments.some(attachment => attachment.id === deepLinkedAttachmentId)
    ? deepLinkedAttachmentId : readViewerMemory(viewerMemoryKey).activeAttachmentId ?? null;
  const [selection, setSelection] = useState(() => ({ scope: viewerMemoryKey, id: resolveInitialAttachment() }));
  // Resolve a newly navigated project before paint, rather than briefly mounting
  // its first (possibly non-video) attachment before the memory effect runs.
  const activeId = selection.scope === viewerMemoryKey ? selection.id : resolveInitialAttachment();
  const setActiveId = useCallback((id: string | null) => setSelection({ scope: viewerMemoryKey, id }), [viewerMemoryKey]);
  const railContentId = useId();
  const [isProjectShared, setIsProjectShared] = useState(false);
  const [isImmersive, setIsImmersive] = useState(false);
  const [focusedReadingPart, setFocusedReadingPart] = useState<string | null>(null);
  const focusedReadingPartRef = useRef<string | null>(null);
  const focusedSequenceOwnerRef = useRef<string | null>(null);
  const [areControlsVisible, setAreControlsVisible] = useState(true);
  const controlsTimerRef = useRef<number | null>(null);
  const viewerRootRef = useRef<HTMLDivElement>(null);
  const isMobileViewer = Boolean(mobileNavigation);
  const workspaceControls = publicLayout || !isMobileViewer && !readOnlyShare ? desktopWorkspaceControls : undefined;
  const detailsOverlayRef = useRef<HTMLElement>(null);
  const detailsOverlayOpen = Boolean(workspaceControls && desktopPanelsOverlay && isRailOpen);
  useModalFocus(detailsOverlayOpen, detailsOverlayRef, () => onRailOpenChange(false), true);
  const detailsToggleRef = useRef<HTMLButtonElement>(null);
  const restoreDetailsToggleFocus = useRef(false);
  const previousDetailsOverlayOpen = useRef(false);
  useLayoutEffect(() => {
    if (restoreDetailsToggleFocus.current || previousDetailsOverlayOpen.current && !detailsOverlayOpen) {
      restoreDetailsToggleFocus.current = false;
      detailsToggleRef.current?.focus({ preventScroll: true });
    }
    previousDetailsOverlayOpen.current = detailsOverlayOpen;
  }, [isRailOpen, detailsOverlayOpen]);
  const screenActive = useMobileScreenActive();
  const [mobilePopup, setMobilePopup] = useState<'description' | 'comments' | 'engagement' | null>(null);
  const [mobileEngagementOpen, setMobileEngagementOpen] = useState(false);
  const mobileEngagementRef = useRef<HTMLElement>(null);
  const mobileEngagementToggleRef = useRef<HTMLButtonElement>(null);
  const closeMobileEngagement = useCallback(() => {
    setMobileEngagementOpen(false);
    mobileEngagementToggleRef.current?.focus({ preventScroll: true });
  }, []);
  useNavigationOutsideTap(isMobileViewer && mobileEngagementOpen && !mobilePopup && !mobileNavigation?.isIndexOpen && !isImmersive, mobileEngagementRef, () => setMobileEngagementOpen(false));
  const popupAnchorRef = useRef<HTMLDivElement>(null);
  const descriptionTriggerRef = useRef<HTMLButtonElement>(null);
  const commentsTriggerRef = useRef<HTMLButtonElement>(null);
  const feedbackTriggerRef = useRef<HTMLButtonElement>(null);
  const closeMobilePopup = useCallback(() => setMobilePopup(null), []);
  useEffect(() => {
    setMobilePopup(null);
    setMobileEngagementOpen(false);
  }, [projectId, isMobileViewer, mobileNavigation?.isIndexOpen, isImmersive]);
  useEffect(() => {
    if (managedPageRoute) return;
    if (deepLinkedAttachmentId && attachments.some((attachment) => attachment.id === deepLinkedAttachmentId)) {
      setActiveId(deepLinkedAttachmentId);
      setIsProjectShared(false);
      return;
    }
    const rememberedAttachmentId = readViewerMemory(viewerMemoryKey).activeAttachmentId;
    setActiveId(rememberedAttachmentId && attachments.some((attachment) => attachment.id === rememberedAttachmentId) ? rememberedAttachmentId : null);
    setIsProjectShared(false);
  }, [attachmentIdsKey, attachments, deepLinkedAttachmentId, viewerMemoryKey, setActiveId, managedPageRoute]);
  const revealControls = useCallback(() => {
    setAreControlsVisible(true);
    if (controlsTimerRef.current !== null) {
      window.clearTimeout(controlsTimerRef.current);
    }
    if (isImmersive && !isMobileViewer) {
      controlsTimerRef.current = window.setTimeout(() => {
        controlsTimerRef.current = null;
        setAreControlsVisible(false);
      }, 1800);
    }
  }, [isImmersive, isMobileViewer]);
  const holdControls = useCallback(() => {
    setAreControlsVisible(true);
    if (controlsTimerRef.current !== null) {
      window.clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
  }, []);
  useEffect(() => {
    revealControls();
    return () => {
      if (controlsTimerRef.current !== null) {
        window.clearTimeout(controlsTimerRef.current);
        controlsTimerRef.current = null;
      }
    };
  }, [isImmersive, revealControls]);
  /**
   * A project can exist while one of its files is still being prepared, so the
   * viewer asks the service what state each stored asset is actually in rather
   * than assuming the record is final. When a job finishes, the hook refreshes the
   * canonical data and the finished preview arrives through the normal read.
   */
  // Canonical engagement, shared with the viewer's own activity collections: the
  // same project can never read differently in two places. Public catalogue
  // reading omits engagement controls and their reads.
  const showEngagement = !readOnlyShare;
  const engagement = useProjectEngagement(showEngagement ? projectId : null);
  const projectCitation = useCiteProject(showEngagement && screenActive ? projectId : null);
  // Keyed to the project, so project A's thread, pending reply, or failure can
  // never appear on project B.
  const comments = useProjectComments(showEngagement ? projectId : null);
  const pageComments = useProjectPageComments(showEngagement && screenActive ? projectId : null);
  const detailsTabs = useProjectDetailsTabs(projectId, screenActive);
  const detailsCommentCount = comments.phase === 'ready' && pageComments.totalCount !== null
    ? comments.totalCount + pageComments.totalCount : null;
  useEffect(() => {
    if (mobilePopup === 'engagement' && !engagement.resolveError && !engagement.failure) {
      setMobilePopup(null);
      // Wait for the dismissed modal to release its focus containment.
      requestAnimationFrame(() => descriptionTriggerRef.current?.focus({ preventScroll: true }));
    }
  }, [mobilePopup, engagement.resolveError, engagement.failure]);
  const sendContent = useInternalContentShare();
  const { pathname, search, hash } = window.location;
  const sharePath = primaryPortalId
    ? pathname.replace(/(\/c\/)[^/]+(\/([^/]+)\/?$)/, (match, prefix, suffix, id) =>
      id === encodeURIComponent(projectId) ? prefix + encodeURIComponent(primaryPortalId) + suffix : match)
    : pathname;
  const publicUrl = new URL(sharePath.replace(/^\/p\//, '/share/') + search + hash, PUBLIC_ORIGIN).href;
  const shareProject = () => sendContent({title:projectTitle,url:publicUrl,onSent:()=>setIsProjectShared(true)});
  // Details header actions keep this project target in every page/layout mode.
  const wholeProjectPath = creator?.id && primaryPortalId
    ? buildPath('sharedProject', { profileId: creator.id, categoryId: primaryPortalId, projectId })
    : sharePath.replace(/^\/p\//, '/share/');
  const shareWholeProject = () => sendContent({ title: projectTitle, url: new URL(wholeProjectPath, PUBLIC_ORIGIN).href });
  const publicProjectShare = usePublicProjectShare({ projectId, title: projectTitle,
    url: new URL(wholeProjectPath, PUBLIC_ORIGIN).href, enabled: publicLayout && screenActive });
  const selected = attachments.find((item) => item.id === activeId) ?? attachments[0];
  const singlePageNumber = Number(mediaQuery?.get('page'));
  const explicitPageLink = readOnlyShare && !publicLayout && mediaQuery?.get('view') === 'page' && Number.isSafeInteger(singlePageNumber) && singlePageNumber >= 1
    && attachments.some(attachment => attachment.id === deepLinkedAttachmentId);
  const isSavedSinglePage = explicitPageLink && deepLinkedAttachmentId === selected?.id;
  const imagePages = attachments.filter((item) => item.kind === 'image');
  const orderedReading = !customPresentation && !explicitPageLink && attachments.length > 1
    && attachments.some(attachment => attachment.kind === 'document')
    && attachments.every(attachment => attachment.kind === 'image' || attachment.kind === 'document');
  const active = (orderedReading ? attachments.find(attachment => attachment.kind === 'document') : undefined) ?? selected;
  const mobileAudioProject = isMobileViewer && attachments.some(attachment => attachment.kind === 'audio');
  const videoOpen = screenActive && active?.kind === 'video';
  useLayoutEffect(() => {
    if (videoOpen) return suspendProfileAudioForVideo();
  }, [videoOpen]);
  // A shared audio selection owns the sound while its lazy player opens too.
  // Native playback keeps its own hold; leaving this file releases only ours.
  const sharedAudioOpen = screenActive && readOnlyShare && active?.kind === 'audio';
  useLayoutEffect(() => {
    if (sharedAudioOpen) return suspendProfileAudioForMedia();
  }, [sharedAudioOpen]);
  // Reset before the attachment's passive effect restores its focused page.
  // A passive reset here could overwrite that report and expose both toolbars.
  useLayoutEffect(() => {
    setIsImmersive(false);
    focusedReadingPartRef.current = null;
    focusedSequenceOwnerRef.current = null;
    setFocusedReadingPart(null);
    onPageFocusModeChange?.(false);
  }, [active?.id, viewerMemoryKey, onPageFocusModeChange, orderedReading]);
  const handleReadingPartFocus = useCallback((id: string, focused: boolean) => {
    // Cross-file navigation has already transferred ownership; old page effects
    // may still clean up while the incoming renderer opens its requested page.
    const sequenceOwner = focusedSequenceOwnerRef.current;
    if (sequenceOwner && (!focused || sequenceOwner !== id)) return;
    const previous = focusedReadingPartRef.current;
    if (focused ? previous === id : previous !== id) return;
    const next = focused ? id : null;
    focusedReadingPartRef.current = next;
    setFocusedReadingPart(next);
    setIsImmersive(focused);
    onPageFocusModeChange?.(focused);
  }, [onPageFocusModeChange]);
  const handleSequenceFocusAttachment = useCallback((id: string | null) => {
    focusedSequenceOwnerRef.current = id;
    focusedReadingPartRef.current = id;
    setFocusedReadingPart(id);
    setIsImmersive(id !== null);
    onPageFocusModeChange?.(id !== null);
  }, [onPageFocusModeChange]);
  const handlePageFocusModeChange = useCallback((focused: boolean) => {
    setIsImmersive(focused);
    onPageFocusModeChange?.(focused);
    // A new attachment scope must make the child report its restored focus again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, viewerMemoryKey, onPageFocusModeChange]);
  /**
   * MOBILE first uses the creator's existing project-cover bitmap, including a
   * stored video poster. Otherwise a separately uploaded image supplies artwork.
   * Both sources belong to this project; no identity artwork is substituted.
   */
  /*
   * Every image the project holds, in record order. They are read as pages of
   * one piece rather than as separate files to step between — a photo essay is
   * one work, not five attachments.
   */
  const isDocumentReading = !customPresentation && isMobileViewer && !isSavedSinglePage && active?.kind === 'document';
  const isVerticalReading = !customPresentation && isMobileViewer && !isSavedSinglePage && (active?.kind === 'document' || active?.kind === 'image');
  const isReadingHeader = isVerticalReading;
  const previewScope = orderedReading ? `${projectId}:ordered-pages` : `${projectId}:${active?.id ?? ''}`;
  // Remember each reader's explicit choice for this work and file.
  const densityMemoryKey = `${viewerMemoryKey}:density:${active?.kind === 'image' ? 'images' : active?.id ?? ''}`;
  const [mobileDensity, setMobileDensity] = useState<{ scope: string; value: number } | null>(null);
  const mobileDensityAnchorRef = useRef<ReturnType<typeof captureMobilePageDensityAnchor>>(null);
  const legacyMobilePagesPerRow = mobileDensity?.scope === previewScope ? mobileDensity.value : normalizeMobilePagesPerRow(readViewerMemory(densityMemoryKey, MOBILE_MAX_PAGES_PER_ROW).pagesPerRow ?? 1);
  // Urgent measurement renders must retain a preview that is still queued in a transition.
  const mobileDensityValueRef = useRef({ scope: previewScope, value: legacyMobilePagesPerRow });
  if (mobileDensityValueRef.current.scope !== previewScope) mobileDensityValueRef.current = { scope: previewScope, value: legacyMobilePagesPerRow };
  const previewMobileDensity = (value: number) => {
    const next = normalizeMobilePagesPerRow(value);
    if (next === mobileDensityValueRef.current.value) return;
    mobileDensityValueRef.current = { scope: previewScope, value: next };
    mobileDensityAnchorRef.current = captureMobilePageDensityAnchor(pageSurfaceRef.current);
    setMobileDensity({ scope: previewScope, value: next });
  };
  const changeMobileDensity = (value: number) => {
    const next = normalizeMobilePagesPerRow(value);
    previewMobileDensity(next);
    updateViewerMemory(densityMemoryKey, { pagesPerRow: next });
  };
  const [contextPosition, setContextPosition] = useState<PagePosition | null>(null);
  const currentPosition = contextPosition?.scope === previewScope && contextPosition.ready !== false ? contextPosition : null;
  const currentPage = currentPosition ? (currentPosition.attachmentPage ?? currentPosition.current) - 1 : null;
  const pageAttachment = orderedReading ? attachments.find(attachment => attachment.id === currentPosition?.attachmentId)
    : active?.kind === 'image' && currentPage !== null ? imagePages[currentPage] : active;
  const pageTarget = currentPage !== null && pageAttachment ? { projectId, attachmentId: pageAttachment.id, pageIndex: currentPage, label: `Page ${currentPosition?.current}`, shared: readOnlyShare } : null;
  const journeyNavigate = useNavigate(), journeyAuth = useAuth();
  const requireSharedAccount = readOnlyShare && isMobileViewer && !journeyAuth.isAuthenticated ? () => { closeMobilePopup(); journeyAuth.requestAuthenticatedDestination({ kind: 'route', path: window.location.pathname + window.location.search, label: 'engage with this project' }, 'signUp'); } : undefined;
  useProjectReach(viewerRootRef,projectId,attachments,!journeyAuth.isInitializing && journeyAuth.viewerProfileId !== creator?.id && !isOwner);
  const [exportOpen,setExportOpen]=useState(false);
  const [ownCopyStatus,setOwnCopyStatus]=useState('');
  const copyScope=useRef<string|null>(null);
  copyScope.current=`${projectId}:${journeyAuth.user?.id??''}:${pageAttachment?.id??''}:${currentPage??''}`;
  useEffect(()=>()=>{copyScope.current=null;},[]);
  useEffect(()=>{setExportOpen(false);setOwnCopyStatus('');},[projectId,journeyAuth.user?.id]);
  const ownershipReady = !journeyAuth.isInitializing && (journeyAuth.phase === 'authenticated' || journeyAuth.phase === 'unauthenticated')
    && (!isOwner || (journeyAuth.isAuthenticated && Boolean(creator?.id) && creator?.id === journeyAuth.viewerProfileId));
  const ownerReader = isOwner && !readOnlyShare && ownershipReady && journeyAuth.isAuthenticated
    && Boolean(journeyAuth.viewerProfileId) && creator?.id === journeyAuth.viewerProfileId;
  const openOwnerEditor = ownerReader && descriptionEditor ? () => descriptionEditor.open(projectId) : undefined;
  const addOwnerDescription = ownerReader && descriptionEditor ? () => descriptionEditor.open(projectId, 'story') : undefined;
  const editorReturnScope = useRef('');
  editorReturnScope.current = `${projectId}:${journeyAuth.user?.id ?? ''}:${ownerReader}:${screenActive}`;
  // Keep this viewer mounted while the canonical editor refreshes its record.
  // Closing a confirmed save restores the same panel, tab, page and scroll state.
  useEffect(() => {
    if (ownerReader && screenActive && descriptionEditor?.projectId === projectId && descriptionEditor.phase === 'saved') {
      const scope = editorReturnScope.current;
      void descriptionEditor.close().then(closed => {
        if (!closed) return;
        requestAnimationFrame(() => {
          if (!viewerRootRef.current || editorReturnScope.current !== scope || document.activeElement !== document.body) return;
          // The empty-description opener disappears after its successful save.
          const edit = viewerRootRef.current?.querySelector<HTMLButtonElement>('[aria-label="Edit project"]')
            ?? (isMobileViewer ? document.querySelector<HTMLButtonElement>('#mobile-project-popup [aria-label="Edit project"]') : null);
          edit?.focus({ preventScroll: true });
        });
      });
    }
  }, [ownerReader, screenActive, projectId, descriptionEditor, isMobileViewer]);
  const creatorProfileId = creator?.id;
  const portalProject = ownerReader && creatorProfileId && creatorProfileId === journeyAuth.viewerProfileId
    ? { id: projectId, title: projectTitle, profileId: creatorProfileId }
    : undefined;
  const projectActionModel = contextActions(readOnlyShare ? 'shared' : 'project', { signedIn: engagement.canEngage, owner: ownerReader }, { title: projectTitle, handlers: {
    list: ownerReader ? mobileNavigation?.onOpenIndex : undefined,
    projectInfo: ownerReader ? () => setMobilePopup('description') : undefined,
    viewProfile: ownerReader && creatorProfileId ? () => journeyNavigate(buildPath('profile', { profileId: creatorProfileId })) : undefined,
    edit: openOwnerEditor,
    delete: ownerReader && onDeleteProject ? () => { closeMobilePopup(); onDeleteProject(); } : undefined,
    reads: ownerReader ? () => journeyNavigate(`/insights?project=${encodeURIComponent(projectId)}`) : undefined,
    startHere: ownerReader && journeyAuth.viewerProfileId ? () => journeyNavigate(`/p/${journeyAuth.viewerProfileId}?startHere=${encodeURIComponent(projectId)}`) : undefined,
    thenNow: ownerReader && journeyAuth.viewerProfileId ? () => journeyNavigate(`/p/${journeyAuth.viewerProfileId}?journeyPair=${encodeURIComponent(projectId)}`) : undefined,
    saveProject: showEngagement && ownershipReady && !ownerReader && !engagement.isResolving && !engagement.isPending('save') && !engagement.resolveError ? () => engagement.toggle('save') : undefined,
    ...(ownerReader&&!isImmersive&&pageAttachment?.kind==='image'&&currentPage!==null&&journeyAuth.viewerProfileId?{copyCitation:async()=>{const scope=copyScope.current;try{const module=await import('../../features/references/ownCitation');const text=await module.ownPageCitation(journeyAuth.viewerProfileId!,projectId,pageAttachment.id,currentPage);if(copyScope.current!==scope)return;await navigator.clipboard.writeText(text);setOwnCopyStatus('Citation copied.');}catch(caught){if(copyScope.current===scope)setOwnCopyStatus(caught instanceof Error?caught.message:'Citation could not be copied.');}}}:{}),
    export: creator?.id ? ()=>setExportOpen(true) : undefined,
    share: shareProject, copy: () => copyPublicLink(publicUrl),
  }, labels: { list: 'Open portal', projectInfo: 'Project information', saveProject: engagement.isEngaged('save') ? 'Unsave project' : 'Save project' } });
  useMobileScreenActions(projectActionModel, 20, () => { if (publicLayout) onRailOpenChange(true); else setMobilePopup('description'); });
  const [previewPdf, setPreviewPdf] = useState<{ scope: string; document: PdfDocument | null } | null>(null);
  const handlePreviewDocument = useCallback((document: PdfDocument | null) => {
    setPreviewPdf({ scope: previewScope, document });
  }, [previewScope]);
  const [readingDocuments, setReadingDocuments] = useState<{ scope: string; documents: Record<string, PdfDocument | null> } | null>(null);
  const handleReadingPreview = useCallback((id: string, document: PdfDocument | null) => {
    setReadingDocuments(previous => {
      const documents = previous?.scope === previewScope ? previous.documents : {};
      if ((documents[id] ?? null) === document) return previous;
      return { scope: previewScope, documents: { ...documents, [id]: document } };
    });
  }, [previewScope]);
  const pagePreviewSources = active?.kind === 'image' ? imagePages.map(page => page.sourceUrl)
    : (active?.metadata?.renderedPages ?? []).filter(page => Boolean(page.sourceUrl)).map(page => page.sourceUrl);
  const switchable = attachments.filter((item) => item.kind !== 'image' || item.id === imagePages[0]?.id);
  useEffect(() => {
    const activeSwitchableIndex = switchable.findIndex((item) => item.id === active?.id || (active?.kind === 'image' && item.kind === 'image'));
    const nearby = active?.kind === 'image'
      ? imagePages.slice(0, 4)
      : [switchable[activeSwitchableIndex - 1], switchable[activeSwitchableIndex + 1]].filter((item): item is ProjectAttachment => Boolean(item));
    preloadProjectMedia(nearby, 4);
  }, [active?.id, active?.kind, imagePages, switchable]);
  const artworkAttachment = (isMobileViewer ? attachments.find(item => item.kind === 'image' && item.isCover && item.sourceUrl) : undefined)
    ?? attachments.find(item => item.kind === 'image' && item.sourceUrl);
  const artwork = (isMobileViewer ? projectAudioArtwork(projectCover) : undefined) ?? (artworkAttachment?.sourceUrl ? {
    url: artworkAttachment.sourceUrl,
    alt: artworkAttachment.displayName
  } : undefined);
  const documentPageCount = active?.kind === 'document'
    ? Math.max(active.metadata?.renderedPages?.length ?? 0, active.metadata?.pageCount ?? 0)
    : 0;
  const resolvedDocumentCount = Math.max(documentPageCount, active ? resolvedDocumentPageCounts?.[active.id] ?? 0 : 0);
  const hasPageLayout = !customPresentation && (orderedReading || (active?.kind === 'image'
    ? imagePages.length > 1
    : active?.kind === 'document' && (readOnlyShare ? documentPageCount : resolvedDocumentCount) !== 1));
  const singleDocument = active?.kind === 'document' && (resolvedDocumentCount === 1 || (
    resolvedDocumentCount === 0 && pageCount === 1 && attachments.filter(item => item.kind === 'document').length === 1));
  const previewColumns = normalizePagesPerRow(desktopMediaColumns ?? 1, 1);
  const standaloneWidth = !isMobileViewer && !isImmersive && previewColumns > 1
    ? `clamp(min(240px, 100%), ${100 / previewColumns}%, 100%)` : undefined;
  const densitySurfaceRef = useRef<HTMLDivElement>(null);
  const pageSurfaceRef = densitySurfaceRef;
  const inAppPageGrid = (!readOnlyShare || publicLayout) && !customPresentation && !explicitPageLink
    && (orderedReading || active?.kind === 'image' || active?.kind === 'document');
  const inAppGridOverview = inAppPageGrid && !isImmersive;
  const pageGrid = useInAppPageGrid({ surfaceRef: pageSurfaceRef, projectId,
    enabled: inAppPageGrid && hasPageLayout, focused: isImmersive,
    active: screenActive && !mobileNavigation?.isIndexOpen, screenActive });
  const normalizedPagesPerRow = inAppPageGrid && hasPageLayout ? pageGrid.columns : authoredPagesPerRow;
  const mobilePagesPerRow = inAppPageGrid && hasPageLayout ? pageGrid.columns : legacyMobilePagesPerRow;
  const gridInstructionsId = useId();
  const linkedReadingPart = orderedReading ? attachments.find(attachment => attachment.id === deepLinkedAttachmentId) : undefined;
  const linkedReadingPage = linkedReadingPart?.kind === 'image' ? 1
    : Number.isSafeInteger(singlePageNumber) && singlePageNumber >= 1 ? singlePageNumber : 1;
  const webOrderedReading = orderedReading && !isMobileViewer;
  const webOrderedPageGrid = !inAppPageGrid && webOrderedReading && normalizedPagesPerRow > 1 && !isImmersive;
  const mobileOrderedPageGrid = !inAppPageGrid && isMobileViewer && orderedReading && !isImmersive;
  const webBentoPageGrid = !isMobileViewer && inAppGridOverview;
  useDesktopPagePacking(pageSurfaceRef, webBentoPageGrid || webOrderedPageGrid || mobileOrderedPageGrid,
    webBentoPageGrid ? hasPageLayout ? pageGrid.columns : 1 : mobileOrderedPageGrid ? mobilePagesPerRow : normalizedPagesPerRow,
    webBentoPageGrid || mobileOrderedPageGrid ? 0 : 2,
    webBentoPageGrid ? '[data-in-app-page-cell]' : mobileOrderedPageGrid ? projectPageSelector : undefined);
  useLayoutEffect(() => {
    restoreMobilePageDensityAnchor(mobileDensityAnchorRef.current);
    mobileDensityAnchorRef.current = null;
  }, [mobilePagesPerRow, previewScope]);
  useDocumentReadingScroll(!inAppPageGrid && orderedReading && !isImmersive, pageSurfaceRef,
    `${viewerMemoryKey}:ordered-pages${webOrderedReading ? ':web' : ''}`,
    linkedReadingPart ? linkedReadingPage : null, linkedReadingPart?.id, webOrderedReading);
  const linkedGridPage = linkedReadingPart ? linkedReadingPage : deepLinkedAttachmentId === active?.id && singlePageNumber >= 1 && Number.isSafeInteger(singlePageNumber)
    ? active?.kind === 'image' ? imagePages.findIndex(page => page.id === deepLinkedAttachmentId) + 1 : singlePageNumber : null;
  const gridReadingScope = orderedReading ? 'ordered' : active?.kind === 'image' ? 'images' : active?.id ?? 'empty';
  useDocumentReadingScroll(inAppGridOverview, pageSurfaceRef, `${viewerMemoryKey}:grid:${gridReadingScope}`, linkedGridPage, linkedReadingPart?.id, !isMobileViewer || publicLayout);
  const [openedReader, setOpenedReader] = useState<string | null>(null);
  const opening = isMobileViewer && screenActive && !mobileNavigation?.isIndexOpen && Boolean(active) && openedReader !== viewerMemoryKey;
  useLayoutEffect(() => { setOpenedReader(null); }, [viewerMemoryKey]);
  useLayoutEffect(() => {
    const stage = pageSurfaceRef.current;
    if (!opening || !stage) return;

    // Keep the stage mounted so visible pages can render and restored scroll
    // positions can settle beneath the single project loader.
    let frame: number | null = null;
    const check = () => {
      frame = null;
      const media = stage.querySelectorAll<HTMLElement>('[data-project-page-ready="true"], [data-reader-media-state]');
      const firstVisible = Array.from(media).find(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.right > 0 && bounds.left < window.innerWidth &&
          bounds.bottom > 0 && bounds.top < window.innerHeight && bounds.width > 0 && bounds.height > 0;
      });
      if (firstVisible ? firstVisible.dataset.readerMediaState !== 'pending' : !stage.querySelector('[data-reader-media-state="pending"]')) {
        setOpenedReader(viewerMemoryKey);
      }
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(check);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(stage, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-project-page-ready', 'data-reader-media-state', 'hidden'] });
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [opening, pageSurfaceRef, viewerMemoryKey]);
  const backSwipe = useProjectBackSwipe(densitySurfaceRef, {
    enabled: isMobileViewer && screenActive && !isImmersive && !mobileNavigation?.isIndexOpen && !mobilePopup && active?.kind !== 'model3d',
    scope: `${projectId}:${active?.id ?? ''}:${journeyAuth.user?.id ?? (journeyAuth.isAuthenticated ? 'member' : 'guest')}`,
    onBack: mobileNavigation?.onBack,
    getBackSwipeUnderlay: mobileNavigation?.getBackSwipeUnderlay,
    interactive: active?.kind === 'image' || active?.kind === 'document',
  });
  const wheelDeltaRef = useRef(0);
  const lastDensityStepRef = useRef(0);
  const densityCommitTimerRef = useRef<number | null>(null);
  const densityCommitCallbackRef = useRef(onPagesPerRowCommit);
  const densityPinchRef = useRef<{ distance: number; origin: { x: number; y: number }; pages: number; next: number; motion: ContentPinchMotion | null } | null>(null);
  const densitySettleRef = useRef<ContentPinchMotion | null>(null);
  useLayoutEffect(() => {
    densitySettleRef.current?.settle();
    densitySettleRef.current = null;
  }, [normalizedPagesPerRow]);
  useEffect(() => {
    densityCommitCallbackRef.current = onPagesPerRowCommit;
  }, [onPagesPerRowCommit]);
  useEffect(() => () => {
    densityPinchRef.current?.motion?.cancel();
    densitySettleRef.current?.cancel();
    densitySettleRef.current = null;
    densityPinchRef.current = null;
    if (densityCommitTimerRef.current !== null) {
      window.clearTimeout(densityCommitTimerRef.current);
      densityCommitTimerRef.current = null;
    }
  }, [projectId, active?.id, isImmersive, isMobileViewer]);
  /**
   * The work surface itself is the density instrument for touch or trackpad
   * pinches. Browsers expose a trackpad pinch as a wheel event with `ctrlKey`;
   * an ordinary two-finger vertical swipe has no modifier and must remain native
   * page scrolling. Pinching inward reveals more, smaller pages. Desktop trackpad
   * zoom-in reaches one page per row before a page renderer claims single-page zoom.
   * The listener is non-passive so only the
   * recognized pinch can be contained inside the 1–9 density range instead of
   * also zooming the browser page.
   */
  useEffect(() => {
    const surface = densitySurfaceRef.current;
    if (inAppPageGrid || !surface || !hasPageLayout || !onPagesPerRowChange || isImmersive || isVerticalReading) {
      return undefined;
    }
    const handleDensityWheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.deltaY === 0) {
        wheelDeltaRef.current = 0;
        return;
      }

      event.preventDefault();
      const direction = event.deltaY > 0 ? 1 : -1;
      const next = normalizePagesPerRow(normalizedPagesPerRow + direction);
      if (next === normalizedPagesPerRow) {
        wheelDeltaRef.current = 0;
        return;
      }

      const deltaScale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 120 : 1;
      wheelDeltaRef.current += event.deltaY * deltaScale;
      const threshold = 24;
      const now = performance.now();
      if (Math.abs(wheelDeltaRef.current) < threshold || now - lastDensityStepRef.current < 120) {
        return;
      }
      lastDensityStepRef.current = now;
      wheelDeltaRef.current = 0;
      onPagesPerRowChange(next);
      if (densityCommitTimerRef.current !== null) {
        window.clearTimeout(densityCommitTimerRef.current);
      }
      densityCommitTimerRef.current = window.setTimeout(() => {
        densityCommitTimerRef.current = null;
        densityCommitCallbackRef.current?.(next);
      }, 450);
    };
    const handleTouchStart = (event: TouchEvent) => {
      densityPinchRef.current?.motion?.cancel();
      const distance = pinchDistance(event.touches);
      densityPinchRef.current = distance === null ? null : { distance, origin: touchMidpoint(event.touches), pages: normalizedPagesPerRow, next: normalizedPagesPerRow,
        motion: null };
    };
    const handleTouchMove = (event: TouchEvent) => {
      const pinch = densityPinchRef.current;
      const distance = pinchDistance(event.touches);
      if (!pinch || distance === null) return;
      if (event.cancelable) event.preventDefault();
      if (isMobileViewer) {
        pinch.motion ??= beginContentPinch(surface, pinch.origin);
        pinch.motion?.update(Math.min(pinch.pages, Math.max(pinch.pages / 9, distance / pinch.distance)), touchMidpoint(event.touches));
      }
      const next = normalizePagesPerRow(isMobileViewer ? pinch.pages * pinch.distance / distance : pinch.pages - pinchSteps(distance, pinch.distance));
      if (next === pinch.next) return;
      pinch.next = next;
      if (!isMobileViewer) onPagesPerRowChange(next);
    };
    const handleTouchEnd = () => {
      const pinch = densityPinchRef.current;
      densityPinchRef.current = null;
      if (!pinch) return;
      if (pinch.next === pinch.pages) { pinch.motion?.settle(false); return; }
      if (isMobileViewer) {
        densitySettleRef.current = pinch.motion;
        onPagesPerRowChange(pinch.next);
      }
      if (densityCommitTimerRef.current !== null) window.clearTimeout(densityCommitTimerRef.current);
      densityCommitTimerRef.current = null;
      densityCommitCallbackRef.current?.(pinch.next);
    };
    const handleTouchCancel = () => {
      const pinch = densityPinchRef.current;
      if (!isMobileViewer) { handleTouchEnd(); return; }
      densityPinchRef.current = null;
      pinch?.motion?.settle(false);
    };
    surface.addEventListener('wheel', handleDensityWheel, { passive: false });
    surface.addEventListener('touchstart', handleTouchStart, { passive: true });
    surface.addEventListener('touchmove', handleTouchMove, { passive: false });
    surface.addEventListener('touchend', handleTouchEnd, { passive: true });
    surface.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    return () => {
      surface.removeEventListener('wheel', handleDensityWheel);
      surface.removeEventListener('touchstart', handleTouchStart);
      surface.removeEventListener('touchmove', handleTouchMove);
      surface.removeEventListener('touchend', handleTouchEnd);
      surface.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [hasPageLayout, normalizedPagesPerRow, onPagesPerRowChange, isImmersive, isMobileViewer, isVerticalReading, inAppPageGrid]);
  const commentPageSequence = useRef(0);
  const [commentPageRequest, setCommentPageRequest] = useState<{
    projectId: string; attachmentId: string; page: number; sequence: number;
  } | null>(null);
  const requestProject = useRef(projectId);
  useLayoutEffect(() => {
    if (requestProject.current !== projectId || !screenActive) setCommentPageRequest(null);
    requestProject.current = projectId;
  }, [projectId, screenActive]);
  const handleCommentPageRequest = useCallback((sequence: number) => {
    setCommentPageRequest(previous => previous?.sequence === sequence ? null : previous);
  }, []);
  const openedHandle = useRef<{ projectId: string; handle: OpenedPageHandle } | null>(null);
  const pendingOpenedTarget = useRef<OpenedProjectPageTarget | null>(null);
  const [openedGeneration, setOpenedGeneration] = useState(0);
  const [openedTarget, setOpenedTarget] = useState<{ projectId: string; target: OpenedProjectPageTarget } | null>(null);
  const [openedComments, setOpenedComments] = useState<{ projectId: string; open: boolean; commentId?: string; attachmentId?: string; page?: number }>(() => ({ projectId, open: false }));
  const openedScope = useRef({ projectId, screenActive });
  useLayoutEffect(() => {
    const previous = openedScope.current;
    openedScope.current = { projectId, screenActive };
    if (previous.projectId === projectId && (!previous.screenActive || screenActive)) return;
    pendingOpenedTarget.current = null;
    openedHandle.current?.handle.onExit();
    openedHandle.current = null;
    setOpenedTarget(null);
    setOpenedComments({ projectId, open: false });
    setOpenedGeneration(value => value + 1);
  }, [projectId, screenActive]);
  const openedRuntime = useRef({ projectId, attachments, orderedReading, resolvedDocumentPageCounts });
  openedRuntime.current = { projectId, attachments, orderedReading, resolvedDocumentPageCounts };
  const adoptGridOverview = pageGrid.adoptOverview;
  const restoreOpenedGrid = useCallback((handle: OpenedPageHandle) => {
    const stabilizeReturnedPage = publicLayout || !isMobileViewer && inAppPageGrid;
    let attempts = 0, settled = 0;
    const restore = () => {
      const surface = pageSurfaceRef.current;
      const runtime = openedRuntime.current;
      if (!surface || runtime.projectId !== projectId || attempts++ > 10 || stabilizeReturnedPage && openedHandle.current) return;
      const reference = resolveCommentPage({ attachmentId: handle.attachmentId, pageIndex: handle.page - 1 },
        runtime.attachments, runtime.resolvedDocumentPageCounts, runtime.orderedReading);
      const cells = Array.from(surface.querySelectorAll<HTMLElement>(projectPageSelector));
      const cell = cells.find(element => element.dataset.reachAttachment === handle.attachmentId
        && (runtime.attachments.find(item => item.id === handle.attachmentId)?.kind === 'image'
          || Number(element.dataset.projectPageNumber) === handle.page));
      if (!cell) { requestAnimationFrame(restore); return; }
      if (reference?.number) jumpToProjectPage(surface, reference.number);
      if (stabilizeReturnedPage) {
        adoptGridOverview(cell);
        // The overview memory and renderer layout effects also resume on close.
        // Let the explicit last page supersede those older positions before focus.
        if (++settled < 3) { requestAnimationFrame(restore); return; }
      } else adoptGridOverview();
      cell.focus({ preventScroll: true });
    };
    requestAnimationFrame(restore);
  }, [pageSurfaceRef, projectId, adoptGridOverview, publicLayout, isMobileViewer, inAppPageGrid]);
  const closeOpenedPage = useCallback(() => {
    pendingOpenedTarget.current = null;
    setCommentPageRequest(null);
    setOpenedGeneration(value => value + 1);
    const current = openedHandle.current;
    if (current?.projectId === projectId) { current.handle.onExit(); restoreOpenedGrid(current.handle); }
    openedHandle.current = null;
    setOpenedTarget(null);
    setOpenedComments({ projectId, open: false });
  }, [projectId, restoreOpenedGrid]);
  const pageHistoryRef = useRef<ReturnType<typeof useOpenedProjectPageHistory> | null>(null);
  const requestOpenedPage = useCallback((target: OpenedProjectPageTarget, preserveComments = false) => {
      const page = resolveCommentPage({ attachmentId: target.attachmentId, pageIndex: target.page - 1 },
        attachments, resolvedDocumentPageCounts, orderedReading);
      if (!page) return;
      const query = new URLSearchParams(window.location.search);
      const file = attachments.find(item => item.id === target.attachmentId);
      const canonicalPage = file?.kind === 'image' ? attachments.filter(item => item.kind === 'image').findIndex(item => item.id === file.id) + 1 : target.page;
      pendingOpenedTarget.current = { ...target, page: canonicalPage };
      if (canonicalPage !== target.page) pageHistoryRef.current?.replace(pendingOpenedTarget.current, true);
      if (!preserveComments && !publicLayout) {
        const commentId = query.get('comment') ?? query.get('commentId') ?? undefined;
        setOpenedComments({ projectId, open: query.get('comments') === '1' || Boolean(commentId), commentId,
          attachmentId: target.attachmentId, page: canonicalPage });
      }
      if (orderedReading) handleSequenceFocusAttachment(target.attachmentId); else setActiveId(target.attachmentId);
      setCommentPageRequest({ projectId, attachmentId: target.attachmentId, page: page.requestPage,
        sequence: ++commentPageSequence.current });
    }, [attachments, resolvedDocumentPageCounts, orderedReading, handleSequenceFocusAttachment, setActiveId, projectId, publicLayout]);
  const pageHistory = useOpenedProjectPageHistory({ enabled: publicLayout || showEngagement && !customPresentation, projectId, active: screenActive,
    publicRoute: publicLayout, validateTarget: publicLayout ? target => publicOpenedPageTargetStatus(target, attachments, resolvedDocumentPageCounts) : undefined,
    target: openedTarget?.projectId === projectId ? openedTarget.target : null,
    onRequestClose: closeOpenedPage, onRequestOpen: requestOpenedPage });
  pageHistoryRef.current = pageHistory;
  const openedPresentation = useRef(isMobileViewer);
  useLayoutEffect(() => {
    if (openedPresentation.current === isMobileViewer) return;
    openedPresentation.current = isMobileViewer;
    const target = pendingOpenedTarget.current ?? (openedTarget?.projectId === projectId ? openedTarget.target : null);
    if (screenActive && target) requestOpenedPage(target, true);
  }, [isMobileViewer, screenActive, openedTarget, projectId, requestOpenedPage]);
  const reportOpenedPage = useCallback((_owner: object, handle: OpenedPageHandle) => {
    const runtime = openedRuntime.current;
    openedHandle.current = { projectId: runtime.projectId, handle };
    const file = runtime.attachments.find(item => item.id === handle.attachmentId);
    const page = file?.kind === 'image' ? runtime.attachments.filter(item => item.kind === 'image').findIndex(item => item.id === handle.attachmentId) + 1 : handle.page;
    const target = { attachmentId: handle.attachmentId, page };
    const pending = pendingOpenedTarget.current;
    if (pending && (pending.attachmentId !== target.attachmentId || pending.page !== target.page)) return;
    if (pending) pendingOpenedTarget.current = null;
    setOpenedTarget(previous => previous?.projectId === runtime.projectId && previous.target.attachmentId === target.attachmentId
      && previous.target.page === page ? previous : { projectId: runtime.projectId, target });
  }, []);
  const openedInteractionTarget = useCallback((attachmentId: string, page: number) => {
    const runtime = openedRuntime.current;
    const file = runtime.attachments.find(item => item.id === attachmentId);
    const pageIndex = file?.kind === 'image' ? runtime.attachments.filter(item => item.kind === 'image').findIndex(item => item.id === attachmentId) : page - 1;
    const resolved = resolveCommentPage({ attachmentId, pageIndex }, runtime.attachments, runtime.resolvedDocumentPageCounts, runtime.orderedReading);
    return { projectId: runtime.projectId, attachmentId, pageIndex, label: `Page ${resolved?.number ?? page}`,
      pageKind: file?.kind === 'image' || file?.kind === 'document' ? file.kind : undefined };
  }, []);
  const openedCommentTarget = showEngagement && openedTarget?.projectId === projectId
    ? openedInteractionTarget(openedTarget.target.attachmentId, openedTarget.target.page) : null;
  const pageConversation = useOpenedPageComments(showEngagement && screenActive ? projectId : null, openedCommentTarget,
    showEngagement && screenActive && !customPresentation && openedCommentTarget !== null);
  const commentViewer = useProfileQuery(showEngagement && screenActive && openedCommentTarget && journeyAuth.isAuthenticated
    ? journeyAuth.viewerProfileId : null, 'overview').profile;
  const closePageComments = useCallback(() => {
    setOpenedComments(previous => ({ ...previous, open: false }));
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-in-app-opened-page] [data-opened-page-action="comment"]')?.focus({ preventScroll: true }));
  }, []);
  const showPageComments = useCallback(() => setOpenedComments(previous => previous.projectId === projectId && previous.open
    ? previous : { ...previous, projectId, open: true }), [projectId]);
  const togglePageComments = useCallback(() => setOpenedComments(previous => ({ ...previous, projectId,
    open: previous.projectId !== projectId || !previous.open })), [projectId]);
  const openedCommentsController = useMemo(() => ({ open: openedComments.projectId === projectId && openedComments.open,
    width: responseRailWidth.width, close: closePageComments, show: showPageComments, toggle: togglePageComments,
    count: (target: { attachmentId: string; pageIndex: number }) => pageConversation.target?.attachmentId === target.attachmentId
      && pageConversation.target.pageIndex === target.pageIndex ? pageConversation.totalCount : null,
    render: (target: { attachmentId: string; pageIndex: number; label: string }) => {
      const matches = pageConversation.target?.attachmentId === target.attachmentId && pageConversation.target.pageIndex === target.pageIndex;
      const pageNumber = Number(target.label.replace(/^Page /, '')) || target.pageIndex + 1;
      return <OpenedPageCommentsPanel key={`${target.attachmentId}:${target.pageIndex}`} pageNumber={pageNumber}
        lifecycle={matches ? pageConversation : null} viewer={{ name: commentViewer?.name ?? journeyAuth.user?.displayName ?? 'You', avatar: commentViewer?.avatar ?? undefined }}
        highlightCommentId={openedComments.attachmentId === target.attachmentId && openedComments.page === target.pageIndex + 1 ? openedComments.commentId : undefined}
        onClose={closePageComments} onSignIn={() => {
          const query = new URLSearchParams(window.location.search); query.set('comments', '1');
          journeyAuth.requestAuthenticatedDestination({ kind: 'route', path: `${window.location.pathname}?${query}`, label: `comment on page ${pageNumber}` });
        }} />;
    },
  }), [openedComments, projectId, responseRailWidth.width, closePageComments, showPageComments, togglePageComments,
    pageConversation, commentViewer, journeyAuth]);
  const openedController = useMemo<OpenedPageController>(() => ({ generation: openedGeneration, report: reportOpenedPage,
    // File transitions unmount the outgoing frame before the incoming one registers.
    release: () => { /* The project keeps its entry during file transitions. */ }, close: pageHistory.close, target: openedInteractionTarget,
    audience: publicLayout ? 'public' : undefined,
    ownership: publicLayout ? undefined : { ready: ownershipReady, owner: ownerReader },
    renderActions: publicLayout ? (target, current) => <PublicOpenedPageActions projectId={projectId} title={projectTitle}
      pageNumber={current} url={publicOpenedPageUrl(new URL(wholeProjectPath, PUBLIC_ORIGIN).href,
        { attachmentId: target.attachmentId, page: target.pageIndex + 1 })} /> : undefined,
    comments: publicLayout ? undefined : openedCommentsController }), [openedGeneration, reportOpenedPage, pageHistory.close, openedInteractionTarget, openedCommentsController, ownershipReady, ownerReader, publicLayout, projectId, projectTitle, wholeProjectPath]);
  const emptyMedia = <div data-premium-project-viewer="" data-document-reading-view={isDocumentReading || undefined} data-mobile-page-reader={isMobileViewer && (active?.kind === 'document' || active?.kind === 'image') ? '' : undefined} data-project-continuity-surface="" data-project-continuity-id={projectId} style={projectContinuityStyle(projectId)} className="flex h-full min-h-0 w-full items-center justify-center p-6">
        <div className="premium-project-empty flex max-w-sm flex-col items-center text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--surface-sunken)] text-[var(--text-secondary)]">
            <InterfaceIcon icon={FileIcon} size="lg" weight="medium" />
          </span>
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">No media yet</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">This project is ready for its first image, document, video, audio file, or model.</p>
        </div>
      </div>;
  if (!active && !mobileNavigation && !customPresentation) return emptyMedia;
  /**
   * The work and the response to it, side by side.
   *
   * Previously both engagement and the thread were stacked UNDER the work, each
   * capped by height, which squeezed the work into the top half and left the
   * conversation reading through a 45%-tall slot. Given a wide viewer the natural
   * split is horizontal: the work takes the width it can use, and the rail beside
   * it is a single continuous column so engagement and comments share one scroll
   * instead of two competing ones. It stacks back under the work on narrow
   * screens, where there is no width to give away.
   *
   * The work column ALWAYS takes everything the rail does not, and the work inside
   * it is sized by that width — so closing the rail genuinely enlarges the work
   * rather than leaving its freed space as empty canvas, and opening it contracts
   * the work back. The rail owns the only fixed dimension in the row.
   */
  const audioFileDetails = mobileAudioProject && active ? <dl className="mobile-audio-file-details">
    <dt>File</dt><dd>{active.fileName || active.displayName}</dd>
    <dt>Type</dt><dd>{active.typeLabel}</dd>
  </dl> : undefined;
  const resolveCommentReference = (reference: CommentPageReference) => resolveCommentPage(reference, attachments,
    resolvedDocumentPageCounts, orderedReading);
  const handleCommentPage = (reference: CommentPageReference) => {
    const page = resolveCommentReference(reference);
    if (!page || readOnlyShare) return;
    const target = openedInteractionTarget(reference.attachmentId, page.requestPage);
    pageHistory.open({ attachmentId: reference.attachmentId, page: target.pageIndex + 1 });
    setOpenedComments({ projectId, open: true, commentId: reference.commentId, attachmentId: reference.attachmentId, page: target.pageIndex + 1 });
    if (isMobileViewer) setMobilePopup(null);
    if (detailsOverlayOpen) onRailOpenChange(false);
  };
  const commentDocument = (id: string) => orderedReading
    ? readingDocuments?.scope === previewScope ? readingDocuments.documents[id] ?? null : null
    : previewPdf?.scope === previewScope && active?.id === id ? previewPdf.document : null;
  const rendererProps = (attachment: ProjectAttachment): React.ComponentProps<typeof AttachmentRenderer> => ({
    projectId, projectTitle, attachment, artwork, audioVisual: getAudioVisual(attachments), onClose, onDocumentPageCountResolved,
    openedPageTitle: showEngagement || publicLayout ? projectTitle : undefined,
    audioInitialPosition: isMobileViewer && attachment.kind === 'audio'
      ? readViewerMemory(`${viewerMemoryKey}:audio:${attachment.id}`).playbackTimeSeconds : undefined,
    onAudioPositionChange: isMobileViewer && attachment.kind === 'audio'
      ? seconds => { if (Number.isFinite(seconds) && seconds >= 0) updateViewerMemory(`${viewerMemoryKey}:audio:${attachment.id}`, { playbackTimeSeconds: seconds }); } : undefined,
    processing: {
      state: processing.resolveState(attachment),
      message: processing.resolveMessage(attachment),
      canRetry: processing.canRetry(attachment),
      isRetrying: processing.retrying.includes(attachment.id),
      onRetry: () => void processing.retry(attachment.id),
    },
    inAppPageGrid, controlsVisible: areControlsVisible, showMediaInteractions: showEngagement, showTextTooltips: isMobileViewer || showTextTooltips, isOwner: ownerReader,
    memoryScope: viewerMemoryScope, usePdfRanges: isMobileViewer && readOnlyShare, mobileProjectReader: isMobileViewer,
    readerPageRequest: commentPageRequest?.projectId === projectId && commentPageRequest.attachmentId === attachment.id
      ? commentPageRequest : null,
    onReaderRequestHandled: handleCommentPageRequest,
  });
  const activeMedia = active ? <AttachmentRenderer {...rendererProps(active)} videoActive={screenActive} verticalReading={isVerticalReading}
    imagePages={imagePages} imageColumns={isVerticalReading ? mobilePagesPerRow : hasPageLayout ? normalizedPagesPerRow : 1}
    onPreviewDocument={isMobileViewer || showEngagement || publicLayout ? handlePreviewDocument : undefined} onFocusModeChange={handlePageFocusModeChange}
    pageViewToggleRequest={pageViewToggleRequest} /> : emptyMedia;
  const desktopPreview = !isMobileViewer && active
    ? <div data-desktop-media-preview="" className="mx-auto h-full min-w-0"
        style={{ width: !inAppPageGrid && (!hasPageLayout || singleDocument) && !isSavedSinglePage ? standaloneWidth : undefined }}>{activeMedia}</div>
    : activeMedia;
  const readingPartPreviews = isMobileViewer && orderedReading ? Object.fromEntries(attachments.map(attachment => [attachment.id, {
    sources: attachment.kind === 'image' ? [attachment.sourceUrl] : (attachment.metadata?.renderedPages ?? []).filter(page => Boolean(page.sourceUrl)).map(page => page.sourceUrl),
    document: readingDocuments?.scope === previewScope ? readingDocuments.documents[attachment.id] : undefined,
  }])) : undefined;
  const renderReadingPart = (attachment: ProjectAttachment) => {
    const isImage = attachment.kind === 'image';
    const count = isImage ? 1 : Math.max(attachment.metadata?.pageCount ?? 0, attachment.metadata?.renderedPages?.length ?? 0);
    return <OrderedReadingPart key={attachment.id} count={count || undefined}
      previewWidth={!webOrderedPageGrid && Math.max(count, resolvedDocumentPageCounts?.[attachment.id] ?? 0) === 1 ? standaloneWidth : undefined}
      hidden={focusedReadingPart !== null && focusedReadingPart !== attachment.id} focused={focusedReadingPart === attachment.id}
      onFocus={handleReadingPartFocus} onPreview={isMobileViewer || showEngagement || publicLayout ? handleReadingPreview : undefined} renderer={{
        ...rendererProps(attachment), imageColumns: isImage || inAppPageGrid || webOrderedPageGrid || mobileOrderedPageGrid ? 1 : isMobileViewer ? mobilePagesPerRow : normalizedPagesPerRow,
        verticalReading: true, manageReadingScroll: false,
        memoryScope: isImage ? `${viewerMemoryScope}:part:${attachment.id}` : viewerMemoryScope,
      }} />;
  };
  const orderedPages = orderedReading ? [...attachments].sort((first, second) => first.order - second.order).map(renderReadingPart) : null;
  const creatorProfileLabel = creator?.id === journeyAuth.viewerProfileId ? 'View my profile' : `View ${creator?.name ?? 'creator'}'s profile`;
  const desktopCreator = creator?.id && <button type="button" data-project-creator-avatar="" title={creatorProfileLabel} aria-label={creatorProfileLabel}
    onClick={() => { if (creator.id) journeyNavigate(buildPath(readOnlyShare ? 'sharedProfile' : 'profile', { profileId: creator.id })); }} className="project-workspace-creator">
    <CreatorAvatar name={creator.name} avatar={creator.avatar} className="h-[30px] w-[30px]" />
  </button>;
  const mobileOwnerOptions = ownerReader && (descriptionEditor || onDeleteProject || portalProject)
    ? <ProjectPopupOwnerActions onEditTitle={openOwnerEditor ? () => { if (isMobileViewer) setMobilePopup('description'); openOwnerEditor(); } : undefined}
        portalProject={portalProject} onDelete={onDeleteProject} onClose={closeMobilePopup}
        additionalActions={[
          { id: 'reads', label: 'Reads', onAction: () => journeyNavigate(`/insights?project=${encodeURIComponent(projectId)}`) },
          { id: 'start-here', label: 'Start here', onAction: () => journeyNavigate(`/p/${journeyAuth.viewerProfileId}?startHere=${encodeURIComponent(projectId)}`) },
          { id: 'then-now', label: 'Then / Now', onAction: () => journeyNavigate(`/p/${journeyAuth.viewerProfileId}?journeyPair=${encodeURIComponent(projectId)}`) },
          { id: 'export', label: 'Export project', onAction: () => setExportOpen(true) },
        ]} /> : undefined;
  const commentCountPending = comments.phase === 'loading' || pageComments.phase === 'loading';
  const mobilePageCounter = !customPresentation && isMobileViewer ? <MobileProjectPageCounter density={readOnlyShare && !publicLayout && isVerticalReading && hasPageLayout ? { value: mobilePagesPerRow, saving: false, onPreview: previewMobileDensity, onChange: changeMobileDensity } : undefined} readingMode={!publicLayout && isDocumentReading && !isImmersive} showProgress={isReadingHeader && !isImmersive} onSelectPage={isDocumentReading ? page => { jumpToProjectPage(pageSurfaceRef.current, page); } : undefined} onPositionChange={setContextPosition} showControl={!isImmersive} inHeader={publicLayout} densityInPreviews={publicLayout} closeRequest={publicLayout ? `${workspaceControls?.sidebarOpen}:${mobileNavigation?.isIndexOpen}:${isRailOpen}` : undefined} key={previewScope} surfaceRef={pageSurfaceRef} scope={previewScope} previewSources={pagePreviewSources} pdfDocument={previewPdf?.scope === previewScope ? previewPdf.document : null} readingPartPreviews={readingPartPreviews} /> : undefined;
  const desktopDetailsToggle = <ProjectPanelButton panel="details" buttonRef={detailsToggleRef} open={isRailOpen}
    controls={isRailOpen ? railContentId : undefined}
    onClick={() => { restoreDetailsToggleFocus.current = true; onRailOpenChange(!isRailOpen); }} />;
  return <ProjectSharePathContext.Provider value={sharePath}><MobilePageContext.Provider value={pageTarget}><InAppOpenedPageContext.Provider value={showEngagement || publicLayout ? openedController : null}><div ref={viewerRootRef} data-premium-project-viewer="" data-public-viewer-layout={publicLayout ? '' : undefined} data-project-workspace-viewer={workspaceControls ? '' : undefined} data-mobile-page-wall={isVerticalReading || undefined} data-mobile-audio-project={mobileAudioProject || undefined} data-mobile-audio-view={isMobileViewer && active?.kind === 'audio' || undefined} data-project-opening={opening || undefined} aria-busy={opening || undefined} data-document-reading-view={isDocumentReading || undefined} data-mobile-page-reader={isMobileViewer && (active?.kind === 'document' || active?.kind === 'image') ? '' : undefined} data-mobile-combined-rail={mobileNavigation ? '' : undefined} data-read-only-share={readOnlyShare ? 'true' : 'false'} data-immersive={isImmersive ? 'true' : 'false'} data-controls-visible={areControlsVisible ? 'true' : 'false'} onPointerMove={revealControls} onPointerDown={revealControls} onFocusCapture={holdControls} onBlurCapture={revealControls} onPointerLeave={() => {
    if (isImmersive && !isMobileViewer) setAreControlsVisible(false);
  }} className="flex h-full min-h-0 w-full flex-row">
      {opening && <ProjectOpeningLoader />}
      {!publicLayout && !mobileNavigation?.isIndexOpen && mobilePageCounter}

      {showEngagement && isMobileViewer && !isImmersive && (orderedReading || active?.kind === 'document') && pageTarget && <MediaInteractionBar key={`${pageTarget.attachmentId}:${currentPage}`} target={pageTarget} contextOnly isOwner={ownerReader} pageCount={currentPosition?.attachmentTotal ?? contextPosition?.total ?? pageCount ?? undefined} />}
      <div data-project-work-column="" style={{ display: singlePanel === 'response' ? 'none' : undefined }} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {(!isMobileViewer || publicLayout) && <DesktopProjectPageBar title={projectTitle} showTextTooltips={isMobileViewer || showTextTooltips}
          workspaceControls={workspaceControls} creator={workspaceControls && !isRailOpen && !publicLayout ? desktopCreator : undefined}
          detailsControl={workspaceControls && !isRailOpen ? desktopDetailsToggle : undefined}
          counter={!customPresentation && (active?.kind === 'image' || active?.kind === 'document')
            ? publicLayout && isMobileViewer ? mobilePageCounter : <DesktopProjectPageCounter key={previewScope} surfaceRef={pageSurfaceRef} scope={previewScope} fallbackTotal={pageCount} /> : undefined}
          density={readOnlyShare && !publicLayout && !customPresentation && onPagesPerRowChange ? { value: normalizedPagesPerRow,
            onChange: onPagesPerRowChange, onCommit: onPagesPerRowCommit, saving: savingPageLayout } : undefined} />}
        <div ref={densitySurfaceRef} {...backSwipe} data-project-stage="" data-in-app-page-grid={inAppGridOverview ? '' : undefined}
          data-in-app-combined-grid={inAppGridOverview && orderedReading ? '' : undefined}
          tabIndex={inAppGridOverview ? 0 : undefined} role={inAppGridOverview ? 'region' : undefined}
          aria-label={inAppGridOverview ? `${projectTitle} pages` : undefined}
          aria-describedby={inAppGridOverview ? gridInstructionsId : undefined} data-unified-work-surface={customPresentation ? '' : undefined} data-web-ordered-reading={webOrderedReading ? '' : undefined}
          data-mobile-ordered-page-grid={mobileOrderedPageGrid ? '' : undefined} data-web-ordered-page-grid={webOrderedPageGrid ? '' : undefined}
          data-web-bento-page-grid={webBentoPageGrid ? '' : undefined} data-desktop-page-packing={webBentoPageGrid || webOrderedPageGrid ? '' : undefined}
          data-page-density-surface="" data-desktop-page-density={!inAppPageGrid && !isMobileViewer && hasPageLayout && onPagesPerRowChange ? normalizedPagesPerRow : undefined}
          data-project-continuity-surface="" data-project-continuity-id={projectId}
          style={{ ...projectContinuityStyle(projectId), ...(webOrderedPageGrid || mobileOrderedPageGrid ? { '--ordered-page-columns': mobileOrderedPageGrid ? mobilePagesPerRow : normalizedPagesPerRow } : {}), ...(inAppGridOverview ? { '--in-app-page-columns': hasPageLayout ? pageGrid.columns : 1 } : {}) } as React.CSSProperties} className="min-h-0 flex-1">
          {inAppGridOverview && <span id={gridInstructionsId} className="sr-only">Use plus or minus to change pages per row. Control or Command with the mouse wheel, or pinch, changes the grid. Tab to a page and press Enter to open it.</span>}
          {inAppGridOverview && hasPageLayout && <span className="sr-only" aria-live="polite" aria-atomic="true">{pageGrid.columns} {pageGrid.columns === 1 ? 'page' : 'pages'} per row</span>}
          {publicLayout && !publicReaderReady ? null : customPresentation && projectPresentation ? <UnifiedProjectContent key={projectId} projectId={projectId} attachments={allAttachments}
            plan={projectPresentation} title={projectTitle} description={projectSummary} active={screenActive && !mobileNavigation?.isIndexOpen}
            isOwner={ownerReader} showTextTooltips={isMobileViewer || showTextTooltips} onClose={onClose} onDocumentPageCountResolved={onDocumentPageCountResolved} />
            : orderedReading ? isMobileViewer || showEngagement || publicLayout ? <MobileFocusedPageSequenceProvider key={viewerMemoryKey} scope={viewerMemoryKey}
            attachments={attachments} resolvedDocumentPageCounts={resolvedDocumentPageCounts} readingPartPreviews={readingPartPreviews}
            onFocusAttachment={handleSequenceFocusAttachment}>{orderedPages}<MobileFocusedSequenceExitFallback /></MobileFocusedPageSequenceProvider> : orderedPages
            : !projectPresentation && isMobileViewer && active?.kind === 'video' && videoSequence && videoSequence.entries.length > 1 ? <MobileVideoSequence key={videoSequence.scope}
            videos={videoSequence.entries} creator={creator} activeId={`${projectId}:${active.id}`} onSelect={entry => {
              updateViewerMemory(`${viewerMemoryScope}:project:${entry.projectId}`, { activeAttachmentId: entry.attachment.id });
              if (entry.projectId === projectId) setActiveId(entry.attachment.id);
              else videoSequence.onSelectProject(entry.projectId);
            }} renderVideo={(entry, playing) => <AttachmentRenderer key={`${entry.projectId}:${entry.attachment.id}`} projectId={entry.projectId} projectTitle={entry.projectTitle}
              attachment={entry.attachment} videoActive={screenActive && playing} mobileProjectReader={playing} showMediaInteractions={showEngagement} showTextTooltips={isMobileViewer || showTextTooltips} isOwner={isOwner && !readOnlyShare && entry.projectId === projectId}
              processing={entry.projectId === projectId ? {
                state: processing.resolveState(entry.attachment), message: processing.resolveMessage(entry.attachment), canRetry: processing.canRetry(entry.attachment),
                isRetrying: processing.retrying.includes(entry.attachment.id), onRetry: () => void processing.retry(entry.attachment.id),
              } : undefined} onClose={onClose} />} /> : isMobileViewer && active?.kind === 'video' ? <div className="mobile-video-single"><MobileVideoFrame creator={creator} sourceTitle={projectTitle}>{activeMedia}</MobileVideoFrame></div>
            : desktopPreview}
        </div>
        {pagePresentation && !isImmersive && <div data-unified-reader-files=""><UnifiedProjectFiles attachments={allAttachments} projectId={projectId} showTextTooltips={isMobileViewer || showTextTooltips} /></div>}

        {/* The status query itself failed — distinct from a job failing, so it says
           so and offers the query again rather than a retry of the work. It stays
           with the work, because that is what it is about. */}
        <CitationReferences projectId={projectId} owner={isOwner} />
        {ownCopyStatus&&<p role="status">{ownCopyStatus}</p>}
        {exportOpen&&creator?.id&&<ExportSheet profileId={creator.id} projectId={projectId} onClose={()=>setExportOpen(false)}/>}
        {processing.error && <div role="alert" className="flex shrink-0 items-center gap-2.5 border-t border-[var(--hairline)] px-4 py-2 text-[13px] text-[var(--text-secondary)]">
            <span className="min-w-0 flex-1">{processing.error}</span>
            <button type="button" onClick={processing.refresh} className="shrink-0 font-semibold text-[var(--accent-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Check again</button>
          </div>}

        {/* Only shown when there is genuinely more than one file to move between. */}
        {/* Images collapse to a single entry, because they are now read as pages
           of one piece — listing each of them here would offer a way to step
           through something that is already continuous. */}
        {!projectPresentation && !orderedReading && switchable.length > 1 && <nav data-project-file-strip="" data-material="toolbar" aria-label={`${projectTitle} files`} className="side-panel-control-row side-panel-content-inset shrink-0 overflow-x-auto border-t border-[var(--hairline)] py-2">
          {switchable.map((attachment) => {
          const Icon = KIND_ICONS[attachment.kind];
          let label = attachment.displayName;
          if (isMobileViewer && (mobileAudioProject || GENERATED_FILE_NAME.test(label))) {
            const sameKind = switchable.filter(file => file.kind === attachment.kind);
            label = FILE_KIND_LABELS[attachment.kind];
            if (sameKind.length > 1) label += ` ${sameKind.indexOf(attachment) + 1}`;
          }
          const accessibleLabel = label === attachment.displayName
            ? `${attachment.displayName}, ${attachment.typeLabel}`
            : `${label}, ${attachment.displayName}`;
          // Any image being shown means the whole image sequence is being shown,
          // so its single entry is the current one.
          const isActive = attachment.id === active?.id || attachment.kind === 'image' && active?.kind === 'image';
          return <button key={attachment.id} type="button" data-ui-shape={isMobileViewer ? 'capsule' : undefined} title={isMobileViewer ? attachment.displayName : undefined} onClick={() => {
            setActiveId(attachment.id);
            updateViewerMemory(viewerMemoryKey, { activeAttachmentId: attachment.id });
          }} aria-current={isActive ? 'true' : undefined} aria-label={accessibleLabel} className={`side-panel-primary-control side-panel-control-row max-w-[220px] px-2.5 text-[13px] transition-colors duration-[var(--m-fast)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${isActive ? 'bg-[var(--surface-sunken)] font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)] hover:text-[var(--text-primary)]'}`}>
                <InterfaceIcon icon={Icon} size="sm" weight="medium" />
                <span className="min-w-0 truncate">{label}</span>
              </button>;
        })}
        </nav>}
      </div>



      {/* The rail: engagement above the conversation, in one scroll.
         Engagement reads the same canonical record the feed card does, so a like
         made here is already true there — no refetch, no second state. */}
      {/* The rail is the fixed side of the split, so the work absorbs the whole
         difference between its two states. Apply the final width in one step so
         the content is not resized on each animation frame. */}
      {/* The rail shares the work's canvas rather than sitting on a raised panel:
         it is part of the same page, and a second background only added a seam
         down the middle of one composition. The hairline carries the separation. */}
      {!publicLayout && mobileNavigation?.isIndexOpen ? !isImmersive && <MobileProjectIndexPortal anchorRef={viewerRootRef}>
        <button type="button" aria-label="Close project list" className="mobile-project-index-dismiss" onClick={mobileNavigation.onCloseIndex} />
        {mobileNavigation.index}
      </MobileProjectIndexPortal> : isMobileViewer && !publicLayout ? !isImmersive && <aside ref={mobileEngagementRef} data-project-response-rail="" data-rail-expanded="false" data-mobile-engagement-open={mobileEngagementOpen ? 'true' : 'false'} aria-label={`Project controls for ${projectTitle}`} className="ps-panel flex flex-col overflow-y-auto" onKeyDown={event => {
        if (event.key === 'Escape' && mobileEngagementOpen && !mobilePopup) { event.preventDefault(); event.stopPropagation(); closeMobileEngagement(); }
      }}>
        <div id="mobile-project-engagement-actions" data-mobile-engagement-content="" hidden={!mobileEngagementOpen}>
        <div ref={popupAnchorRef} data-mobile-project-popup-controls="" className="side-panel-navigation-list items-center">
          <button ref={descriptionTriggerRef} type="button" aria-label="Show project description" aria-haspopup="dialog" aria-expanded={mobilePopup === 'description'} aria-controls="mobile-project-popup" onClick={() => setMobilePopup('description')} className="mobile-project-popup-trigger text-[var(--text-primary)]">
            <InterfaceIcon icon={InfoIcon} size="lg" />
          </button>
          {showEngagement && <button ref={commentsTriggerRef} type="button" aria-label="Show comments" aria-haspopup="dialog" aria-expanded={mobilePopup === 'comments'} aria-controls="mobile-project-popup" onClick={() => { if (requireSharedAccount) requireSharedAccount(); else setMobilePopup('comments'); }} className="mobile-project-popup-trigger">
            <InterfaceIcon icon={MessageCircleIcon} size="lg" weight="regular" keepColor stroke="var(--project-control-foreground, currentColor)" />
          </button>}
        </div>
        {showEngagement && <div data-project-rail-actions="" className="flex justify-center">
          <EngagementBar onRequireAccount={requireSharedAccount} engagement={engagement} projectTitle={projectTitle} size="compact" variant="viewer" isShared={isProjectShared} onShare={() => void shareProject()} />
        </div>}
        {showEngagement && (engagement.resolveError || engagement.failure) && <div className="side-panel-navigation-list items-center">
          <button ref={feedbackTriggerRef} type="button" aria-label="Review engagement error" aria-haspopup="dialog" aria-expanded={mobilePopup === 'engagement'} onClick={() => setMobilePopup('engagement')} className="mobile-project-popup-trigger text-[var(--text-primary)]">
            <InterfaceIcon icon={AlertCircleIcon} size="lg" weight="medium" />
          </button>
        </div>}
        </div>
        {<nav className="mobile-content-action-bar" aria-label="Content controls">
          <button ref={mobileNavigation?.indexOpener} type="button" aria-label="Open portal" onClick={mobileNavigation?.onOpenIndex}><InterfaceIcon icon={PortalRingIcon} size="lg" />{mobileAudioProject && <span className="mobile-audio-action-label">Portals</span>}</button>

          <button ref={mobileEngagementToggleRef} type="button" className="mobile-project-engagement-toggle" aria-label="Show project information" aria-expanded={mobilePopup === 'description'} aria-controls="mobile-project-popup" onClick={() => setMobilePopup('description')}>
            {mobileEngagementOpen ? <InterfaceIcon icon={XIcon} size="lg" weight="regular" />
              : <span className="reader-info-glyph" aria-hidden="true">i</span>}
            {mobileAudioProject && <span className="mobile-audio-action-label">Info</span>}
          </button>
          <button type="button" aria-label={`View ${creator?.name ?? 'creator'} profile`} disabled={!creator?.id} onClick={() => { if (creator?.id) journeyNavigate(buildPath(readOnlyShare ? 'sharedProfile' : 'profile', { profileId: creator.id })); }}><InterfaceIcon icon={UserRoundIcon} size="lg" />{mobileAudioProject && <span className="mobile-audio-action-label">Creator</span>}</button>
        </nav>}
      </aside> : (!workspaceControls || isRailOpen) && <aside ref={detailsOverlayRef} data-material={detailsOverlayOpen ? 'content' : undefined} role={detailsOverlayOpen ? 'dialog' : undefined} aria-modal={detailsOverlayOpen ? true : undefined} tabIndex={detailsOverlayOpen ? -1 : undefined} data-resizable-panel="" data-project-response-rail="" data-desktop-details-rail="" data-rail-expanded={isRailOpen}
        data-project-workspace-details={workspaceControls ? '' : undefined} data-project-details-overlay={workspaceControls && desktopPanelsOverlay ? '' : undefined}
        style={{ ...(readOnlyShare ? sharedDesktopRailStyle : undefined), width: workspaceControls && desktopPanelsOverlay ? `min(${responseRailWidth.width}px, 100%)` : `${isRailOpen ? responseRailWidth.width : 64}px` }}
        aria-label="Details" className="ps-panel relative flex min-h-0 shrink-0 flex-none flex-col overflow-hidden border-l border-[var(--hairline)] bg-transparent transition-opacity duration-[var(--m-base)] ease-[var(--m-enter)] motion-reduce:transition-none">
        <header data-project-details-header="" data-project-control-header="" data-shared-navigation-header={readOnlyShare ? '' : undefined}
          className={`ps-panel-toolbar global-control-header relative flex shrink-0 items-center ${isRailOpen ? 'side-panel-control-row side-panel-content-inset' : 'justify-center px-1.5'}`}>
          <h2 data-project-details-title="" className="sr-only">Details</h2>
          {workspaceControls && !publicLayout && desktopCreator}
          {isRailOpen && <div className={`min-w-0 flex-1 ${workspaceControls ? publicLayout ? 'flex justify-start' : 'flex justify-end' : ''}`}>
            {(showEngagement || publicLayout) && <ProjectDetailsActions readOnly={publicLayout} engagement={engagement} onShare={publicLayout ? publicProjectShare.share : shareWholeProject}
              owner={ownerReader} ownershipReady={ownershipReady} onEdit={openOwnerEditor}
              onCite={showEngagement ? projectCitation.open : undefined} citeOpen={projectCitation.isOpen} />}
          </div>}
          {workspaceControls ? desktopDetailsToggle : <button type="button" data-structural-toggle="" data-project-panel-toggle="" onClick={() => onRailOpenChange(!isRailOpen)}
            aria-expanded={isRailOpen} aria-controls={isRailOpen ? railContentId : undefined}
            aria-label={isRailOpen ? 'Collapse details' : 'Expand details'} title={isRailOpen ? 'Collapse details' : 'Expand details'}
            className="side-panel-header-control side-panel-header-icon flex shrink-0 items-center justify-center rounded-[8px] text-[var(--text-secondary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--control-hover-surface)] hover:text-[var(--control-hover-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
            <InterfaceIcon icon={isRailOpen ? PanelRightCloseIcon : PanelRightOpenIcon} size="lg" weight="medium" mirroredInRtl />
          </button>}
        </header>
        {isRailOpen && (readOnlyShare ? <ProjectDetailsContent key={`${projectId}:${journeyAuth.user?.id ?? 'guest'}`} id={railContentId} publicAbout={publicLayout} shareFeedback={publicLayout ? publicProjectShare.feedback : undefined}
          projectId={projectId} projectTitle={projectTitle} projectSummary={projectSummary ?? ''} pageCount={pageCount}
          publishedAt={publishedAt} contentTypefaceStack={contentTypefaceStack} credits={credits}
          comments={comments} engagement={showEngagement ? engagement : undefined} showComments={showEngagement}
          beforeContent={!publicLayout && singlePanel === 'response' && (readOnlyShare || onTimelineBack) ? <div data-project-details-back="" className="mb-4">
            <button type="button" data-ui-control="icon" data-control-size="md" data-control-variant="ghost"
              className="side-panel-header-control side-panel-header-icon" aria-label={readOnlyShare ? 'Back' : 'Back to Timeline'} title={readOnlyShare ? 'Back' : 'Back to Timeline'} onClick={readOnlyShare ? onClose : onTimelineBack}>
              <InterfaceIcon icon={ChevronLeftIcon} mirroredInRtl />
            </button>
          </div> : undefined} /> : <ProjectDetailsTabs key={`${projectId}:${journeyAuth.user?.id ?? 'guest'}`} id={railContentId}
          projectId={projectId} projectTitle={projectTitle} projectSummary={projectSummary ?? ''} pageCount={pageCount}
          publishedAt={publishedAt} contentTypefaceStack={contentTypefaceStack} credits={credits}
          comments={comments} engagement={engagement} state={detailsTabs} commentCount={detailsCommentCount}
          countPending={commentCountPending} pageComments={pageComments} resolvePage={resolveCommentReference}
          onOpenPage={handleCommentPage} documentFor={commentDocument} onAddDescription={addOwnerDescription}
          afterAbout={mobileOwnerOptions && <details className="project-details-about-options"><summary>Project options</summary>{mobileOwnerOptions}</details>} />)}
        {isRailOpen && !readOnlyShare && !singlePanel && !desktopPanelsOverlay && <ResizablePanelHandle side="left" value={responseRailWidth.width} min={304} max={440} onResize={responseRailWidth.updateWidth} onResizeEnd={responseRailWidth.commitWidth} onReset={responseRailWidth.resetWidth} label="Resize engagement sidebar. Double-click to restore the default width." />}
      </aside>}
      {projectCitation.surface}
      {!publicLayout && isMobileViewer && mobilePopup === 'description' && !mobileNavigation?.isIndexOpen && !isImmersive && <FollowContentInfoPopup
        key={projectId} projectId={projectId} title={projectTitle} description={projectSummary} fileDetails={audioFileDetails}
        creatorHeader={creator && <button type="button" className="project-popup-creator" disabled={!creator.id}
          onClick={() => { if (creator.id) journeyNavigate(buildPath(readOnlyShare ? 'sharedProfile' : 'profile', { profileId: creator.id })); }}>
          <CreatorAvatar name={creator.name} avatar={creator.avatar} shape="squircle" className="h-12 w-12" priority /><span>{creator.name}</span>
        </button>}
        engagement={engagement} showEngagement={showEngagement} onRequireAccount={showEngagement ? requireSharedAccount : undefined}
        onComments={showEngagement ? () => { if (requireSharedAccount) requireSharedAccount(); else setMobilePopup('comments'); } : undefined}
        optionsContent={mobileOwnerOptions} onClose={closeMobilePopup}
        detailsHeader={readOnlyShare ? undefined : dismiss => <header data-project-details-header="" data-project-control-header=""
          className="follow-info-header project-details-popup-header">
          {desktopCreator}
          <div className="min-w-0 flex flex-1 justify-end"><ProjectDetailsActions engagement={engagement}
            owner={ownerReader} ownershipReady={ownershipReady} onEdit={openOwnerEditor}
            onCite={projectCitation.open} citeOpen={projectCitation.isOpen} onShare={shareWholeProject} /></div>
          <button type="button" className="project-workspace-panel-toggle" aria-expanded="true" aria-controls={railContentId}
            aria-label="Hide details" title="Hide details" onClick={dismiss}>
            <InterfaceIcon icon={PanelRightIcon} weight="medium" mirroredInRtl />
          </button>
        </header>}
        detailsContent={readOnlyShare ? undefined : <ProjectDetailsTabs id={railContentId} projectId={projectId}
          projectTitle={projectTitle} projectSummary={projectSummary ?? ''} pageCount={pageCount} publishedAt={publishedAt}
          contentTypefaceStack={contentTypefaceStack} credits={credits} comments={comments} engagement={engagement}
          state={detailsTabs} commentCount={detailsCommentCount} countPending={commentCountPending}
          pageComments={pageComments} resolvePage={resolveCommentReference} onOpenPage={handleCommentPage} documentFor={commentDocument}
          onAddDescription={addOwnerDescription}
          afterAbout={<>{audioFileDetails}{mobileOwnerOptions && <details className="project-details-about-options">
            <summary>Project options</summary>{mobileOwnerOptions}
          </details>}</>} />}
      />}
      {isMobileViewer && mobilePopup && mobilePopup !== 'description' && !mobileNavigation?.isIndexOpen && !isImmersive && <MediaCommentsPopover id="mobile-project-popup" label={mobilePopup === 'comments' ? 'Project comments' : 'Engagement update'} anchorRef={popupAnchorRef} triggerRef={mobilePopup === 'comments' ? commentsTriggerRef : feedbackTriggerRef} onClose={closeMobilePopup} mobileMotion={mobilePopup === 'comments'}>{dismiss => <>
        <header data-comments-header="" className="flex items-center justify-between gap-3">
          <h3 className="font-semibold text-[var(--text-primary)]">{mobilePopup === 'comments' ? 'Comments' : 'Engagement update'}</h3>
          <button type="button" data-comments-close="" data-ui-shape="icon" aria-label="Close project popup" onClick={dismiss}><InterfaceIcon icon={XIcon} size="md" weight="medium" /></button>
        </header>
        <div data-mobile-project-popup-content="" className="min-h-0 overflow-y-auto overscroll-contain">
          {mobilePopup === 'engagement' ? <EngagementFeedback engagement={engagement} /> : <div data-mobile-project-comment-thread=""><CommentThreadView comments={comments} projectTitle={projectTitle} isOwner={isOwner && !readOnlyShare} mobileSheet /></div>}
        </div>
      </>}</MediaCommentsPopover>}
    </div></InAppOpenedPageContext.Provider></MobilePageContext.Provider></ProjectSharePathContext.Provider>;
}
function OrderedReadingPart({ renderer, count, hidden, focused, onFocus, onPreview, previewWidth }: {
  renderer: React.ComponentProps<typeof AttachmentRenderer>;
  count?: number;
  hidden: boolean;
  focused: boolean;
  onFocus: (id: string, focused: boolean) => void;
  onPreview?: (id: string, document: PdfDocument | null) => void;
  previewWidth?: string;
}) {
  const { id, kind } = renderer.attachment;
  const reportFocus = useCallback((value: boolean) => onFocus(id, value), [id, onFocus]);
  const reportPreview = useCallback((document: PdfDocument | null) => onPreview?.(id, document), [id, onPreview]);
  return <section data-project-reading-part={id} data-project-reading-count={count} hidden={hidden} className={focused ? 'h-full min-h-0' : undefined}
    style={previewWidth ? { width: previewWidth, marginInline: 'auto' } : undefined}>
    <AttachmentRenderer {...renderer} onFocusModeChange={reportFocus}
      onPreviewDocument={kind === 'document' && onPreview ? reportPreview : undefined} />
  </section>;
}
