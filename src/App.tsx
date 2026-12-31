import { PUBLIC_ORIGIN } from './features/citations/publicOrigin';
import { OptionalAccountSetup } from './components/auth/OptionalAccountSetup';
import { RouteError, routeErrorKind } from './components/ui/RouteError';
import { useWeeklyReadSignal } from './features/reads/useWeeklyReadSignal';
import { rememberLivePortfolio, shouldStartFirstProject } from './features/publishing/firstProject';
import { clearSetupDraft, readSetupDraft } from './features/publishing/setupDraft';
import { MobileScreenActions } from './presentation/mobile/MobileContextActions';
import { SharedContextActions } from './presentation/mobile/SharedContextActions';
import { contextActions } from './presentation/mobile/contextActions';
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { ProductDetailState } from './components/AppDetailPage';
import type { FeatureCardApp } from './components/FeatureCard';
import { HomeFeed } from './components/home/HomeFeed';
import { getProjectAspectRatio, getProjectDescription, getProjectMediaLabel } from './utils/projectPresentation';
import type { Id, ProjectLocation, ProjectView } from './types/domain';
import type { AuthIntent } from './types/auth';
import type { ViewerRole } from './types/viewer';
import type { PublishResult } from './types/publishing';
import { useProjectResolution } from './features/projects/useProjectResolution';
import { MobileProfileWorkspace } from './presentation/mobile/MobileProfileWorkspace';
import { usePrepareProfileAudio } from './components/profile/usePrepareProfileAudio';
import { CollaborationPage } from './components/profile/CollaborationPage';
import { ActivityCollectionPage } from './components/profile/ActivityCollectionPage';
import { ActivityPage, SavedPage, InsightsPage } from './features/library/PersonalPages';
import type { NavigationDestination } from './components/navigation';
import { describeRoute, PROTECTED_ROUTE_KINDS, screenPresetPath, useAppRoute, useRouteNavigator } from './app/useAppRoute';
import { useDesktopTimelineReturn } from './features/journey/desktopTimelineReturn';
import { useMobilePortalCollectionReturn } from './presentation/mobile/useMobilePortalCollectionReturn';
import { AccountEntryBoundary } from './app/AccountEntryBoundary';
import { useLocation, useNavigationType } from 'react-router-dom';
import { EmptyState, LoadingState, LoadingSkeleton, ProjectOpeningLoader } from './components/ui/StateViews';
import { Sidebar } from './components/Sidebar';
import { useDesktopProjectPanels } from './components/profile/useDesktopProjectPanels';
import { SharedProfileSidebar } from './components/profile/SharedProfileSidebar';
import { interactionIntent } from './features/auth/interactionIntent';
import { getTypefaceStack } from './data/typefaces';
import { resolveNavButtonTokens } from './data/navButtonTokens';
import { resolveAccentTokens } from './utils/accentTokens';
import { resolveMacTokens } from './utils/macTokens';
import { readLanguage, writeLanguage, type AppearanceTheme, type StoredAppearanceMode, type StoredLanguage } from './utils/appearancePreferences';
import { useDeviceAppearance } from './hooks/useDeviceAppearance';
import { useScreenInit } from './useScreenInit.js';
import { useFollows } from './features/follows/useFollows';
import { useLiveSessions } from './features/live/useLiveSessions';
import { clearProfileAudioForProfile } from './features/profile/profileAudioPlayback';
import { useCategoryManagement } from './features/profile/useCategoryManagement';
import { useAuth } from './contexts/AuthContext';
import { SessionStatusBanner } from './features/auth/SessionStatusBanner';
import { AlertCircleIcon, XIcon } from 'lucide-react';
import { InterfaceIcon } from './components/ui/InterfaceIcon';
import { InteractionSafePresence } from './components/ui/InteractionSafePresence';
import { useProfileOnboardingStatus } from './features/profile/useProfileOnboarding';
import { DeferredDialog, DeferredSurface, DeferredSurfaceBoundary } from './components/ui/DeferredDialog';
import { PublishConfirmation } from './features/publishing/PublishConfirmation';
import { useProfileData } from './contexts/ProfileDataContext';
import { useProfileProjectQuery } from './features/profile/useProfileProjectQuery';
import { useSharedProfileQuery } from './features/profile/useSharedProfileQuery';
import { AppScreenLayers } from './presentation/AppScreenLayers';
import './app/screenTransitions.css';
import { buildPath } from './app/routes';
import { beginProjectContinuity, isProjectContinuityActive } from './utils/projectContinuity';
import { canAccessProfile } from './domain/contentPlacement';
import { projectBelongsToPortal } from './features/projects/projectPortals';
import { PANEL_LAYOUT_RESET_EVENT } from './utils/panelLayoutDefaults';
import { useCreatorAppearance } from './features/profile/useCreatorAppearance';
import { canResumeRegistration, readSharedReturnPath } from './features/auth/registration';
import { sharedSettingsPath } from './features/sharing/sharedSettings';
import { AppPresentation, AppPresentationProvider } from './presentation/AppPresentation';
import { usePresentation } from './presentation/usePresentation';
import { MobileBackProvider } from './presentation/mobile/MobileBackNavigation';
import { ImmediateNavigationContext } from './presentation/motion/navigationContext';
import { dismissTopModal } from './hooks/useModalFocus';
import { useMobileAuthoringHistory } from './features/publishing/useMobileAuthoringHistory';
import type { HomeStartupProps } from './app/homeStartup';
import { loadMessagesPage, loadStudioPage, loadSearchPage, loadPortalSearchPage, loadSettingsPage, loadProfilePage, loadCategoryPage, loadProfileEditorPage, warmScreenForPath, warmCommonScreens } from './app/screenModules';
import { lazyWithMobileRecovery } from './components/ui/lazyWithMobileRecovery';

// Expensive destinations are loaded only when opened. In particular, the
// spatial discovery stack no longer competes with Home's first navigation frame.
const MessagesPage = lazyWithMobileRecovery(loadMessagesPage);
const StudioPage = lazyWithMobileRecovery(loadStudioPage);
const SearchBrowsePage = lazyWithMobileRecovery(loadSearchPage);
const PublicPortalSearchPage = lazyWithMobileRecovery(loadPortalSearchPage);
const ControlCenterPage = lazyWithMobileRecovery(loadSettingsPage);
const AppDetailPage = lazyWithMobileRecovery(() => import('./components/AppDetailPage').then(module => ({ default: module.AppDetailPage })));
const IconPickerPage = lazyWithMobileRecovery(() => import('./components/profile/IconPickerPage').then(module => ({ default: module.IconPickerPage })));
const PortalsPage = lazyWithMobileRecovery(() => import('./features/profile/PortalsPage').then(module => ({ default: module.PortalsPage })));
const ProfileEditorPage = lazyWithMobileRecovery(loadProfileEditorPage);
const AuthDialog = React.lazy(() => import('./features/auth/AuthDialog').then(module => ({ default: module.AuthDialog })));
const FirstLoginWelcome = React.lazy(() => import('./components/auth/FirstLoginWelcome').then(module => ({ default: module.FirstLoginWelcome })));
const ProfileOnboardingDialog = React.lazy(() => import('./features/profile/ProfileOnboardingDialog').then(module => ({ default: module.ProfileOnboardingDialog })));
// Keep the title input available in the opening interaction for mobile keyboard focus.
import { ProjectSetupScreen } from './features/publishing/ProjectSetupScreen';
const PublishProjectDialog = lazyWithMobileRecovery(() => import('./features/publishing/PublishProjectDialog').then(module => ({ default: module.PublishProjectDialog })));
const PostPublishIdeaDialog = lazyWithMobileRecovery(() => import('./features/publishing/PostPublishIdeaDialog').then(module => ({ default: module.PostPublishIdeaDialog })));
// Profile editing, sorting and the full media viewer are not Home startup work.
// These retain their existing state/props inside the screen's Suspense boundary.
const UserProfilePage = lazyWithMobileRecovery(loadProfilePage);
const ProfileCategoryPage = lazyWithMobileRecovery(loadCategoryPage);
const MAIN_SIDEBAR_COLLAPSED_KEY = 'portalink.mainSidebarCollapsed';

function readMainSidebarCollapsed(): boolean {
  try {
    const stored = window.localStorage.getItem(MAIN_SIDEBAR_COLLAPSED_KEY);
    return stored === 'true';
  } catch {
    return false;
  }
}

function writeMainSidebarCollapsed(isCollapsed: boolean): void {
  try {
    window.localStorage.setItem(MAIN_SIDEBAR_COLLAPSED_KEY, String(isCollapsed));
  } catch {
    // Storage can be unavailable in a private session; the in-memory state
    // remains fully usable for the current visit.
  }
}

/**
 * The one mapping from a canonical project to the detail viewer's view model.
 *
 * Every field is read from the record; nothing is invented. A project with no
 * page count, summary, or extent simply arrives without those fields, and the
 * viewer omits them rather than showing a placeholder.
 */
function toDetailView(view: ProjectView): FeatureCardApp {
  const {
    project,
    creator
  } = view;
  return {
    name: project.title,
    tagline: project.summary,
    icon: '',
    // Only a real filename, from a real uploaded file.
    fileName: project.attachments?.find((attachment) => attachment.isCover)?.fileName ?? project.attachments?.[0]?.fileName,
    pageCount: project.pageCount,
    aspectRatio: getProjectAspectRatio(project),
    description: getProjectDescription(project) ?? undefined,
    mediaLabel: getProjectMediaLabel(project) ?? undefined,
    coverImage: project.cover,
    coverAlt: project.coverAlt,
    coverKind: project.coverKind,
    creatorId: creator.id,
    creatorName: creator.name,
    creatorKind: creator.kind,
    creatorAvatar: creator.avatar
  };
}
// The profile overview is addressed by canonical id and nothing else. There is
// no stand-in identity: an id that does not resolve to a real profile record
// opens no profile page at all, rather than a page assembled from a display name
// and sample content.
export function App(props: HomeStartupProps = {}) {
  return <AppPresentationProvider><AccountEntryBoundary>{accountEntrySignIn => <AppContent {...props} accountEntrySignIn={accountEntrySignIn} />}</AccountEntryBoundary></AppPresentationProvider>;
}

