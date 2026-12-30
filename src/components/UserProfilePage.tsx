import { PUBLIC_ORIGIN } from '../features/citations/publicOrigin';
import { DensitySeparator } from './ui/DensitySeparator';
import { rememberAccount } from '../features/follows/recentAccounts';
import { PortfolioShareLoading } from '../features/sharing/PortfolioSharePreview';
import { DeferredSurface } from './ui/DeferredDialog';
import { ScreenBack, useMobileScreenActive } from '../presentation/mobile/MobileBackNavigation';
import { focusMobileProjectOrigin, noteMobileProfileProject } from '../utils/projectContinuity';
import { observeMobileCatalogueScroll, repairMobileCatalogueScroll } from './profile/mobileCatalogueScroll';
import { EmployerOverview } from '../features/employer/EmployerOverview';
import { useAuth } from '../contexts/AuthContext';
import { JourneyToggle } from '../features/journey/JourneyToggle';
import type { TimelineProjectSource, TimelineReturn } from '../features/journey/desktopTimelineReturn';
import { useJourneySelection } from '../features/journey/useJourneySelection';
import { readLivePortfolio, livePortfolioDismissed } from '../features/publishing/firstProject';
import { Suspense } from 'react';
import { lazyWithMobileRecovery } from './ui/lazyWithMobileRecovery';
import { DeferredSurfaceOwnerContext } from './ui/DeferredSurfaceOwner';
import { PortfolioLiveCard } from '../features/publishing/PortfolioLiveCard';
import { MobileContextButton, useMobileScreenActions, useMobileContextPress } from '../presentation/mobile/MobileContextActions';
import { contextActions, type ContextAction } from '../presentation/mobile/contextActions';
import { ProfileActionsMenu } from './profile/ProfileActionsMenu';
import { useServices } from '../contexts/ServicesContext';
import type { TimelinePair } from '../services/interfaces';
import { portfolioPath } from '../features/sharing/shareModel';
import { copyPublicLink } from '../utils/copyPublicLink';
import { useMenuFocus } from '../hooks/useMenuFocus';
import { SavedChangeNotice } from './ui/SavedChangeNotice';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePresentation } from '../presentation/usePresentation';
import { useMobilePortalPopupSize } from '../presentation/mobile/useMobilePortalPopupSize';
import { useDialogViewport } from '../hooks/useDialogViewport';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { buildPath } from '../app/routes';
import { ArrowLeftIcon, CheckIcon, ClockIcon, GripVerticalIcon, Loader2Icon, MoreHorizontalIcon, MoveIcon, PencilIcon, UserPlusIcon } from 'lucide-react';
import { useFollowRequests } from '../features/follows/useFollowRequests';
import { LoadingSkeleton, EmptyState } from './ui/StateViews';
import type { EngagementKind } from '../types/engagement';
import { CreatorSaveButton } from '../features/library/CreatorSaveButton';
import { PlatformGrid } from './profile/PlatformGrid';
import { JustifiedImageWall, type WallItem } from './profile/JustifiedImageWall';
import type { Profile, ProfileLink, Project } from '../types/domain';
import { canAuthor, needsAccount, type ViewerRole } from '../types/viewer';
import { getProjectAspectRatio } from '../utils/projectPresentation';
import { Button } from './ui/Button';
import { InterfaceIcon } from './ui/InterfaceIcon';
import { ResponsiveImage } from './ui/ResponsiveImage';
import { ProfileAvatar } from './profile/ProfileAvatar';
import { DesktopProfileHeader } from './profile/DesktopProfileHeader';
import { CatalogueProfileHeader } from './profile/CatalogueProfileHeader';
import { useCatalogueHeaderScroll } from './profile/useCatalogueHeaderScroll';
import { CatalogueProfileLinks } from './profile/CatalogueProfileLinks';
import { CatalogueProjectGrid } from './profile/CatalogueProjectGrid';
import { resolveProfileLinks } from '../features/profile/profileLinks';
import { ProjectPreviewCard } from './profile/ProjectPreviewCard';
import { DeleteProjectDialog, ProjectEditorDialog } from '../features/projects/ProjectEditorDialog';
import { useProjectManagement, type ProjectManagement } from '../features/projects/useProjectManagement';
import { useProfileProjectOrder } from '../features/profile/useProfileProjectOrder';
import { useProjectGridDensity } from '../features/profile/useProjectGridDensity';
import { useReorderOutsideTap } from '../features/profile/useReorderOutsideTap';
import { useProfileConnections } from '../features/follows/useProfileConnections';
import { ProfileCollectionGrid } from './profile/ProfileCollectionGrid';
import { ProfileBioSheet } from '../features/profile/ProfileBioSheet';
import './profile/profile-header.css';
import { MobileProfileHeaderDetails } from './profile/MobileProfileHeaderDetails';
import './profile/mobile-visitor-header.css';
import { useProfileModeration } from '../features/profile/useProfileModeration';
import { ProfileModerationDialog } from './profile/ProfileModerationDialog';
const JourneyView = lazyWithMobileRecovery(() => import('../features/journey/JourneyView').then(m => ({ default: m.JourneyView })));
const ThenNowDialog = lazyWithMobileRecovery(() => import('../features/journey/ThenNowDialog').then(m => ({ default: m.ThenNowDialog })));
const StartHereDialog = lazyWithMobileRecovery(() => import('../features/employer/StartHereDialog').then(m => ({default:m.StartHereDialog})));
const ProfileShareDialog = lazyWithMobileRecovery(() => import('../features/sharing/ProfileShareDialog').then(m => ({ default: m.ProfileShareDialog })));

/**
 * A creator's profile overview.
 *
 * Everything on this page resolves from ONE canonical profile record: the
 * identity, the audience figures, the categories, and the work itself. There is
 * no sample catalog and no stand-in identity — a profile that cannot be resolved
 * canonically is never rendered here, so this page cannot show one person's
 * chrome around another person's (or nobody's) work.
 */
type UserProfilePageProps = {
  publishedProjectId?: string;
  revealPublishedProjectId?: string;
  timelineReturn?: TimelineReturn;
  onLeaveTimeline?: () => void;
  /** The canonical record. Read through the profile data boundary, so a saved edit shows immediately. */
  profile: Profile;
  onBack: () => void;
  /** The same portal-list screen used by mobile navigation, for this profile. */
  mobilePortalsView: React.ReactElement;
  /** Keep portal and project content in the same mobile profile workspace. */
  mobileContent?: React.ReactElement;
  mobileContentView?: 'portals' | 'projects';
  /** Selected projects take over the canvas without the profile header. */
  mobileProjectSelected?: boolean;
  mobileProjectIndexOpen?: boolean;
  onMobileViewChange?: (view: ProfileContentView) => void;
  mobileWallScrollMemory?: { read: () => number; save: (top: number) => void };
  /**
   * The viewer's relationship to this profile, and the ONLY permission input this
   * component takes. It previously took `isOwner` alongside this, which meant two
   * sources for one question and the possibility of them disagreeing. Authoring is
   * now derived here with `canAuthor`, and the account gate with `needsAccount`.
   *
   * Presentation only: the service decides what a viewer may actually read or
   * write, and a real backend must enforce that independently.
   */
  viewerRole: ViewerRole;
  /**
   * The resolved follow lifecycle for this profile, owned by `useFollows` above.
   * Absent for a viewer who cannot follow.
   */
  follow?: {
    isFollowing: boolean;
    /** The viewer has asked to follow a private profile and is waiting. */
    isRequested: boolean;
    isResolving: boolean;
    resolveError: string | null;
    isPending: boolean;
    mutationError: string | null;
    onToggle: () => void;
    onRetry: (() => void) | null;
  };
  onSignInRequest?: () => void;
  /** Opens the published project represented by a profile image. */
  onOpenProject: (projectId: string, categoryId: string, options?: { openComments?: boolean; fromTimeline?: boolean; timelineSource?: TimelineProjectSource }) => void;
  onEditProfile?: () => void;
  /** Starts the existing publisher with an owned category as its default. */
  onPublishProject?: () => void;
  onAddJourneyProject?: (year?: number) => void;
  /** Existing Messages entry point, with its normal account gate. */
  onMessage?: () => void;
  /** Stable read-only URL intended for people who do not have an account. */
  shareUrl?: string;
  onBeforeShare?: () => Promise<void>;
  /** Removes application navigation from the public shared profile surface. */
  isSharedView?: boolean;
  /** Creates a category under the title the owner supplies. */
  onAddCategory?: (label: string, iconName?: string) => void;
  /**
   * Opens one activity collection. It is a real destination with its own URL, so
   * this navigates rather than toggling a panel inside this page — which is what
   * it used to do, leaving the collection unlinkable and lost on refresh.
   */
  onOpenActivity?: (kind: EngagementKind) => void;
};
// Cards never grow past this, so fewer columns leaves open canvas rather than
// blowing a single card up to fill the screen.
const MAX_CARD_WIDTH = 300;
const GRID_GAP = 4;

type InlineDescriptionEditor = {
  phase: ProjectManagement['editor']['phase'];
  value: string;
  error: string | null;
  isDirty: boolean;
  isSaving: boolean;
  onChange: (value: string) => void;
  onRetry: () => void;
  onSave: () => Promise<void>;
  onCancel: () => void;
};

