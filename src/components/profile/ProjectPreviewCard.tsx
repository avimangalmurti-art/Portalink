import { MobileProjectPopup, type ProjectPopupAction } from '../media/MobileProjectPopup';
import type { ContextTarget } from '../../presentation/mobile/contextActions';
import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontalIcon } from 'lucide-react';
import { usePresentation } from '../../presentation/usePresentation';
import type { FeedCreator, Project } from '../../types/domain';
import { useContentPreview } from '../../hooks/useContentPreview';
import { getProjectAspectRatio, getProjectCoverPreview } from '../../utils/projectPresentation';
import { beginProjectContinuity, getProjectContinuityArtwork, projectContinuityStyle } from '../../utils/projectContinuity';
import { ProjectCover } from '../media/ProjectCover';
import { ProjectHoverDetails } from './ProjectHoverDetails';
import { CatalogueProjectTitle } from './CatalogueProjectTitle';
import { ExploreCardOverlay } from '../home/ExploreCardOverlay';
import { ExploreProjectPopup } from '../home/ExploreProjectPopup';
import type { ImagePriority } from '../ui/ResponsiveImage';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { warmProjectDocumentRenderer } from '../media/warmDocumentRenderer';
import { useInlineProjectPages, useProjectPreviewColumns } from './ProjectPageBrowsingContext';
import { getCataloguePagePosition, rememberCataloguePagePosition } from '../../features/profile/cataloguePagePosition';
import { withCataloguePageTarget } from '../../features/profile/cataloguePageNavigation';
import { useInlineProjectContent } from '../../features/profile/useInlineProjectContent';
import { videoSources } from '../../features/media/videoPlayback';
import { inlinePositionMatches, normalizeInlineProjectPosition } from './inlineProjectPageModel';
import './project-preview-actions.css';

const InlineProjectPages = lazy(() => import('./InlineProjectPages').then(module => ({ default: module.InlineProjectPages })));
const ProjectPreviewExtension = lazy(() => import('./ProjectPreviewExtension').then(module => ({ default: module.ProjectPreviewExtension })));
const publishedDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

type Props = {
  /** Retained catalogues keep their layout/state but cannot own body popups. */
  active?: boolean;
  onEditDescription?: () => void;
  contextHandlers?: ContextTarget['handlers'];
  project: Project;
  creator: Pick<FeedCreator, 'id' | 'name' | 'avatar'>;
  onOpen: () => void;
  onOpenComments?: () => void;
  onOpenCreator?: () => void;
  onWarmCreator?: () => void;
  creatorHref?: string;
  label?: string;
  contentTypeLabel?: string;
  href?: string;
  onCollapse?: () => void;
  className?: string;
  sizes?: string;
  priority?: ImagePriority;
  showCoverLoading?: boolean;
  preferCatalogueThumbnail?: boolean;
  videoCoverAutoplay?: 'active' | 'paused';
  /** Home waits for an actual preview before fitting copy or resolving hidden details. */
  deferDesktopDetails?: boolean;
  /** Explore keeps its artwork and actions inside a fixed card. */
  explorePreview?: boolean;
  /** Shared profile/catalogue artwork uses the Explore overlay and its own menus. */
  cataloguePreview?: boolean;
  allowPdfFallback?: boolean;
  allowVideoFallback?: boolean;
  disabled?: boolean;
  /** Public desktop catalogues omit bookmarking while retaining hover copy. */
  showSave?: boolean;
  showTextTooltips?: boolean;
  showEngagementMetrics?: boolean;
  showCreator?: boolean;
  /** Metadata beneath artwork: MOBILE one–three columns and every WEB density. */
  showMobileMetadata?: boolean;
  showMobileCreator?: boolean;
  /** The browsing surface owns the footer's secondary line, independently of density. */
  metadataSecondary?: 'date' | 'creator' | 'none';
  metrics?: React.ReactNode;
  footerEnd?: React.ReactNode;
  /** Consolidated WEB owner commands belong to the existing metadata popup. */
  desktopOwnerActions?: ProjectPopupAction[];
  editor?: React.ReactNode;
  cover?: React.ReactNode;
  aspectRatio?: number;
  sharedCoverFallback?: boolean;
};

