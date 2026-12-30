import { LoadingSkeleton } from '../components/ui/StateViews';
import { DensitySeparator } from '../components/ui/DensitySeparator';
import { EmployerOverview } from '../features/employer/EmployerOverview';
import { JourneyToggle } from '../features/journey/JourneyToggle';
import type { TimelineProjectSource, TimelineReturn } from '../features/journey/desktopTimelineReturn';
import { useJourneySelection } from '../features/journey/useJourneySelection';
import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Profile } from '../types/domain';
import { getTypefaceStack } from '../data/typefaces';
import { ProfileAvatar } from '../components/profile/ProfileAvatar';
import { CatalogueProfileHeader } from '../components/profile/CatalogueProfileHeader';
import { useCatalogueHeaderScroll } from '../components/profile/useCatalogueHeaderScroll';
import { CatalogueProfileLinks } from '../components/profile/CatalogueProfileLinks';
import { CatalogueProjectGrid } from '../components/profile/CatalogueProjectGrid';
import { PlatformGrid } from '../components/profile/PlatformGrid';
import { JustifiedImageWall } from '../components/profile/JustifiedImageWall';
import { ProjectPreviewCard } from '../components/profile/ProjectPreviewCard';
import { getProjectAspectRatio } from '../utils/projectPresentation';
import { resolveProfileLinks } from '../features/profile/profileLinks';
import { useProjectGridDensity } from '../features/profile/useProjectGridDensity';
import { buildPath } from '../app/routes';
import { useAuth } from '../contexts/AuthContext';
import { usePresentation } from '../presentation/usePresentation';
import { useSearchParams } from 'react-router-dom';
import { observeMobileCatalogueScroll, repairMobileCatalogueScroll } from '../components/profile/mobileCatalogueScroll';
import '../components/profile/profile-header.css';
import { MobileProfileHeaderDetails } from '../components/profile/MobileProfileHeaderDetails';
import { projectBelongsToPortal } from '../features/projects/projectPortals';
import { MobileCatalogueAppearance } from './MobileCatalogueAppearance';
import './mobile/shared-catalogue-header.css';

const JourneyView = lazy(() => import('../features/journey/JourneyView').then(m => ({ default: m.JourneyView })));
const ProfileBioSheet = lazy(() => import('../features/profile/ProfileBioSheet').then(module => ({ default: module.ProfileBioSheet })));
const ProfileCollectionGrid = lazy(() => import('../components/profile/ProfileCollectionGrid').then(module => ({ default: module.ProfileCollectionGrid })));