function ProfileDescriptionEditor({
  projectTitle,
  editor
}: {
  projectTitle: string;
  editor: InlineDescriptionEditor;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editor.phase !== 'editing') return;
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      textarea?.focus();
      textarea?.setSelectionRange(textarea.value.length, textarea.value.length);
    });
  }, [editor.phase]);

  if (editor.phase === 'loading') {
    return <div role="status" className="absolute inset-0 z-20 flex items-center justify-center rounded-[8px] bg-[var(--control-rest-surface)] text-[12px] font-medium text-[var(--control-text)]">
        <Loader2Icon className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Loading description…
      </div>;
  }

  if (editor.phase === 'load-failed') {
    return <div role="alert" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-[8px] bg-[var(--control-rest-surface)] p-3 text-center text-[12px] text-[var(--control-text)]">
        <p>{editor.error ?? 'This description could not be opened.'}</p>
        <span className="flex items-center gap-2">
          <button type="button" onClick={editor.onRetry} className="shape-compact h-7 bg-[var(--accent-primary)] px-2.5 font-semibold text-[var(--accent-foreground)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Try again</button>
          <button type="button" onClick={editor.onCancel} className="shape-compact h-7 px-2.5 font-semibold hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Cancel</button>
        </span>
      </div>;
  }

  return <form aria-label={`Edit ${projectTitle} description`} onSubmit={(event) => {
    event.preventDefault();
    void editor.onSave();
  }} className="absolute inset-0 z-20 grid grid-rows-[minmax(0,1fr)_auto] gap-2 overflow-hidden rounded-[8px] bg-[var(--control-rest-surface)] p-3 text-[var(--control-text)] ring-2 ring-inset ring-[var(--focus-ring)]">
      <textarea
        ref={textareaRef}
        value={editor.value}
        disabled={editor.isSaving}
        aria-label="Project description"
        aria-invalid={editor.error ? true : undefined}
        onChange={(event) => editor.onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            editor.onCancel();
          }
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            void editor.onSave();
          }
        }}
        className="h-full min-h-0 w-full resize-none overflow-y-auto bg-transparent p-0 text-[12px] font-medium leading-[1.45] text-[var(--accent-text)] outline-none disabled:opacity-70"
      />
      <div className="flex min-w-0 items-center gap-2 border-t border-[var(--control-border)] pt-2 text-[10px] font-semibold">
        {editor.error ? <span role="alert" className="min-w-0 flex-1 truncate text-[var(--status-danger)]" title={editor.error}>{editor.error}</span> : <span aria-hidden="true" className="min-w-0 flex-1" />}
        <button type="button" onClick={editor.onCancel} disabled={editor.isSaving} className="shape-compact h-7 px-2 text-[var(--control-text)] transition-colors hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50">Cancel</button>
        <button type="submit" disabled={!editor.isDirty || editor.isSaving} aria-busy={editor.isSaving || undefined} className="shape-compact inline-flex h-7 items-center gap-1 bg-[var(--accent-primary)] px-2.5 text-[var(--accent-foreground)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50">
          {editor.isSaving ? <Loader2Icon className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <CheckIcon className="h-3 w-3" aria-hidden="true" />}
          {editor.isSaving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>;
}

/**
 * The profile wall stays image-only at rest. Hover and keyboard focus exchange
 * the cover for the project's own summary and canonical engagement totals while
 * preserving the exact frame, click target, and wall geometry.
 */
function ProfileProjectTile({
  active = true,
  project,
  creator,
  isSharedView,
  showMobileMetadata,
  metadataSecondary,
  disabled,
  onOpen,
  onOpenComments,
  showEngagementMetrics,
  cataloguePreview = false,
  descriptionEditor,
  onEditDescription,
  onEditProject,
  onChangeCover,
  onDeleteProject,
  onRepositionPreview,
  onUseInThenNow,
  onUseAsStartHere,
  onReads
}: {
  active?: boolean;
  project: Project;
  creator: Pick<Profile, 'id' | 'name' | 'avatar'>;
  isSharedView: boolean;
  showMobileMetadata: boolean;
  metadataSecondary: 'date' | 'none';
  disabled: boolean;
  onOpen: () => void;
  onOpenComments?: () => void;
  showEngagementMetrics: boolean;
  cataloguePreview?: boolean;
  descriptionEditor?: InlineDescriptionEditor;
  onEditDescription?: () => void;
  onEditProject?: () => void;
  onChangeCover?: () => void;
  onDeleteProject?: () => void;
  onRepositionPreview?: () => void;
  onUseInThenNow?: () => void;
  onUseAsStartHere?: () => void;
  onReads?: () => void;
}) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const showCreator = usePresentation() !== 'mobile';
  const menuRef = useRef<HTMLSpanElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuFocus = useMenuFocus({ open: isMenuOpen, menuRef, triggerRef: menuTriggerRef, onOpen: () => setIsMenuOpen(true), onClose: () => setIsMenuOpen(false) });
  const hasOwnerActions = Boolean(onEditDescription || onEditProject || onRepositionPreview);
  const desktopOwnerActions = showCreator && showMobileMetadata ? [
    { id: 'reads', label: 'Reads', onAction: onReads },
    { id: 'start-here', label: 'Use as Start here', onAction: onUseAsStartHere },
    { id: 'then-now', label: 'Use in Then/Now', onAction: onUseInThenNow },
    { id: 'reposition', label: 'Reposition preview…', onAction: onRepositionPreview },
    { id: 'description', label: 'Edit description…', onAction: onEditDescription },
  ].flatMap(action => action.onAction ? [{ ...action, onAction: action.onAction }] : []) : undefined;
  const runAction = (action: (() => void) | undefined) => {
    setIsMenuOpen(false);
    action?.();
  };

  return <ProjectPreviewCard active={active} onEditDescription={onEditDescription} contextHandlers={{ reads: onReads, startHere: onUseAsStartHere, thenNow: onUseInThenNow, edit: onEditProject, cover: onChangeCover, delete: onDeleteProject }} project={project} creator={creator} onOpen={onOpen} onOpenComments={onOpenComments}
      preferCatalogueThumbnail cataloguePreview={cataloguePreview}
      sharedCoverFallback={isSharedView}
      allowPdfFallback={!isSharedView}
      allowVideoFallback={!isSharedView}
      videoCoverAutoplay={active !== false ? 'active' : 'paused'}
      priority={isSharedView ? 'viewport' : undefined}
      showCreator={showCreator}
      showMobileMetadata={showMobileMetadata}
      desktopOwnerActions={desktopOwnerActions}
      metadataSecondary={metadataSecondary}
      onCollapse={() => setIsMenuOpen(false)}
      disabled={disabled || Boolean(descriptionEditor)} showEngagementMetrics={showEngagementMetrics}
      creatorHref={isSharedView ? buildPath('sharedProfile', { profileId: creator.id }) : buildPath('profile', { profileId: creator.id })}
      sizes="(min-width: 1100px) 24vw, (min-width: 700px) 33vw, 92vw"
      editor={descriptionEditor ? <ProfileDescriptionEditor projectTitle={project.title} editor={descriptionEditor} /> : undefined}
        footerEnd={hasOwnerActions && !descriptionEditor && (!showCreator || !showMobileMetadata) ? <span className="relative inline-flex items-center">
            <button ref={menuTriggerRef} onKeyDown={menuFocus.onTriggerKeyDown} type="button" data-borderless-control="" aria-label={`Edit ${project.title}`} title="Project options" aria-haspopup="menu" aria-expanded={isMenuOpen} onClick={() => setIsMenuOpen((open) => !open)} className="shape-compact inline-flex h-5 w-6 items-center justify-center border-0 bg-transparent p-0 text-[var(--accent-text)] shadow-none focus:outline-none">
              <InterfaceIcon icon={MoreHorizontalIcon} size="sm" weight="medium" />
            </button>
            {isMenuOpen ? <span ref={menuRef} tabIndex={-1} role="menu" aria-label={`Edit ${project.title}`} className="shape-compact absolute bottom-[calc(100%+6px)] right-0 z-40 flex w-48 flex-col overflow-hidden border border-[var(--hairline)] bg-[var(--surface-raised)] p-1 shadow-[var(--shadow-pop)]">
                {onReads && <button type="button" role="menuitem" className="h-10 px-2 text-left text-[13px]" onClick={() => runAction(onReads)}>Reads</button>}
                {onUseAsStartHere && <button type="button" role="menuitem" className="h-10 px-2 text-left text-[13px]" onClick={() => runAction(onUseAsStartHere)}>Use as Start here</button>}
                {onUseInThenNow && <button type="button" role="menuitem" className="h-10 px-2 text-left text-[13px]" onClick={() => runAction(onUseInThenNow)}>Use in Then/Now</button>}
                {onRepositionPreview ? <button type="button" role="menuitem" onClick={() => runAction(onRepositionPreview)} className="flex h-9 w-full items-center gap-2.5 rounded-[6px] px-2 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]">
                    <InterfaceIcon icon={MoveIcon} size="sm" weight="medium" />
                    Reposition preview…
                  </button> : null}
                {onEditDescription ? <button type="button" role="menuitem" onClick={() => runAction(onEditDescription)} className="flex h-9 w-full items-center gap-2.5 rounded-[6px] px-2 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]">
                    <InterfaceIcon icon={PencilIcon} size="sm" weight="medium" />
                    Edit description…
                  </button> : null}
                {onEditProject ? <button type="button" role="menuitem" onClick={() => runAction(onEditProject)} className="flex h-9 w-full items-center gap-2.5 rounded-[6px] px-2 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]">
                    <InterfaceIcon icon={PencilIcon} size="sm" weight="medium" />
                    Edit project…
                  </button> : null}
              </span> : null}
          </span> : undefined}
    />;
}