function AppContent({ homeStartupPending = false, homeStartupAttempt = 0, onHomeStartupReady, onHomeStartupShellReady, installedHomeOpening, accountEntrySignIn = false }: HomeStartupProps & { accountEntrySignIn?: boolean }) {
  useWeeklyReadSignal();
  const presentation = usePresentation();
  /**
   * The URL is the destination. Everything a location can express — which
   * surface is open, whose profile, which category, which project, the search
   * query — is derived from it below, so a destination can be pasted, refreshed,
   * and reached with the browser's own Back and Forward buttons.
   */
  const route = useAppRoute();
  useEffect(() => {
    // A direct profile/project link fetches its UI alongside its data. Waiting
    // until the profile record renders would introduce a new request waterfall.
    if (['profile', 'category', 'project', 'sharedProfile', 'sharedCategory', 'sharedProject', 'portals'].includes(route.kind)) {
      void loadProfilePage().catch(() => undefined);
    }
    if (['category', 'project', 'sharedCategory', 'sharedProject'].includes(route.kind)) {
      void loadCategoryPage().catch(() => undefined);
    }
  }, [route.kind]);
  const nav = useRouteNavigator(presentation);
  const isSharedRoute = route.kind === 'sharedProfile' || route.kind === 'sharedCategory' || route.kind === 'sharedProject' || route.kind === 'sharedCollaboration';
  const isCollaborationOpen = route.kind === 'collaboration' || route.kind === 'sharedCollaboration';
  const auth = useAuth();
  const screenLocation = useLocation();
  const screenNavigationType = useNavigationType();
  const { pathname, search, state: navigationState } = screenLocation;
  const settingsReturnPath = route.kind === 'controlCenter' && navigationState && typeof navigationState === 'object'
    && 'settingsReturn' in navigationState && typeof navigationState.settingsReturn === 'string'
    ? readSharedReturnPath(navigationState.settingsReturn) : undefined;
  const isSharedAppearance = isSharedRoute || Boolean(settingsReturnPath && sharedSettingsPath(settingsReturnPath));
  const { mode: appearanceMode, chooseMode: setAppearanceMode, chooseAppearance, theme,
    accentColor, brandingAccentColor, systemGray: navSystemGray, highContrast, reduceTranslucency } = useDeviceAppearance(presentation, isSharedAppearance ? 'public' : 'platform', { publicWebTranslucencyPerVisit: true });
  const creatorAppearance = useCreatorAppearance(auth.viewerProfileId, !isSharedAppearance, { accentColor: brandingAccentColor, systemGray: navSystemGray });
  // Personal interface choices are separate on WEB and MOBILE. Explicit colour
  // choices still update the creator's shared public branding, as before, but
  // branding changes never overwrite either saved personal interface palette.
  const setAccentColor = (value: string) => { chooseAppearance({ accentColor: value }); if (!isSharedAppearance) creatorAppearance.choose({ accentColor: value }); };
  const setNavSystemGray = (value: string) => { chooseAppearance({ systemGray: value }); if (!isSharedAppearance) creatorAppearance.choose({ systemGray: value }); };
  const setHighContrast = (value: boolean) => chooseAppearance({ highContrast: value });
  const setReduceTranslucency = (value: boolean) => chooseAppearance({ reduceTranslucency: value });
  const screenInit = useScreenInit();
  const activeDestination: NavigationDestination = 'Today';
  const [language, setLanguage] = useState<StoredLanguage>(() => readLanguage('auto'));
  // Catalogue choices have their own WEB/MOBILE records. Returning to the
  // platform restores its appearance without copying catalogue choices.
  const interfaceTheme = theme;
  const interfaceHighContrast = highContrast;
  const interfaceReduceTranslucency = reduceTranslucency;
  const interfaceNavSystemGray = navSystemGray;
  const interfaceAccentColor = accentColor;
  // Typography belongs to the project, so the shell holds none of it: the face is
  // carried on the project's own design setting and read through
  // `useProjectTypography` by the surface that presents the work.

  /**
   * Live sessions and the membership lifecycle. This used to be a display string
   * set directly by the broadcast crawl, so the viewer could appear joined to a
   * session that had no id and that no service had been asked about. Membership is
   * now only ever what `LiveService` confirmed.
   */
  const live = useLiveSessions();
  const liveShow = live.joinedSession ? `${live.joinedSession.hostName} — ${live.joinedSession.title}` : null;
  // Carries the title the owner typed, so the record is created with its real
  // name rather than a placeholder that has to be renamed afterwards.
  const [addCategoryRequest, setAddCategoryRequest] = useState<{
    nonce: number;
    label: string;
    iconName?: string;
  } | null>(null);
  const [iconPickerCategoryId, setIconPickerCategoryId] = useState<string | null>(null);
  /**
   * The icon the picker last attempted, so the tile in flight reports progress and
   * a retry re-runs that same choice rather than losing which one was rejected.
   */
  const [attemptedIconName, setAttemptedIconName] = useState<string | null>(null);
  /** Writes the chosen icon through the management boundary, closing only on success. */
  async function chooseCategoryIcon(categoryId: string, iconName: string) {
    setAttemptedIconName(iconName);
    const saved = await management.setCategoryIcon(categoryId, iconName);
    if (saved) {
      setAttemptedIconName(null);
      setIconPickerCategoryId(null);
    }
  }
  function chooseTheme(nextTheme: AppearanceTheme) {
    setAppearanceMode(nextTheme);
  }
  function chooseAppearanceMode(nextMode: StoredAppearanceMode) {
    setAppearanceMode(nextMode);
  }
  // Keep browser-native controls, scrollbars, and portalled UI in the same
  // resolved appearance. The pre-render bootstrap in index.html sets this before
  // React starts; this effect keeps it current after an override or OS change.
  useEffect(() => {
    document.documentElement.dataset.appearance = interfaceTheme;
    document.documentElement.style.colorScheme = interfaceTheme;
  }, [interfaceTheme]);
  // Portalled menus mount directly under body, outside the themed React tree.
  // Mirror appearance and accessibility classes there so those transient
  // controls resolve the same materials and contrast as the window beneath.
  useEffect(() => {
    document.body.classList.toggle('theme-dark', interfaceTheme === 'dark');
    document.body.classList.toggle('theme-light', interfaceTheme === 'light');
    document.body.classList.toggle('high-contrast', interfaceHighContrast);
    document.body.classList.toggle('reduce-translucency', interfaceReduceTranslucency);
  }, [interfaceTheme, interfaceHighContrast, interfaceReduceTranslucency]);
  useEffect(() => {
    writeLanguage(language);
  }, [language]);
  // The document carries the locale and reading direction, so logical layout,
  // directional glyphs, and assistive technology all agree. Automatic follows
  // the browser; explicit preferences remain stable across sessions.
  useEffect(() => {
    const requestedLocale = language === 'auto' ? navigator.language || 'en' : language;
    const baseLanguage = requestedLocale.toLowerCase().split('-')[0];
    const rtlLanguages = new Set(['ar', 'fa', 'he', 'ps', 'ur']);
    document.documentElement.lang = requestedLocale;
    document.documentElement.dir = rtlLanguages.has(baseLanguage) ? 'rtl' : 'ltr';
  }, [language]);
  // Read before the first paint so both the sidebar and the feed start in the
  // user's last layout, without briefly rendering the opposite state.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(readMainSidebarCollapsed);
  useEffect(() => {
    writeMainSidebarCollapsed(isSidebarCollapsed);
  }, [isSidebarCollapsed]);
  /**
   * Which surface is open is a question about the URL, not about nine booleans.
   * Home is the landing surface; Portalink and search are destinations the viewer
   * chooses to go to.
   */
  const isSearchOpen = route.kind === 'search' || route.kind === 'portalink';
  const isPortalSearchOpen = route.kind === 'portalSearch';
  const isPortalsOpen = route.kind === 'portals';
  const isInsightsOpen = route.kind === 'insights';
  const isStudioOpen = route.kind === 'studio';
  const isSavedOpen = route.kind === 'saved';
  const isMobileStudioOpen = presentation === 'mobile' && (isStudioOpen || isSavedOpen);
  const isStudioPageOpen = isStudioOpen || isMobileStudioOpen;
  const inDesignFeature = isPortalsOpen ? 'Portals' as const : null;
  const isActivityOpen = route.kind === 'notifications';
  const personalScreen = isStudioPageOpen ? 'Studio' : isPortalSearchOpen ? 'Portal search' : isSavedOpen ? 'Saved' : isActivityOpen ? 'Activity' : isInsightsOpen ? 'Insights' : null;
  // Private destinations retain the shared account boundary on both presentations.
  const isProtectedRoute = PROTECTED_ROUTE_KINDS.has(route.kind) || isMobileStudioOpen;
  const isMessagesOpen = route.kind === 'messages';
  const isControlCenterOpen = route.kind === 'controlCenter';
  const isProfileEditorRoute = route.kind === 'profileEditor';
  // Records addressed by the URL. Ids only — never a display name.
  const routeProfileId = isProfileEditorRoute ? auth.viewerProfileId : route.kind === 'profile' || route.kind === 'category' || route.kind === 'project' || route.kind === 'activity' || route.kind === 'sharedProfile' || route.kind === 'sharedCategory' || route.kind === 'sharedProject' || route.kind === 'collaboration' || route.kind === 'sharedCollaboration' ? route.profileId : null;
  const profileAudioRouteOwner = auth.isAuthenticated
    ? route.kind === 'profile' || route.kind === 'category' || route.kind === 'project' ? route.profileId
      : route.kind === 'portals' ? auth.viewerProfileId : null
    : null;
  useLayoutEffect(() => {
    if (!profileAudioRouteOwner) return;
    // Clear the departing track before the next profile's autoplay or a video's queued resume runs.
    return () => clearProfileAudioForProfile(profileAudioRouteOwner);
  }, [profileAudioRouteOwner]);
  usePrepareProfileAudio(presentation === 'mobile' && auth.isAuthenticated && route.kind === 'profile'
    && new URLSearchParams(search).get('view') !== 'portals' ? route.profileId : null, auth.user?.id ?? null);
  // Which engagement collection the URL asks for, if any.
  const routeActivityKind = route.kind === 'activity' ? route.activityKind : null;
  const routeCategoryId = route.kind === 'category' || route.kind === 'project' || route.kind === 'sharedCategory' || route.kind === 'sharedProject' ? route.categoryId : null;
  const activeProjectId = route.kind === 'project' || route.kind === 'sharedProject' ? route.projectId : null;
  const routeItemId = route.kind === 'item' ? route.projectId : null;
  /**
   * The query lives in the URL (`/search?q=…`), but the field keeps its own draft
   * so typing stays immediate and the caret is never disturbed. The URL is then
   * mirrored on a short debounce, replacing rather than pushing so a search does
   * not bury the previous destination under one entry per keystroke.
   */
  const [searchQuery, setSearchQuery] = useState(route.kind === 'search' ? route.query : '');
  const routeQuery = route.kind === 'search' ? route.query : null;
  // Back, Forward, or a pasted URL is authoritative over the draft.
  useEffect(() => {
    if (routeQuery !== null) {
      setSearchQuery((current) => current === routeQuery ? current : routeQuery);
    }
  }, [routeQuery]);
  const queryTimerRef = useRef<number | null>(null);
  const searchOriginPathRef = useRef(pathname);
  searchOriginPathRef.current = pathname;
  useEffect(() => () => {
    if (queryTimerRef.current !== null) {
      window.clearTimeout(queryTimerRef.current);
    }
  }, []);
  useEffect(() => {
    // A scheduled search belongs to the screen where the user typed it. Once a
    // newer click changes screens, that old timer loses the right to navigate.
    if (queryTimerRef.current !== null) {
      window.clearTimeout(queryTimerRef.current);
      queryTimerRef.current = null;
    }
  }, [pathname]);
  function changeSearchQuery(next: string) {
    setSearchQuery(next);
    if (queryTimerRef.current !== null) {
      window.clearTimeout(queryTimerRef.current);
    }
    const originPathname = pathname;
    queryTimerRef.current = window.setTimeout(() => {
      queryTimerRef.current = null;
      if (searchOriginPathRef.current !== originPathname) {
        return;
      }
      // Already on a search or browse surface: replace, so the history stack
      // holds the destination rather than every intermediate query.
      nav.search(next, true);
    }, 250);
  }
  // The one session source of truth for the whole application.
  // Sign in is shown over Home as a first-arrival experience. Collapse the
  // navigation visually while it is open, without overwriting the person's
  // saved sidebar preference; closing the dialog restores their own layout.
  const isSignInExperienceOpen = auth.pendingView !== null;
  const hasHandledDirectAuthViewRef = useRef(false);
  useEffect(() => {
    if (hasHandledDirectAuthViewRef.current) {
      return;
    }
    const requestedView = new URLSearchParams(search).get('auth');
    if (requestedView !== 'signIn') {
      return;
    }
    hasHandledDirectAuthViewRef.current = true;
    auth.requestAuth('signIn');
  }, [auth.requestAuth, search]);
  /**
   * Resolving a project or a creator by id lives behind its own boundary. No
   * service is reached from the shell: navigation is all this file owns.
   */
  const projectNavigation = useProjectResolution();
  useEffect(() => {
    // An unresolved tile selection is subordinate to a newer route click. This
    // invalidates the old request so its eventual response cannot reopen work
    // after the viewer has already chosen Home, Messages, or another profile.
    projectNavigation.cancel();
  }, [pathname, projectNavigation.cancel]);
  // The resolver callback is stable; the surrounding resolution object changes
  // as loading settles and must not retrigger the item lookup effect below.
  const resolveProject = projectNavigation.resolveProject;
  /**
   * A profile id in the URL is a request, not a fact. It is confirmed through the
   * read boundary before any profile surface renders, so a pasted, stale, or
   * deleted id produces a truthful not-found rather than opening whichever record
   * a fallback would have handed back.
   */
  /**
   * Which profile the portfolio context belongs to. On a creator route it is the
   * id the URL asked for; elsewhere it is the viewer's own profile. A guest with
   * no creator context has NO profile — there is no fallback id, because handing
   * back a seeded creator invents an identity nobody asked for.
   */
  const viewedProfileId = routeProfileId ?? auth.viewerProfileId;
  /**
   * The discovery surface a project was opened FROM, if it was opened that way.
   *
   * This exists because arriving at a project from Home, an editorial feed, a
   * city page, search, or an activity collection is a different flow from
   * reaching it through the portal's own index: in the first case the viewer was
   * mid-browse and wants to carry on, and there is nothing on the page that says
   * where they came from. It is transient presentation state — never persisted,
   * never part of a route — and it is what gates the return control, so the
   * control cannot appear for a viewer who navigated in through the sidebar.
   */
  const [discoveryReturn, setDiscoveryReturn] = useState<{
    path: string;
    profileId: Id;
  } | null>(null);
  // Project-workspace panels belong to the browsing session rather than to the
  // active category component. Category routes are separate transition layers,
  // so keeping this state at the shell prevents a portal or project selection
  // from silently restoring either panel to its default.
  const [isProjectIndexCollapsed, setIsProjectIndexCollapsed] = useState(false);
  const [isProjectEngagementOpen, setIsProjectEngagementOpen] = useState(false);
  // Public links have distinct product defaults: their portal index starts open
  // and their description rail starts open. They still retain the viewer's
  // explicit choices while that person browses the shared Portalink.
  const [isSharedProjectIndexCollapsed, setIsSharedProjectIndexCollapsed] = useState(false);
  const [isSharedProjectDescriptionOpen, setIsSharedProjectDescriptionOpen] = useState(true);
  useEffect(() => {
    const reset = () => {
      setIsSidebarCollapsed(false);
      setIsProjectIndexCollapsed(false);
      setIsProjectEngagementOpen(false);
      setIsSharedProjectIndexCollapsed(false);
      setIsSharedProjectDescriptionOpen(true);
    };
    window.addEventListener(PANEL_LAYOUT_RESET_EVENT, reset);
    return () => window.removeEventListener(PANEL_LAYOUT_RESET_EVENT, reset);
  }, []);
  const hasEnteredDiscoveryProjectRef = useRef(false);
  useEffect(() => {
    if (!discoveryReturn) {
      hasEnteredDiscoveryProjectRef.current = false;
      return;
    }
    // The offer expires when the viewer leaves the portal they were sent into —
    // a stale "back to discovery" on an unrelated later visit would be a lie
    // about how they got there. Moving between projects inside the same portal
    // keeps it, because the browse they interrupted is still the way back.
    const stillInPortal = (route.kind === 'project' || route.kind === 'category') && routeProfileId === discoveryReturn.profileId;
    if (stillInPortal) {
      hasEnteredDiscoveryProjectRef.current = true;
      return;
    }
    // Setting the return target and navigating are separate React updates. Do
    // not expire the target while the viewer is still on the discovery screen
    // during that hand-off; only expire it after the target was actually entered.
    if (hasEnteredDiscoveryProjectRef.current) {
      setDiscoveryReturn(null);
    }
  }, [discoveryReturn, route.kind, routeProfileId]);
  /**
   * The read itself. The URL is a request, not a fact: the record arrives from
   * `ProfileService` through the query boundary, so a pasted, stale, or deleted
   * id produces a truthful not-found or a retryable failure rather than opening
   * whichever record a fallback would have handed back.
   */
  const { fetchProfile, invalidateProfiles } = useProfileData();
  const ordinaryProfileQuery = useProfileProjectQuery(isSharedRoute || !auth.isAuthenticated ? null : viewedProfileId, route.kind === 'project' ? route.projectId : null, routeCategoryId);
  const sharedProfileQuery = useSharedProfileQuery(isSharedRoute ? viewedProfileId : null,
    route.kind === 'sharedProject' ? route.projectId : null, routeCategoryId);
  const viewedProfileQuery = isSharedRoute ? sharedProfileQuery : ordinaryProfileQuery;
  // Follow state is scoped to the viewed creator. Recheck access before reusing
  // a previously confirmed WEB index while its next project is loading.
  const follows = useFollows(auth.isAuthenticated || isSharedRoute ? viewedProfileId : null);
  const startupShellReady = !auth.viewerProfileId || ['ready', 'error', 'not-found'].includes(viewedProfileQuery.status);
  useEffect(() => {
    if (homeStartupPending && route.kind === 'home') onHomeStartupShellReady?.(startupShellReady);
  }, [homeStartupPending, route.kind, startupShellReady, onHomeStartupShellReady]);
  const retryStartupProfile = viewedProfileQuery.retry;
  const lastStartupAttempt = useRef(homeStartupAttempt);
  useEffect(() => {
    if (!homeStartupPending || lastStartupAttempt.current === homeStartupAttempt) return;
    lastStartupAttempt.current = homeStartupAttempt;
    if (homeStartupAttempt > 0) retryStartupProfile();
  }, [homeStartupAttempt, homeStartupPending, retryStartupProfile]);
  // A same-portal WEB selection replaces only its reader while media resolves.
  // Never carry an index across account, creator, portal or access boundaries.
  const confirmedWebReader = useRef<{ scope: string; profile: NonNullable<typeof viewedProfileQuery.profile> } | null>(null);
  const webReaderScope = presentation === 'web' && !auth.isInitializing && auth.phase !== 'authenticating' && auth.phase !== 'signing-out'
    && (isSharedRoute || (auth.isAuthenticated && auth.phase === 'authenticated'))
    && (route.kind === 'category' || route.kind === 'project' || route.kind === 'sharedCategory' || route.kind === 'sharedProject') && routeProfileId && routeCategoryId
    ? JSON.stringify([auth.user?.id ?? null, auth.viewerProfileId, auth.phase, isSharedRoute, routeProfileId, routeCategoryId]) : null;
  const canRetainWebReader = (profile: NonNullable<typeof viewedProfileQuery.profile>) => profile.id === routeProfileId
    && profile.categories.some(category => category.id === routeCategoryId)
    && !(profile.isPrivate && auth.viewerProfileId !== profile.id && follows.isResolving)
    && canAccessProfile({ profile, viewerProfileId: auth.viewerProfileId, isConfirmedFollower: follows.isFollowing, isSharedRoute });
  if (!webReaderScope || confirmedWebReader.current?.scope !== webReaderScope
    || viewedProfileQuery.status === 'error' || viewedProfileQuery.status === 'not-found' || viewedProfileQuery.status === 'idle'
    || (confirmedWebReader.current && !canRetainWebReader(confirmedWebReader.current.profile))) {
    confirmedWebReader.current = null;
  }
  if (webReaderScope && viewedProfileQuery.status === 'ready') {
    const readyProfile = viewedProfileQuery.profile;
    const confirmed = readyProfile && canRetainWebReader(readyProfile)
      && (!activeProjectId || readyProfile.projects.some(project => project.id === activeProjectId && projectBelongsToPortal(project, routeCategoryId) && (!isSharedRoute || project.isPubliclyVisible !== false)));
    confirmedWebReader.current = confirmed ? { scope: webReaderScope, profile: readyProfile } : null;
  }
  const retainedWebReaderProfile = webReaderScope && activeProjectId && viewedProfileQuery.status === 'loading'
    && confirmedWebReader.current?.scope === webReaderScope
    && confirmedWebReader.current.profile.projects.some(project => project.id === activeProjectId && projectBelongsToPortal(project, routeCategoryId) && (!isSharedRoute || project.isPubliclyVisible !== false))
    ? confirmedWebReader.current.profile : null;
  const isWebReaderLoading = Boolean(retainedWebReaderProfile);
  const viewedProfile = retainedWebReaderProfile ?? viewedProfileQuery.profile;
  // Pointer, touch, or keyboard intent can arrive a beat before navigation.
  // Warm the same canonical profile query the destination consumes so the
  // click does not start a duplicate request or flash an avoidable empty state.
  const warmCreator = useCallback((creatorId: Id) => {
    if (!auth.isAuthenticated) return;
    void fetchProfile(creatorId, 'overview').catch(() => {
      // Prefetch is deliberately silent. If navigation follows, the route owns
      // the truthful error and retry presentation; if it does not, nothing nags.
    });
  }, [fetchProfile, auth.isAuthenticated]);
  useEffect(() => {
    const warm = (event: Event) => {
      const control = event.target instanceof Element ? event.target.closest('a,button') : null;
      if (!control) return;
      const href = control.getAttribute('href');
      const url = href ? new URL(href, window.location.origin) : null;
      if (url && url.origin !== window.location.origin) return;
      const label = control.getAttribute('aria-label') ?? control.textContent?.trim() ?? '';
      const path = url?.pathname ?? (/^(Open messages|Messages)$/.test(label) ? '/messages' : label === 'Studio' ? '/studio' : label === 'Open settings' ? '/control-center' : label === 'Search accounts' ? '/search' : '');
      void warmScreenForPath(path);
      const profileId = /^\/p\/([^/]+)/.exec(path)?.[1];
      if (profileId) { void loadProfilePage().catch(() => undefined); warmCreator(profileId); }
    };
    document.addEventListener('pointerover', warm, true);
    document.addEventListener('focusin', warm, true);
    document.addEventListener('touchstart', warm, { capture: true, passive: true });
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    // Start independent screen downloads after painting the current destination.
    // Idle scheduling protects that first frame; fallback supports mobile Safari.
    let idle: number | undefined;
    let timer: number | undefined;
    const frame = !homeStartupPending && !connection?.saveData && !/^(slow-2g|2g)$/.test(connection?.effectiveType ?? '') ? window.requestAnimationFrame(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(() => { void warmCommonScreens(); }, { timeout: 500 });
      else timer = window.setTimeout(() => { void warmCommonScreens(); }, 200);
    }) : undefined;
    return () => {
      document.removeEventListener('pointerover', warm, true);
      document.removeEventListener('focusin', warm, true);
      document.removeEventListener('touchstart', warm, true);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [warmCreator, homeStartupPending]);
  // The footer always represents the signed-in viewer, even while they browse
  // another creator. Reuse the current read when the viewed portal is their own;
  // only resolve a second record when those identities genuinely differ.
  // The record the service returned IS the answer — it is never re-derived from a
  // seed store, and its own id is authoritative even if the service resolved an
  // alias, so a profile that exists nowhere in the seed data renders exactly as
  // returned.
  // Keep the owner's gallery or mobile Portal mounted while its confirmed
  // profile refreshes after saving layout or project order. The query masks
  // retained records immediately when the account or profile changes.
  const isOwnerProfileRefreshing = (route.kind === 'profile' ||
    (presentation === 'mobile' && route.kind === 'category' && viewedProfile?.id === routeProfileId &&
      viewedProfile?.categories.some(category => category.id === routeCategoryId))) &&
    auth.isAuthenticated && auth.phase === 'authenticated' && viewedProfileQuery.status === 'loading' &&
    viewedProfile !== null && auth.viewerProfileId === viewedProfile.id;
  const isProfileRouteReady = routeProfileId !== null && (viewedProfileQuery.status === 'ready' || isOwnerProfileRefreshing || isWebReaderLoading) && viewedProfile !== null;
  const activeCategoryId = isProfileRouteReady ? routeCategoryId : null;
  // An account can exist without a profile; creator surfaces onboard instead.
  const onboardingStatus = useProfileOnboardingStatus();
  useEffect(() => {
    const callback = new URLSearchParams(search);
    if (!auth.isAuthenticated || !auth.viewerProfileId || !callback.has('onboarding_return')) return;
    const destination = readSharedReturnPath(callback.get('onboarding_return'));
    nav.to(destination ?? '/', true);
  }, [auth.isAuthenticated, auth.viewerProfileId, search, nav]);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [optionalSetupAccount, setOptionalSetupAccount] = useState<string | null>(null);
  useEffect(() => {
    if (auth.isAuthenticated && onboardingStatus === 'required' && !auth.session?.isPasswordRecovery && auth.pendingView !== 'resetPassword') setIsOnboardingOpen(true);
  }, [auth.isAuthenticated, auth.user?.id, onboardingStatus, auth.session?.isPasswordRecovery, auth.pendingView]);
  const resumedRegistration = useRef<string | null>(null);
  useEffect(() => {
    if (!auth.isAuthenticated) {
      resumedRegistration.current = null;
      if (auth.phase === 'unauthenticated') setIsOnboardingOpen(false);
      return;
    }
    const id = auth.user?.registration?.id;
    if (!id || resumedRegistration.current === id || !canResumeRegistration(auth.session, auth.pendingView)) return;
    resumedRegistration.current = id;
    const returnPath = readSharedReturnPath(auth.user?.registration?.returnPath);
    deferredIntentRef.current = auth.consumePendingIntent() ?? (returnPath ? { kind: 'route', path: returnPath, label: 'view shared content' } : deferredIntentRef.current);
    setIsOnboardingOpen(true);
    if (auth.pendingView) auth.closeAuth();
  }, [auth]);
  const closeProfileEditor = useCallback(() => nav.closeProfileEditor(auth.viewerProfileId), [nav, auth.viewerProfileId]);
  const profileEditorFocus = useRef<{ path: string; accountId: string | undefined; opener: HTMLElement | null; main: HTMLElement | null } | null>(null);
  useEffect(() => {
    if (presentation !== 'mobile') return;
    // Retained navigation makes the origin inert, so remember focus beforehand.
    const remember = () => {
      if (isProfileEditorRoute) return;
      const element = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const opener = element !== document.body ? element : null;
      profileEditorFocus.current = { path: `${pathname}${search}${screenLocation.hash}`, accountId: auth.user?.id, opener, main: opener?.closest('main') ?? mainContentRef.current };
    };
    document.addEventListener('portalink-before-navigation', remember);
    return () => document.removeEventListener('portalink-before-navigation', remember);
  }, [presentation, isProfileEditorRoute, pathname, search, screenLocation.hash, auth.user?.id]);
  const profileEditorOrigin = presentation === 'mobile' && profileEditorFocus.current?.accountId === auth.user?.id &&
    profileEditorFocus.current?.path === (navigationState as { profileEditorReturn?: string } | null)?.profileEditorReturn
    ? profileEditorFocus.current ?? undefined : undefined;
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [isFirstProjectPublish, setIsFirstProjectPublish] = useState(false);
  const [journeyMadeIn, setJourneyMadeIn] = useState<string | null>(null);
  const [firstProjectPublisher, setFirstProjectPublisher] = useState(false);
  const [publishResumeDraft, setPublishResumeDraft] = useState<import('./types/publishing').ProjectDraft | undefined>();
  const [mobileContentFirstSession, setMobileContentFirstSession] = useState(false);
  const mobilePublishOpener = useRef<HTMLElement | null>(null);
  const [publishConfirmation, setPublishConfirmation] = useState<{ projectId: string; message: string } | null>(null);
  const [postPublishIdea, setPostPublishIdea] = useState<{ accountId: string; profileId: string; categoryId: string; projectId: string } | null>(null);
  useEffect(() => {
    if (!publishConfirmation) return;
    const timer = window.setTimeout(() => setPublishConfirmation(null), 5000);
    return () => window.clearTimeout(timer);
  }, [publishConfirmation]);
  const [projectSetupAccountId, setProjectSetupAccountId] = useState<string | null>(null);
  const [mobileRecoveryDraft, setMobileRecoveryDraft] = useState<import('./features/publishing/firstProjectDraft').DeviceDraft | null>(null);
  const [mobileRecoveryError, setMobileRecoveryError] = useState('');
  const [projectSetupMetadata, setProjectSetupMetadata] = useState<{categoryId?:string;categoryLabel?:string;title:string;summary:string;cardSummary?:string;sourceSetup?:import('./features/publishing/setupDraft').SetupDraft} | undefined>();
  const [publishTargetCategoryId, setPublishTargetCategoryId] = useState<string | null>(null);
  const [publishAccountId, setPublishAccountId] = useState<string | null>(null);
  const [globalCreateAccountId, setGlobalCreateAccountId] = useState<string | null>(null);
  const isGlobalCreatePending = globalCreateAccountId !== null && globalCreateAccountId === auth.user?.id;
  function setIsGlobalCreatePending(pending: boolean) {
    if (pending) setMobileContentFirstSession(presentation === 'mobile');
    setGlobalCreateAccountId(pending ? auth.user?.id ?? null : null);
  }
  const defaultCategoryRequest = useRef<{ key: string; promise: Promise<unknown> } | null>(null);
  const [globalCreateError, setGlobalCreateError] = useState<string | null>(null);
  const publishingAccountRef = useRef(auth.user?.id ?? null);
  useEffect(() => {
    const accountId = auth.user?.id ?? null;
    if (publishingAccountRef.current === accountId) return;
    const previousAccountId = publishingAccountRef.current;
    publishingAccountRef.current = accountId;
    defaultCategoryRequest.current = null;
    setGlobalCreateAccountId(null);
    setPublishAccountId(null);
    setProjectSetupAccountId(null);
    setMobileRecoveryDraft(null);
    setMobileRecoveryError('');
    setProjectSetupMetadata(undefined);
    setIsPublishOpen(false);
    setPublishResumeDraft(undefined);
    setMobileContentFirstSession(false);
    setPublishTargetCategoryId(null);
    setPublishConfirmation(null);
    setPostPublishIdea(null);
    setGlobalCreateError(null);
    setFirstProjectPublisher(false);
    setJourneyMadeIn(null);
    // Registration can establish its deferred intent earlier in this commit.
    // Keep a guest's first sign-in intent; discard a departing account's intent.
    if (previousAccountId !== null) deferredIntentRef.current = null;
  }, [auth.user?.id]);
  // The page scrolls only when the viewer scrolls it. Nothing moves because
  // somebody stopped moving.
  const mainContentRef = useRef<HTMLElement>(null);
  const productDetailStateRef = useRef<ProductDetailState | undefined>(screenInit.productDetailView ? {
    activeView: screenInit.productDetailView as ProductDetailState['activeView'],
    scrollTop: 0
  } : undefined);
  const shouldReduceMotion = useReducedMotion();
  /**
   * PREVIEW ONLY. A Magic Patterns screen preset describes its destination in the
   * old in-memory state shape. It is translated into a canonical path once, on the
   * first render, and from then on routing is the only navigation source.
   */
  const hasAppliedPresetRef = useRef(false);
  useEffect(() => {
    if (hasAppliedPresetRef.current) {
      return;
    }
    hasAppliedPresetRef.current = true;
    const presetPath = screenPresetPath(screenInit as Record<string, unknown>);
    if (presetPath && presetPath !== pathname) {
      nav.to(`${presetPath}${search}`, true);
    }
    // Deliberately once, at startup: a preset is initialization, not navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { origin: timelineReturn, remember: rememberTimeline, forget: forgetTimeline } = useDesktopTimelineReturn(
    `${auth.user?.id ?? 'guest'}:${isSharedRoute}`, screenLocation.key, presentation === 'web'
  );
  /**
   * Scroll restoration, keyed by path rather than by a hand-rolled history array.
   * Each destination remembers where it was left, so browser Back returns to the
   * same place in the same view; a destination never seen before opens at the top.
   */
  const scrollPositionsRef = useRef(new Map<string, number>());
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  useEffect(() => {
    if (timelineReturn) return;
    const target = scrollPositionsRef.current.get(pathname) ?? 0;
    let frame = 0;
    let attempts = 0;
    const apply = () => {
      if (presentation === 'mobile' && mainContentRef.current?.closest('[data-mobile-screen-restored]')) return;
      if (presentation === 'mobile' && mainContentRef.current?.querySelector('.mobile-profile-wall, .feed-edge-fade, [data-mobile-page-reader]')) return;
      const element = presentation === 'mobile' ? document.scrollingElement : mainContentRef.current;
      if (element) {
        element.scrollTo({
          top: target,
          behavior: 'auto'
        });
        if (Math.abs(element.scrollTop - target) < 2 || attempts > 40) {
          return;
        }
      }
      attempts += 1;
      frame = requestAnimationFrame(apply);
    };
    frame = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(frame);
  }, [pathname, presentation, timelineReturn]);
  useEffect(() => {
    if (presentation !== 'mobile') return;
    const remember = () => scrollPositionsRef.current.set(pathnameRef.current, window.scrollY);
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [presentation]);
  function handleMainScroll(event: React.UIEvent<HTMLElement>) {
    // Content only dissolves into the fixed navigation layer once it starts moving.
    event.currentTarget.classList.toggle('is-at-top', event.currentTarget.scrollTop <= 1);
    // Recorded as it happens, so the position is already known by the time a
    // navigation replaces this view.
    scrollPositionsRef.current.set(pathnameRef.current, event.currentTarget.scrollTop);
  }
  // Ownership is derived from the authenticated account, never from a hardcoded
  // identity. Signed out, every profile is a visitor view.
  const isOwnerMode = !isSharedRoute && auth.viewerProfileId !== null && viewedProfileId === auth.viewerProfileId;
  const isPrivateProfileAccessResolving = Boolean(
    routeProfileId
    && viewedProfile?.isPrivate
    && !isOwnerMode
    && !isSharedRoute
    && follows.isResolving
  );
  const canReadViewedProfile = viewedProfile ? canAccessProfile({
    profile: viewedProfile,
    viewerProfileId: auth.viewerProfileId,
    isConfirmedFollower: follows.isFollowing,
    isSharedRoute,
  }) : true;
  const isProfileAccessDenied = Boolean(routeProfileId && viewedProfile && !isPrivateProfileAccessResolving && !canReadViewedProfile);
  /**
   * One portfolio-management boundary for the whole shell. It lives here rather
   * than inside the sidebar because the icon picker is a page, not a sidebar
   * control: both now write through the same instance, so an icon change gets the
   * same optimistic rollback, pending state, failure message, and exact retry as
   * every other category operation instead of a second mutation path.
   */
  const management = useCategoryManagement(viewedProfileId, isOwnerMode);
  /**
   * Three distinct audiences, not two. Collapsing "not the owner" into one state
   * meant a guest and a signed-in visitor were shown identical surfaces, so a
   * guest was never told which actions need an account and a signed-in visitor
   * was offered no more than someone who had never signed up.
   *
   * This decides what the interface OFFERS. It is not a security boundary: what a
   * viewer is actually allowed to read or change is the service's decision, and a
   * real backend must enforce it independently of anything here.
   */
  const viewerRole: ViewerRole = isOwnerMode ? 'owner' : auth.isAuthenticated ? 'visitor' : 'guest';
  /**
   * Actions that genuinely need an account route through here. The label is
   * what the person was trying to do, so the gate can say so.
   */
  function requireAuth(action: () => void, label = 'continue') {
    if (auth.isAuthenticated) {
      action();
      return;
    }
    auth.requestAuthenticatedDestination(interactionIntent(label, pathname + search));
  }
  // True once an authenticated identity has been observed during this mount.
  const wasAuthenticatedRef = useRef(false);
  // Account entry forwards an interactive sign-in because this content first
  // mounts after authentication. A restored session with no pending intent
  // keeps its requested URL, including pasted deep links and refreshes.
  const interactiveSignInRef = useRef(accountEntrySignIn || Boolean(auth.peekPendingIntent()));
  /**
   * A destination that outlived the sign-in because the account still had to
   * create a profile first. Onboarding interrupts the journey; it does not
   * cancel it, so the destination waits here and is fulfilled afterwards.
   */
  const deferredIntentRef = useRef<AuthIntent | null>(null);
  /*
   * True for the one pass where an account-only URL was left behind by signing
   * out rather than asked for by a guest. That URL is not a destination anybody
   * requested, so the gate must not remember it.
   */
  const signedOutOfProtectedRef = useRef(false);
  /** Takes the person to the destination they were originally reaching for. */
  function fulfilIntent(intent: AuthIntent) {
    if (intent.kind === 'interaction') {
      // The action itself is never replayed — an account mutation must not fire
      // on its own. The person is simply let through.
      return;
    }
    // The sheet is gone by now, so focus belongs on the destination rather than
    // the Sign in control that no longer applies.
    requestAnimationFrame(() => mainContentRef.current?.focus());
    if (intent.kind === 'route') {
      // A URL the person asked for while signed out. It is continued to verbatim,
      // so a pasted or refreshed protected destination survives the whole gate.
      nav.to(intent.path, true);
      return;
    }
    if (intent.kind === 'studio') {
      nav.studio();
      return;
    }
    if (intent.kind === 'create-project') {
      setIsGlobalCreatePending(true);
      if (auth.viewerProfileId) {
        nav.profile(auth.viewerProfileId);
      }
      return;
    }
    if (intent.kind === 'messages') {
      nav.messages(undefined, false, intent.recipientProfileId);
      return;
    }
    // `my-profile` is the only intent that resolves through the authenticated
    // account's own id; every other destination was named explicitly.
    if (intent.kind === 'my-profile') {
      if (auth.viewerProfileId) {
        nav.profile(auth.viewerProfileId);
      }
      return;
    }
    if (intent.kind === 'view-portfolio' && intent.categoryId) {
      nav.category(intent.profileId, intent.categoryId);
      return;
    }
    nav.profile(intent.profileId);
  }
  /**
   * The single post-authentication coordinator. It runs exactly once per
   * sign-in, on the transition into an authenticated session, and never on an
   * unrelated re-render — so nothing here can loop back into the gate.
   */
  useEffect(() => {
    if (auth.phase === 'authenticating') {
      interactiveSignInRef.current = true;
      return;
    }
    // Wait until identity is fully resolved, so nothing is fulfilled — or owner
    // UI shown — while it is still unknown whether this account has a profile.
    if (!auth.isAuthenticated) {
      interactiveSignInRef.current = false;
      /*
       * Signing out of an account-only surface leaves the person standing on a
       * URL they may no longer be there for. Leaving them on it would hand that
       * destination to the gate, and the next sign-in would return them to it
       * rather than to the front door — which is exactly what happened when
       * signing out of Messages. So the session ends at Home.
       */
      if (wasAuthenticatedRef.current && isProtectedRoute) {
        signedOutOfProtectedRef.current = true;
        nav.home(true);
      }
      wasAuthenticatedRef.current = false;
      return;
    }
    if (onboardingStatus === 'unknown') {
      // Identity is still resolving. Leave the transition flag alone — marking
      // it here would make the later "ready" pass look like an ordinary
      // re-render, and the pending destination would never be fulfilled.
      return;
    }
    const justSignedIn = interactiveSignInRef.current;
    interactiveSignInRef.current = false;
    wasAuthenticatedRef.current = true;
    if (!justSignedIn) {
      // A session restored during initialization keeps the current URL. It did
      // not originate in the sign-in sheet and has no landing intent to fulfil.
      return;
    }
    // Signing in lands on Home — the product's front door — unless the person
    // was on their way somewhere more specific, in which case that destination
    // is honoured instead.
    const intent = auth.consumePendingIntent();
    // Creating a profile comes first, but the destination is not lost with it:
    // it waits and is honoured once onboarding finishes.
    if (onboardingStatus === 'required') {
      deferredIntentRef.current = intent ?? deferredIntentRef.current;
      setIsOnboardingOpen(true);
      return;
    }
    if (!intent || intent.kind === 'interaction') {
      /*
       * Nowhere specific was being reached for — either the person simply signed
       * in, or they were gated on an ACTION rather than a destination. Either
       * way the landing place is Home: the product's front door, rather than
       * whichever page the sign-in happened to be triggered from.
       */
      nav.home();
      requestAnimationFrame(() => mainContentRef.current?.focus());
      return;
    }
    fulfilIntent(intent);
    // The explicit phase distinguishes an interactive sign-in from restoring a
    // persisted session; neither unrelated renders nor refreshes earn a redirect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.phase, auth.isAuthenticated, auth.viewerProfileId, onboardingStatus]);
  /**
   * "My profile" means the authenticated account's own profile — never a
   * hardcoded id, and never one inferred from a name or an email.
   */
  function openOwnProfile() {
    if (!auth.isAuthenticated) {
      auth.requestAuthenticatedDestination({
        kind: 'my-profile'
      });
      return;
    }
    if (onboardingStatus === 'required') {
      setIsOnboardingOpen(true);
      return;
    }
    if (auth.viewerProfileId) {
      openProfile(auth.viewerProfileId);
    }
  }
  const activeCategory = isProfileRouteReady && viewedProfile ? viewedProfile.categories.find((category) => category.id === activeCategoryId) ?? null : null;
  // A category id in the URL that this profile does not hold is reported rather
  // than quietly replaced with another category.
  const isCategoryRouteMissing = isProfileRouteReady && activeCategoryId !== null && activeCategory === null;
  /**
   * Guest app browsing is limited to Home. Explicit shared-link routes keep
   * their public read-only behavior. Backend RLS remains the data authority.
   */
  const isRouteBlocked = isProtectedRoute && !auth.isInitializing && !auth.isAuthenticated;
  /**
   * A protected URL asked for while signed out. The destination is preserved
   * verbatim and handed to the gate, so it survives sign-in — and profile
   * onboarding — and is continued to afterwards. The URL itself is left alone:
   * redirecting away would lose what the person asked for.
   */
  useEffect(() => {
    if (!isRouteBlocked) {
      return;
    }
    if (signedOutOfProtectedRef.current) {
      // Left behind by a sign-out, not asked for. The move to Home is already
      // under way, so nothing is remembered and no gate is raised.
      signedOutOfProtectedRef.current = false;
      return;
    }
    auth.requestAuthenticatedDestination({
      kind: 'route',
      path: `${pathname}${search}`,
      label: describeRoute(route)
    });
    // Keyed on the blocked destination, so it asks once per destination.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteBlocked, pathname, search]);
  /**
   * A CREATOR surface reached by an account that has no profile yet. Account
   * settings are deliberately not included: they belong to the account, which
   * exists whether or not a profile does.
   */
  /**
   * A published portfolio category is public. Reading is open; only acting on what
   * you find needs an account.
   */
  function selectProfileCategory(categoryId: string) {
    // A category belongs to a profile, so there is nowhere to go without one.
    if (!viewedProfileId) {
      return;
    }
    // A portal replaces the contents of the existing mobile popup.
    if (isSharedRoute) {
      nav.sharedCategory(viewedProfileId, categoryId);
      return;
    }
    nav.category(viewedProfileId, categoryId);
  }
  function returnFromPortalCollection() {
    const profilePath = viewedProfileId ? buildPath(isSharedRoute ? 'sharedProfile' : 'profile', { profileId: viewedProfileId }) : null;
    const query = new URLSearchParams(search);
    if (presentation === 'mobile' && profilePath === pathname && query.get('view') === 'portals') {
      if (closeMobileProfilePortals(profilePath)) return;
      // A direct link has no observed profile opener. Close just its chooser.
      query.delete('view');
      const remaining = query.toString();
      nav.to(`${profilePath}${remaining ? `?${remaining}` : ''}${screenLocation.hash}`, true);
      return;
    }
    if (Number.isInteger(window.history.state?.idx) && window.history.state.idx > 0) { nav.back(); return; }
    nav.to(viewedProfileId ? buildPath(isSharedRoute ? 'sharedProfile' : 'profile', { profileId: viewedProfileId }) : buildPath('home'), true);
  }
  function returnFromPortal() {
    // React Router's index counts app entries; history.length includes other sites.
    const historyIndex = window.history.state?.idx;
    if (Number.isInteger(historyIndex) && historyIndex > 0) {
      nav.back();
      return;
    }
    const fallback = viewedProfileId && activeCategory?.parentId
      ? buildPath(isSharedRoute ? 'sharedProfileCategory' : 'profileCategory', { profileId: viewedProfileId, categoryId: activeCategory.parentId })
      : isSharedRoute && viewedProfileId ? buildPath('sharedProfile', { profileId: viewedProfileId })
      : isOwnerMode ? buildPath('portals')
      : viewedProfileId ? buildPath('profile', { profileId: viewedProfileId }) : buildPath('home');
    nav.to(fallback, true);
  }
  const { returnToCollection: returnToMobilePortalCollection, closeProfileCollection: closeMobileProfilePortals } = useMobilePortalCollectionReturn(
    presentation === 'mobile' && !auth.isInitializing && auth.phase !== 'authenticating' && auth.phase !== 'signing-out'
      ? `${auth.user?.id ?? 'guest'}:${isSharedRoute}` : null,
    screenLocation,
    screenNavigationType
  );
  function returnToPortalCollection() {
    if (!viewedProfileId) return;
    const categoryRoute = isSharedRoute ? 'sharedProfileCategory' : 'profileCategory';
    const parentPath = activeCategory?.parentId
      ? buildPath(categoryRoute, { profileId: viewedProfileId, categoryId: activeCategory.parentId }) : undefined;
    if (presentation === 'mobile' && activeCategoryId && returnToMobilePortalCollection({
      categoryPath: buildPath(categoryRoute, { profileId: viewedProfileId, categoryId: activeCategoryId }),
      profilePath: buildPath(isSharedRoute ? 'sharedProfile' : 'profile', { profileId: viewedProfileId }),
      owner: isOwnerMode && !isSharedRoute,
      parentPath,
    })) return;
    if (parentPath) {
      nav.to(parentPath, true);
      return;
    }
    const path = isSharedRoute ? buildPath('sharedProfile', { profileId: viewedProfileId })
      : isOwnerMode ? buildPath('portals')
      : `${buildPath('profile', { profileId: viewedProfileId })}?view=portals`;
    nav.to(path, true);
  }
  function continueToPortals() {
    const intent: AuthIntent = { kind: 'route', path: buildPath('portals'), label: 'open your portals' };
    if (!auth.isAuthenticated) {
      auth.requestAuthenticatedDestination(intent);
    } else if (onboardingStatus === 'required') {
      deferredIntentRef.current = intent;
      setIsOnboardingOpen(true);
    }
  }
  /**
   * The single door into a creator's profile. Every entry point — feed card,
   * project preview, search result, sidebar — comes through here, and it is a
   * navigation to a canonical URL rather than a state mutation.
   */
  function openProfile(profileId: string) {
    nav.profile(profileId);
  }
  // Publishing needs an account that owns this profile. A signed-in account
  // with no profile is onboarded rather than allowed to create orphaned work.
  function requestPublish() {
    if (presentation === 'mobile') { requestGlobalPublish(); return; }
    if (onboardingStatus === 'required') {
      setIsOnboardingOpen(true);
      return;
    }
    if (!isOwnerMode) {
      return;
    }
    if (!activeCategory) {
      return;
    }
    setIsFirstProjectPublish(viewedProfile?.projects.length === 0);
    setFirstProjectPublisher(false);
    setMobileContentFirstSession(false);
    setPublishTargetCategoryId(activeCategory.id);
    setPublishAccountId(auth.user?.id ?? null);
    setIsPublishOpen(true);
  }
  /**
   * Create is a primary action, independent of where the viewer happens to be.
   * It returns to the authenticated creator context. Mobile starts with local
   * file preparation and confirms its Portal later in project Details.
   */
  function requestMobilePublish() {
    // The dock hides while a modal is open, before the modal can capture it.
    mobilePublishOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    requestGlobalPublish();
  }
  function closePublisher() {
    setProjectSetupAccountId(null);
    setMobileRecoveryDraft(null);
    setMobileRecoveryError('');
    setProjectSetupMetadata(undefined);
    if (firstProjectPublisher && auth.viewerProfileId) nav.profile(auth.viewerProfileId);
    setIsPublishOpen(false);
    setPublishResumeDraft(undefined);
    setMobileContentFirstSession(false);
    setPublishTargetCategoryId(null);
    setFirstProjectPublisher(false);
    setJourneyMadeIn(null);
    const opener = mobilePublishOpener.current;
    mobilePublishOpener.current = null;
    requestAnimationFrame(() => {
      if (opener?.isConnected && document.activeElement === document.body && !document.querySelector('[aria-modal="true"]')) opener.focus({ preventScroll: true });
    });
  }
  function focusPublishedDestination() {
    requestAnimationFrame(() => {
      if (!document.querySelector('[aria-modal="true"]')) mainContentRef.current?.focus({ preventScroll: true });
    });
  }
  function showPublishConfirmation(result: PublishResult, title: string) {
    setPublishConfirmation({
      projectId: result.projectId,
      message: result.mediaPersisted && !result.sessionOnly
        ? `${title} published.${result.message ? ` ${result.message}` : ''}`
        : `${title} added for this session only. Reloading will clear it.`,
    });
  }
  function returnToPublishedProfile(result: PublishResult) {
    if (auth.viewerProfileId) {
      if ((presentation === 'mobile' || mobileContentFirstSession) && result.projectId) nav.profile(auth.viewerProfileId, result.projectId);
      else nav.profile(auth.viewerProfileId);
    }
  }
  function completeStudioPublication(result: PublishResult, title: string) {
    showPublishConfirmation(result, title);
    returnToPublishedProfile(result);
  }
  function closePostPublishIdea() {
    setPostPublishIdea(null);
    focusPublishedDestination();
  }
  function openPostPublishedIdea(destination: 'idea' | 'catalogue') {
    const completed = postPublishIdea;
    setPostPublishIdea(null);
    if (!completed || !auth.isAuthenticated || completed.accountId !== auth.user?.id || completed.profileId !== auth.viewerProfileId) {
      focusPublishedDestination();
      return;
    }
    const targetPath = destination === 'idea'
      ? buildPath('project', { profileId: completed.profileId, categoryId: completed.categoryId, projectId: completed.projectId })
      : buildPath('profile', { profileId: completed.profileId });
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== targetPath) {
      if (destination === 'idea') nav.project(completed.profileId, completed.categoryId, completed.projectId);
      else nav.profile(completed.profileId);
    }
    focusPublishedDestination();
  }
  function requestGlobalPublish() {
    setGlobalCreateError(null);
    if (!auth.isAuthenticated) {
      auth.requestAuthenticatedDestination({ kind: 'create-project' });
      return;
    }
    if (onboardingStatus === 'required') {
      deferredIntentRef.current = { kind: 'create-project' };
      setIsOnboardingOpen(true);
      return;
    }
    if (!auth.viewerProfileId) {
      return;
    }
    setIsGlobalCreatePending(true);
    if (!isOwnerMode) {
      nav.profile(auth.viewerProfileId);
    }
  }
  const createFirstProjectCategory = management.createCategory;
  useEffect(() => {
    if (!isGlobalCreatePending || !isOwnerMode || !viewedProfile) {
      return;
    }
    if (mobileContentFirstSession) {
      let current = true;
      const accountId = auth.user?.id;
      void (async () => {
        let recoverable: import('./features/publishing/firstProjectDraft').DeviceDraft | null = null;
        let recoveryError = '';
        let initialMetadata: { title: string; summary: string; cardSummary?: string; sourceSetup?: import('./features/publishing/setupDraft').SetupDraft } | undefined;
        try {
          const {listDeviceDrafts, latestDeviceDraft} = await import('./features/publishing/firstProjectDraft');
          if (accountId) recoverable = latestDeviceDraft(await listDeviceDrafts(accountId, viewedProfile.id, true), viewedProfile.categories.map(category=>category.id), true);
        } catch {
          recoveryError = 'Saved upload drafts could not be checked. Your work has not been removed. Close and reopen New project to try again.';
        }
        try {
          const setup = accountId ? readSetupDraft(accountId, viewedProfile.id) : null;
          if (setup && (setup.title || setup.summary || setup.cardSummary)) initialMetadata = { title: setup.title, summary: setup.summary, cardSummary: setup.cardSummary, sourceSetup: setup };
        } catch {
          recoveryError = `${recoveryError ? `${recoveryError} ` : ''}Saved project details could not be opened. Your work has not been removed.`;
        }
        if (!current) return;
        const target = viewedProfile.categories.find(category => category.id === activeCategory?.id);
        setMobileRecoveryDraft(recoverable);
        setMobileRecoveryError(recoveryError);
        setProjectSetupAccountId(null);
        setProjectSetupMetadata(initialMetadata);
        setIsFirstProjectPublish(viewedProfile.projects.length === 0);
        setFirstProjectPublisher(journeyMadeIn !== null);
        setPublishResumeDraft(undefined);
        setPublishTargetCategoryId(target?.id ?? null);
        setPublishAccountId(accountId ?? null);
        setIsPublishOpen(true);
        setGlobalCreateAccountId(null);
      })();
      return () => { current = false; };
    }
    let current = true;
    const createAccountId = auth.user?.id;
    void (async () => {
      const saved = createAccountId
        ? await import('./features/publishing/firstProjectDraft').then(module => module.readFirstProjectDraft(createAccountId, viewedProfile.id)).catch(() => null) : null;
      if (!current) return;
      // Ordinary drafts use their own durable IDs rather than the first-project
      // alias. Offer the same explicit Continue draft entry without changing the
      // existing WEB Journey/legacy publisher or its selected Portal.
      if (!saved && createAccountId) {
        let recoverable: import('./features/publishing/firstProjectDraft').DeviceDraft | null = null;
        let recoveryError = '';
        try {
          const {listDeviceDrafts, latestDeviceDraft} = await import('./features/publishing/firstProjectDraft');
          recoverable = latestDeviceDraft(await listDeviceDrafts(createAccountId, viewedProfile.id, true), viewedProfile.categories.map(category=>category.id));
        } catch {
          recoveryError = 'Saved upload drafts could not be checked. Your work has not been removed. Close and reopen New project to try again.';
        }
        if (!current) return;
        if (recoverable || recoveryError) {
          setMobileRecoveryDraft(recoverable);
          setMobileRecoveryError(recoveryError);
          setProjectSetupAccountId(createAccountId);
          setProjectSetupMetadata(undefined);
          setGlobalCreateAccountId(null);
          return;
        }
      }
      if (!saved && journeyMadeIn === null) {
        setMobileRecoveryDraft(null);
        setMobileRecoveryError('');
        setProjectSetupAccountId(createAccountId ?? null);
        setProjectSetupMetadata(undefined);
        setGlobalCreateAccountId(null);
        return;
      }
      const target = viewedProfile.categories.find(category => category.id === saved?.draft.categoryId) ?? activeCategory ?? viewedProfile.categories[0] ?? null;
      if (!target) {
        const requestKey = `${createAccountId}:${viewedProfile.id}`;
        if (journeyMadeIn !== null && defaultCategoryRequest.current?.key !== requestKey) {
          const request = createFirstProjectCategory('Work', 'Grid2X2Icon');
          defaultCategoryRequest.current = { key: requestKey, promise: request };
          void request.then(category => {
            if (!category && defaultCategoryRequest.current?.promise === request) {
              setGlobalCreateAccountId(null);
              setGlobalCreateError('Could not prepare your project. Please try again.');
            }
          }).finally(() => {
            if (defaultCategoryRequest.current?.promise === request) defaultCategoryRequest.current = null;
          });
        }
        return;
      }
      setIsFirstProjectPublish(viewedProfile.projects.length === 0);
      setFirstProjectPublisher(journeyMadeIn !== null || Boolean(saved));
      setPublishResumeDraft(undefined);
      setPublishTargetCategoryId(target.id);
      setPublishAccountId(auth.user?.id ?? null);
      setIsPublishOpen(true);
      setGlobalCreateAccountId(null);
    })();
    return () => { current = false; };
  }, [activeCategory, auth.user?.id, isGlobalCreatePending, isOwnerMode, viewedProfile, presentation, mobileContentFirstSession, journeyMadeIn, createFirstProjectCategory]);
  useEffect(() => {
    if (presentation === 'mobile' && isOwnerMode && viewedProfile && viewedProfileQuery.status === 'ready' && route.kind === 'profile' && new URLSearchParams(search).get('firstUpload') === '1') {
      if (shouldStartFirstProject(true, viewedProfile.projects.length)) {
        setMobileContentFirstSession(true);
        setGlobalCreateAccountId(auth.user?.id ?? null);
      }
      nav.to(buildPath('profile', { profileId: viewedProfile.id }), true);
    }
  }, [presentation, isOwnerMode, viewedProfile, viewedProfileQuery.status, route.kind, search, auth.user?.id, nav]);
  const canShowPublisher = isPublishOpen && isOwnerMode && publishAccountId !== null
    && publishAccountId === auth.user?.id
    && (mobileContentFirstSession || Boolean(viewedProfile?.categories.some(category => category.id === publishTargetCategoryId)));
  const immediateNavigator = useContext(ImmediateNavigationContext);
  useMobileAuthoringHistory({
    enabled: presentation === 'mobile' && !isSharedRoute && Boolean(auth.user?.id && auth.viewerProfileId),
    active: Boolean(projectSetupAccountId && projectSetupAccountId === auth.user?.id && isOwnerMode) || canShowPublisher,
    scope: JSON.stringify([auth.user?.id, auth.viewerProfileId]),
    href: `${pathname}${search}${screenLocation.hash}`,
    state: navigationState,
    navigator: immediateNavigator,
    dismissTopModal,
    reopen: requestMobilePublish,
  });
  const isTimelineReader = (route.kind === 'project' || route.kind === 'sharedProject')
    && navigationState?.fromTimeline === true;
  /** Opening or closing a project inside its category is a change of URL. */
  function selectProject(projectId: string | null, replace = false) {
    if (!activeCategory || !viewedProfileId) {
      return;
    }
    if (projectId) {
      const options = isTimelineReader ? { fromTimeline: true } : undefined;
      if (isSharedRoute) {
        nav.sharedProject(viewedProfileId, activeCategory.id, projectId, replace || isTimelineReader, options);
        return;
      }
      nav.project(viewedProfileId, activeCategory.id, projectId, replace || isTimelineReader, options);
      return;
    }
    if (isSharedRoute) {
      nav.sharedCategory(viewedProfileId, activeCategory.id);
      return;
    }
    nav.category(viewedProfileId, activeCategory.id);
  }
  function toggleFollowProfile() {
    // Following is a real mutation, so it needs an account behind it.
    requireAuth(() => follows.toggle());
  }
  function openPortalink() {
    nav.portalink();
  }
  /**
   * Messages is a main destination like Studio: it replaces the content area
   * rather than floating above it. It needs an account, so a guest is sent
   * through the gate first.
   */
  function openMessages(recipientProfileId?: string, fromDock = false) {
    const intent: AuthIntent = { kind: 'messages', ...(recipientProfileId ? { recipientProfileId } : {}) };
    if (!auth.isAuthenticated) {
      auth.requestAuthenticatedDestination(isSharedRoute ? interactionIntent('message this creator', pathname + search) : intent);
      return;
    }
    if (onboardingStatus === 'required') {
      deferredIntentRef.current = intent ?? deferredIntentRef.current;
      setIsOnboardingOpen(true);
      return;
    }
    if (fromDock) nav.messages(undefined, false, recipientProfileId, {dockEntry:'messages'});
    else nav.messages(undefined, false, recipientProfileId);
  }
  function navigateTo(destination: NavigationDestination) {
    // A record label is an editorial destination, not a creator profile: it never
    // opens a profile page built from a label name and a sample catalog.
    nav.destination(destination);
  }
  function saveProductDetailState(state: ProductDetailState) {
    productDetailStateRef.current = state;
  }
  /**
   * A project opens at its own URL, so the detail view survives a refresh and
   * closes with the browser's Back button. The record is resolved canonically
   * through the boundary, which is also what reports loading, not-found, and
   * failure — the view is only ever built from a confirmed record.
   */
  const [resolvedItem, setResolvedItem] = useState<{
    projectId: string;
    view: FeatureCardApp;
  } | null>(null);
  useEffect(() => {
    if (!routeItemId || !auth.isAuthenticated) {
      setResolvedItem(null);
      return;
    }
    if (resolvedItem?.projectId === routeItemId) {
      return;
    }
    resolveProject(routeItemId, (view) => setResolvedItem({
      projectId: routeItemId,
      view: toDetailView(view)
    }));
  }, [routeItemId, resolvedItem, resolveProject, auth.isAuthenticated]);
  const selectedApp = routeItemId && resolvedItem?.projectId === routeItemId ? resolvedItem.view : null;
  const routeItemResolution = routeItemId && projectNavigation.resolution?.projectId === routeItemId ? projectNavigation.resolution : null;
  /**
   * A project opens in ONE place: the canonical project viewer at
   * `/p/:profileId/c/:categoryId/:projectId`. It used to open at `/item/:id`
   * when reached from discovery and at the canonical address when reached from a
   * portfolio, so the same work behaved differently depending on where it was
   * found. `/item/...` is now reserved for commerce and editorial products,
   * which are not projects.
   *
   * A surface holding a resolved project passes its address along and opens
   * immediately. One holding only an id (a search row) has the address resolved
   * through the service boundary first — the same boundary that reports
   * loading, not-found, and failure — so nothing opens on an unconfirmed record.
   */
  function openProjectById(
    projectId: Id,
    location?: ProjectLocation,
    options: { openEngagement?: boolean } = {}
  ) {
    if (!auth.isAuthenticated && !isSharedRoute) {
      auth.requestAuthenticatedDestination({ kind: 'route', path: location ? buildPath('project', { profileId: location.profileId, categoryId: location.categoryId, projectId }) : buildPath('home'), label: 'open this project' }, 'signUp');
      return;
    }
    // Where the viewer was when they chose this work, so the portal can offer a
    // way back to it. Transient by design: it is the current session's path, not
    // a stored preference, and it is recorded ONLY on this route — opening a
    // project from the portal's own index never sets it.
    if (location) {
      // Discovery is a deliberate entrance into one selected work. Preserve the
      // existing work-first index treatment, and make Home's requested social
      // context visible; subsequent project and portal choices do not touch
      // either value.
      setIsProjectIndexCollapsed(true);
      if (options.openEngagement) {
        setIsProjectEngagementOpen(true);
      }
      setDiscoveryReturn({
        path: `${pathname}${search}`,
        profileId: location.profileId
      });
      nav.project(location.profileId, location.categoryId, projectId);
      return;
    }
    const origin = `${pathname}${search}`;
    projectNavigation.resolveProject(projectId, (view) => {
      setIsProjectIndexCollapsed(true);
      if (options.openEngagement) {
        setIsProjectEngagementOpen(true);
      }
      setDiscoveryReturn({
        path: origin,
        profileId: view.creator.id
      });
      nav.project(view.creator.id, view.project.categoryId, view.project.id);
    });
  }
  function closeAppDetail() {
    nav.back();
  }
  /**
   * Opening a creator by id, from an attribution, a search hit, or the feed. The
   * profile route confirms the id through the read boundary, so a creator id that
   * resolves to nothing shows a not-found rather than a page assembled from a
   * display name.
   */
  function openFeedCreator(creatorId: Id) {
    if (!auth.isAuthenticated) {
      auth.requestAuthenticatedDestination({ kind: 'view-profile', profileId: creatorId }, 'signUp');
      return;
    }
    if (route.kind === 'search') {
      const returnPath = searchQuery ? `/search?q=${encodeURIComponent(searchQuery)}` : '/search';
      nav.to(`${buildPath('profile', { profileId: creatorId })}?fromSearch=${encodeURIComponent(returnPath)}`);
      return;
    }
    nav.profile(creatorId);
  }
  function closeUserProfile() {
    nav.back();
  }
  // Resolved only when a preference that feeds it actually changes. These two
  // resolvers build whole token maps, and they were being re-run — and the style
  // object rebuilt — on every render of the root, which is every keystroke,
  // hover, and navigation in the product.
  /**
   * When the URL names something that cannot be shown, the page says so. None of
   * these fall back to another record or to sample content: a blocked destination
   * is preserved, an unknown address is reported, and an id that resolves to
   * nothing produces a not-found rather than somebody else's work.
   */
  const openingProjectId = route.kind === 'project' || route.kind === 'sharedProject' ? route.projectId : activeProjectId;
  const routeStateView = isProfileEditorRoute && (auth.isInitializing || auth.phase === 'authenticating' || auth.phase === 'signing-out') ? <LoadingState label="Opening profile editor…" /> : isRouteBlocked ? <EmptyState title="Sign in required" description={`Sign in to ${describeRoute(route)}. This page will reopen after sign-in.`} secondaryAction={{ label: "Back to Home", onClick: nav.home }} action={{
    label: 'Sign in',
    onClick: () => auth.requestAuth('signIn')
  }} /> : isProfileEditorRoute && !auth.viewerProfileId ? <EmptyState title="Create your profile first" description={auth.user?.isEmailVerified ? 'Create your profile before editing its details.' : 'Confirm your email address before creating your profile.'} action={{
    label: auth.user?.isEmailVerified ? 'Create profile' : 'Back',
    onClick: () => {
      if (!auth.user?.isEmailVerified) { closeProfileEditor(); return; }
      deferredIntentRef.current = { kind: 'route', path: buildPath('profileEditor'), label: 'edit your profile' };
      setIsOnboardingOpen(true);
    }
  }} />  : route.kind === 'unknown' ? <RouteError kind="not-found" onBack={nav.back} onHome={nav.home} />
  : routeItemId && !selectedApp && (!routeItemResolution || routeItemResolution.state === 'loading') ? <LoadingState label="Opening item…" />
  : routeItemId && routeItemResolution?.state === 'not-found' ? <RouteError kind="not-found" onBack={nav.back} onHome={nav.home} />
  : routeItemId && routeItemResolution?.state === 'error' ? <RouteError kind="network" onBack={nav.back} onHome={nav.home} />
  : routeProfileId && viewedProfileQuery.status === 'loading' && !isOwnerProfileRefreshing && !isWebReaderLoading
    ? (openingProjectId && presentation === 'mobile' ? <ProjectOpeningLoader /> : <LoadingSkeleton kind={openingProjectId ? 'reader' : 'profile'} projectId={openingProjectId ?? undefined} label="Opening profile…" />)
  : routeProfileId && viewedProfileQuery.status === 'not-found' ? <RouteError kind="not-found" onBack={nav.back} onHome={nav.home} />
  : routeProfileId && viewedProfileQuery.status === 'error' ? <RouteError kind={routeErrorKind(viewedProfileQuery.error)} onBack={nav.back} onHome={nav.home} />
  : isPrivateProfileAccessResolving ? (openingProjectId && presentation === 'mobile' ? <ProjectOpeningLoader /> : <LoadingState label="Checking profile access…" />)
  : isProfileAccessDenied ? <RouteError kind="no-access" onBack={nav.back} onHome={nav.home} />
  : isCategoryRouteMissing ? <RouteError kind="not-found" creatorHandle={viewedProfile?.handle} onBack={nav.back} onHome={nav.home} onCreator={() => {if(viewedProfileId){if(isSharedRoute)nav.sharedProfile(viewedProfileId);else nav.profile(viewedProfileId);}}} /> : null;
  /*
   * The discovery feed scrolls ITSELF, because its search field has to hold its
   * place on screen while the work moves under it. That only works if the page
   * wrapper is given a definite height — otherwise it grows to the content, the
   * shell scrolls instead, and the field travels away with the grid. So the feed
   * joins the views that manage their own scrolling. The condition mirrors the
   * branch that actually renders the feed, so no other view is constrained by it.
  */
  const isFeedView = !isCollaborationOpen && !isProfileEditorRoute && !personalScreen && !routeStateView && !isControlCenterOpen && !iconPickerCategoryId && !inDesignFeature && !isMessagesOpen && !isSearchOpen && !(routeActivityKind && isProfileRouteReady && viewedProfile) && !(activeCategory && viewedProfile) && !((route.kind === 'profile' || route.kind === 'sharedProfile') && isProfileRouteReady && viewedProfile);
  /**
   * One stable identity per workspace. Project selection remains inside its
   * category workspace, so its canvases and local viewer state are not remounted
   * merely to animate a route. Full workspace navigation receives a new layer.
   */
  const screenTransitionKey = routeStateView ? `route-state-${pathname}` : isCollaborationOpen ? `collaboration-${viewedProfileId}-${isSharedRoute}` : isProfileEditorRoute ? `profile-editor-${auth.user?.id ?? 'guest'}-${auth.viewerProfileId ?? 'setup'}` : personalScreen ? `personal-${personalScreen}-${auth.user?.id ?? 'guest'}` : isControlCenterOpen ? 'control-center' : iconPickerCategoryId ? `icon-picker-${iconPickerCategoryId}` : inDesignFeature ? `in-design-${inDesignFeature.toLowerCase()}` : isMessagesOpen ? 'messages' : isSearchOpen ? 'search' : routeActivityKind && viewedProfileId ? `activity-${viewedProfileId}-${routeActivityKind}` : activeCategoryId ? `${isSharedRoute ? 'shared-' : ''}category-${viewedProfileId}-${activeCategoryId}` : (route.kind === 'profile' || route.kind === 'sharedProfile') && viewedProfileId ? `${isSharedRoute ? 'shared-' : ''}profile-${viewedProfileId}` : activeDestination;
  const screenMainClassName = `scroll-edge-fade is-at-top min-h-0 w-full flex-1 ${isProfileEditorRoute || activeCategory || isSearchOpen || isMessagesOpen || isStudioPageOpen || isPortalSearchOpen || inDesignFeature ? 'overflow-hidden' : 'overflow-y-auto'} ${activeCategory ? '' : 'mono-icons'}`;
  const screenAriaLabel = isCollaborationOpen ? `${viewedProfile?.name ?? 'Creator'} collaboration` : isControlCenterOpen ? 'Settings' : isProfileEditorRoute ? 'Edit profile' : personalScreen ?? inDesignFeature ?? (isMessagesOpen ? 'Messages' : isSearchOpen ? 'Search and browse' : activeCategory ? `${viewedProfile?.name ?? 'Catalogue'} · ${activeCategory.label}${isSharedRoute ? ' · shared read-only view' : ''}` : (route.kind === 'profile' || route.kind === 'sharedProfile') && viewedProfile ? `${viewedProfile.name} profile${isSharedRoute ? ' · shared read-only view' : ''}` : selectedApp ? `${selectedApp.name} details` : `${activeDestination} content`);
  const portalsPage = <PortalsPage key={`${auth.user?.id ?? 'guest'}:${viewedProfileId ?? 'setup'}`} profileQuery={viewedProfileQuery} profileContext={route.kind === 'profile'} onboardingStatus={onboardingStatus} management={management} accentColor={interfaceAccentColor} theme={interfaceTheme} onChangeCategoryIcon={setIconPickerCategoryId} onContinue={continueToPortals} onSelectCategory={selectProfileCategory} onBack={returnFromPortalCollection} />;
  const canShareActiveCategory = Boolean(isOwnerMode && activeCategory && viewedProfile && !viewedProfile.isPrivate
    && management.arrangement?.categoryOrder.includes(activeCategory.id) && !management.isLoadingArrangement && !management.arrangementError
    && management.pending?.kind !== 'arrangement'
    && !management.arrangement.hiddenCategoryIds.includes(activeCategory.id));
  const desktopProjectPanels = useDesktopProjectPanels(!isSharedRoute && Boolean(activeProjectId && activeCategory),
    `${viewedProfileId}:${activeCategoryId}`, isSidebarCollapsed, setIsSidebarCollapsed);
  const categoryPage = activeCategory && viewedProfile ? <ProfileCategoryPage desktopPanels={!isSharedRoute ? desktopProjectPanels : undefined} profile={viewedProfile} category={activeCategory} viewerRole={viewerRole} activeProjectId={activeProjectId} readerLoading={isWebReaderLoading} onBack={returnFromPortal} onBackToPortals={returnToPortalCollection} onOpenOwnerProfile={() => isSharedRoute ? nav.sharedProfile(viewedProfile.id) : nav.profile(viewedProfile.id)} onSelectProject={selectProject} onSelectSubPortal={selectProfileCategory} onCreateProject={isOwnerMode ? requestPublish : undefined} categoryManagement={isOwnerMode && !isSharedRoute ? management : undefined} isIndexCollapsed={isSharedRoute ? isSharedProjectIndexCollapsed : isProjectIndexCollapsed} onIndexCollapsedChange={isSharedRoute ? setIsSharedProjectIndexCollapsed : setIsProjectIndexCollapsed} isEngagementOpen={isSharedRoute ? isSharedProjectDescriptionOpen : isProjectEngagementOpen} onEngagementOpenChange={isSharedRoute ? setIsSharedProjectDescriptionOpen : setIsProjectEngagementOpen} sharedReadOnly={isSharedRoute} canShareCategory={canShareActiveCategory} onReturnToTimeline={isTimelineReader ? returnFromPortal : undefined} onReturnToDiscovery={!isSharedRoute && discoveryReturn ? () => {
        const target = discoveryReturn.path;
        const viewTransition = activeProjectId ? beginProjectContinuity(activeProjectId, 'return') : false;
        setDiscoveryReturn(null);
        nav.to(target, false, viewTransition);
      } : undefined} portalAppearance={{ accentColor: interfaceAccentColor, theme: interfaceTheme }} onChangeCategoryIcon={isOwnerMode ? setIconPickerCategoryId : undefined} /> : null;
  const webPortalScope = categoryPage && !routeStateView && !iconPickerCategoryId
    ? JSON.stringify([auth.user?.id ?? null, viewedProfileId, isSharedRoute]) : undefined;
  const mobileWallScrollKey = `mobile-profile-wall:${auth.user?.id ?? 'guest'}:${viewedProfile?.id}:${isSharedRoute}`;
  const revealPublishedProjectId = presentation === 'mobile' && isOwnerMode && route.kind === 'profile' && screenNavigationType === 'PUSH'
    && typeof navigationState?.revealPublishedProjectId === 'string' ? navigationState.revealPublishedProjectId : undefined;
  const profilePage = viewedProfile ? <UserProfilePage key={`${auth.user?.id ?? 'guest'}:${viewedProfile.id}:${isSharedRoute}`} profile={viewedProfile} timelineReturn={timelineReturn} onLeaveTimeline={forgetTimeline} publishedProjectId={firstProjectPublisher && isFirstProjectPublish ? publishConfirmation?.projectId : undefined} revealPublishedProjectId={revealPublishedProjectId} onBack={closeUserProfile} mobilePortalsView={portalsPage} mobileWallScrollMemory={{
    read: () => scrollPositionsRef.current.get(mobileWallScrollKey) ?? 0,
    save: top => { scrollPositionsRef.current.set(mobileWallScrollKey, top); }
  }} onMobileViewChange={(view) => {
        const path = buildPath(isSharedRoute ? 'sharedProfile' : 'profile', { profileId: viewedProfile.id });
        const query = new URLSearchParams(pathname === path ? search : '');
        if (view === 'projects' && pathname === path && query.get('view') === 'portals') { returnFromPortalCollection(); return; }
        if (view === 'projects') query.delete('view');
        else query.set('view', view);
        const remaining = query.toString();
        const hash = pathname === path ? screenLocation.hash : '';
        const target = `${path}${remaining ? `?${remaining}` : ''}${hash}`;
        if (target !== `${pathname}${search}${screenLocation.hash}`) nav.to(target);
      }} viewerRole={viewerRole} isSharedView={isSharedRoute} onBeforeShare={creatorAppearance.flush} shareUrl={isOwnerMode ? `${PUBLIC_ORIGIN}${buildPath('sharedProfile', {
        profileId: viewedProfile.id
      })}` : undefined} follow={isSharedRoute && auth.viewerProfileId === viewedProfile.id ? undefined : {
        isFollowing: follows.isFollowing,
        isRequested: follows.isRequested,
        isResolving: follows.isResolving,
        resolveError: follows.resolveError,
        isPending: follows.isPending,
        mutationError: follows.mutationError,
        onToggle: toggleFollowProfile,
        onRetry: follows.retryMutation
      }} onSignInRequest={() => isSharedRoute ? auth.requestAuthenticatedDestination(interactionIntent('follow this creator', pathname + search)) : auth.requestAuth('signIn')} onOpenProject={(projectId, categoryId, options) => {
        if (options?.timelineSource) rememberTimeline(options.timelineSource, mainContentRef.current);
        if (isSharedRoute) {
          nav.sharedProject(viewedProfile.id, categoryId, projectId, false, options);
          return;
        }
        if (options?.openComments) {
          setIsProjectEngagementOpen(true);
        }
        // The profile is the entrance to this creator's Portal, not a discovery
        // feed. Navigate directly so the Portal index opens alongside the chosen
        // project; discovery-only return state would intentionally collapse it.
        nav.project(viewedProfile.id, categoryId, projectId, false, options);
      }} onAddJourneyProject={isOwnerMode ? year => { setJourneyMadeIn(year ? `${year}-01` : ''); requestGlobalPublish(); } : undefined} onPublishProject={isOwnerMode ? requestGlobalPublish : undefined} onEditProfile={isOwnerMode ? nav.profileEditor : undefined} onMessage={() => openMessages(auth.viewerProfileId === viewedProfile.id ? undefined : viewedProfile.id)} onAddCategory={isOwnerMode ? (label, iconName) => setAddCategoryRequest((request) => ({
        nonce: (request?.nonce ?? 0) + 1,
        label,
        iconName
      })) : undefined} onOpenActivity={isOwnerMode ? (kind) => nav.activity(viewedProfile.id, kind) : undefined} /> : null;
  const canShowOwnPortalsWorkspace = profilePage && isOwnerMode && auth.isAuthenticated && !auth.isInitializing && auth.phase !== 'signing-out' && viewedProfileQuery.status === 'ready' && onboardingStatus !== 'required';
  const mobilePortalsWorkspace = canShowOwnPortalsWorkspace
    ? <MobileProfileWorkspace overview={profilePage} view="portals">{React.cloneElement(portalsPage, { profilePopup: true })}</MobileProfileWorkspace>
    : portalsPage;
  // Mobile readers keep the actual preceding workspace mounted, including while
  // the project loads. Selection within one reader keeps its stable profile key;
  // Timeline readers retain their separate filter/scroll return identity.
  const mobileProfileKey = presentation === 'mobile' && isTimelineReader
    ? `mobile-timeline-reader-${auth.user?.id ?? 'guest'}-${routeProfileId}-${isSharedRoute}`
    : presentation === 'mobile' && (route.kind === 'project' || route.kind === 'sharedProject')
      ? `mobile-project-reader-${auth.user?.id ?? 'guest'}-${routeProfileId}-${isSharedRoute}`
    : !isProfileEditorRoute && !routeStateView && !personalScreen && !isControlCenterOpen && !iconPickerCategoryId && viewedProfile &&
    (categoryPage || ((route.kind === 'profile' || route.kind === 'sharedProfile') && isProfileRouteReady) || (isPortalsOpen && canShowOwnPortalsWorkspace))
      ? `mobile-profile-${auth.user?.id ?? 'guest'}-${viewedProfile.id}-${isSharedRoute}` : undefined;
  const screenContent = <div data-screen-scroll={isProfileEditorRoute || activeCategory || isMessagesOpen || isSearchOpen || isFeedView || isPortalsOpen || isStudioPageOpen || isPortalSearchOpen ? 'nested' : 'page'} className={`feed-starfield min-h-full ${isProfileEditorRoute || activeCategory || isMessagesOpen || isSearchOpen || isFeedView || isPortalsOpen || isStudioPageOpen || isPortalSearchOpen ? 'h-full' : ''}`}>
      <DeferredSurfaceBoundary active resetKey={screenTransitionKey} onClose={() => {
        if (isProfileEditorRoute) closeProfileEditor();
        else if (isControlCenterOpen) nav.closeSettings();
        else if (iconPickerCategoryId) {
          management.dismissFailure();
          setAttemptedIconName(null);
          setIconPickerCategoryId(null);
        } else nav.back();
      }}><React.Suspense fallback={openingProjectId && presentation === 'mobile' ? <ProjectOpeningLoader /> : <LoadingSkeleton kind={openingProjectId ? 'reader' : isStudioPageOpen ? 'studio' : isPortalSearchOpen ? 'grid' : 'profile'} projectId={openingProjectId ?? undefined} label="Opening" />}>
      {routeStateView ? <div data-route-state="" className={routeStateView.type === RouteError ? "min-h-full" : "px-[var(--content-gutter)] py-10"}>{routeStateView}</div> : isProfileEditorRoute && auth.isAuthenticated && auth.viewerProfileId ? <ProfileEditorPage key={auth.viewerProfileId} profileId={auth.viewerProfileId} returnFocusTarget={profileEditorOrigin} onClose={closeProfileEditor} onSaved={closeProfileEditor} /> : isControlCenterOpen ? <ControlCenterPage sharedReadOnly={isSharedAppearance} onOpenProfile={openOwnProfile} appearanceSaving={!isSharedAppearance && creatorAppearance.saving} appearanceError={isSharedAppearance ? null : creatorAppearance.saveError ?? creatorAppearance.loadError} onRetryAppearance={() => { if (isSharedAppearance) return; if (creatorAppearance.loadError) creatorAppearance.retryLoad(); else void creatorAppearance.flush().catch(() => undefined); }} theme={theme} appearanceMode={appearanceMode} onAppearanceModeChange={chooseAppearanceMode} systemGray={navSystemGray} onSystemGrayChange={setNavSystemGray} accentColor={accentColor} onAccentColorChange={setAccentColor} highContrast={highContrast} onHighContrastChange={setHighContrast} reduceTranslucency={reduceTranslucency} onReduceTranslucencyChange={setReduceTranslucency} onBack={nav.closeSettings} /> : iconPickerCategoryId ? <IconPickerPage categoryLabel={viewedProfile?.categories.find((category) => category.id === iconPickerCategoryId)?.label ?? 'Category'} currentIconName={management.categoryIcons[iconPickerCategoryId] ?? viewedProfile?.categories.find((category) => category.id === iconPickerCategoryId)?.iconName ?? ''} isSaving={management.pending?.kind === 'icon'} savingIconName={attemptedIconName} failureMessage={management.failure?.kind === 'icon' ? management.failure.message : null} onRetry={management.failure?.kind === 'icon' && attemptedIconName ? () => void chooseCategoryIcon(iconPickerCategoryId, attemptedIconName) : undefined} onDismissFailure={management.dismissFailure} onSelect={(iconName) => {
        // The picker remains an ordinary screen. Only this outer snapshot moves.
        void chooseCategoryIcon(iconPickerCategoryId, iconName);
      }} onBack={() => {
        management.dismissFailure();
        setAttemptedIconName(null);
        setIconPickerCategoryId(null);
      }} /> : isStudioPageOpen ? (auth.isAuthenticated && !auth.isInitializing && auth.phase !== 'authenticating' && auth.phase !== 'signing-out' ? <StudioPage onNewProject={presentation === 'mobile' ? requestMobilePublish : requestGlobalPublish} key={auth.user?.id} savedRoute={isSavedOpen} onBack={() => nav.back()} onOpenProject={openProjectById} onPublishedProject={completeStudioPublication} /> : <LoadingState label="Opening Studio…" />) : isPortalSearchOpen ? <PublicPortalSearchPage key={auth.user?.id} onBack={() => nav.back()} /> : isSavedOpen ? <SavedPage key={auth.user?.id} onBack={() => nav.back()} onOpenProject={openProjectById} /> : isActivityOpen ? <ActivityPage key={auth.user?.id} onBack={() => nav.back()} /> : isInsightsOpen ? <InsightsPage key={auth.user?.id} onBack={() => nav.back()} /> : isPortalsOpen ? mobilePortalsWorkspace : isMessagesOpen ? <MessagesPage key={auth.viewerProfileId ?? auth.user?.id ?? 'guest'} onBack={() => nav.back()} initialRecipientId={route.kind === 'messages' ? route.recipientId ?? null : null} initialConversationId={route.kind === 'messages' ? route.conversationId ?? null : null} onConversationChange={(conversationId, replace) => nav.messages(conversationId ?? undefined, replace)} /> : isSearchOpen ? <SearchBrowsePage onBack={() => nav.back()} query={searchQuery} onQueryChange={changeSearchQuery} onOpenProject={openProjectById} onOpenCreator={(creatorId) => openFeedCreator(creatorId)} onWarmCreator={warmCreator} live={live} view={route.kind === 'portalink' ? route.locationId ? 'location' : 'world' : 'atlas'} locationId={route.kind === 'portalink' ? route.locationId ?? null : null} onOpenAtlas={() => nav.search('')} onOpenWorld={() => nav.portalink()} onReturnHome={() => nav.home()} onOpenLocation={(locationId) => nav.to(`/portalink/${encodeURIComponent(locationId)}`)} /> : routeActivityKind && isProfileRouteReady && viewedProfile ? <div className="w-full">
          <ActivityCollectionPage key={`${auth.user?.id}:${viewedProfile.id}:${routeActivityKind}`} kind={routeActivityKind} profileName={viewedProfile.name} isViewerOwnCollection={auth.viewerProfileId !== null && auth.viewerProfileId === viewedProfile.id} onBack={() => nav.back()} onOpenProject={openProjectById} />
        </div> : isCollaborationOpen && isProfileRouteReady && viewedProfile ? <CollaborationPage profile={viewedProfile} onBack={() => nav.closeCollaboration(viewedProfile.id, isSharedRoute)} /> : categoryPage && profilePage ? <MobileProfileWorkspace overview={profilePage} projectSelected={activeProjectId !== null}>{categoryPage}</MobileProfileWorkspace> : (route.kind === 'profile' || route.kind === 'sharedProfile') && isProfileRouteReady && profilePage ? <MobileProfileWorkspace overview={profilePage} /> : <HomeFeed startupPending={homeStartupPending && route.kind === 'home'} startupAttempt={homeStartupAttempt} onStartupReady={onHomeStartupReady}
          installedHomeOpening={route.kind === 'home' ? installedHomeOpening : null} emptyAction={{ label: auth.isAuthenticated ? 'Publish a project' : 'Create your catalogue', onClick: requestGlobalPublish }} emptySecondaryAction={{ label: 'Explore the world', onClick: openPortalink }} isSidebarCollapsed={isSidebarCollapsed || isSignInExperienceOpen} showSearchPlaceholder={route.kind === 'home'} onExploreWorld={openPortalink} onSearchUsers={() => nav.search('')} onOpenProject={(projectId, location) => openProjectById(projectId, location, {
        openEngagement: true
      })} onOpenCreator={(creatorId) => openFeedCreator(creatorId)} onWarmCreator={warmCreator} scrollMemoryKey="home" />}
      </React.Suspense></DeferredSurfaceBoundary>
    </div>;
  const rootTokenStyle = useMemo(() => ({
    '--accent-color': interfaceAccentColor,
    // The chosen accent resolves into its whole interaction family here, once,
    // so every component already reading an accent token updates immediately.
    ...resolveAccentTokens(interfaceAccentColor, interfaceTheme),
    // Neutral controls across the product read this shared family, so one
    // System Gray or accessibility change updates every interface surface.
    ...resolveNavButtonTokens(interfaceTheme, interfaceAccentColor, interfaceHighContrast, interfaceReduceTranslucency, interfaceNavSystemGray),
    // Selection and focus in the macOS token family follow the chosen accent,
    // rather than being pinned to a fixed blue. Their appearance-dependent
    // companions (labels, surfaces, fills, separators) resolve from the theme and
    // preference classes on this same element, so there is one source of truth.
    ...resolveMacTokens(interfaceAccentColor, interfaceTheme),
    // Interface typography is fixed; only project presentation varies.
    '--app-font': getTypefaceStack('default')
  }) as React.CSSProperties, [interfaceAccentColor, interfaceTheme, interfaceHighContrast, interfaceReduceTranslucency, interfaceNavSystemGray]);
  /*
   * The shell paints from the macOS token set: the window surface, the interface
   * face, and the primary label colour. `text-gray-900` was a hardcoded value
   * that could not follow the appearance setting; `--mac-label-primary` does,
   * inverting with `.theme-dark` on this same element.
   */
  return <AppPresentation publicProjectViewer={Boolean(isSharedRoute && activeProjectId && activeCategory && viewedProfile)} showFloatingActions={!(routeStateView?.type === RouteError) && !(presentation === 'mobile' && isPortalSearchOpen)} data-layout-mode="adaptive" style={rootTokenStyle} className={`app-shell codex-shell ps-platform-ui accent-theme monochrome-ui theme-${interfaceTheme} ${isSharedRoute ? 'shared-portalink-shell' : ''} ${interfaceHighContrast ? 'high-contrast' : ''} ${interfaceReduceTranslucency ? 'reduce-translucency' : ''} app-typeface flex h-screen min-h-0 w-full overflow-hidden bg-[var(--mac-window-bg)] text-[var(--mac-label-primary)] antialiased`}>
      {isSharedRoute ? <SharedContextActions title={viewedProfile?.name} /> : !auth.isAuthenticated ? null : presentation === 'mobile' && ((route.kind === 'portalink' && !route.locationId) || (route.kind === 'profile' && !isOwnerMode) || (route.kind === 'home' && !isSearchOpen && !isMessagesOpen && !isMobileStudioOpen && !activeProjectId)) ? null : <MobileScreenActions model={contextActions(isSearchOpen ? 'explore' : isMessagesOpen ? 'messages' : isStudioPageOpen ? 'studio' : activeProjectId ? 'project' : route.kind === 'profile' || route.kind === 'category' ? 'profile' : route.kind === 'home' ? 'home' : 'settings', { signedIn: auth.isAuthenticated, owner: isOwnerMode }, { handlers: {
        bookmarks: () => nav.to('/saved'),
        search: () => nav.search(''), explore: openPortalink, newProject: requestMobilePublish,
        ...(route.kind === 'home' ? { viewProfile: openOwnProfile } : {}),
        settings: nav.controlCenter, insights: () => nav.to(buildPath('insights')),
        ...(liveShow ? { leaveLive: live.leave } : {}),
      } })} />}
      <MobileBackProvider onBack={isProfileEditorRoute ? closeProfileEditor : isCollaborationOpen && viewedProfileId ? () => nav.closeCollaboration(viewedProfileId, isSharedRoute) : nav.back}>
      {!isProfileEditorRoute && (isSharedRoute || auth.isAuthenticated) && !(routeStateView?.type === RouteError && !auth.isAuthenticated) && (isSharedRoute ? viewedProfile && canReadViewedProfile ? <SharedProfileSidebar projectViewer={Boolean(activeProjectId && activeCategory)} mobileNavigationEnabled={routeStateView?.type !== RouteError} profile={viewedProfile} activeCategoryId={activeCategoryId} theme={interfaceTheme} onThemeChange={chooseTheme} appearanceControls={{ highContrast, reduceTranslucency, onHighContrastChange: setHighContrast, onReduceTranslucencyChange: setReduceTranslucency }} onOpenCategory={(categoryId) => nav.sharedCategory(viewedProfile.id, categoryId)} onSettingsOpen={nav.controlCenter} /> : <aside aria-label="Shared Portalink" className="shared-profile-sidebar sidebar-starfield h-full w-[208px] shrink-0 lg:w-[216px] 2xl:w-[224px]" /> : <Sidebar viewerOverlay={desktopProjectPanels.overlay} viewerPanelOpen={desktopProjectPanels.overlay ? desktopProjectPanels.sidebarOpen : undefined} onViewerPanelDismiss={() => desktopProjectPanels.onPanelChange(null)} projectViewer={Boolean(activeProjectId && activeCategory)} liveShow={liveShow} onLeaveShow={live.leave} hasProfileContext={isProfileRouteReady && !isPrivateProfileAccessResolving && canReadViewedProfile} isHomeActive={route.kind === 'home'} isSearchActive={route.kind === 'search'} onSearchOpen={() => nav.search('')} isPortalinkActive={route.kind === 'portalink'} isProfileActive={route.kind === 'profile' && route.profileId === auth.viewerProfileId} accentColor={accentColor} onControlCenterOpen={() => nav.controlCenter()} onUploadProject={requestGlobalPublish} isAuthenticated={auth.isAuthenticated} isAuthActionPending={auth.phase === 'authenticating' || auth.phase === 'signing-out'} accountName={auth.user?.displayName} accountAvatar={viewedProfile?.id === auth.viewerProfileId ? viewedProfile.avatar : null} onSignIn={() => auth.requestAuth('signIn')} onSignOut={auth.signOut} management={management} onChangeCategoryIcon={setIconPickerCategoryId} isCollapsed={isSidebarCollapsed || isSignInExperienceOpen} onCollapsedChange={setIsSidebarCollapsed} onNavigate={navigateTo} onPortalinkOpen={openPortalink} addCategoryRequest={addCategoryRequest} onProfileOpen={openOwnProfile} profileHref={auth.viewerProfileId ? buildPath('profile', { profileId: auth.viewerProfileId }) : undefined} onMessagesOpen={openMessages} theme={theme} onThemeChange={chooseTheme} isMessagesActive={isMessagesOpen} isInsightsActive={isInsightsOpen} isActivityActive={isActivityOpen} isStudioActive={isStudioOpen} isPortalSearchActive={isPortalSearchOpen} isSavedActive={isSavedOpen} viewedProfile={viewedProfile} activeCategoryId={activeCategoryId} onCategorySelect={selectProfileCategory} isOwnerMode={isOwnerMode} />)}

      {/* Every surface renders in the interface face. Creator typography is
           carried by individual projects, not by the page around them, so the
           chrome reads the same on every profile. */}
      {/* The session's own conditions are stated above the page, because they
           belong to no single screen. */}
      <div className="codex-workspace flex min-w-0 flex-1 basis-0 flex-col">
      {!isSharedRoute && !isProfileEditorRoute && <SessionStatusBanner onCreateProfile={() => setIsOnboardingOpen(true)} />}
      {/* A creator opened from an attribution is now confirmed by the profile
             route's own read, whose loading, not-found, and retryable failure states
             render in the page area — so there is no second resolution path to
             report here. */}
      <div id="app-viewport" className={shouldReduceMotion ? 'app-viewport--reduce-motion' : undefined}>
        {presentation !== 'mobile' && !isSharedRoute && projectNavigation.resolution?.state === 'loading' && !routeItemId ? <div role="status" aria-live="polite" aria-label="Opening project" className="navigation-progress" /> : null}
        {!isSharedRoute && projectNavigation.resolution && projectNavigation.resolution.state !== 'loading' && !routeItemId ? <div role="alert" aria-live="polite" className="navigation-feedback shape-compact flex items-center gap-2.5 border border-[var(--hairline)] bg-[var(--surface-raised)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--text-primary)]">
            <AlertCircleIcon className="h-4 w-4 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {projectNavigation.resolution.state === 'not-found' ? 'That project no longer exists, so nothing was opened in its place.' : 'That project could not be opened.'}
            </span>
            {projectNavigation.retry && <button type="button" onClick={projectNavigation.retry} className="shrink-0 font-semibold text-[var(--accent-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Try again</button>}
            <button type="button" onClick={projectNavigation.dismiss} aria-label="Dismiss" className="shrink-0 text-[var(--text-secondary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">Dismiss</button>
          </div> : null}
        {presentation === 'mobile' && globalCreateError && <div role="alert" className="navigation-feedback shape-compact flex items-center gap-2.5 border border-[var(--hairline)] bg-[var(--surface-raised)] px-3 py-2.5 text-[13px]">
          <span className="min-w-0 flex-1">{globalCreateError}</span>
          <button type="button" onClick={requestGlobalPublish} className="font-semibold text-[var(--accent-text)]">Try again</button>
          <button type="button" onClick={() => setGlobalCreateError(null)} aria-label="Dismiss"><InterfaceIcon icon={XIcon} size="lg" /></button>
        </div>}
        <AppScreenLayers navigation={{location: screenLocation, navigationType: screenNavigationType, scope: `${auth.isAuthenticated ? auth.user?.id : 'guest'}:${isSharedRoute}`}} screenKey={screenTransitionKey} mobileProfileKey={mobileProfileKey} webPortalScope={webPortalScope} snapshot={{ mainClassName: screenMainClassName, ariaLabel: screenAriaLabel, content: !isSharedRoute && projectNavigation.resolution?.state === 'loading' && !routeItemId
          ? (presentation === 'mobile' ? <ProjectOpeningLoader /> : <LoadingSkeleton kind="reader" projectId={projectNavigation.resolution.projectId} label="Opening project"/>)
          : screenContent }} reduceMotion={Boolean(shouldReduceMotion)} skipLayerTransition={isProjectContinuityActive()} mainContentRef={mainContentRef} onScroll={handleMainScroll} />
      </div>
      </div>

      <DeferredSurface active={Boolean(selectedApp)} onClose={closeAppDetail}><InteractionSafePresence isPresent={Boolean(selectedApp)}>
        {selectedApp && <AppDetailPage app={selectedApp} savedState={productDetailStateRef.current} onStateChange={saveProductDetailState} onBack={closeAppDetail} onOpenCreator={(creator) => openFeedCreator(creator.id)} />}
      </InteractionSafePresence></DeferredSurface>

      {/* The auth surface is application-level: any control can request it. */}
      {(!isOnboardingOpen || !auth.isAuthenticated || auth.pendingView === 'resetPassword' || auth.session?.isPasswordRecovery) && <DeferredDialog active={Boolean(auth.pendingView)} onClose={auth.closeAuth}><AuthDialog welcomeBeforeSignup={isSharedRoute} showWelcomeMedia={!isSharedRoute} registrationReturnPath={isSharedRoute ? readSharedReturnPath(pathname + search) : presentation === 'mobile' ? settingsReturnPath : undefined} theme={theme} systemGray={navSystemGray} onSystemGrayChange={setNavSystemGray} accentColor={accentColor} onAccentColorChange={setAccentColor} highContrast={highContrast} onHighContrastChange={setHighContrast} reduceTranslucency={reduceTranslucency} onReduceTranslucencyChange={setReduceTranslucency} /></DeferredDialog>}

      {/* Publishing targets the category resolved when Create was pressed, so it
           works from every destination rather than only inside a category. */}
      {projectSetupAccountId && projectSetupAccountId === auth.user?.id && isOwnerMode && <DeferredDialog active onClose={closePublisher}><ProjectSetupScreen key={`${projectSetupAccountId}:${auth.viewerProfileId}`} accountId={projectSetupAccountId} profileId={auth.viewerProfileId??undefined} recoveryDraft={mobileRecoveryDraft??undefined} recoveryError={mobileRecoveryError} onResumeDraft={draft => {
        if (draft.profileId !== auth.viewerProfileId || !viewedProfile?.categories.some(category=>category.id===draft.categoryId)) return;
        setProjectSetupMetadata(undefined);
        setPublishResumeDraft(draft);
        setIsFirstProjectPublish(viewedProfile.projects.length === 0);
        setPublishTargetCategoryId(draft.categoryId);
        setPublishAccountId(auth.user?.id??null);
        setFirstProjectPublisher(false);
        setProjectSetupAccountId(null);
        setIsPublishOpen(true);
      }} categories={(viewedProfile?.categories ?? []).map(category=>({...category,iconName:management.categoryIcons[category.id]??category.iconName}))} initialCategoryId={activeCategory?.id} onCreatePortal={(name,iconName) => management.createCategory(name,iconName)} onConfirmPortal={async category => {
        if (!viewedProfileId) throw new Error('Choose your profile before continuing.');
        invalidateProfiles();
        const profile = await fetchProfile(viewedProfileId, 'overview');
        if (profile.id !== auth.viewerProfileId || !profile.categories.some(item => item.id === category.id)) throw new Error('This portal is no longer available.');
      }} onClose={closePublisher} onContinue={value => {
        setProjectSetupMetadata(value);
        setIsFirstProjectPublish(viewedProfile?.projects.length === 0);
        setPublishTargetCategoryId(value.categoryId);
        setPublishAccountId(auth.user?.id ?? null);
        setFirstProjectPublisher(journeyMadeIn !== null);
        setProjectSetupAccountId(null);
        setIsPublishOpen(true);
      }}/></DeferredDialog>}
      <DeferredDialog key={auth.user?.id ?? 'guest'} active={canShowPublisher} onClose={closePublisher}><PublishProjectDialog initialMetadata={projectSetupMetadata} resumeDraft={publishResumeDraft} deferPortalSelection={mobileContentFirstSession} recoveryDraft={mobileContentFirstSession ? mobileRecoveryDraft?.draft : undefined} recoveryTitle={mobileContentFirstSession ? mobileRecoveryDraft?.metadata.title : undefined} recoveryCommitted={mobileContentFirstSession ? Boolean(mobileRecoveryDraft?.committed) : undefined} recoveryError={mobileContentFirstSession ? mobileRecoveryError : undefined} onResumeDraft={mobileContentFirstSession ? draft => {
        if (!isOwnerMode || !auth.user?.id || publishAccountId !== auth.user.id || draft.profileId !== auth.viewerProfileId) return;
        if (draft.localOnly === true ? draft.categoryId !== '' : !viewedProfile?.categories.some(category => category.id === draft.categoryId)) return;
        setProjectSetupMetadata(undefined);
        setPublishResumeDraft(draft);
        setIsFirstProjectPublish(viewedProfile?.projects.length === 0);
        setPublishTargetCategoryId(draft.categoryId || null);
        setFirstProjectPublisher(false);
        setMobileRecoveryDraft(null);
        setMobileRecoveryError('');
      } : undefined} firstProject={firstProjectPublisher ? { madeIn: journeyMadeIn ?? undefined } : undefined} isOpen={canShowPublisher} profileId={auth.viewerProfileId} categoryId={publishTargetCategoryId} categoryLabel={projectSetupMetadata?.categoryLabel ?? viewedProfile?.categories.find((category) => category.id === publishTargetCategoryId)?.label ?? 'Work'} onClose={closePublisher} onPublished={(result, title) => {
        const targetCategoryId = publishTargetCategoryId;
        setMobileContentFirstSession(false);
        if (presentation === 'web' && result.projectId && result.mediaPersisted && !result.sessionOnly
          && publishAccountId && publishAccountId === auth.user?.id && auth.viewerProfileId
          && isOwnerMode && viewedProfile?.id === auth.viewerProfileId
          && targetCategoryId && projectSetupMetadata?.categoryId === targetCategoryId) {
          try {
            const savedSetup = readSetupDraft(publishAccountId, auth.viewerProfileId);
            if (savedSetup && savedSetup.portal === targetCategoryId
              && savedSetup.title.trim() === projectSetupMetadata.title.trim()
              && savedSetup.summary.trim() === projectSetupMetadata.summary.trim()) {
              clearSetupDraft(publishAccountId, auth.viewerProfileId);
            }
          } catch { /* Retain the setup copy if storage cannot confirm cleanup. */ }
        }
        const citeIntent = window.sessionStorage.getItem('portalink:cite-intent');
        if (citeIntent && result.mediaPersisted && !result.sessionOnly) {
          window.location.assign(`/cite/${encodeURIComponent(citeIntent)}?cite=1`);
          return;
        }
        const completedIdea = presentation === 'web' && projectSetupMetadata && !firstProjectPublisher && !publishResumeDraft
          && result.projectId && result.mediaPersisted && !result.sessionOnly
          && auth.isAuthenticated && publishAccountId && publishAccountId === auth.user?.id && auth.viewerProfileId
          && isOwnerMode && viewedProfile?.id === auth.viewerProfileId
          && targetCategoryId && projectSetupMetadata.categoryId === targetCategoryId
          && viewedProfile.categories.some(category => category.id === targetCategoryId)
          ? { accountId: publishAccountId, profileId: auth.viewerProfileId, categoryId: targetCategoryId, projectId: result.projectId }
          : null;
        setIsPublishOpen(false);
        if (presentation === 'web' || mobileContentFirstSession) setProjectSetupMetadata(undefined);
        setPublishTargetCategoryId(null);
        setJourneyMadeIn(null);
        if (completedIdea) {
          setPostPublishIdea(completedIdea);
          setPublishConfirmation(null);
        } else showPublishConfirmation(result, title);
        // Mobile finishes on the complete profile, where identity and the refreshed
        // catalogue stay together. WEB retains its existing project-reader return.
        if ((presentation === 'mobile' || mobileContentFirstSession || firstProjectPublisher) && auth.viewerProfileId) {
          if (firstProjectPublisher && isFirstProjectPublish && result.mediaPersisted && !result.sessionOnly && !viewedProfile?.isPrivate) rememberLivePortfolio(auth.viewerProfileId, result.projectId);
          returnToPublishedProfile(result);
          return;
        }
        // The new work opens where it landed, through the normal viewer.
        if (result.projectId && auth.viewerProfileId && targetCategoryId) {
          nav.project(auth.viewerProfileId, targetCategoryId, result.projectId);
        }
        if (!completedIdea) requestAnimationFrame(() => mainContentRef.current?.focus({ preventScroll: true }));
      }} /></DeferredDialog>
      <PublishConfirmation message={publishConfirmation?.message ?? null} />
      {presentation === 'web' && postPublishIdea && auth.isAuthenticated && postPublishIdea.accountId === auth.user?.id && postPublishIdea.profileId === auth.viewerProfileId && <DeferredSurface active onClose={closePostPublishIdea}><PostPublishIdeaDialog onClose={closePostPublishIdea} onViewIdea={() => openPostPublishedIdea('idea')} onOpenCatalogue={() => openPostPublishedIdea('catalogue')} /></DeferredSurface>}

      {/* Onboarding opens only when a creator surface needs a profile. */}
      {isOnboardingOpen && auth.isAuthenticated && !auth.session?.isPasswordRecovery && auth.pendingView !== 'resetPassword' && <DeferredSurface active onClose={() => { setIsOnboardingOpen(false); deferredIntentRef.current = null; }}><FirstLoginWelcome key={auth.user?.id} accountId={auth.user?.id ?? ''}><ProfileOnboardingDialog theme={theme} systemGray={navSystemGray} onSystemGrayChange={setNavSystemGray} key={auth.user?.id} accentColor={accentColor} onAccentColorChange={setAccentColor} highContrast={highContrast} onHighContrastChange={setHighContrast} reduceTranslucency={reduceTranslucency} onReduceTranslucencyChange={setReduceTranslucency} isOpen={isOnboardingOpen} completionActionLabel={deferredIntentRef.current?.kind === 'create-project' ? 'Publish your first project' : deferredIntentRef.current?.kind === 'messages' ? 'Continue to messages' : 'Open profile'} onDismiss={() => {
        setIsOnboardingOpen(false);
        // Abandoning onboarding abandons the journey it interrupted.
        deferredIntentRef.current = null;
      }} onComplete={(profileId, completedRegistration) => {
        setIsOnboardingOpen(false);
        // Optional setup never replaces an explicit destination or starts publishing.
        const deferred = deferredIntentRef.current;
        deferredIntentRef.current = null;
        const mobileRegistration = presentation === 'mobile' && completedRegistration;
        if (!mobileRegistration && auth.user?.id && (!deferred || ['route', 'my-profile'].includes(deferred.kind))) setOptionalSetupAccount(auth.user.id);
        if (deferred && deferred.kind !== 'my-profile' && deferred.kind !== 'interaction') {
          fulfilIntent(deferred);
          return;
        }
        if (presentation !== 'mobile' || (mobileRegistration && deferred?.kind === 'my-profile')) openProfile(profileId);
        else nav.home(true);
      }} /></FirstLoginWelcome></DeferredSurface>}
      {optionalSetupAccount === auth.user?.id && auth.viewerProfileId && !isOnboardingOpen && <DeferredSurface active onClose={() => setOptionalSetupAccount(null)}><OptionalAccountSetup
        theme={theme} systemGray={navSystemGray} onSystemGrayChange={setNavSystemGray} accentColor={accentColor} onAccentColorChange={setAccentColor}
        highContrast={highContrast} onHighContrastChange={setHighContrast} reduceTranslucency={reduceTranslucency} onReduceTranslucencyChange={setReduceTranslucency}
        onDone={() => setOptionalSetupAccount(null)}
        onFirstProject={presentation === 'web' ? () => { setOptionalSetupAccount(null); requestGlobalPublish(); } : undefined}
      /></DeferredSurface>}

      </MobileBackProvider>
    </AppPresentation>;
}
