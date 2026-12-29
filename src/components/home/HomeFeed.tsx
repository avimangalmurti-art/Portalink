import { DensitySeparator } from '../ui/DensitySeparator';
import { useLocation, useNavigate } from 'react-router-dom';
import { buildPath } from '../../app/routes';
import { CompassIcon, SearchIcon, UserSearchIcon } from 'lucide-react';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { useHomePullRefresh } from './useHomePullRefresh';
import { useHomeRefreshMotion } from './useHomeRefreshMotion';
import { WeeklyReadNote } from '../../features/reads/WeeklyReadNote';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFeed } from '../../features/discovery/useFeed';
import { useMobileFeedRecovery } from '../../features/discovery/useMobileFeedRecovery';
import { ProjectFeedCard } from './ProjectFeedCard';
import { JustifiedImageWall } from '../profile/JustifiedImageWall';
import { usePresentation } from '../../presentation/usePresentation';
import { useMobileScreenActive } from '../../presentation/mobile/MobileBackNavigation';
import { getProjectAspectRatio } from '../../utils/projectPresentation';
import { normalizeProjectGridColumns } from '../../utils/projectGridDensity';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import type { Id, ProjectLocation } from '../../types/domain';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileGridLayout } from '../../features/profile/useProfileGridLayout';
import { useProjectGridDensity } from '../../features/profile/useProjectGridDensity';
import { useProjectManagement } from '../../features/projects/useProjectManagement';
import { DeferredDialog } from '../ui/DeferredDialog';
import { useHomeStartupReadiness } from './useHomeStartupReadiness';
import { useMobileFeedResume } from '../../presentation/mobile/useMobileFeedResume';
import type { InstalledHomeOpening } from '../../app/homeStartup';
import { useExploreProjectSearch } from './useExploreProjectSearch';
import './home-explore-search.css';

const ProjectEditorDialog = React.lazy(() => import('../../features/projects/ProjectEditorDialog').then(module => ({ default: module.ProjectEditorDialog })));
const DeleteProjectDialog = React.lazy(() => import('../../features/projects/ProjectEditorDialog').then(module => ({ default: module.DeleteProjectDialog })));

type HomeFeedProps = {
  /** Retained as part of the shell contract; the grid measures its real width. */
  isSidebarCollapsed: boolean;
  /** Navigation is by stable id: no project record is ever handed upward. */
  onOpenProject: (projectId: Id, location?: ProjectLocation) => void;
  onOpenCreator: (creatorId: Id) => void;
  /** Warms the creator record before navigation when pointer or focus shows intent. */
  onWarmCreator?: (creatorId: Id) => void;
  /** Separates Home, city, and any future feed scroll memories. */
  scrollMemoryKey?: string;
  /** Present only for a Portalink city surface; switches to location placement. */
  locationId?: Id;
  /** Marks Home for its contextual navigation and pull-to-refresh. */
  showSearchPlaceholder?: boolean;
  onExploreWorld?: () => void;
  onSearchUsers?: () => void;
  firstProjectAction?: () => void;
  emptyAction?: { label: string; onClick: () => void };
  emptySecondaryAction?: { label: string; onClick: () => void };
  emptyTitle?: string;
  emptyDescription?: string;
  startupPending?: boolean;
  startupAttempt?: number;
  onStartupReady?: (ready: boolean) => void;
  installedHomeOpening?: InstalledHomeOpening | null;
};

const FEED_SCROLL_PREFIX = 'portalink.feedScroll.';
const HOME_PAGE_PREFETCH_MARGIN = '0px 0px 800px 0px';