/** Packed artwork and compact metadata share a frame; hover details stay outside row sizing. */
export function ProjectPreviewCard({ active = true, contextHandlers, onEditDescription, project, creator, onOpen, onOpenComments, onOpenCreator, onWarmCreator, creatorHref,
  label = `Open ${project.title}`, contentTypeLabel, href, onCollapse, className = '', sizes, priority = false, showCoverLoading, preferCatalogueThumbnail, videoCoverAutoplay, deferDesktopDetails = false, disabled = false,
  showSave = true, showTextTooltips = true, showEngagementMetrics = true, showCreator = true, showMobileMetadata = false, metadataSecondary = 'date', metrics, footerEnd, desktopOwnerActions, editor, cover, aspectRatio, sharedCoverFallback = false, allowPdfFallback = true, allowVideoFallback = true, explorePreview = false, cataloguePreview = false }: Props) {
  const [popupOpen, setPopupOpen] = useState(false);
  const [explorePointer, setExplorePointer] = useState('none');
  const [measuredCatalogueProjectId, setMeasuredCatalogueProjectId] = useState<string | null>(null);
  const [selection, setSelection] = useState({ projectId: project.id, position: getCataloguePagePosition(project.id) });
  useEffect(() => { if (!active) setPopupOpen(false); }, [active]);
  const isMobile = usePresentation() === 'mobile';
  const deferPreviewText = cataloguePreview || (explorePreview && deferDesktopDetails);
  useEffect(() => {
    setMeasuredCatalogueProjectId(current => deferPreviewText && !isMobile && active && !disabled && current === project.id ? current : null);
  }, [deferPreviewText, isMobile, active, disabled, project.id]);
  const activateCatalogueText = () => {
    if (deferPreviewText && !isMobile && active && !disabled) setMeasuredCatalogueProjectId(current => current === project.id ? current : project.id);
  };
  const fixedPreview = explorePreview || cataloguePreview;
  const showOverlay = (cataloguePreview || (explorePreview && !isMobile)) && active && !disabled;
  // Explicit saved-page/custom artwork keeps its own navigation contract.
  const inlinePages = useInlineProjectPages() && !cover && !disabled;
  const columns = useProjectPreviewColumns();
  const showMobileInfo = (isMobile ? inlinePages || (showMobileMetadata && columns <= 3) : showMobileMetadata) && !cover && !disabled;
  const compactInfo = showMobileInfo && (!isMobile || columns === 2 || columns === 3);
  const showInfoCreator = metadataSecondary === 'creator';
  const publishedDate = showMobileInfo && metadataSecondary === 'date' && project.publishedAt ? new Date(project.publishedAt) : null;
  const publishedLabel = publishedDate && Number.isFinite(publishedDate.getTime()) ? publishedDateFormat.format(publishedDate) : null;
  // On phones artwork opens the work on its first tap. Catalogue details have
  // a separate control through seven columns; denser grids keep artwork clear.
  const preview = useContentPreview(disabled, isMobile || inlinePages ? 0 : 80, isMobile || inlinePages || fixedPreview);
  // An explicit preview opt-in is separate from original-video fallback policy.
  const previewVideo = videoCoverAutoplay && !cover && !disabled && project.coverKind === 'video';
  const playPreviewVideo = previewVideo && active && videoCoverAutoplay === 'active';
  const thumbnailCoverId = previewVideo ? project.coverThumbnail?.sourceAttachmentId : undefined;
  const content = useInlineProjectContent({ project, creatorId: creator.id, enabled: inlinePages || Boolean(playPreviewVideo && thumbnailCoverId), active, hostRef: preview.ref, previewOnly: explorePreview });
  const coverVideo = playPreviewVideo ? (thumbnailCoverId
    ? content.project.attachments?.find(attachment => attachment.id === thumbnailCoverId && attachment.kind === 'video')
    : project.attachments?.find(attachment => attachment.kind === 'video' && videoSources(attachment).includes(project.cover))) : undefined;
  const autoplaySources = previewVideo ? (coverVideo ? videoSources(coverVideo) : playPreviewVideo && !thumbnailCoverId && project.cover ? [project.cover] : []) : undefined;
  const remembered = selection.projectId === project.id ? selection.position : getCataloguePagePosition(project.id);
  const position = normalizeInlineProjectPosition(content.project, remembered, content.metadataComplete);
  useEffect(() => {
    if (!position || !remembered || inlinePositionMatches(position, remembered)) return;
    rememberCataloguePagePosition(project.id, position);
    setSelection({ projectId: project.id, position });
  }, [project.id, position, remembered]);
  const targetHref = href && !cover ? withCataloguePageTarget(href, project.id, position, isMobile ? 'scroll' : 'focused') : href;
  // Attribution belongs to the visible card footer; hover keeps its other actions.
  const showExtensionCreator = showCreator && !showMobileInfo;
  const hasExtension = !fixedPreview && Boolean(showExtensionCreator || metrics || showEngagementMetrics || footerEnd);
  useEffect(() => { if (!preview.expanded) onCollapse?.(); }, [preview.expanded, onCollapse]);
  const openProps = {
    'data-preview-open': '', 'data-project-continuity-surface': '', 'data-project-continuity-id': project.id,
    'data-project-continuity-owner': isMobile ? creator.id : undefined,
    'data-project-continuity-artwork': isMobile && !cover ? getProjectContinuityArtwork(project, sharedCoverFallback) : undefined,
    style: projectContinuityStyle(project.id), onPointerEnter: onWarmCreator, onFocus: onWarmCreator,
    onClick: (event: React.MouseEvent<HTMLElement>) => preview.open(event, () => {
      if (!cover && position) rememberCataloguePagePosition(project.id, position);
      if (isMobile) {
        if (!href || (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey)) {
          beginProjectContinuity(project.id, 'open', event.currentTarget);
        }
        warmProjectDocumentRenderer(project);
      }
      if (!href || (inlinePages && event.currentTarget.tagName !== 'A')) onOpen();
    }),
    'aria-label': label, 'aria-expanded': isMobile || fixedPreview ? undefined : preview.expanded,
    className: 'project-preview-artwork absolute inset-0 block h-full w-full overflow-hidden bg-[var(--surface-sunken)] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]',
  };
  const artwork = <span className="project-preview-image absolute inset-0 block">
    {cover ?? <ProjectCover source={project.cover} thumbnail={project.coverThumbnail} previewSource={getProjectCoverPreview(project)} alt={project.coverAlt} kind={project.coverKind} frame={coverVideo?.metadata?.coverFrame ?? project.coverFrame} pageNumber={project.coverPageNumber} aspectRatio={getProjectAspectRatio(project)} sizes={sizes} priority={priority} showLoadingIndicator={showCoverLoading} preferCatalogueThumbnail={preferCatalogueThumbnail && !isMobile} allowPdfFallback={allowPdfFallback} allowVideoFallback={allowVideoFallback} autoplaySources={autoplaySources} previewSeconds={previewVideo ? 5 : undefined} fallbackAttachments={sharedCoverFallback ? project.attachments : undefined} />}
  </span>;
  const creatorProps = {
    className: 'mobile-project-info-author',
    title: showTextTooltips ? creator.name : undefined,
    'aria-label': `Open ${creator.name}'s profile`,
    onPointerEnter: onWarmCreator,
    onFocus: onWarmCreator,
    onClick: (event: React.MouseEvent<HTMLElement>) => preview.open(event, () => {
      if (explorePreview && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
      if (explorePreview && onOpenCreator) event.preventDefault();
      onOpenCreator?.();
    }),
  };
  const detailsButton = !disabled && (!isMobile || !showMobileMetadata || columns <= 7) && <button type="button" data-ui-shape={showMobileInfo ? 'icon' : inlinePages ? 'capsule' : undefined} data-keep-color=""
    className={showMobileInfo ? 'mobile-project-info-menu' : 'mobile-preview-details focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]'}
    aria-label={`Show details for ${project.title}`} aria-haspopup="dialog" aria-expanded={popupOpen}
    onClick={event => { event.preventDefault(); event.stopPropagation(); setPopupOpen(true); }}><InterfaceIcon icon={MoreHorizontalIcon} size="sm" weight="medium" keepColor /></button>;
  return <article ref={preview.ref} {...preview.events}
    onPointerEnter={event => { if (fixedPreview) setExplorePointer(event.pointerType); if (event.pointerType === 'mouse') activateCatalogueText(); }}
    onPointerDownCapture={event => { preview.events.onPointerDownCapture(event); if (fixedPreview) setExplorePointer(event.pointerType); }}
    onPointerMoveCapture={event => { preview.events.onPointerMoveCapture(event); if (fixedPreview) setExplorePointer(event.pointerType); if (event.pointerType === 'mouse') activateCatalogueText(); }}
    onFocusCapture={event => { preview.events.onFocusCapture(event); if (event.target.matches(':focus-visible')) activateCatalogueText(); }}
    data-project-preview="" data-catalogue-preview={cataloguePreview || undefined} data-explore-pointer={fixedPreview ? explorePointer : undefined} data-explore-hover={showOverlay ? '' : undefined} data-project-hover-grow={!fixedPreview && !isMobile && active && !disabled ? '' : undefined} data-project-card-frame={showMobileInfo ? '' : undefined} data-inline-project-pages={inlinePages || undefined} data-mobile-project-card={isMobile ? '' : undefined} data-expanded={inlinePages || fixedPreview ? false : preview.expanded} data-has-extension={hasExtension} className={`project-preview-card ${showMobileInfo ? 'individual-content-outline ' : ''}relative min-w-0 ${className}`}>
    <div data-packing-base="" className={`project-card-frame ${showMobileInfo ? '' : 'individual-content-outline '}relative w-full`} style={{ aspectRatio: aspectRatio ?? getProjectAspectRatio(project), height: 'var(--project-cover-height, auto)' }}>
      {inlinePages && content.metadataComplete ? <Suspense fallback={targetHref ? <Link to={targetHref} {...openProps}>{artwork}</Link> : <button type="button" {...openProps}>{artwork}</button>}>
        <InlineProjectPages project={content.project} metadataComplete={content.metadataComplete} ownerId={creator.id} active={active} cover={artwork} position={position} href={targetHref} label={label}
          onSelect={next => { rememberCataloguePagePosition(project.id, next); setSelection({ projectId: project.id, position: next }); }}
          onOpen={event => event ? openProps.onClick(event) : onOpen()} />
      </Suspense> : targetHref ? <Link to={targetHref} {...openProps}>{artwork}</Link> : <button type="button" {...openProps}>{artwork}</button>}
      {!isMobile && inlinePages && content.error && <button type="button" data-ui-shape="capsule" className="inline-project-retry" onClick={event => { event.preventDefault(); event.stopPropagation(); content.retry(); }}>Retry loading pages</button>}
      {!fixedPreview && !inlinePages && <ProjectHoverDetails summary={project.summary} href={targetHref} onOpen={(event) => { if(isMobile) { event.preventDefault(); event.stopPropagation(); setPopupOpen(true); } else preview.open(event, href ? () => undefined : onOpen); }} className="project-preview-description" />}
      {showOverlay && <ExploreCardOverlay project={project} showSave={showSave} showCount={!cataloguePreview} minimumTextWidth={cataloguePreview ? 48 : undefined}
        measureText={!deferPreviewText || isMobile || measuredCatalogueProjectId === project.id} />}
      {!showMobileInfo && detailsButton}
      {isMobile && !showMobileInfo && contentTypeLabel && <span className="mobile-feed-content-type">{contentTypeLabel}</span>}
      {editor}
    </div>
    {showMobileInfo && <div data-mobile-project-info="" data-project-card-metadata="" data-project-card-secondary={showInfoCreator ? 'creator' : publishedLabel ? 'date' : 'none'} data-mobile-project-info-creator={showInfoCreator} data-compact={compactInfo || undefined}
      data-single-preview={isMobile && columns === 1 && !inlinePages || undefined} className="mobile-project-info">
      <div className="mobile-project-info-copy min-w-0">
        {cataloguePreview ? <CatalogueProjectTitle title={project.title} showTooltip={showTextTooltips} /> : <h3 className="mobile-project-info-title" title={showTextTooltips ? project.title : undefined}>{project.title}</h3>}
        {(showInfoCreator || publishedLabel) && <p className="mobile-project-info-meta">
          {showInfoCreator && (onOpenCreator && !explorePreview ? <button type="button" {...creatorProps}>{creator.name}</button>
            : <Link to={creatorHref ?? `/p/${creator.id}`} {...creatorProps}>{creator.name}</Link>)}
          {publishedLabel && <time dateTime={project.publishedAt} title={showTextTooltips ? publishedLabel : undefined}>{publishedLabel}</time>}
        </p>}
      </div>
      {detailsButton}
    </div>}
    {active && popupOpen && (explorePreview ? <ExploreProjectPopup project={project} creator={creator} onEditDescription={onEditDescription} contextHandlers={contextHandlers} additionalOwnerActions={!isMobile ? desktopOwnerActions : undefined} onClose={() => setPopupOpen(false)} onOpenComments={onOpenComments} />
      : <MobileProjectPopup project={project} creator={creator} onEditDescription={onEditDescription} contextHandlers={contextHandlers} additionalOwnerActions={!isMobile ? desktopOwnerActions : undefined} onClose={() => setPopupOpen(false)} onOpenComments={onOpenComments} />)}
    {!isMobile && !inlinePages && hasExtension && <Suspense fallback={null}><ProjectPreviewExtension expanded={preview.expanded} creator={creator}
      projectId={project.id} creatorHref={creatorHref} onOpenCreator={onOpenCreator} onWarmCreator={onWarmCreator}
      onOpenComments={onOpenComments} showCreator={showExtensionCreator} showEngagementMetrics={showEngagementMetrics}
      metrics={metrics} footerEnd={footerEnd} deferUntilExpanded={deferDesktopDetails} /></Suspense>}
  </article>;
}
