import { handleFromPath } from '../features/sharing/shareModel';
import { sharedSettingsPath } from '../features/sharing/sharedSettings';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Navigate, matchPath, useLocation } from 'react-router-dom';
import { App } from '../App';
import { PortalinkSplashLoader } from '../components/ui/PortalinkSplashLoader';
import { DesktopStartupSplash } from '../components/ui/DesktopStartupSplash';
import { MobileStartupSplash } from '../components/ui/MobileStartupSplash';
import { MobileAboutOpening } from '../components/ui/MobileAboutOpening';
import { ProfessionalEntry } from '../components/auth/ProfessionalEntry';
import { ErrorState } from '../components/ui/StateViews';
import { StartupArtwork } from '../components/ui/StartupArtwork';
import { useAuth } from '../contexts/AuthContext';
import { buildPath, routes } from './routes';
import { PORTALINK_SPLASH_EXIT_EVENT } from './splashLifecycle';
import { useViewportPresentation } from '../presentation/useViewportPresentation';
import { PresentationContext } from '../presentation/usePresentation';
import { warmScreenForPath } from './screenModules';
import { HOME_STARTUP_TIMEOUT_MS } from './homeStartup';
import { useMobileInstallCapture } from '../features/install/useMobileInstall';
import { useMobileResumeSession } from '../presentation/mobile/useMobileResumeSession';
import { MobileResumeProvider } from '../presentation/mobile/MobileResumeContext';

const SHARED_VIEWER_PROFILE_KEY = 'portalink.sharedViewerProfileId';

function sharedProfileIdFromPath(pathname: string): string | null {
  const collaboration = matchPath(routes.sharedCollaboration.path, pathname);
  if (collaboration?.params.profileId) return collaboration.params.profileId;

  const project = matchPath(routes.sharedProject.path, pathname);
  if (project?.params.profileId) return project.params.profileId;

  const category = matchPath(routes.sharedProfileCategory.path, pathname);
  if (category?.params.profileId) return category.params.profileId;

  const profile = matchPath(routes.sharedProfile.path, pathname);
  return profile?.params.profileId ?? null;
}

function readSharedViewerProfileId(): string | null {
  try {
    return window.sessionStorage.getItem(SHARED_VIEWER_PROFILE_KEY);
  } catch {
    return null;
  }
}

/**
 * Restore the session alongside startup. Each presentation owns its opening;
 * signed-out visitors then see the existing account choices.
 * Both platform openings prepare Home beneath the animation. MOBILE releases
 * once the feed and shell are usable; media continues loading progressively.
 */