function readFeedScroll(key: string): number {
  try {
    const value = Number(window.sessionStorage.getItem(`${FEED_SCROLL_PREFIX}${key}`));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeFeedScroll(key: string, value: number): void {
  try {
    window.sessionStorage.setItem(`${FEED_SCROLL_PREFIX}${key}`, String(Math.max(0, Math.round(value))));
  } catch {
    // The current in-memory DOM position still works when storage is unavailable.
  }
}

/**
 * The signed-in viewer's relationship feed.
 *
 * Global discovery lives at `/portalink`; Home has one predictable job:
 * show every published project owned by the viewer or by a creator they follow.
 * The service decides eligibility. This component only deduplicates the
 * featured/project overlap in the response and presents the canonical records.
 */
export function HomeFeed({
  onOpenProject,
  onOpenCreator,
  onWarmCreator,
  scrollMemoryKey = 'home',
  locationId,
  showSearchPlaceholder = false,
  onExploreWorld,
  onSearchUsers,
  firstProjectAction,
  emptyAction,
  emptySecondaryAction,
  emptyTitle = 'Your Home feed is ready',
  emptyDescription = 'Public work from creators across Portalink will appear here.',
  startupPending = false,
  startupAttempt = 0,
  onStartupReady,
  installedHomeOpening,
}: HomeFeedProps) {
  const isMobile = usePresentation() === 'mobile';
  const fixedDesktopExplore = !isMobile && !locationId;
  const screenActive = useMobileScreenActive();
  // Retained screens must not move the active route's shared document.
  const canOwnScroll = !isMobile || screenActive;
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const showMobileSearch = isMobile && !locationId && showSearchPlaceholder;
  const activeHomeOpening = showMobileSearch && screenActive ? installedHomeOpening : null;
  const feed = useFeed(locationId, { preserveSnapshotAcrossRevision: isMobile || !locationId, revalidateOnOpen: activeHomeOpening?.refresh });
  const { viewerProfileId, isAuthenticated, user, loginSession } = useAuth();
  const [exploreSearch, setExploreSearch] = useState<{ account: string | null; session: object; value: string } | null>(null);
  const searchValue = fixedDesktopExplore && exploreSearch?.account === (user?.id ?? null) && exploreSearch?.session === loginSession ? exploreSearch.value : '';
  const searchQuery = searchValue.trim();
  const management = useProjectManagement(isAuthenticated ? viewerProfileId : null);
  const ownerLayout = useProfileGridLayout(locationId ? null : viewerProfileId);
  const density = useProjectGridDensity(ownerLayout.layout, !locationId && Boolean(viewerProfileId), 'home');
  const layoutReady = Boolean(locationId) || !viewerProfileId || ownerLayout.layout?.id === viewerProfileId;
  const layoutFailed = !layoutReady && (ownerLayout.status === 'error' || ownerLayout.status === 'ready');
  const loadFailed = layoutFailed || feed.status === 'error';
  const autoScrollRef = useRef<HTMLDivElement>(null);
  const nextPageRef = useRef<HTMLDivElement>(null);
  const [hasReloaded, setHasReloaded] = useState(false);
  const [locationGridWidth, setLocationGridWidth] = useState(0);
  const [locationGridChoice, setLocationGridChoice] = useState<number | null>(null);
  const [webLocationGridChoice, setWebLocationGridChoice] = useState<number | null>(null);
  const hasRestoredScrollRef = useRef(false);
  const [scrollRestored, setScrollRestored] = useState(false);
  const [noteReadiness, setNoteReadiness] = useState<{ account: string | null; attempt: number; settled: boolean } | null>(null);
  const account = user?.id ?? null;
  const recoveryIdentity = useMemo(() => ({ account, locationId }), [account, locationId]);
  const cancelRecovery = useMobileFeedRecovery({ enabled: isMobile && screenActive, identity: recoveryIdentity, feed });
  const { retry: requestFeedRetry, loadMore: requestMore } = feed;
  const retryFeed = useCallback(() => { cancelRecovery(); requestFeedRetry(); }, [cancelRecovery, requestFeedRetry]);
  const loadMoreFeed = useCallback(() => { cancelRecovery(); requestMore(); }, [cancelRecovery, requestMore]);
  const reportNoteReadiness = useCallback((settled: boolean) => setNoteReadiness(current => current?.account === account && current.attempt === startupAttempt && current.settled === settled ? current : { account, attempt: startupAttempt, settled }), [account, startupAttempt]);
  const previousStartupAttempt = useRef(startupAttempt);
  const latestScrollTopRef = useRef(readFeedScroll(scrollMemoryKey));
  const persistFrameRef = useRef(0);

  // City keeps its existing measured responsive baseline. Home fits in the wall itself.
  useLayoutEffect(() => {
    if (!locationId) return;
    const content = autoScrollRef.current?.querySelector<HTMLElement>('[data-feed-scroll-content]');
    if (!content) return;
    const measure = () => setLocationGridWidth(content.clientWidth);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(content);
    window.addEventListener('resize', measure);
    measure();
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [isMobile, locationId]);
  const responsiveCityColumns = isMobile
    ? locationGridWidth > 0 ? Math.max(2, Math.min(3, Math.floor((locationGridWidth + 4) / 154))) : 3
    : locationGridWidth < 620 ? 3 : locationGridWidth < 780 ? 4 : locationGridWidth < 940 ? 5 : locationGridWidth < 1180 ? 6 : locationGridWidth < 1420 ? 7 : 8;
  const locationColumns = (isMobile ? locationGridChoice : webLocationGridChoice) ?? responsiveCityColumns;
  const chooseLocationColumns = useCallback((value: number) => {
    const next = normalizeProjectGridColumns(value);
    if (isMobile) setLocationGridChoice(next); else setWebLocationGridChoice(next);
  }, [isMobile]);

  const projects = useMemo(() => {
    const ordered = feed.featured ? [feed.featured, ...feed.projects] : feed.projects;
    return Array.from(new Map(ordered.map((view) => [view.project.id, view])).values());
  }, [feed.featured, feed.projects]);
  const documentProjects = useMemo(() => new Set(projects.filter(view => view.project.cover && view.project.coverKind === 'document' && !view.project.coverThumbnail).map(view => view.project.id)), [projects]);
  const projectIds = useMemo(() => projects.map(view => view.project.id), [projects]);
  const feedPath = locationId ? `/portalink/${encodeURIComponent(locationId)}` : '/';
  const coldResume = useMobileFeedResume({ enabled: isMobile && canOwnScroll && routeLocation.pathname === feedPath && !routeLocation.search && !routeLocation.hash,
    accountId: isAuthenticated ? user?.id ?? null : null, path: feedPath, host: autoScrollRef, projectIds, ready: feed.status === 'success' && layoutReady, saveReady: scrollRestored,
    failed: Boolean(feed.error || feed.refreshError || feed.loadMoreError), busy: feed.isLoadingMore || feed.isRefreshing, nextCursor: feed.nextCursor, loadMore: requestMore });
  const firstProjectHome = isMobile && Boolean(firstProjectAction) && projects.length === 0;
  const mobilePageError = feed.loadMoreError ?? feed.refreshError;
  const canPrefetchPage = showMobileSearch && screenActive && layoutReady && scrollRestored
    && !startupPending && !coldResume.restoring && feed.status === 'success' && !firstProjectHome
    && !mobilePageError && !feed.isLoadingMore && !feed.isRefreshing && !feed.isSavingHomeMode;
  const nextCursor = feed.nextCursor;
  const exploreResults = useExploreProjectSearch(projects, searchQuery, fixedDesktopExplore);
  const searchError = feed.loadMoreError || feed.refreshError || exploreResults.error;
  const searchPending = Boolean(searchQuery) && (exploreResults.pending || feed.status === 'idle' || feed.status === 'loading' || feed.isRefreshing || feed.isLoadingMore || Boolean(nextCursor));
  const displayedProjects = exploreResults.projects;
  // Follow the same public feed cursors sequentially; never search just page one.
  // The feed owns request deduplication and guards account/visibility changes.
  useEffect(() => {
    if (!searchQuery || feed.status !== 'success' || !nextCursor || feed.isRefreshing || feed.isLoadingMore || searchError) return;
    requestMore();
  }, [searchQuery, feed.status, nextCursor, feed.isRefreshing, feed.isLoadingMore, searchError, requestMore]);
  useEffect(() => {
    if (!fixedDesktopExplore) setExploreSearch(null);
  }, [fixedDesktopExplore]);
  const retryLayout = ownerLayout.retry;
  useEffect(() => {
    if (startupPending && !locationId && previousStartupAttempt.current !== startupAttempt) {
      retryFeed(); retryLayout();
    }
    previousStartupAttempt.current = startupAttempt;
  }, [startupPending, startupAttempt, locationId, retryFeed, retryLayout]);
  useHomeStartupReadiness({
    enabled: startupPending && !locationId,
    waitForArtwork: false,
    attempt: startupAttempt,
    ref: autoScrollRef,
    settled: (firstProjectHome && feed.status === 'success') || (feed.status === 'success' && layoutReady && scrollRestored && (isMobile || noteReadiness?.account === account && noteReadiness.attempt === startupAttempt && noteReadiness.settled)),
    terminalError: feed.status === 'error' || (!firstProjectHome && layoutFailed),
    projectCount: firstProjectHome ? 0 : projects.length,
    documentProjects,
    onReady: onStartupReady,
  });

  const cells = displayedProjects.map((view, index) => ({
    key: view.project.id,
    content: <ProjectFeedCard
      view={view}
      management={isAuthenticated && viewerProfileId === view.creator.id ? management : undefined}
      onOpenProject={onOpenProject}
      onOpenCreator={onOpenCreator}
      onWarmCreator={onWarmCreator}
      priority={startupPending && !locationId ? scrollRestored ? 'viewport' : false : index < 2}
      showCoverLoading={isMobile && !locationId}
      videoCoverAutoplay={!isMobile || screenActive ? 'active' : 'paused'}
      deferDesktopDetails={!isMobile && !locationId}
    />,
  }));

  useLayoutEffect(() => {
    hasRestoredScrollRef.current = false;
    setScrollRestored(false);
  }, [isMobile]);

  // MOBILE uses the document; WEB retains its contained feed. Restore the
  // real scroll surface once its cards exist, so Back lands
  // on the work the viewer left instead of quietly returning them to the top.
  useLayoutEffect(() => {
    if (activeHomeOpening) {
      latestScrollTopRef.current = 0;
      writeFeedScroll(scrollMemoryKey, 0);
      if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
      if (autoScrollRef.current) autoScrollRef.current.scrollTop = 0;
      hasRestoredScrollRef.current = true;
      setScrollRestored(true);
      if (activeHomeOpening.refresh) {
        cancelRecovery();
        setHasReloaded(true);
      }
      activeHomeOpening.complete();
      return;
    }
    if (isMobile && coldResume.handled) {
      hasRestoredScrollRef.current = !coldResume.restoring;
      setScrollRestored(!coldResume.restoring);
      return;
    }
    if (!canOwnScroll || !layoutReady || hasRestoredScrollRef.current || ((feed.status === 'idle' || feed.status === 'loading') && projects.length === 0)) {
      return undefined;
    }
    hasRestoredScrollRef.current = true;
    const target = latestScrollTopRef.current;
    let frame = 0;
    let attempts = 0;
    let completed = false;
    const restore = () => {
      const element = isMobile ? document.scrollingElement : autoScrollRef.current;
      if (!element) return;
      element.scrollTop = target;
      if (Math.abs(element.scrollTop - target) < 2 || attempts >= 30) { completed = true; setScrollRestored(true); return; }
      attempts += 1;
      frame = requestAnimationFrame(restore);
    };
    frame = requestAnimationFrame(restore);
    return () => { cancelAnimationFrame(frame); if (!completed) hasRestoredScrollRef.current = false; };
  }, [feed.status, projects.length, layoutReady, isMobile, canOwnScroll, coldResume.handled, coldResume.restoring, activeHomeOpening, scrollMemoryKey, cancelRecovery]);

  useLayoutEffect(() => {
    if (!isMobile || !canOwnScroll) return;
    const remember = () => {
      if (!hasRestoredScrollRef.current || autoScrollRef.current?.closest('.screen-exit')) return;
      latestScrollTopRef.current = window.scrollY;
      writeFeedScroll(scrollMemoryKey, window.scrollY);
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [isMobile, scrollMemoryKey, canOwnScroll]);

  const rememberScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    if (!canOwnScroll) return;
    latestScrollTopRef.current = event.currentTarget.scrollTop;
    if (persistFrameRef.current) return;
    persistFrameRef.current = requestAnimationFrame(() => {
      persistFrameRef.current = 0;
      writeFeedScroll(scrollMemoryKey, latestScrollTopRef.current);
    });
  }, [scrollMemoryKey, canOwnScroll]);

  useLayoutEffect(() => () => {
    cancelAnimationFrame(persistFrameRef.current);
    writeFeedScroll(scrollMemoryKey, latestScrollTopRef.current);
  }, [scrollMemoryKey]);

  const {isRefreshing,status:feedStatus}=feed;
  const refreshHome=useCallback(()=>{if(isRefreshing||feedStatus==='loading')return;setHasReloaded(true);retryFeed();},[isRefreshing,feedStatus,retryFeed]);
  const pullEnabled = showMobileSearch && screenActive && !(firstProjectAction && projects.length === 0);
  const refreshMotion = useHomeRefreshMotion({ enabled: pullEnabled, refreshing: feed.isRefreshing, scope: recoveryIdentity });
  const pullLabel=useHomePullRefresh(autoScrollRef,pullEnabled,feed.isRefreshing||feed.status==='loading',refreshHome,refreshMotion.onPull);

  useLayoutEffect(() => {
    const marker = nextPageRef.current;
    if (!canPrefetchPage || !nextCursor || !marker) return;
    if (typeof IntersectionObserver === 'undefined') {
      requestMore();
      return;
    }
    let observing = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!observing || !entry?.isIntersecting) return;
      observing = false;
      observer.disconnect();
      requestMore();
    }, { rootMargin: HOME_PAGE_PREFETCH_MARGIN });
    observer.observe(marker);
    return () => {
      observing = false;
      observer.disconnect();
    };
  }, [canPrefetchPage, nextCursor, requestMore]);

  if (isMobile && firstProjectAction && projects.length === 0) return <section className="first-project-home" aria-labelledby="first-project-home-title"><h2 id="first-project-home-title">Add your first project</h2><p>Start with something you’ve made.</p><button type="button" data-ui-control="button" data-control-variant="primary" data-control-size="lg" onClick={firstProjectAction}>Choose your work</button></section>;
  return <div data-mobile-home-search={showMobileSearch ? '' : undefined} data-feed-artwork-edge={!locationId && projects.length > 0 && feed.status !== 'error' ? '' : undefined} className="feed-starfield relative flex h-full w-full flex-col">
      {fixedDesktopExplore && <header className="explore-search-header">
        <label className="explore-search-field">
          <SearchIcon size={20} aria-hidden="true" />
          <input type="search" aria-label="Search Explore projects" placeholder="Search Explore projects" value={searchValue}
            onChange={event => {
              setExploreSearch({ account: user?.id ?? null, session: loginSession, value: event.target.value });
              autoScrollRef.current?.scrollTo({ top: 0 });
            }} />
        </label>
      </header>}
      {showMobileSearch && <span ref={refreshMotion.indicatorRef} data-home-pull-feedback="" data-active={pullEnabled && Boolean(pullLabel || feed.isRefreshing) ? 'true' : undefined} aria-hidden="true" className="home-pull-indicator">
        <span className="premium-media-loading-mark" aria-hidden="true" />
      </span>}
      <div
        ref={autoScrollRef}
        onScroll={rememberScroll}
        className="feed-edge-fade scrollbar-hidden relative z-10 min-h-0 flex-1 overflow-y-auto px-2 pb-7"
      >
        <div ref={showMobileSearch ? refreshMotion.contentRef : undefined} data-feed-scroll-content="" className="relative pt-3">
          {isMobile && locationId && <div data-city-project-density=""><DensitySeparator columns={locationColumns} onPreview={chooseLocationColumns} onChange={chooseLocationColumns} label="City projects per row" /></div>}
          {showMobileSearch && <header className="mobile-home-search-header"><div className="mobile-screen-action-row">
              {onExploreWorld && <button type="button" onClick={onExploreWorld} aria-label="Open globe search" data-mobile-splash-target="" className="mobile-home-header-button"><span data-mobile-splash-glyph="" className="mobile-explore-globe" aria-hidden="true" /></button>}
              <button type="button" aria-label="Home" aria-current="page" data-selected="true" className="mobile-home-header-button" onClick={() => { navigate(buildPath('home')); window.scrollTo({top: 0}); autoScrollRef.current?.scrollTo({top: 0}); }}><InterfaceIcon icon={CompassIcon} weight="medium" /></button>
              {onSearchUsers && <button type="button" aria-label="Search accounts" title="Search accounts" className="mobile-home-header-button" onClick={onSearchUsers}><InterfaceIcon icon={UserSearchIcon} weight="medium" /></button>}
            </div>
            <p role="status" className={hasReloaded && !feed.isRefreshing && feed.refreshError ? 'py-2 text-[13px] text-[var(--text-secondary)]' : 'sr-only'}>
              {feed.isRefreshing ? 'Refreshing Home content.' : pullLabel || (hasReloaded ? feed.refreshError ?? (feed.status === 'error' ? 'Could not refresh Home. Please try again.' : 'Home content refreshed.') : '')}
            </p>
            {layoutReady && <DensitySeparator columns={density.columns} onChange={density.setColumns} onPreview={density.previewColumns} label="Home content per row" />}
          </header>}
          {!locationId && <WeeklyReadNote startupPending={startupPending} startupAttempt={startupAttempt} onStartupSettled={startupPending ? reportNoteReadiness : undefined} />}
          <section aria-labelledby="home-work-title">
            <h1 id="home-work-title" className="sr-only">Home</h1>
            {density.saveError && <p role="status" className="py-2 text-[13px] text-[var(--text-secondary)]">{density.saveError} <button type="button" onClick={() => { void density.retry(); }} className="text-[var(--accent-text)] underline">Retry layout save</button></p>}
            {!isMobile && !locationId && feed.refreshError && <p role="status" className="py-2 text-[13px] text-[var(--text-secondary)]">
              {feed.refreshError} <button type="button" onClick={retryFeed} className="text-[var(--accent-text)] underline">Retry Home refresh</button>
            </p>}
            {!layoutReady && (layoutFailed
              ? <ErrorState title="Your Home layout could not be loaded" description={ownerLayout.error ?? undefined} onRetry={ownerLayout.retry} />
              : !loadFailed ? <LoadingState kind="grid" columns={fixedDesktopExplore ? 5 : density.columns} label="Loading your Home layout" /> : null)}
            {!loadFailed && feed.status === 'loading' && projects.length === 0
              ? <LoadingState kind="grid" columns={fixedDesktopExplore ? 5 : isMobile && locationId ? locationColumns : density.columns} label="Loading your Home feed" />
              : null}
            {feed.status === 'error'
              ? <ErrorState
                  title="Your Home feed could not be loaded"
                  description={feed.error ?? undefined}
                  onRetry={retryFeed}
                />
              : null}
            {feed.isEmpty && !searchQuery
              ? <EmptyState
                  title={emptyTitle}
                  description={emptyDescription}
                  action={emptyAction}
                  secondaryAction={emptySecondaryAction}
                />
              : null}
            {searchQuery && !loadFailed && <p role="status" aria-busy={searchPending && !searchError} className="py-3 text-[13px] text-[var(--text-secondary)]">
              {searchError ? 'Search is incomplete. Retry to check the remaining projects.' : searchPending ? 'Searching projects…' : `${displayedProjects.length} ${displayedProjects.length === 1 ? 'project' : 'projects'} found.`}
              {exploreResults.error && <button type="button" onClick={exploreResults.retry} className="ml-1.5 text-[var(--accent-text)] underline">Try again</button>}
            </p>}
            {searchQuery && layoutReady && !loadFailed && feed.status === 'success' && !searchPending && !searchError && displayedProjects.length === 0
              ? <EmptyState title="No matching projects" description="Try another project title, description, creator or tag." /> : null}
            {layoutReady && displayedProjects.length > 0
              // Profile and discovery align each complete artwork/metadata card.
              ? isMobile && locationId ? <JustifiedImageWall
                  label="Home projects"
                  key={viewerProfileId ?? 'guest'}
                  columns={locationColumns}
                  onColumnsChange={chooseLocationColumns}
                  showDensityControl={false}
                  items={cells.map((cell, index) => ({
                    key: cell.key,
                    ratio: getProjectAspectRatio(displayedProjects[index].project),
                    content: cell.content,
                  }))}
                /> : <div data-home-grid={isMobile ? '' : undefined} className={`min-w-0 ${isMobile ? 'px-2' : ''}`}><JustifiedImageWall
                  label="Home projects"
                  key={viewerProfileId ?? 'guest'}
                  columns={fixedDesktopExplore ? 5 : locationId ? locationColumns : density.columns}
                  onColumnsChange={fixedDesktopExplore ? undefined : locationId ? chooseLocationColumns : density.setColumns}
                  {...(fixedDesktopExplore ? { allowLayoutControls: false, allowZoom: false } : {})}
                  items={cells.map((cell, index) => ({
                    key: cell.key,
                    ratio: getProjectAspectRatio(displayedProjects[index].project),
                    content: cell.content,
                  }))}
                /></div>
              : null}
            {showMobileSearch ? <>
              {nextCursor && <div ref={nextPageRef} aria-hidden="true" className="h-px" />}
              {feed.isLoadingMore && <div role="status" aria-label="Loading more projects" className="flex h-11 items-center justify-center">
                <span className="premium-media-loading-mark" aria-hidden="true" />
              </div>}
              {nextCursor && mobilePageError && !feed.isLoadingMore && !feed.isRefreshing && <div className="flex flex-col items-center gap-2 py-5">
                <p role="status" className="text-[13px] text-[var(--text-secondary)]">{mobilePageError}</p>
                <button type="button" data-ui-control="button" data-control-variant="secondary" data-control-size="md"
                  onClick={feed.loadMoreError ? loadMoreFeed : retryFeed}>Try again</button>
              </div>}
            </> : nextCursor && (!searchQuery || feed.loadMoreError) && <div className="flex flex-col items-center gap-2 py-5">
              {feed.loadMoreError && <p role="status" className="text-[13px] text-[var(--text-secondary)]">{feed.loadMoreError}</p>}
              <button type="button" className="min-h-11 rounded-full border border-[var(--border-subtle)] px-6 py-2 text-[var(--text-primary)] disabled:opacity-50"
                disabled={feed.isLoadingMore || feed.isRefreshing} aria-busy={feed.isLoadingMore} onClick={loadMoreFeed}>
                {feed.isLoadingMore ? 'Loading…' : feed.loadMoreError ? 'Retry loading more' : 'Load more'}
              </button>
            </div>}
          </section>
        </div>
      </div>
      {isAuthenticated && viewerProfileId && <DeferredDialog active={Boolean(management.editor.projectId)} onClose={management.editor.close}><ProjectEditorDialog management={management} /></DeferredDialog>}
      {isAuthenticated && viewerProfileId && management.deletion.projectId && <DeferredDialog active onClose={management.deletion.cancel}><DeleteProjectDialog management={management}
        projectTitle={projects.find(view => view.project.id === management.deletion.projectId)?.project.title ?? 'Project'}
        onDeleted={management.deletion.cancel} /></DeferredDialog>}
    </div>;
}