function ProfileIdentityAndLinks({
  profile,
  displayName,
  links,
  showLinks = true,
  avatarPriority = false,
  onOpenBio,
  profileView,
  summaryCounts,
  nameActions,
  collapseControls = false,
}: {
  profile: Profile;
  displayName: string;
  links: ProfileLink[];
  showLinks?: boolean;
  avatarPriority?: boolean;
  onOpenBio?: () => void;
  profileView?: React.ReactNode;
  nameActions?: React.ReactNode;
  collapseControls?: boolean;
  summaryCounts?: { projectCount: number; portalCount: number; showPortalCount: boolean; followers: string | null; following: string | null; expanded: boolean; canViewConnections: boolean; activeView: ProfileContentView; onSelect: (view: ProfileContentView) => void; disabled: boolean };
}) {
  const heading = <h1 className="cdx-panel-title min-w-0 truncate font-semibold text-[var(--text-primary)]" title={displayName}>{displayName}</h1>;
  return <div className="profile-identity-and-links flex w-full min-w-0 flex-wrap items-start gap-x-6 gap-y-3">
      <div className="profile-identity-main flex min-w-0 max-w-full items-center gap-2.5">
        <ProfileAvatar key={profile.id} name={displayName} avatar={profile.avatar} size="profile" priority={avatarPriority} />
        <div className="profile-identity-copy flex min-w-0 flex-col justify-center">
          {nameActions ? <div className="profile-identity-name-row">{heading}{nameActions}</div> : heading}
          {profile.location && <p className="mt-0.5 truncate text-[12px] font-medium leading-[1.2] text-[var(--text-secondary)]" title={profile.location}>{profile.location}</p>}
          {profileView && <div className="profile-identity-view" data-mobile-profile-tabs-viewport={collapseControls ? '' : undefined}>
            {collapseControls ? <div data-mobile-profile-tabs-content="">{profileView}</div> : profileView}
          </div>}
          {summaryCounts && <ProfileStats {...summaryCounts} compact={!summaryCounts.expanded} />}
        </div>
      </div>
      {showLinks && <div className="min-w-0 flex-1 self-center">
        {links.length > 0 || onOpenBio ? <PlatformGrid links={links} profileName={displayName} onOpenBio={onOpenBio} /> : null}
      </div>}
    </div>;
}

type ProfileContentView = 'projects' | 'portals' | 'followers' | 'following';

function ProfileStats({
  projectCount,
  portalCount,
  showPortalCount,
  followers,
  following,
  activeView,
  onSelect,
  disabled,
  compact = false,
  canViewConnections = false,
}: {
  compact?: boolean;
  canViewConnections?: boolean;
  projectCount: number;
  portalCount: number;
  showPortalCount: boolean;
  followers: string | null;
  following: string | null;
  activeView: ProfileContentView;
  onSelect: (view: ProfileContentView) => void;
  disabled: boolean;
}) {
  const views = [
    { id: 'projects', count: projectCount, label: projectCount === 1 ? 'project' : 'projects' },
    { id: 'portals', count: portalCount, label: portalCount === 1 ? 'portal' : 'portals' },
    { id: 'followers', count: followers ?? '—', label: 'followers' },
    { id: 'following', count: following ?? '—', label: 'following' },
  ] as const;
  return <div role="group" aria-label="Profile content" className="profile-summary-counts">
    {views.filter(view => view.id === 'portals' ? showPortalCount : !compact || view.id === 'projects').map((view, index) => <React.Fragment key={view.id}>
      {index > 0 && <span className="profile-count-separator" aria-hidden="true">·</span>}
      {!canViewConnections && (view.id === 'followers' || view.id === 'following') ? <span className="profile-count-control">
      <span className="font-semibold tabular-nums">{view.count}</span> {view.label}
    </span> : <button type="button" aria-pressed={activeView === view.id} aria-controls="profile-content" disabled={disabled} onClick={() => onSelect(view.id)} className="profile-count-control">
      <span className="font-semibold tabular-nums">{view.count}</span> {view.label}
    </button>}
    </React.Fragment>)}
  </div>;
}