export function ApplicationBootstrap() {
  const auth = useAuth();
  const { pathname, search = '', hash = '', key: locationKey, state: locationState } = useLocation();
  const isHandleView = Boolean(handleFromPath(pathname));
  const isSharedView = isHandleView || /^\/share(?:\/|$)/i.test(pathname);
  const isPublicSettings = pathname.replace(/\/+$/, '') === routes.controlCenter.path || pathname.replace(/\/+$/, '') === '/appearance';
  const presentation = useViewportPresentation();
  useMobileInstallCapture(presentation === 'mobile');
  // Public links own their entry on both presentations. Legacy Settings history
  // must rejoin that durable public address before the platform can mount.
  const legacyPublicSettings = isPublicSettings && locationState && typeof locationState === 'object'
    && 'settingsReturn' in locationState && typeof locationState.settingsReturn === 'string'
    ? sharedSettingsPath(locationState.settingsReturn, search) : undefined;
  const publicEntryPath = isSharedView ? pathname + search + hash : legacyPublicSettings;
  const usePublicEntry = Boolean(publicEntryPath);
  // Code has no account data: overlap the requested destination's download
  // with session restoration, while the normal auth gate still owns rendering.
  useEffect(() => { if (!usePublicEntry && (auth.isAuthenticated || isSharedView || isPublicSettings)) void warmScreenForPath(pathname); }, [usePublicEntry, pathname, auth.isAuthenticated, isSharedView, isPublicSettings]);
  useEffect(() => { if (publicEntryPath) window.location.replace(publicEntryPath); }, [publicEntryPath]);
  const [openingPresentation] = useState(presentation);
  const [openingPath] = useState(pathname);
  const oauthFailed = new URLSearchParams(search).get('entry') === 'oauth'
    && [search, hash].some(part => new URLSearchParams(part.slice(1)).has('error'));
  const isAuthCallback = !oauthFailed && /[?#&](?:auth|code|token|access_token|refresh_token|provider_token|provider_refresh_token|token_hash|type|error|error_code|error_description)=/i.test(search + hash);
  const isRecovery = auth.pendingView === 'resetPassword' || Boolean(auth.session?.isPasswordRecovery);
  const hasInviteLink = new URLSearchParams(search).get('welcome') === '1';
  const isWelcomeInvite = pathname === '/' && (hasInviteLink || oauthFailed) && !isAuthCallback && !isRecovery;
  const resumeBlocked = isAuthCallback || isRecovery || isWelcomeInvite || Boolean(auth.pendingView) || auth.isSessionUnavailable || auth.phase === 'authenticating' || auth.phase === 'signing-out';
  const accountId = auth.isAuthenticated ? auth.user?.id ?? null : null;
  const installedMobile = presentation === 'mobile' && document.documentElement?.hasAttribute('data-standalone');
  const plainHome = pathname === '/' && !search && !hash;
  // Explore is the front door on every normal launch. Keep navigation/reader
  // checkpoints for the current visit without reopening yesterday's screen.
  const resume = useMobileResumeSession({ mobile: presentation === 'mobile', restoreOnLaunch: false, accountId,
    authReady: !auth.isInitializing && !auth.isSessionUnavailable, pathname, search, hash, locationKey, blocked: resumeBlocked });
  const [homeOpening, setHomeOpening] = useState<'launch' | { accountId: string; from: string } | null>(() => installedMobile && plainHome ? 'launch' : null);
  const completeHomeOpening = useCallback(() => setHomeOpening(null), []);
  const canReopenHome = installedMobile && accountId !== null && !auth.isInitializing && !resumeBlocked && !usePublicEntry
    && pathname.replace(/\/+$/, '') !== routes.profileEditor?.path;
  const foregroundOpening = homeOpening && homeOpening !== 'launch' && homeOpening.accountId === accountId ? homeOpening : null;
  useEffect(() => {
    if (!canReopenHome || !accountId) return;
    // A new route or account (including a link opened while hidden) owns its entry.
    let wasHidden = false;
    // Returning from a file picker is also a visibility change. Keep the open form.
    const isAuthoring = () => Boolean(document.querySelector?.('[data-ui-modal-backdrop="authoring"], [data-mobile-publish]'));
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') {
        wasHidden = !isAuthoring();
        return;
      }
      if (!wasHidden) return;
      wasHidden = false;
      if (!isAuthoring()) setHomeOpening({ accountId, from: locationKey });
    };
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => document.removeEventListener('visibilitychange', visibilityChanged);
  }, [accountId, canReopenHome, locationKey]);
  useEffect(() => {
    if (homeOpening && homeOpening !== 'launch' && (!canReopenHome || !foregroundOpening || (!plainHome && foregroundOpening.from !== locationKey))) completeHomeOpening();
  }, [homeOpening, canReopenHome, foregroundOpening, plainHome, locationKey, completeHomeOpening]);
  // Signed-out visitors choose an account action. A prior public-view
  // context keeps its destination unless this is an explicit invitation.
  const [landingPath] = useState(() => (isWelcomeInvite || !readSharedViewerProfileId())
    && !isAuthCallback && !isRecovery && pathname === '/' ? '/' : null);
  const [hasLeftLanding, setHasLeftLanding] = useState(false);
  const [hasPresentedLanding, setHasPresentedLanding] = useState(false);
  const [hasStartupCompleted, setHasStartupCompleted] = useState(isSharedView);
  const [hasSplashCompleted, setHasSplashCompleted] = useState(false);
  const [playMobileIntro] = useState(() => openingPresentation === 'mobile'
    && !isSharedView && !isPublicSettings && !isAuthCallback && !oauthFailed && !isRecovery);
  // Session restoration chooses one opening: Hello World before About, or PN
  // before the workspace. Never play one family before discovering the other.
  const [mobilePlatformOpening] = useState(() => playMobileIntro && !isWelcomeInvite);
  // Once chosen, the family remains stable through later session refreshes.
  const [openingAudience, setOpeningAudience] = useState<'account' | 'workspace' | null>(() =>
    auth.isInitializing ? null : auth.isAuthenticated ? 'workspace' : 'account');
  useEffect(() => {
    if (openingAudience === null && !auth.isInitializing) setOpeningAudience(auth.isAuthenticated ? 'workspace' : 'account');
  }, [openingAudience, auth.isInitializing, auth.isAuthenticated]);
  const [playDesktopIntro] = useState(() => openingPresentation === 'web'
    && !isSharedView && !isPublicSettings && !isAuthCallback && !oauthFailed && !isRecovery);
  const desktopIntroPending = playDesktopIntro && openingAudience === 'workspace' && !hasSplashCompleted && !isRecovery;
  const mobileIntroPending = playMobileIntro && openingAudience === 'workspace' && !hasSplashCompleted && !isRecovery;
  const selectingIntro = (playDesktopIntro || playMobileIntro) && openingAudience === null && !isRecovery;
  const accountIntroPending = (playDesktopIntro || playMobileIntro) && openingAudience === 'account' && !hasSplashCompleted && !isRecovery;
  const completeSplash = useCallback(() => setHasSplashCompleted(true), []);
  // Restored desktop accounts can prepare their work beneath the whole opening.
  const returningAccountReady = auth.isAuthenticated && !auth.isInitializing && !resumeBlocked && !hasPresentedLanding && !selectingIntro && !accountIntroPending && !desktopIntroPending && !mobileIntroPending;
  const startupCompleted = hasStartupCompleted || returningAccountReady;
  useEffect(() => {
    if (!returningAccountReady || playDesktopIntro || playMobileIntro) return;
    setHasSplashCompleted(true);
    const video = document.getElementById('portalink-preboot-video') as HTMLVideoElement | null;
    video?.dispatchEvent(new Event('portalink:splash-adopt'));
    video?.pause();
    document.getElementById('portalink-preboot')?.remove();
    window.dispatchEvent(new Event(PORTALINK_SPLASH_EXIT_EVENT));
  }, [returningAccountReady, playDesktopIntro, playMobileIntro]);
  const routeSharedProfileId = sharedProfileIdFromPath(pathname);
  const sessionSharedProfileId = isWelcomeInvite ? null : readSharedViewerProfileId();
  // A newly opened public URL is authoritative, even after visiting another creator.
  const lockedSharedProfileId = auth.isAuthenticated ? null : routeSharedProfileId ?? sessionSharedProfileId;
  // Account entry also covers direct/legacy URLs and a session that signs out
  // after the initial welcome has completed. No ordinary guest screen exists.
  const holdLanding = Boolean(!isSharedView && !isPublicSettings && !isAuthCallback && !auth.isInitializing && !auth.isAuthenticated && !isRecovery);
  // Session restoration can finish mid-clip. Keep the same splash mounted and
  // reveal the account screen after this visit's opening reports completion.
  const showAccountEntry = holdLanding && !selectingIntro && !accountIntroPending && !desktopIntroPending && !mobileIntroPending;
  const [homeAttempt, setHomeAttempt] = useState(0);
  const homeScope = useMemo(() => ({ session: auth.session, account: auth.user?.id ?? null, attempt: homeAttempt }), [auth.session, auth.user?.id, homeAttempt]);
  const currentHomeScope = useRef(homeScope);
  currentHomeScope.current = homeScope;
  const [homeReadiness, setHomeReadiness] = useState<{ scope: typeof homeScope; content: boolean; shell: boolean } | null>(null);
  const [homeWaitExpired, setHomeWaitExpired] = useState<typeof homeScope | null>(null);
  const reportHomeReady = useCallback((part: 'content' | 'shell', ready: boolean) => {
    if (currentHomeScope.current !== homeScope) return;
    setHomeReadiness(previous => {
      if (previous?.scope === homeScope && previous[part] === ready) return previous;
      return { ...(previous?.scope === homeScope ? previous : { content: false, shell: false }), scope: homeScope, [part]: ready };
    });
  }, [homeScope]);
  const reportHomeContent = useCallback((ready: boolean) => reportHomeReady('content', ready), [reportHomeReady]);
  const reportHomeShell = useCallback((ready: boolean) => reportHomeReady('shell', ready), [reportHomeReady]);
  const homeReady = homeReadiness?.scope === homeScope && homeReadiness.content && homeReadiness.shell;
  const shouldRedirect = pathname !== '/' && !isHandleView && !isPublicSettings && !auth.isInitializing && auth.pendingView !== 'resetPassword' && lockedSharedProfileId && routeSharedProfileId !== lockedSharedProfileId;
  const mobileHomeStartupTarget = mobilePlatformOpening && !hasPresentedLanding && !resumeBlocked;
  const homeStartupTarget = auth.isAuthenticated && (openingPresentation !== 'mobile' || mobileHomeStartupTarget) && openingPath === '/' && pathname === '/' && !isSharedView && !usePublicEntry && !shouldRedirect && !isRecovery && !auth.isSessionUnavailable;
  const waitingForHome = homeStartupTarget && !hasStartupCompleted && !homeReady;
  useEffect(() => {
    if (!waitingForHome || auth.isInitializing || holdLanding || auth.pendingView) return;
    // Background tabs can suspend the frames needed for scroll restoration.
    // Keep the existing deadline, counting only time the page is visible.
    let remaining = HOME_STARTUP_TIMEOUT_MS;
    let visibleSince: number | null = null;
    let timer: number | null = null;
    let active = true;
    const pauseDeadline = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      if (visibleSince !== null) remaining = Math.max(0, remaining - (performance.now() - visibleSince));
      visibleSince = null;
    };
    const syncDeadline = () => {
      pauseDeadline();
      if (!active || document.visibilityState !== 'visible') return;
      visibleSince = performance.now();
      const armedTimer = window.setTimeout(() => {
        if (!active || timer !== armedTimer) return;
        if (document.visibilityState !== 'visible') { pauseDeadline(); return; }
        timer = null;
        visibleSince = null;
        document.removeEventListener('visibilitychange', syncDeadline);
        if (currentHomeScope.current === homeScope) setHomeWaitExpired(homeScope);
      }, remaining);
      timer = armedTimer;
    };
    document.addEventListener('visibilitychange', syncDeadline);
    syncDeadline();
    return () => {
      active = false;
      pauseDeadline();
      document.removeEventListener('visibilitychange', syncDeadline);
    };
  }, [waitingForHome, auth.isInitializing, holdLanding, auth.pendingView, homeScope, homeAttempt]);
  const showHomeRetry = waitingForHome && homeWaitExpired === homeScope && !holdLanding && !selectingIntro && !accountIntroPending && !auth.pendingView;
  const desktopLoading = playDesktopIntro && openingAudience === 'workspace' && !hasStartupCompleted && !isRecovery && !auth.pendingView
    && !showHomeRetry && (auth.isInitializing || waitingForHome);
  const mobileHomeRetry = mobileHomeStartupTarget && showHomeRetry;
  const desktopHomeRetry = openingPresentation === 'web' && showHomeRetry;
  const mobileLoading = mobilePlatformOpening && openingAudience === 'workspace' && !isRecovery && !auth.pendingView
    && !mobileHomeRetry && (auth.isInitializing || waitingForHome);
  const showMobileStartup = !mobileHomeRetry && (mobileIntroPending || mobileLoading);
  const retryHome = () => {
    // Replace the reporting identity so a late completion from an older attempt cannot win.
    setHomeReadiness(null);
    setHomeWaitExpired(null);
    setHomeAttempt(attempt => attempt + 1);
  };

  useEffect(() => {
    // Public links open directly. Later navigation must not replay an intro
    // that this visit deliberately skipped, including after session refresh.
    if (isSharedView) {
      setHasStartupCompleted(true);
      setHasLeftLanding(true);
    }
  }, [isSharedView]);

  useEffect(() => {
    if (showAccountEntry) setHasPresentedLanding(true);
  }, [showAccountEntry]);

  useEffect(() => {
    if (auth.isAuthenticated || isRecovery) setHasLeftLanding(true);
  }, [auth.isAuthenticated, isRecovery]);

  useEffect(() => {
    // Ready screens load beneath the splash while its complete intro plays.
    if (!auth.isInitializing && (hasSplashCompleted || hasPresentedLanding || returningAccountReady) && !holdLanding && (!homeStartupTarget || homeReady)) setHasStartupCompleted(true);
  }, [auth.isInitializing, hasSplashCompleted, hasPresentedLanding, holdLanding, homeStartupTarget, homeReady, returningAccountReady]);

  const startAccount = (view: 'signIn' | 'signUp' | 'forgotPassword') => {
    if (pathname !== '/' && !isSharedView && !isPublicSettings) {
      auth.requestAuthenticatedDestination({ kind: 'route', path: pathname + search + hash, label: 'continue' }, view);
    } else auth.requestAuth(view);
  };

  useEffect(() => {
    try {
      if (auth.isAuthenticated || (isWelcomeInvite && !auth.isInitializing)) {
        window.sessionStorage.removeItem(SHARED_VIEWER_PROFILE_KEY);
      } else if (routeSharedProfileId && routeSharedProfileId !== sessionSharedProfileId) {
        window.sessionStorage.setItem(SHARED_VIEWER_PROFILE_KEY, routeSharedProfileId);
      }
    } catch {
      // Storage can be unavailable in strict privacy modes. The shared route
      // remains read-only even when the extra same-tab boundary cannot persist.
    }
  }, [auth.isAuthenticated, auth.isInitializing, isWelcomeInvite, routeSharedProfileId, sessionSharedProfileId]);

  const timedIntroEnded = openingPresentation === 'mobile' && (playMobileIntro
    ? hasSplashCompleted
    : (hasSplashCompleted || returningAccountReady) && (!landingPath || hasLeftLanding)) && !holdLanding && !isRecovery && !waitingForHome;
  // Home mounts beneath the opening so its real readiness can release MOBILE's
  // loading loop. Speculative warming and later pages never gate this handoff.
  const appStartupPending = waitingForHome || (openingPresentation === 'mobile' && !hasSplashCompleted && !startupCompleted);
  const mobileAccountOpening = openingPresentation === 'mobile' && openingAudience === 'account';
  const AccountSplash = mobileAccountOpening ? MobileAboutOpening : PortalinkSplashLoader;
  const prepareAccountEntry = showAccountEntry || mobileAccountOpening && accountIntroPending && holdLanding;

  return <>
      {usePublicEntry ? null : shouldRedirect ? <Navigate replace to={buildPath('sharedProfile', { profileId: lockedSharedProfileId! })} /> : resume.resumeTo ? <Navigate replace to={resume.resumeTo} /> : !auth.isInitializing ? <MobileResumeProvider enabled={presentation === 'mobile' && !resumeBlocked} accountId={accountId} record={resume.launchRecord}><App homeStartupPending={appStartupPending} homeStartupAttempt={homeAttempt} onHomeStartupReady={reportHomeContent} onHomeStartupShellReady={reportHomeShell}
        installedHomeOpening={canReopenHome && plainHome && (homeOpening === 'launch' || foregroundOpening) ? { refresh: Boolean(foregroundOpening), complete: completeHomeOpening } : null} /></MobileResumeProvider> : null}
      <AnimatePresence onExitComplete={() => {
        // The World view deliberately waits for this handoff before painting
        // its expensive cartography and blur layers. That keeps the full-screen
        // splash fade on the compositor instead of competing with globe work.
        window.dispatchEvent(new Event(PORTALINK_SPLASH_EXIT_EVENT));
      }}>
        {!isSharedView && !selectingIntro && !mobileHomeRetry && !desktopHomeRetry && (accountIntroPending || showMobileStartup || desktopIntroPending || desktopLoading || holdLanding || ((!startupCompleted || auth.isInitializing) && !timedIntroEnded && !showHomeRetry)) ? showMobileStartup
          ? <MobileStartupSplash key="portalink-mobile-splash" onComplete={completeSplash}
              loading={mobileLoading} introCompleted={hasSplashCompleted}
              hidden={Boolean(auth.pendingView || isRecovery)} />
          : playDesktopIntro && openingAudience === 'workspace' && !showAccountEntry && !hasPresentedLanding
          ? <DesktopStartupSplash key="portalink-desktop-splash" onComplete={completeSplash} loading={desktopLoading} introCompleted={hasSplashCompleted}
              hidden={Boolean(auth.pendingView || isRecovery)} />
          : <AccountSplash key={openingAudience === 'account' ? 'portalink-account-entry' : playDesktopIntro ? 'portalink-desktop-splash' : holdLanding || hasPresentedLanding ? 'portalink-account-entry' : 'portalink-splash'} onComplete={completeSplash} stillOnly={(!desktopLoading && startupCompleted) || (hasSplashCompleted && homeAttempt > 0 && !hasPresentedLanding)}
          introPending={mobileAccountOpening && accountIntroPending}
          loading={mobileAccountOpening ? auth.isInitializing || waitingForHome : desktopLoading && hasSplashCompleted}
          timedIntro={openingPresentation === 'mobile' && !hasStartupCompleted && !hasPresentedLanding && !isRecovery}
          inviteOpening={isWelcomeInvite && hasInviteLink}
          welcomeHandoff={hasPresentedLanding && !holdLanding}
          hidden={Boolean((!auth.isAuthenticated && auth.pendingView && !desktopIntroPending) || isRecovery)}
          landing={prepareAccountEntry ? {
            ready: !auth.isInitializing,
            hideMedia: true,
            content: <PresentationContext.Provider value={presentation}><ProfessionalEntry ready={!auth.isInitializing} onCreate={() => startAccount('signUp')} onSignIn={() => startAccount('signIn')} /></PresentationContext.Provider>,
            onCreateAccount: () => startAccount('signUp'),
            onSignIn: () => startAccount('signIn'),
            onForgotPassword: () => startAccount('forgotPassword'),
          } : undefined} /> : null}
      </AnimatePresence>
      {!showMobileStartup && (selectingIntro || (isSharedView || timedIntroEnded) && auth.isInitializing) && (selectingIntro
        ? <StartupArtwork data-mobile-startup-pending={openingPresentation === 'mobile' ? '' : undefined} presentation={openingPresentation} personOnly />
        : <StartupArtwork presentation={presentation} />)}
      {showHomeRetry && <div data-home-startup-retry="" data-presentation={presentation} className="portalink-startup-wait fixed inset-0 z-[1000] grid min-h-[100dvh] place-items-center bg-[var(--surface-canvas)]"><ErrorState title="Home could not finish loading" description="Check your connection and try again." onRetry={retryHome} /></div>}
      {canReopenHome && !plainHome && foregroundOpening !== null && foregroundOpening.from === locationKey && <Navigate replace to={routes.home.path} />}
    </>;
}