/** Read-only composition of the same identity, artwork, density and preview UI. */
export function VisitorProfileGrid({ profile, categoryId, onOpen, onMessage, onBack, active = true, onCaptureOpener, appearanceControls, onOpenPortals, timelineReturn, onLeaveTimeline, initialBioOpen = false, onBioLandingHandled }: {
  profile: Profile; categoryId: string | null; onOpen: (categoryId: string, projectId: string, timelineSource?: TimelineProjectSource) => void; onMessage: () => void; onBack?: () => void;
  timelineReturn?: TimelineReturn;
  onLeaveTimeline?: () => void;
  initialBioOpen?: boolean;
  onBioLandingHandled?: () => void;
  active?: boolean; onCaptureOpener?: React.MouseEventHandler<HTMLDivElement>;
  onOpenPortals?: React.MouseEventHandler<HTMLButtonElement>;
  appearanceControls?: {
    theme: 'light' | 'dark';
    onThemeChange: (theme: 'light' | 'dark') => void;
    highContrast: boolean; reduceTranslucency: boolean;
    onHighContrastChange: (enabled: boolean) => void;
    onReduceTranslucencyChange: (enabled: boolean) => void;
  };
}) {
  const isMobile = usePresentation() === 'mobile';
  const [bioOpen, setBioOpen] = useState(() => initialBioOpen && !isMobile);
  useEffect(() => { if (!active) setBioOpen(false); }, [active]);
  useEffect(() => {
    if (active && (!initialBioOpen || isMobile)) onBioLandingHandled?.();
  }, [active, initialBioOpen, isMobile, onBioLandingHandled]);
  const auth = useAuth();
  const journey = useJourneySelection(profile.id, auth.viewerProfileId, false, Boolean(timelineReturn));
  const [search, setSearch] = useSearchParams();
  const requestedPortalsView = !categoryId && search.get('view') === 'portals';
  const portalsView = isMobile && requestedPortalsView;
  const showTimeline = isMobile || !categoryId;
  const openPortals = isMobile ? onOpenPortals : undefined;
  const isJourney = showTimeline && journey.view === 'journey' && !categoryId && !portalsView;
  const profilePageRef = useRef<HTMLDivElement>(null);
  const catalogueHeaderRef = useRef<HTMLDivElement>(null);
  const catalogueContentRef = useRef<HTMLDivElement>(null);
  const catalogueScroll = useCatalogueHeaderScroll({ profileRef: profilePageRef, headerRef: catalogueHeaderRef,
    contentRef: catalogueContentRef, enabled: !isMobile && active,
    scope: `${profile.id}:${auth.user?.id ?? 'guest'}`, viewKey: `${categoryId ?? 'profile'}:${journey.view}:${portalsView}` });
  const imageCataloguePresentation = !isJourney && !portalsView;
  const mobileImageCatalogue = isMobile && imageCataloguePresentation;
  // React 18 does not forward the boolean inert attribute; use the DOM property.
  useLayoutEffect(() => { if (profilePageRef.current) profilePageRef.current.inert = !active; }, [active]);
  useLayoutEffect(() => {
    if (!active || !mobileImageCatalogue) return;
    repairMobileCatalogueScroll(profilePageRef.current);
    return observeMobileCatalogueScroll(profilePageRef.current);
  }, [active, mobileImageCatalogue, profile.id, categoryId]);
  const [timelineToolbarHost, setTimelineToolbarHost] = useState<HTMLDivElement | null>(null);
  const category = profile.categories.find(item => item.id === categoryId);
  const density = useProjectGridDensity(profile, false, 'public-catalogue');
  const projects = useMemo(() => categoryId ? profile.projects.filter(project => projectBelongsToPortal(project, categoryId)) : profile.projects, [profile.projects, categoryId]);
  const contentGutter = !isMobile ? 'catalogue-profile-content' : 'px-[var(--content-gutter)]';
  const links = resolveProfileLinks(profile.links, profile.socialLinks).map(link => link.action === 'bio' ? { ...link, label: 'About' } : link);
  const name = <h1 tabIndex={isMobile ? -1 : undefined} className="cdx-panel-title min-w-0 truncate font-semibold" title={profile.name}>{profile.name}</h1>;
  const mobileNavigation = isMobile && (showTimeline || openPortals) && <div className="profile-identity-view mobile-shared-profile-navigation" data-shared-portal-tabs={openPortals ? '' : undefined}><JourneyToggle view={isJourney ? 'journey' : 'portfolio'} showTimeline={showTimeline}
    portalsButton={openPortals && <button type="button" data-shared-drawer-opener="" aria-haspopup="dialog" aria-controls="mobile-shared-profile-navigation" onClick={openPortals}>Portals</button>}
    onChange={view => {
      if (view === 'portfolio') onLeaveTimeline?.();
      journey.select(view);
      if (categoryId) onBack?.();
      else if (portalsView) setSearch(previous => { const next = new URLSearchParams(previous); next.delete('view'); return next; });
    }} /></div>;
  const desktopNavigation = !isMobile && <JourneyToggle view={isJourney ? 'journey' : 'portfolio'} showTimeline={showTimeline}
    onChange={view => {
      if (view !== journey.view || categoryId || requestedPortalsView) catalogueScroll.prepareViewChange();
      if (view === 'portfolio') onLeaveTimeline?.();
      journey.select(view);
      if (categoryId) onBack?.();
      else if (requestedPortalsView) setSearch(previous => { const next = new URLSearchParams(previous); next.delete('view'); return next; });
    }} />;
  const items = projects.map(project => ({ key: project.id, ratio: getProjectAspectRatio(project), content:
    <ProjectPreviewCard active={active} cataloguePreview={!isMobile} showSave={isMobile} showTextTooltips={isMobile} project={project} creator={profile} onOpen={() => onOpen(categoryId ?? project.categoryId, project.id)}
      creatorHref={buildPath('sharedProfile', { profileId: profile.id })} showCreator={false} showEngagementMetrics={false}
      showMobileMetadata metadataSecondary={!isMobile || auth.viewerProfileId === profile.id ? 'date' : 'none'}
      priority="viewport" preferCatalogueThumbnail allowPdfFallback={false} allowVideoFallback={true}
      videoCoverAutoplay={active ? 'active' : 'paused'} sharedCoverFallback /> }));
  return <div ref={profilePageRef} hidden={!active} aria-hidden={!active || undefined}
    style={!isMobile ? { '--app-font': getTypefaceStack('default'), ...(!active ? { display: 'none' } : {}) } as React.CSSProperties : !active ? { display: 'none' } : undefined} onClickCapture={isMobile && active ? onCaptureOpener : undefined}
    data-mobile-shared-header={isMobile ? '' : undefined} data-catalogue-profile={!isMobile ? '' : undefined} data-web-launch-ready={!isMobile && active && !isJourney && !portalsView ? 'catalogue' : undefined} data-profile-journey={isJourney ? '' : undefined} data-public-image-catalogue={mobileImageCatalogue ? '' : undefined} data-profile-page="" data-public-portfolio-grid="" className="user-profile-canvas flex min-h-full w-full flex-col text-[var(--text-primary)]">
    {isMobile ? <div data-profile-header="" className="profile-header-region contents">
      <header className="profile-compact-header" data-expanded>
        <div className="profile-identity-and-links flex w-full min-w-0 flex-wrap items-start gap-x-6 gap-y-3">
          <div className="profile-identity-main flex min-w-0 max-w-full items-center gap-2.5">
            <ProfileAvatar name={profile.name} avatar={profile.avatar} size="profile" priority="viewport" />
            <div className="profile-identity-copy flex min-w-0 flex-col justify-center">
              {isMobile ? <div className="mobile-shared-profile-name">{name}{appearanceControls && <MobileCatalogueAppearance
                theme={appearanceControls.theme} onThemeChange={appearanceControls.onThemeChange}
                highContrast={appearanceControls.highContrast} onHighContrastChange={appearanceControls.onHighContrastChange}
                active={active} scope={profile.id} />}</div> : name}
              {profile.location && <p className="mt-0.5 truncate text-[12px] font-medium leading-[1.2] text-[var(--text-secondary)]">{profile.location}</p>}
              {mobileNavigation}
              {!isMobile && <div className="profile-identity-view">{desktopNavigation}</div>}
            </div>
          </div>
        </div>
      </header>
      <MobileProfileHeaderDetails scope={profile.id} active={active}>
      {!isJourney && <header id="profile-navigation-tools" className="user-profile-canvas ps-panel-toolbar global-control-header profile-navigation-header side-panel-content-inset relative z-20 w-full">
        <div className="side-panel-control-row w-full min-w-0 flex-wrap">
          <div data-mobile-profile-links="" className="w-full min-w-0 basis-full"><PlatformGrid links={links} profileName={profile.name} isSharedView onOpenBio={() => setBioOpen(true)}
            onMessage={onMessage} profileAudio={{ profileId: profile.id, accountId: auth.user?.id ?? null, profileAvatar: profile.avatar, editable: false, active: active && !auth.isInitializing && !categoryId && !portalsView }} /></div>
        </div>
      </header>}
      {isMobile && isJourney && <div className="timeline-header-controls" ref={setTimelineToolbarHost} />}
      {mobileImageCatalogue && <DensitySeparator columns={density.columns} onChange={density.setColumns} onPreview={density.previewColumns} label="Projects per row" />}
      </MobileProfileHeaderDetails>
    </div> : <CatalogueProfileHeader profile={profile} navigation={desktopNavigation} active={active} scrollRef={catalogueHeaderRef} onScrollToTop={catalogueScroll.onScrollToTop} showTextTooltips={false}
      bannerSrc={profile.bannerUrl || undefined} bannerPosition={profile.bannerPosition} highContrast={appearanceControls?.highContrast}
      links={<CatalogueProfileLinks links={links} profileName={profile.name} isSharedView onOpenBio={() => setBioOpen(true)}
        onMessage={onMessage} profileAudio={{ profileId: profile.id, accountId: auth.user?.id ?? null, profileAvatar: profile.avatar,
          editable: false, active: active && !auth.isInitializing && !categoryId && !portalsView }} />} />}
    {active && bioOpen && <Suspense fallback={null}><ProfileBioSheet profileId={profile.id} bio={profile.headline} canEdit={false} showDesktopTitle contentLabel="About" onClose={() => { setBioOpen(false); onBioLandingHandled?.(); }} /></Suspense>}
    {!categoryId && !portalsView && <EmployerOverview profile={profile} onOpen={project => onOpen(project.categoryId,project.id)} />}
    <div ref={catalogueContentRef} id="profile-content" className={`min-w-0 w-full pb-4 ${contentGutter}`}>
      {category && <header className="side-panel-control-row my-3"><button type="button" onClick={onBack} data-ui-control="button" data-control-size="md" data-control-variant="secondary">Back to profile</button><h2 className="min-w-0 truncate px-2 font-semibold">{category.label}</h2></header>}
      {isJourney ? <Suspense fallback={<LoadingSkeleton kind="journey" label="Opening Timeline…"/>}>
        <JourneyView sharedReadOnly active={active} toolbarHost={isMobile ? timelineToolbarHost : null} profile={profile} owner={false} showPopular={false} timelineReturn={journey.restoring ? timelineReturn : undefined} onOpen={(project, portalId, timelineSource) => onOpen(portalId ?? project.categoryId, project.id, timelineSource)} />
        {!isMobile && active && <span hidden data-web-launch-ready="catalogue" />}
      </Suspense> : portalsView ? <Suspense fallback={<LoadingSkeleton kind="rows" label="Opening portals…"/>}>
        <ProfileCollectionGrid shared showTextTooltips={isMobile} profileId={profile.id} kind="portals" portals={profile.categories} people={[]} loading={false} error={null} hasMore={false} onLoadMore={() => undefined} />
        {!isMobile && active && <span hidden data-web-launch-ready="catalogue" />}
      </Suspense>
        : projects.length ? isMobile
          ? <JustifiedImageWall label={`${profile.name} — profile imagery`} columns={density.columns} onColumnsChange={density.setColumns} allowLayoutControls={false} items={items} />
          : <CatalogueProjectGrid label={`${profile.name} — profile imagery`} items={items} />
        : <p className="px-3 py-10 text-[var(--text-secondary)]">No published projects here yet.</p>}
    </div>
  </div>;
}