export function UserProfilePage({
  onBack,
  profile,
  publishedProjectId,
  revealPublishedProjectId,
  timelineReturn,
  onLeaveTimeline,
  mobilePortalsView,
  mobileContent,
  mobileContentView,
  mobileProjectSelected = false,
  mobileProjectIndexOpen = false,
  onMobileViewChange,
  mobileWallScrollMemory,
  viewerRole,
  follow,
  onSignInRequest,
  onOpenProject,
  onEditProfile,
  onPublishProject,
  onAddJourneyProject,
  onMessage,
  shareUrl,
  onBeforeShare,
  isSharedView = false
}: UserProfilePageProps) {
  const [timelineToolbarHost,setTimelineToolbarHost] = useState<HTMLDivElement|null>(null);
  const [desktopHeaderCompact, setDesktopHeaderCompact] = useState(false);
  const isMobile = usePresentation() === 'mobile';
  const mobilePortalTab = isMobile && !isSharedView;
  const webProfileHeader = !isMobile && !isSharedView && !mobileContent;
  const screenActive = useMobileScreenActive();
  const [searchParams, setSearchParams] = useSearchParams();
  const showsOwnerTools = canAuthor(viewerRole) && !isSharedView;
  const mobileVisitorHeader = isMobile && !showsOwnerTools && !isSharedView;
  const webVisitorHeader = webProfileHeader && !showsOwnerTools;
  const expandedDesktopActions = webProfileHeader && !webVisitorHeader;
  const auth = useAuth();
  const journey = useJourneySelection(profile.id, auth.viewerProfileId, false, Boolean(timelineReturn));
  const selectJourneyView = (view: 'portfolio' | 'journey') => {
    if (webProfileHeader && view !== journey.view) catalogueScroll.prepareViewChange();
    if (view === 'portfolio') onLeaveTimeline?.();
    journey.select(view);
  };
  const [pairSelection, setPairSelection] = useState<string | null>(null);
  const [pairEdit, setPairEdit] = useState<{ profileId: string; pair: TimelinePair } | null>(null);
  const editingPair = isMobile && pairEdit?.profileId === profile.id ? pairEdit.pair : undefined;
  const startHereId = showsOwnerTools ? searchParams.get('startHere') : null;
  const startHereSelection = profile.projects.find(project => project.id === startHereId);
  const closeStartHere = () => setSearchParams(previous => {const next = new URLSearchParams(previous);next.delete('startHere');return next;},{replace:true});
  const requestedPair = showsOwnerTools ? searchParams.get('journeyPair') : null;
  const pairOpen = editingPair || pairSelection !== null || Boolean(requestedPair && profile.projects.some(p => p.id === requestedPair));
  const closePair = () => {
    setPairEdit(null);
    setPairSelection(null);
    if (requestedPair) setSearchParams(previous => { const next = new URLSearchParams(previous); next.delete('journeyPair'); return next; }, { replace: true });
  };
  const requestedView = searchParams.get('view');
  const activeView: ProfileContentView = isMobile && mobileContent && mobileContentView ? mobileContentView : ((isMobile && requestedView === 'portals') || (!isSharedView && auth.isAuthenticated && (requestedView === 'followers' || requestedView === 'following'))) ? requestedView : 'projects';
  const isJourney = journey.view === 'journey' && activeView === 'projects' && !mobileContent;
  const setActiveView = (view: ProfileContentView) => {
    if (webProfileHeader && view !== activeView) catalogueScroll.prepareViewChange();
    if (isMobile && onMobileViewChange) {
      onMobileViewChange(view);
      return;
    }
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (view === 'projects') next.delete('view');
      else next.set('view', view);
      return next;
    }, { replace: !(isMobile && view === 'portals') });
  };
  const selectProfileContent = (view: ProfileContentView) => {
    if (webProfileHeader && view === 'projects') selectJourneyView('portfolio');
    setActiveView(view);
  };
  // This page renders portfolio media from canonical projects and nothing else.
  // It used to keep its own list of picked image files as object URLs and show
  // them as tiles beside the real work — a second, parallel way for media to
  // reach a profile that bypassed projects, publishing, and the media services
  // entirely, and that vanished on reload. Media now enters only through the
  // publishing flow.
  const density = useProjectGridDensity(profile, showsOwnerTools && !isSharedView && !webProfileHeader, isSharedView ? 'public-catalogue' : 'profile');
  const columnsPerRow = webProfileHeader ? 5 : density.columns;
  const projectManagement = useProjectManagement(showsOwnerTools ? profile.id : null);
  const [isReorderingProjects, setIsReorderingProjects] = useState(false);
  const profilePageRef = useRef<HTMLDivElement>(null);
  const catalogueHeaderRef = useRef<HTMLDivElement>(null);
  const catalogueContentRef = useRef<HTMLElement>(null);
  const catalogueScroll = useCatalogueHeaderScroll({ profileRef: profilePageRef, headerRef: catalogueHeaderRef,
    contentRef: catalogueContentRef, enabled: webProfileHeader && screenActive,
    scope: `${profile.id}:${auth.user?.id ?? 'guest'}`, viewKey: `${activeView}:${journey.view}` });
  // AppPresentation owns the shared header material in both presentations.
  const mobileWallScroll = useRef({ profileId: profile.id, top: 0 });
  if (mobileWallScroll.current.profileId !== profile.id) mobileWallScroll.current = { profileId: profile.id, top: 0 };
  const finishingReorder = useRef(false);
  /*
   * Requests to follow the SIGNED-IN viewer's own profile. Read here rather than
   * per-visit: it is the viewer's inbox, so it is only ever shown on their own
   * profile — never while looking at someone else's.
   */
  const followRequests = useFollowRequests();
  const connections = useProfileConnections(profile.id, activeView === 'followers' || activeView === 'following' ? activeView : null, followRequests.count + (follow?.isFollowing ? 1 : 0));
  const canViewConnections = showsOwnerTools || (!isSharedView && auth.isAuthenticated && (!profile.isPrivate || connections.counts.canViewConnections === true));
  const [isRequestsOpen, setIsRequestsOpen] = useState(false);
  const [webToolsOpen, setIsMobileToolsOpen] = useState(false);
  const usesWebProfileActions = !isMobile && showsOwnerTools && !isSharedView;
  const [webProfileActionsOpen, setWebProfileActionsOpen] = useState(false);
  const [webProfileActionError, setWebProfileActionError] = useState('');
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileOptionsRef = useRef<HTMLButtonElement>(null);
  const profileMenuId = useId();
  const profileMenuOpen = usesWebProfileActions && webProfileHeader && screenActive && webProfileActionsOpen;
  const closeProfileMenu = useCallback(() => setWebProfileActionsOpen(false), []);
  const openProfileMenu = () => { setWebProfileActionError(''); setWebProfileActionsOpen(true); };
  const profileMenuFocus = useMenuFocus({
    open: profileMenuOpen, triggerRef: profileOptionsRef, menuRef: profileMenuRef,
    onOpen: openProfileMenu, onClose: closeProfileMenu,
  });
  const profileActionScope = `${profile.id}:${isMobile}:${showsOwnerTools}`;
  const profileActionScopeRef = useRef(profileActionScope);
  profileActionScopeRef.current = profileActionScope;
  const isMobileToolsOpen = isMobile || webProfileHeader || usesWebProfileActions || webToolsOpen;
  const [isBioOpen, setIsBioOpen] = useState(false);
  useEffect(() => { setIsMobileToolsOpen(false); setIsBioOpen(false); }, [profile.id]);
  useEffect(() => { setWebProfileActionsOpen(false); setWebProfileActionError(''); }, [profile.id, isMobile, showsOwnerTools, webProfileHeader, screenActive]);
  // A creator does not follow themselves, and a guest is told an account is
  // needed rather than shown a control that quietly fails.
  const showsVisitorRelationships = !isJourney || mobileVisitorHeader;
  const showsFollow = showsVisitorRelationships && !isSharedView && viewerRole === 'visitor';
  const showsSignInToFollow = showsVisitorRelationships && !isSharedView && needsAccount(viewerRole);
  const displayName = profile.name;
  const profileLinks = useMemo(() => resolveProfileLinks(profile.links, profile.socialLinks)
    .filter(link => !(showsOwnerTools && link.action === 'message')),
  [profile.links, profile.socialLinks, showsOwnerTools]);

  // Read straight off the record, so the figure states how much work exists
  // rather than how many tiles happen to be rendered below it.
  const projectCount = profile.projects.length;
  /* Only canonical, published projects contribute media to this profile. A new
   * profile therefore starts empty, and no seeded photograph can appear under
   * somebody's identity. */
  const cardProjects = useMemo(() => isSharedView ? profile.projects : profile.projects.filter((project) => Boolean(project.cover)), [isSharedView, profile.projects]);
  const projectOrder = useProfileProjectOrder(
    showsOwnerTools && !isSharedView ? profile.id : null,
    cardProjects,
    showsOwnerTools && !isSharedView
  );
  const orderedCardProjects = useMemo(() => {
    const projectsById = new Map(cardProjects.map((project) => [project.id, project]));
    const order = isMobile ? [...projectOrder.order, ...cardProjects.map(project => project.id).filter(id => !projectOrder.order.includes(id))] : projectOrder.order;
    return order
      .map((projectId) => projectsById.get(projectId))
      .filter((project): project is Project => Boolean(project));
  }, [cardProjects, projectOrder.order, isMobile]);
  const navigate = useNavigate();
  const profileLocation = useLocation();
  const connectionOrigin = searchParams.get('fromConnections');
  const searchOrigin = searchParams.get('fromSearch');
  const searchReturn = searchOrigin && /^\/search(?:\?|$)/.test(searchOrigin) ? searchOrigin : null;
  const connectionList = searchParams.get('connectionList');
  const showConnectionBack = (isMobile || webVisitorHeader) && Boolean(connectionOrigin) && (connectionList === 'followers' || connectionList === 'following');
  const backToConnections = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else if (connectionOrigin) navigate(`${buildPath(isSharedView ? 'sharedProfile' : 'profile', { profileId: connectionOrigin })}?view=${connectionList}`, { replace: true });
  };
  const canDismissMobileProfile = isMobile && !isSharedView && !mobileContent && !isReorderingProjects && !(showsOwnerTools && profileLocation.state?.profileFromDock === true) && (Boolean(searchReturn) || showConnectionBack || !showsOwnerTools);
  const dismissProfile = () => {
    if (showConnectionBack) backToConnections();
    else if (searchReturn) { if ((window.history.state?.idx ?? 0) > 0) navigate(-1); else navigate(searchReturn, { replace: true }); }
    else onBack();
  };

  const showsMobileReorder = !isJourney && showsOwnerTools && !isSharedView && activeView === 'projects' && !mobileContent;
  const canReorderProjects = orderedCardProjects.length > 1 && !projectOrder.isSaving && projectManagement.editor.projectId === null;
  const startReordering = () => {
    if (!showsMobileReorder || !canReorderProjects) return;
    projectOrder.reset();
    setIsReorderingProjects(true);
    setIsMobileToolsOpen(false);
  };
  const [shareOpen, setShareOpen] = useState(false);
  const [shareAuto, setShareAuto] = useState(false);
  const shareReturn = useRef(false);
  const mobileShareOpen = isMobile && !mobileVisitorHeader && (shareOpen || searchParams.get('share') === 'portfolio');
  const openShare = () => {
    if (mobileVisitorHeader) return;
    if (!isMobile) { setShareOpen(true); return; }
    shareReturn.current = true;
    setSearchParams(previous => { const next = new URLSearchParams(previous); next.set('share', 'portfolio'); return next; });
  };
  const closeShare = () => {
    setShareOpen(false); setShareAuto(false);
    if (searchParams.get('share') !== 'portfolio') return;
    if (shareReturn.current) { shareReturn.current = false; navigate(-1); }
    else setSearchParams(previous => { const next = new URLSearchParams(previous); next.delete('share'); return next; }, { replace: true });
  };
  const offeredHandle = useRef<string | null>(null);
  useEffect(() => {
    if (!isMobile || !showsOwnerTools || profile.isPrivate || offeredHandle.current === profile.id || livePortfolioDismissed(profile.id) || !(readLivePortfolio(profile.id) || publishedProjectId)) return;
    try { if (localStorage.getItem(`portalink.handle-intro:${profile.id}`) === '1') return; } catch { /* Optional convenience. */ }
    offeredHandle.current = profile.id;
    if (!revealPublishedProjectId) { setShareAuto(true); setShareOpen(true); }
  }, [isMobile, showsOwnerTools, profile.id, profile.isPrivate, publishedProjectId, revealPublishedProjectId]);
  const publicProfileLocation = new URL(shareUrl ?? buildPath('sharedProfile', { profileId: profile.id }), PUBLIC_ORIGIN);
  const publicProfileUrl = `${PUBLIC_ORIGIN}${publicProfileLocation.pathname}${publicProfileLocation.search}${publicProfileLocation.hash}`;
  const { profiles: profileServices, messaging: profileMessaging } = useServices();
  const nestedMobileContent = mobileContent ?? (isMobile && !isSharedView && activeView === 'portals' ? mobilePortalsView : undefined);
  const moderation = useProfileModeration({
    enabled: mobileVisitorHeader && screenActive && !mobileProjectSelected && !nestedMobileContent && !needsAccount(viewerRole),
    profileId: profile.id, accountId: auth.user?.id ?? null, viewerProfileId: auth.viewerProfileId ?? null,
    profiles: profileServices, messaging: profileMessaging,
  });
  const readsNavigate = useNavigate();
  const prepareProfileLink = async () => {
    await onBeforeShare?.();
    const address = await profileServices.getShareAddress?.(profile.id);
    if (showsOwnerTools && address?.handle) await profileServices.markHandleShared?.(profile.id, address.handle);
    return address?.handle ? new URL(portfolioPath(profile.id, address.handle), PUBLIC_ORIGIN).href : publicProfileUrl;
  };
  const profileActions = contextActions('profile', { signedIn: !needsAccount(viewerRole), owner: showsOwnerTools }, { title: showsOwnerTools ? 'Your profile' : profile.name, handlers: {
    editProfile: onEditProfile, newProject: onPublishProject,
    thenNow: showsOwnerTools && isJourney ? () => setPairSelection('') : undefined,
    share: !mobileVisitorHeader && !profile.isPrivate ? openShare : undefined,
    copy: !mobileVisitorHeader && !profile.isPrivate ? async () => copyPublicLink(await prepareProfileLink()) : undefined,
    block: moderation.canBlock ? moderation.openBlock : undefined,
    report: moderation.canReport ? moderation.openReport : undefined,
    signIn: mobileVisitorHeader && needsAccount(viewerRole) ? onSignInRequest : undefined,
    reorder: showsMobileReorder && canReorderProjects ? startReordering : undefined,
    insights: () => navigate(buildPath('insights')), settings: () => navigate(buildPath('controlCenter')),
    follow: !isJourney && showsFollow && follow && !follow.isResolving && !follow.isPending && !follow.resolveError ? follow.onToggle : undefined,
    message: (isMobile || webVisitorHeader) && !showsOwnerTools ? undefined : onMessage,
  }, labels: { thenNow: 'Choose a Then/Now pair', share: showsOwnerTools ? 'Share link' : 'Share', follow: follow?.isFollowing ? 'Unfollow' : follow?.isRequested ? 'Cancel request' : 'Follow',
    block: moderation.blocked ? 'Unblock user' : 'Block user', report: 'Report user', signIn: 'Sign in to block or report' } });
  const runWebProfileAction = async (selected: ContextAction) => {
    const action = [...profileActions.primary, ...profileActions.groups.flat()].find(item => item.id === selected.id);
    if (selected.id === 'copy') {
      if (!action) return false;
      await action.run();
      return profileActionScopeRef.current === profileActionScope;
    }
    // Dismiss the menu before transferring focus to an editor or share dialog.
    flushSync(() => { setWebProfileActionsOpen(false); setWebProfileActionError(''); });
    if (!action) return;
    const failed = (error: unknown) => {
      if (profileActionScopeRef.current === profileActionScope) setWebProfileActionError(error instanceof Error ? error.message : 'This action could not be completed. Please try again.');
    };
    try { Promise.resolve(action.run()).catch(failed); } catch (error) { failed(error); }
  };
  // The inline visitor menu uses the same capability-filtered mobile action sheet.
  const hasProfileActions = profileActions.primary.length > 0 || profileActions.groups.some(group => group.length > 0);
  const canOpenProfileActions = !webVisitorHeader && (!isMobile || showsOwnerTools || (mobileVisitorHeader && hasProfileActions)) && (!isJourney || showsOwnerTools || hasProfileActions);
  useMobileScreenActions(!isSharedView && !mobileProjectSelected && canOpenProfileActions ? profileActions : null);
  const profilePress = useMobileContextPress(!isSharedView && canOpenProfileActions ? profileActions : null, true);
  const finishReordering = async () => {
    if (finishingReorder.current || projectOrder.isSaving) return;
    finishingReorder.current = true;
    try {
      const saved = await (projectOrder.saveError ? projectOrder.retry() : projectOrder.commit());
      if (saved) setIsReorderingProjects(false);
    } finally {
      finishingReorder.current = false;
    }
  };
  const cancelReordering = () => {
    projectOrder.reset();
    projectOrder.dismissError();
    setIsReorderingProjects(false);
  };
  useReorderOutsideTap(isMobile && showsOwnerTools && !isSharedView && isReorderingProjects, profilePageRef, () => { void finishReordering(); });
  const imageryCells: WallItem[] = useMemo(() => orderedCardProjects.map((project) => ({
    key: project.id,
    ratio: getProjectAspectRatio(project),
    content: <div className="relative w-full">
          <ProfileProjectTile
            active={!isMobile || (screenActive && !mobileProjectSelected)}
            project={project}
            creator={profile}
            isSharedView={isSharedView}
            cataloguePreview={webProfileHeader}
            showMobileMetadata
            metadataSecondary={webProfileHeader || auth.viewerProfileId === profile.id ? 'date' : 'none'}
            disabled={isReorderingProjects}
            onOpen={() => onOpenProject(project.id, project.categoryId)}
            onOpenComments={!isSharedView ? () => onOpenProject(project.id, project.categoryId, { openComments: true }) : undefined}
            showEngagementMetrics={!isSharedView && !webProfileHeader}
            descriptionEditor={projectManagement.editor.projectId === project.id && projectManagement.editor.mode === 'description' ? {
              phase: projectManagement.editor.phase,
              value: projectManagement.editor.metadata.summary,
              error: projectManagement.editor.fieldErrors.summary ?? projectManagement.editor.failure?.message ?? projectManagement.editor.loadError,
              isDirty: projectManagement.editor.isDirty,
              isSaving: projectManagement.editor.isSaving,
              onChange: (value) => projectManagement.editor.setField('summary', value),
              onRetry: projectManagement.editor.retryLoad,
              onSave: async () => {
                const outcome = await projectManagement.editor.save();
                if (outcome === null) await projectManagement.editor.close();
              },
              onCancel: () => { void projectManagement.editor.close(); }
            } : undefined}
            onEditDescription={showsOwnerTools && !isSharedView && !isReorderingProjects && projectManagement.editor.projectId === null ? () => projectManagement.editor.open(project.id, 'description') : undefined}
            onReads={showsOwnerTools && !isSharedView ? () => readsNavigate(`/insights?project=${project.id}`) : undefined}
            onUseAsStartHere={showsOwnerTools && project.isPubliclyVisible !== false ? () => setSearchParams(previous => {const next = new URLSearchParams(previous); next.set('startHere',project.id);return next;}) : undefined}
            onUseInThenNow={showsOwnerTools && project.isPubliclyVisible !== false ? () => setPairSelection(project.id) : undefined}
            onEditProject={showsOwnerTools && !isSharedView && !isReorderingProjects && projectManagement.editor.projectId === null ? () => projectManagement.editor.open(project.id) : undefined}
            onChangeCover={showsOwnerTools && !isSharedView && !isReorderingProjects && projectManagement.editor.projectId === null ? () => projectManagement.editor.open(project.id, 'files') : undefined}
            onDeleteProject={showsOwnerTools && !isSharedView && !isReorderingProjects ? () => projectManagement.deletion.request(project.id) : undefined}
            onRepositionPreview={project.cover && showsOwnerTools && !isSharedView && !isReorderingProjects && projectManagement.editor.projectId === null ? () => projectManagement.editor.open(project.id, 'cover') : undefined}
          />
        </div>
  })), [orderedCardProjects, profile, onOpenProject, isSharedView, showsOwnerTools, isReorderingProjects, projectManagement.editor, projectManagement.deletion, setSearchParams, readsNavigate, isMobile, screenActive, mobileProjectSelected, auth.viewerProfileId, webProfileHeader]);
  useEffect(() => {
    if (!isSharedView && !showsOwnerTools) rememberAccount(auth.user?.id, { id: profile.id, name: profile.name, avatar: profile.avatar, kind: '', location: profile.location });
  }, [auth.user?.id, isSharedView, showsOwnerTools, profile.id, profile.name, profile.avatar, profile.location]);
  const followers = connections.counts.followers?.toLocaleString() ?? null;
  const following = connections.counts.following?.toLocaleString() ?? null;
  // Every region of the page — toolbar, identity, and wall — now sits on the
  // same 8px edge, so their left and right boundaries agree and the page uses
  // the whole area rather than holding a margin the wall no longer keeps.
  // A genuinely sparse row keeps its card cap so one item doesn't balloon to
  // fill the page. A full row of the chosen column count expands evenly into
  // whatever width the shell currently has.
  const fitsInOneRow = imageryCells.length < columnsPerRow;
  const gridWidth = fitsInOneRow ? columnsPerRow * MAX_CARD_WIDTH + (columnsPerRow - 1) * GRID_GAP : undefined;
  const mobilePortalOverlay = isMobile && activeView === 'portals' ? nestedMobileContent : undefined;
  const portalOverlayRef = useDialogViewport(Boolean(mobilePortalOverlay));
  const closePortalsRef = useRef(() => setActiveView('projects'));
  closePortalsRef.current = () => setActiveView('projects');
  const hasMobilePortalOverlay = Boolean(mobilePortalOverlay);
  const mobilePortalsOpen = mobilePortalTab && (hasMobilePortalOverlay || mobileProjectIndexOpen);
  useMobilePortalPopupSize(profilePageRef, portalOverlayRef, hasMobilePortalOverlay);
  useEffect(() => {
    if (!hasMobilePortalOverlay) return;
    let press: { x: number; y: number; outside: boolean } | null = null;
    const inside = (target: EventTarget | null) => !(target instanceof Element)
      || Boolean(portalOverlayRef.current?.querySelector('.mobile-portals-page')?.contains(target))
      || Boolean(target.closest('[data-mobile-portal-menu], .modal-scrim'));
    const down = (event: PointerEvent) => {
      press = { x: event.clientX, y: event.clientY, outside: event.isPrimary && event.button === 0 && !inside(event.target) };
    };
    const move = (event: PointerEvent) => {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) press.outside = false;
    };
    const cancel = () => { press = null; };
    const click = (event: MouseEvent) => {
      const isOutsideTap = event.detail === 0 || press?.outside;
      press = null;
      if (inside(event.target) || !portalOverlayRef.current || portalOverlayRef.current.closest('[inert], [aria-hidden="true"]')) return;
      // The whole screen dismisses, including the profile header and dock.
      // Consume the tap so it cannot also open content or reopen the chooser.
      event.preventDefault();
      event.stopPropagation();
      if (isOutsideTap) closePortalsRef.current();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointercancel', cancel, true);
    document.addEventListener('click', click, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointercancel', cancel, true);
      document.removeEventListener('click', click, true);
    };
  }, [hasMobilePortalOverlay, portalOverlayRef]);
  const isMobileWall = !isJourney && isMobile && (activeView === 'projects' || (activeView === 'portals' && Boolean(mobilePortalOverlay))) && (!nestedMobileContent || Boolean(mobilePortalOverlay));
  const wallMemoryRef = useRef(mobileWallScrollMemory);
  wallMemoryRef.current = mobileWallScrollMemory;
  useEffect(() => {
    if (isMobile && screenActive && mobileProjectSelected) noteMobileProfileProject(profile.id);
    if (!isMobileWall || !screenActive) return;
    const frame = requestAnimationFrame(() => {
      if (!profilePageRef.current || profilePageRef.current.closest('.screen-exit')) return;
      window.scrollTo({ top: wallMemoryRef.current?.read() ?? mobileWallScroll.current.top, behavior: 'auto' });
      repairMobileCatalogueScroll(profilePageRef.current);
      focusMobileProjectOrigin(profilePageRef.current, profile.id);
    });
    const stopLayoutRepair = observeMobileCatalogueScroll(profilePageRef.current);
    const remember = () => {
      if (profilePageRef.current?.closest('.screen-exit')) return;
      mobileWallScroll.current.top = window.scrollY;
      wallMemoryRef.current?.save(window.scrollY);
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => { cancelAnimationFrame(frame); stopLayoutRepair(); window.removeEventListener('scroll', remember); };
  }, [isMobileWall, profile.id, screenActive, isMobile, mobileProjectSelected]);

  const revealedProject = useRef<string | null>(null);
  useEffect(() => {
    if (!revealPublishedProjectId || revealedProject.current === revealPublishedProjectId || !screenActive
      || !isMobile || !showsOwnerTools || activeView !== 'projects' || mobileContent || mobileShareOpen) return;
    if (isJourney) { journey.select('portfolio'); return; }
    if (!orderedCardProjects.some(project => project.id === revealPublishedProjectId)) return;
    const wall = profilePageRef.current?.querySelector('.mobile-profile-wall:not([hidden])');
    if (!wall || wall.closest('[inert], [aria-hidden="true"], .screen-exit')) return;
    // The wall measures its width before adding tiles, even with cached profile data.
    let frame = 0;
    const reveal = () => {
      const tile = Array.from(wall.querySelectorAll<HTMLElement>('[data-preview-open][data-project-continuity-id]'))
        .find(element => element.dataset.projectContinuityId === revealPublishedProjectId);
      if (!tile?.getClientRects().length) return;
      observer.disconnect();
      revealedProject.current = revealPublishedProjectId;
      tile.scrollIntoView({ block: 'center', behavior: 'instant' });
      tile.focus({ preventScroll: true });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reveal);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(wall, { childList: true, subtree: true });
    schedule();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [activeView, isJourney, isMobile, journey, mobileContent, mobileShareOpen, orderedCardProjects, revealPublishedProjectId, screenActive, showsOwnerTools]);

  const isWebWorkspace = !isMobile && Boolean(mobileContent);
  const isMobileProject = isMobile && Boolean(mobileContent) && mobileProjectSelected;
  const mobileCatalogueSpacing = isMobile && !isSharedView && !mobileContent && !mobileProjectSelected && activeView === 'projects' && !isJourney;
  const profileControlsDisabled = isReorderingProjects || projectManagement.editor.projectId !== null;
  const profileView = <JourneyToggle view={isJourney ? 'journey' : 'portfolio'} disabled={profileControlsDisabled} portalsOpen={isMobile && mobilePortalsOpen}
    portalsButton={mobilePortalTab && <button type="button" aria-haspopup="dialog" aria-expanded={mobilePortalsOpen} disabled={profileControlsDisabled} onClick={() => selectProfileContent('portals')}>Portals</button>}
    onChange={view => { selectJourneyView(view); if (isMobile || activeView !== 'projects' || requestedView === 'portals') setActiveView('projects'); }} />;
  const visitorActions = showsVisitorRelationships && !isSharedView && !showsOwnerTools ? <div data-profile-visitor-actions="" style={{ display: isMobileToolsOpen ? undefined : 'none' }} className="side-panel-control-row ml-auto min-w-0 max-w-full flex-wrap justify-end">
    {/* A signed-in visitor can follow. A guest is told plainly that this
       needs an account rather than being shown a control that silently
       fails, and reading the work stays open either way. */}
    {/* The control appears once the service has answered, and is withheld
       if that read failed — a button that cannot state the truth about
       whether the viewer follows this creator is worse than none. While a
       change is in flight it is disabled, so one press cannot become two
       requests, and the label keeps showing the last confirmed state
       rather than a state the service has not agreed to. */}
    {showsFollow && follow && !follow.resolveError && <span className="side-panel-control-row">
        {/* Following is the SELECTED state, so it is the one that carries
         the accent — the accent belongs to selected controls. It read
         the other way round before, which meant the button was loudest
         when nothing had been chosen. The label and `aria-pressed`
         change with it, so the state never rests on colour alone. */}
        {/* A private profile is followed by REQUEST, so the control has
         three confirmed states, not two. Requested is a waiting state
         rather than a granted one, so it stays neutral with a clock —
         only a confirmed follow earns the accent — and pressing it
         withdraws the request instead of asking a second time. */}
        <button data-profile-follow={follow.isFollowing ? 'following' : ''} type="button" onClick={follow.onToggle} disabled={follow.isResolving || follow.isPending} aria-pressed={follow.isFollowing || follow.isRequested} aria-busy={follow.isPending || undefined} aria-label={follow.isFollowing ? `Unfollow ${displayName}` : follow.isRequested ? `Withdraw your follow request to ${displayName}` : profile.isPrivate ? `Request to follow ${displayName}` : `Follow ${displayName}`} className={`side-panel-primary-control side-panel-control-row px-3.5 text-[11px] font-semibold transition-colors duration-[var(--m-fast)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-60 ${follow.isFollowing ? 'border border-transparent bg-[var(--accent-primary)] text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)]' : 'border border-[var(--hairline-strong)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'}`}>
          {follow.isRequested && !follow.isPending && <ClockIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          {follow.isPending ? 'Working…' : follow.isFollowing ? 'Following' : follow.isRequested ? 'Requested' : profile.isPrivate ? 'Request' : 'Follow'}
        </button>
        {follow.mutationError && <span role="alert" className="flex items-center gap-1.5 text-[11px] leading-none text-[var(--text-secondary)]">
            {follow.mutationError}
            {follow.onRetry && <button type="button" onClick={follow.onRetry} className="font-semibold text-[var(--text-primary)] underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Try again</button>}
          </span>}
      </span>}
    {showsSignInToFollow && onSignInRequest && <button type="button" onClick={onSignInRequest} className="side-panel-primary-control flex items-center border border-[var(--hairline-strong)] px-3.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
        Sign in to follow
      </button>}
    {showsVisitorRelationships && !showsOwnerTools && !isSharedView && <CreatorSaveButton profileId={profile.id} name={profile.name} registerScreenActions={!isMobile && !webVisitorHeader} />}
  </div> : undefined;
  const desktopProfileActions = webVisitorHeader ? <button type="button" className="profile-header-options" aria-label="Back to previous screen" title="Back" onClick={dismissProfile}><InterfaceIcon icon={ArrowLeftIcon} mirroredInRtl /></button>
    : (!isJourney || showsOwnerTools) ? <button type="button" ref={profileOptionsRef} className="profile-header-options" aria-label="Profile options"
          aria-haspopup={usesWebProfileActions ? 'menu' : undefined} aria-expanded={usesWebProfileActions ? profileMenuOpen : isMobileToolsOpen}
          aria-controls={usesWebProfileActions ? (profileMenuOpen ? profileMenuId : undefined) : 'profile-navigation-tools'}
          onKeyDown={usesWebProfileActions ? profileMenuFocus.onTriggerKeyDown : undefined}
          onClick={() => {
            if (!usesWebProfileActions) setIsMobileToolsOpen(open => !open);
            else if (profileMenuOpen) closeProfileMenu();
            else openProfileMenu();
          }}><InterfaceIcon icon={MoreHorizontalIcon} /></button> : undefined;
  const projectWall = isMobile && showsOwnerTools && profile.projects.length === 0 ? <div className="first-project-empty-grid"><button type="button" className="first-project-empty-tile" onClick={onPublishProject}><span aria-hidden="true">+</span><span>Publish your first project</span></button></div> : imageryCells.length === 0 ? <EmptyState title="No work published yet" description={showsOwnerTools ? 'Add a project to start building your catalogue and share your work.' : `${displayName} has not published any work yet.`} action={showsOwnerTools && onPublishProject ? { label: 'Add a project', onClick: onPublishProject } : undefined} /> : <div className="w-full" style={{ maxWidth: gridWidth ? `${gridWidth}px` : undefined }}>
    {webProfileHeader ? <CatalogueProjectGrid key={profile.id} label={`${displayName} — profile imagery`} items={imageryCells}
      reorderMode={isReorderingProjects ? {
        enabled: isReorderingProjects, disabled: projectOrder.isSaving, onMove: projectOrder.move, onMoveByOffset: projectOrder.moveByOffset,
      } : undefined} /> : <JustifiedImageWall key={profile.id} label={`${displayName} — profile imagery`} columns={columnsPerRow} onColumnsChange={density.setColumns} allowLayoutControls={!isSharedView} showDensityControl={!webProfileHeader} items={imageryCells} reorderMode={isReorderingProjects ? {
      enabled: isReorderingProjects,
      disabled: projectOrder.isSaving,
      onMove: projectOrder.move,
      onMoveByOffset: projectOrder.moveByOffset
    } : undefined} />}
    {isMobile && showsOwnerTools && <PortfolioLiveCard profile={profile} publishedProjectId={publishedProjectId} onBeforeShare={onBeforeShare} onOpenShare={openShare} />}
  </div>;
  // Mobile keeps one body scroller when the profile identity is hidden;
  // the display-contents wrapper preserves the desktop document flow.
  if (mobileShareOpen && !profile.isPrivate) return <DeferredSurfaceOwnerContext.Provider value={{ active: true, onClose: closeShare }}><Suspense fallback={<PortfolioShareLoading profile={profile} counts={{followers, following}} onClose={closeShare}/>}><ProfileShareDialog profile={profile} counts={{ followers, following }} owner={showsOwnerTools} automatic={shareAuto} onBeforeShare={onBeforeShare} onClose={closeShare} /></Suspense></DeferredSurfaceOwnerContext.Provider>;
  return <div ref={profilePageRef} data-mobile-visitor-header={mobileVisitorHeader ? '' : undefined} data-web-profile-header={webProfileHeader ? '' : undefined} data-catalogue-profile={webProfileHeader ? '' : undefined} data-mobile-catalogue-spacing={mobileCatalogueSpacing ? '' : undefined} data-profile-reordering={isMobile && isReorderingProjects ? "" : undefined} data-profile-journey={isJourney ? '' : undefined} data-saved-change-scope="" data-profile-page={isWebWorkspace ? undefined : ''} data-profile-nested={isMobile && (nestedMobileContent || isMobileWall) ? '' : undefined} className={isWebWorkspace ? 'contents' : 'user-profile-canvas flex min-h-full w-full flex-col text-[var(--text-primary)]'}>
      {moderation.dialog && <ProfileModerationDialog name={profile.name} moderation={moderation} />}
      {profileMenuOpen && <ProfileActionsMenu key={profile.id} id={profileMenuId} menuRef={profileMenuRef} triggerRef={profileOptionsRef}
        model={profileActions} onClose={closeProfileMenu} onAction={runWebProfileAction} />}
      {usesWebProfileActions && webProfileActionError && <p role="alert" className="px-3 py-2 text-sm text-[var(--text-secondary)]">{webProfileActionError}</p>}
      {canDismissMobileProfile && <ScreenBack action={dismissProfile}><span /></ScreenBack>}
      {startHereSelection && <DeferredSurfaceOwnerContext.Provider value={{ active: true, onClose: closeStartHere }}><Suspense fallback={null}><StartHereDialog profile={profile} project={startHereSelection} onClose={closeStartHere} /></Suspense></DeferredSurfaceOwnerContext.Provider>}
      {shareOpen && !mobileVisitorHeader && <DeferredSurfaceOwnerContext.Provider value={{ active: true, onClose: closeShare }}><Suspense fallback={null}><ProfileShareDialog profile={profile} counts={{ followers, following }} owner={showsOwnerTools} automatic={shareAuto} onBeforeShare={onBeforeShare} onClose={closeShare} /></Suspense></DeferredSurfaceOwnerContext.Provider>}
      {!isMobile && !webVisitorHeader && searchReturn && !isSharedView && <ScreenBack visibleOnMobile action={() => navigate(searchReturn)}><button type="button" data-search-back="" onClick={() => navigate(searchReturn)} aria-label="Back to search" className="flex min-h-11 items-center gap-2 px-4 py-2 text-[14px] text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"><InterfaceIcon icon={ArrowLeftIcon} mirroredInRtl /><span className="hidden sm:inline">Back</span></button></ScreenBack>}
      <div {...profilePress} data-profile-header="" data-mobile-project-header-preview={isMobileProject && mobileProjectIndexOpen ? '' : undefined} className={isWebWorkspace || (isMobileProject && !mobileProjectIndexOpen) ? 'hidden' : 'profile-header-region contents'}>
      {isMobile && showConnectionBack && !canDismissMobileProfile && <ScreenBack visibleOnMobile action={backToConnections}><button type="button" data-connections-back="" onClick={backToConnections} aria-label={`Back to ${connectionList}`} className="flex min-h-11 items-center gap-2 px-4 py-2 text-[14px] text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"><InterfaceIcon icon={ArrowLeftIcon} mirroredInRtl /><span className="hidden sm:inline">Back</span></button></ScreenBack>}
      {canDismissMobileProfile && !mobileVisitorHeader && <div className="profile-return-navigation"><button type="button" className="profile-return-back" aria-label="Back to previous screen" onClick={dismissProfile}><InterfaceIcon icon={ArrowLeftIcon} mirroredInRtl /></button></div>}
      {mobileVisitorHeader && <div data-mobile-profile-leading-controls=""><div className="mobile-profile-action-bar">
        {canDismissMobileProfile && <button type="button" className="mobile-profile-action-back" aria-label="Back to previous screen" onClick={dismissProfile}><InterfaceIcon icon={ArrowLeftIcon} mirroredInRtl /></button>}
      </div></div>}
      {webProfileHeader ? <CatalogueProfileHeader profile={{ ...profile, name: displayName }} navigation={profileView} bannerSrc={profile.bannerUrl || undefined} bannerPosition={profile.bannerPosition}
        active={screenActive} scrollRef={catalogueHeaderRef} onScrollToTop={catalogueScroll.onScrollToTop}
        leadingActions={webVisitorHeader ? desktopProfileActions : undefined} actions={webVisitorHeader ? visitorActions : desktopProfileActions}
        links={<CatalogueProfileLinks links={profileLinks} profileName={displayName} isSharedView={isSharedView} onOpenBio={() => setIsBioOpen(true)} onMessage={onMessage}
          profileAudio={{ profileId: profile.id, accountId: auth.user?.id ?? null, profileAvatar: profile.avatar, editable: showsOwnerTools,
            active: screenActive && !mobileProjectSelected && !nestedMobileContent }} />} /> : <header className="profile-compact-header" data-web-profile-visitor={webVisitorHeader ? '' : undefined} data-expanded={isMobileToolsOpen || undefined}>
        {webVisitorHeader && !desktopHeaderCompact && <div data-web-profile-back="">{desktopProfileActions}</div>}
        <ProfileIdentityAndLinks profile={profile} displayName={displayName} links={profileLinks} showLinks={false} avatarPriority={isSharedView}
          nameActions={mobileVisitorHeader && screenActive && !mobileProjectSelected && canOpenProfileActions ? <div data-inline-screen-actions=""><MobileContextButton /></div> : undefined}
          profileView={profileView}
          collapseControls={mobileVisitorHeader} />
        {webVisitorHeader && visitorActions}
        {expandedDesktopActions && !desktopHeaderCompact && desktopProfileActions}
        {isReorderingProjects && isMobile && <div data-profile-reorder-controls="" className="mobile-profile-reorder-actions" aria-label="Project order">
          <Button variant="secondary" disabled={projectOrder.isSaving} onClick={cancelReordering}>Cancel</Button>
          <Button variant="primary" isLoading={projectOrder.isSaving} onClick={() => { void finishReordering(); }}>{projectOrder.isSaving ? 'Saving…' : 'Done'}</Button>
        </div>}
      </header>}
      <MobileProfileHeaderDetails scope={profile.id} active={screenActive && !isReorderingProjects && !isRequestsOpen && !isMobileProject && !nestedMobileContent}>
      {mobileVisitorHeader && visitorActions && <div className="mobile-profile-relationship-row">{visitorActions}</div>}
      {showsOwnerTools && !isReorderingProjects && <SavedChangeNotice history={projectOrder.history} />}
      {showsFollow && isMobile && !isMobileToolsOpen && follow?.mutationError && <p role="alert" className="px-2 py-2 text-sm text-[var(--status-danger)]">{follow.mutationError}{follow.onRetry && <button type="button" onClick={follow.onRetry} className="ml-2 underline">Try again</button>}</p>}
      {density.saveError && <p role="status" className="px-2 py-2 text-[13px] text-[var(--text-secondary)]">{density.saveError} <button type="button" onClick={() => { void density.retry(); }} className="text-[var(--accent-text)] underline">Retry layout save</button></p>}
      {isMobile && isReorderingProjects && <div data-profile-reorder-controls="" className="px-2 pb-2 text-[12px] text-[var(--text-secondary)]">
        <p role="status">{projectOrder.saveError ? 'The order wasn’t saved. Tap Done to try again.' : 'Swipe to scroll. Hold a project to move it. Tap outside the cards to save.'}</p>
      </div>}
      {(!webProfileHeader || followRequests.count > 0) && (!isJourney || showsOwnerTools) && ((isMobile && !showsOwnerTools && !isSharedView) || isMobileToolsOpen) && <header style={{ display: isMobileToolsOpen ? undefined : 'none' }} id="profile-navigation-tools" className="user-profile-canvas ps-panel-toolbar global-control-header profile-navigation-header side-panel-content-inset relative z-20 w-full">
        <div className="side-panel-control-row w-full min-w-0 flex-wrap">
          {showsOwnerTools && followRequests.count > 0 && <div className="relative">
              <button type="button" data-follow-requests-control="" data-system-color="" onClick={() => setIsRequestsOpen((open) => !open)} aria-expanded={isRequestsOpen} aria-haspopup="dialog" aria-label={`${followRequests.count} pending follow ${followRequests.count === 1 ? 'request' : 'requests'}`} className="side-panel-primary-control side-panel-control-row border border-[var(--social-unread)] px-3 text-[11px] font-semibold text-[var(--social-unread)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
                <UserPlusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">{followRequests.count}</span>
                <span>{followRequests.count === 1 ? 'request' : 'requests'}</span>
              </button>
              {isRequestsOpen && <div data-ui-shape="popup" role="dialog" aria-label="Follow requests" onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setIsRequestsOpen(false);
            }
          }} className="absolute left-0 top-[calc(100%+8px)] z-40 w-[300px] rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-raised)] p-2 shadow-[0_16px_36px_rgba(0,0,0,0.22)]">
                  {followRequests.actionError && <p role="alert" className="px-2 pb-2 pt-1 text-[11px] leading-snug text-[var(--text-secondary)]">{followRequests.actionError}</p>}
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {followRequests.requests.map((request) => <li key={request.profileId} className="flex list-none items-center gap-2.5 rounded-[9px] px-2 py-1.5">
                        <span aria-hidden="true" className="squircle flex h-8 w-8 shrink-0 items-center justify-center bg-[var(--surface-placeholder)] text-[11px] font-semibold text-[var(--text-secondary)]">
                          {request.avatar ? <ResponsiveImage src={request.avatar} decorative width={32} height={32} sizes="32px" className="squircle h-full w-full object-cover" /> : request.initials}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-semibold text-[var(--text-primary)]">{request.name}</span>
                          <span className="block truncate text-[11px] text-[var(--text-secondary)]">{request.handle}</span>
                        </span>
                        {/* Approving grants the follow, so it is the affirmative
                     action and carries the accent; declining is plain. */}
                        <button type="button" onClick={() => followRequests.approve(request.profileId)} disabled={followRequests.pendingProfileId !== null} aria-label={`Approve ${request.name}'s follow request`} className="h-7 shrink-0 rounded-full bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-[var(--accent-foreground)] transition-opacity duration-[var(--m-fast)] hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-60">
                          {followRequests.pendingProfileId === request.profileId ? '…' : 'Approve'}
                        </button>
                        <button type="button" onClick={() => followRequests.decline(request.profileId)} disabled={followRequests.pendingProfileId !== null} aria-label={`Decline ${request.name}'s follow request`} className="h-7 shrink-0 rounded-full px-2 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors duration-[var(--m-fast)] hover:bg-[var(--surface-sunken)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-60">
                          Decline
                        </button>
                      </li>)}
                  </ul>
                </div>}
            </div>}
          {!webProfileHeader && !isJourney && <div data-mobile-profile-links="" className={webVisitorHeader ? 'min-w-0 flex-[1_1_176px]' : 'w-full min-w-0 basis-full'}>
            <PlatformGrid links={profileLinks} profileName={displayName} isSharedView={isSharedView} onOpenBio={() => setIsBioOpen(true)} onMessage={onMessage}
              profileAudio={{ profileId: profile.id, accountId: auth.user?.id ?? null, profileAvatar: profile.avatar, editable: showsOwnerTools, active: screenActive && !mobileProjectSelected && !nestedMobileContent }} />
          </div>}
          {/* Owner actions use the same popup on desktop and mobile. */}
          {!isMobile && !webVisitorHeader && visitorActions}
        </div>
      </header>}

      {isMobile && isJourney && <div className="timeline-header-controls" ref={setTimelineToolbarHost} />}
      {isMobileWall && !isSharedView && !isReorderingProjects && <DensitySeparator columns={columnsPerRow} onChange={density.setColumns} onPreview={density.previewColumns} label="Profile content per row" />}
      </MobileProfileHeaderDetails>
      </div>
      {!isMobile && !isWebWorkspace && !webProfileHeader && <DesktopProfileHeader profile={profile} displayName={displayName} active={screenActive}
        navigation={profileView} navigationWhenCompact
        leadingActions={webVisitorHeader && desktopHeaderCompact ? desktopProfileActions : undefined}
        actions={!webVisitorHeader && (!expandedDesktopActions || desktopHeaderCompact) ? desktopProfileActions : undefined}
        onCompactChange={webProfileHeader ? setDesktopHeaderCompact : undefined}>
      </DesktopProfileHeader>}
      {isBioOpen && <ProfileBioSheet key={profile.id} profileId={profile.id} bio={profile.headline}
        profileStats={isMobile || !isSharedView ? <div className="profile-about-counts"><ProfileStats projectCount={projectCount} portalCount={profile.categories.length}
          showPortalCount={false} compact={false} followers={followers} following={following} activeView={activeView}
          canViewConnections={canViewConnections} disabled={profileControlsDisabled} onSelect={view => {
            setIsBioOpen(false);
            if (isMobile && view === 'projects') selectJourneyView('portfolio');
            selectProfileContent(view);
          }} /></div> : undefined}
        canEdit={showsOwnerTools && !isSharedView} onClose={() => setIsBioOpen(false)} />}
      {!isMobile && isReorderingProjects && showsOwnerTools && !isSharedView ? <section aria-label="Reorder projects" className="mx-2 mt-3 flex flex-wrap items-center gap-3 rounded-[12px] bg-[var(--surface-raised)] px-3 py-2.5 shadow-[var(--shadow-pop)] ring-1 ring-inset ring-[var(--hairline)]">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <InterfaceIcon icon={GripVerticalIcon} size="sm" weight="medium" />
          </span>
          <div className="min-w-[190px] flex-1">
            <p className="text-[12px] font-semibold text-[var(--text-primary)]">Arrange your projects</p>
            <p className="text-[11px] leading-snug text-[var(--text-secondary)]">Drag the wiggling cards into place, then choose Done.</p>
            {projectOrder.saveError ? <p role="alert" className="mt-1 text-[11px] text-[var(--status-danger)]">
                {projectOrder.saveError}{' '}
                <button type="button" onClick={async () => {
              if (await projectOrder.retry()) setIsReorderingProjects(false);
            }} className="font-semibold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Try again</button>
              </p> : null}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" disabled={projectOrder.isSaving} onClick={() => {
          projectOrder.reset();
          projectOrder.dismissError();
          setIsReorderingProjects(false);
        }} className="inline-flex h-8 items-center rounded-[8px] px-3 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50">Cancel</button>
            <button type="button" disabled={projectOrder.isSaving} aria-busy={projectOrder.isSaving || undefined} onClick={async () => {
          if (await projectOrder.commit()) setIsReorderingProjects(false);
        }} className="inline-flex h-8 min-w-[68px] items-center justify-center gap-1.5 rounded-[8px] bg-[var(--accent-primary)] px-3 text-[11px] font-semibold text-white transition-[filter] hover:brightness-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-60">
              {projectOrder.isSaving ? <InterfaceIcon icon={Loader2Icon} size="xs" weight="medium" className="animate-spin" /> : <InterfaceIcon icon={CheckIcon} size="xs" weight="medium" />}
              {projectOrder.isSaving ? 'Saving…' : 'Done'}
            </button>
          </div>
        </section> : null}

      {/* The wall shares document scrolling on MOBILE; its chooser floats above it. */}
      {/* The wall runs edge to edge with only its own gutter: the page margin
         belongs to the identity and toolbar above, where the type sits on it.
         Holding the photographs off the same margin only narrowed the rows and
         left the sides of the page bare. */}
      {!mobileContent && activeView === 'projects' && <EmployerOverview profile={profile} onOpen={project => onOpenProject(project.id,project.categoryId)} />}
      <main ref={catalogueContentRef} id="profile-content" data-profile-empty-work={imageryCells.length === 0 && !showsOwnerTools && !isSharedView ? '' : undefined} data-mobile-project-selected={isMobileProject ? '' : undefined} className={isWebWorkspace ? 'contents' : nestedMobileContent || isMobileWall ? "mobile-profile-workspace-content" : webProfileHeader ? "catalogue-profile-content w-full flex-1 pb-8" : "w-full flex-1 px-2 pb-8 pt-1"} aria-label={`${displayName} ${activeView}`}>
        {isJourney ? <Suspense fallback={<LoadingSkeleton kind="journey" label="Opening Timeline…"/>}><JourneyView active={screenActive} toolbarHost={isMobile?timelineToolbarHost:null} profile={profile} owner={showsOwnerTools} timelineReturn={journey.restoring ? timelineReturn : undefined} onOpen={(project, categoryId, timelineSource) => onOpenProject(project.id, categoryId ?? project.categoryId, { fromTimeline: true, timelineSource })} onEdit={showsOwnerTools ? project => projectManagement.editor.open(project.id, isMobile ? undefined : 'journey') : undefined} onEditDescription={showsOwnerTools ? project => projectManagement.editor.open(project.id, 'description') : undefined} onDelete={showsOwnerTools ? project => projectManagement.deletion.request(project.id) : undefined} onAdd={showsOwnerTools ? onAddJourneyProject ?? (() => onPublishProject?.()) : undefined} onPair={showsOwnerTools ? () => setPairSelection('') : undefined} onEditPair={showsOwnerTools && isMobile ? pair => setPairEdit({ profileId: profile.id, pair }) : undefined} /></Suspense> : isMobileWall || nestedMobileContent ? <>
          {isMobile && <div className="mobile-profile-wall scrollbar-overlay" hidden={!isMobileWall} style={!isMobileWall ? { display: 'none' } : undefined} aria-hidden={!isMobileWall || mobilePortalOverlay ? true : undefined} onScroll={event => {
            mobileWallScroll.current.top = event.currentTarget.scrollTop;
            mobileWallScrollMemory?.save(event.currentTarget.scrollTop);
          }} ref={element => {
            if (element) {
              element.inert = !isMobileWall || Boolean(mobilePortalOverlay);
            }
          }}>
            {projectWall}
          </div>}
          {mobilePortalOverlay && <div ref={portalOverlayRef} className="mobile-profile-portal-overlay">
            <button type="button" className="mobile-profile-portal-dismiss" aria-label="Close portals" onClick={() => setActiveView('projects')} />
            <DeferredSurface active resetKey={profile.id} onClose={() => setActiveView('projects')}>{mobilePortalOverlay}</DeferredSurface>
          </div>}
          {!isMobileWall && nestedMobileContent}
        </> : nestedMobileContent ?? (activeView !== 'projects' ? <ProfileCollectionGrid shared={isSharedView} profileId={profile.id} kind={activeView} portals={profile.categories} people={connections.items} loading={activeView !== 'portals' && connections.loading} error={activeView === 'portals' ? null : connections.error} hasMore={activeView !== 'portals' && connections.nextOffset !== null} onRetry={connections.canRetry ? connections.retry : undefined} onLoadMore={connections.loadMore} /> : projectWall)}
      </main>
      {showsOwnerTools && pairOpen && <DeferredSurfaceOwnerContext.Provider value={{ active: true, onClose: closePair }}><Suspense fallback={null}><ThenNowDialog key={editingPair ? `edit:${editingPair.id}` : pairSelection ?? requestedPair} profile={profile} selectedId={pairSelection || requestedPair || undefined} editingPair={editingPair} onClose={closePair} /></Suspense></DeferredSurfaceOwnerContext.Provider>}
      {showsOwnerTools && !isSharedView && projectManagement.editor.mode !== 'description' ? <ProjectEditorDialog management={projectManagement} /> : null}
      {showsOwnerTools && !isSharedView && projectManagement.deletion?.projectId && <DeleteProjectDialog management={projectManagement} projectTitle={profile.projects.find(project => project.id === projectManagement.deletion.projectId)?.title ?? 'Project'} onDeleted={projectManagement.deletion.cancel} />}
    </div>;
}
