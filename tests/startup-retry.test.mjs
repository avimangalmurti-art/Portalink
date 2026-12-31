import assert from 'node:assert/strict';
import React from 'react';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function bootstrap(presentation, authenticated = true, search = authenticated ? '' : '?welcome=1', initializing = false, pathname = '/') {
  const slots = [], timers = new Map();
  let cursor = 0, effects = [], timer = 0, dirty = true, rendered, now = 0;
  const react = {
    ...React,
    useState(initial) {
      const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, next => { const value = typeof next === 'function' ? next(slots[i].value) : next; if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; } }];
    },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i]; },
    useMemo(factory, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((dep, n) => dep !== slots[i].deps[n])) slots[i] = { deps, value: factory() };
      return slots[i].value;
    },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(effect, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((dep, n) => dep !== slots[i].deps[n])) {
        const old = slots[i]; slots[i] = { deps };
        effects.push(() => { old?.cleanup?.(); slots[i].cleanup = effect(); });
      }
    },
  };
  const user = { id: 'account' };
  const requested = [];
  const auth = { isInitializing: initializing, isAuthenticated: authenticated, isSessionUnavailable: false, user: authenticated ? user : null, session: authenticated ? { user } : null, pendingView: null,
    requestAuth(view) { requested.push(view); auth.pendingView = view; } };
  const { ApplicationBootstrap } = sourceModule('src/app/ApplicationBootstrap.tsx', {
    react, 'framer-motion': { AnimatePresence: 'presence' },
    'react-router-dom': { Navigate: 'navigate', matchPath: () => null, useLocation: () => ({ pathname, search, hash: '' }) },
    '../App': { App: 'app' }, '../components/ui/PortalinkSplashLoader': { PortalinkSplashLoader: 'splash' },
    '../components/ui/DesktopStartupSplash': { DesktopStartupSplash: 'desktop-splash' },
    '../components/ui/MobileStartupSplash': { MobileStartupSplash: 'mobile-splash' },
    '../components/ui/MobileAboutOpening': { MobileAboutOpening: 'about-opening' },
    '../components/ui/StartupArtwork': { StartupArtwork: 'startup-artwork' },
    '../components/auth/ProfessionalEntry': { ProfessionalEntry: 'professional-entry' },
    '../components/ui/StateViews': { ErrorState: 'error', LoadingState: 'loading' },
    '../contexts/AuthContext': { useAuth: () => auth },
    './routes': { routes: { sharedCollaboration: {}, sharedProject: {}, sharedProfileCategory: {}, sharedProfile: {}, controlCenter: { path: '/settings' } }, buildPath: () => '/share' },
    './splashLifecycle': { PORTALINK_SPLASH_EXIT_EVENT: 'splash-exit' },
    './screenModules': { warmScreenForPath: () => Promise.resolve() },
    './homeStartup': { HOME_STARTUP_TIMEOUT_MS: 12000 },
    '../features/sharing/shareModel': { handleFromPath: () => null },
    '../features/sharing/sharedSettings': { sharedSettingsPath: () => undefined },
    '../presentation/useViewportPresentation': { useViewportPresentation: () => presentation },
    '../presentation/usePresentation': { PresentationContext: { Provider: 'presentation-provider' } },
    '../features/install/useMobileInstall': { useMobileInstallCapture() {} },
    '../presentation/mobile/useMobileResumeSession': { useMobileResumeSession: () => ({ resumeTo: null, launchRecord: null }) },
    '../presentation/mobile/MobileResumeContext': { MobileResumeProvider: 'resume-provider' },
  }, { Event: class { constructor(type) { this.type = type; } }, performance: { now: () => now },
    document: { visibilityState: 'visible', getElementById: () => null, addEventListener() {}, removeEventListener() {} }, window: { dispatchEvent() {},
    sessionStorage: { getItem: () => null, removeItem() { return; } },
    setTimeout(callback, delay) { timers.set(++timer, { callback, delay }); return timer; },
    clearTimeout(id) { timers.delete(id); },
  } });
  return {
    requested, auth, timers,
    authenticate() { auth.isAuthenticated = true; auth.user = user; auth.session = { user }; auth.pendingView = null; },
    render() { cursor = 0; effects = []; dirty = false; const tree = ApplicationBootstrap(); effects.forEach(effect => effect()); rendered = tree.props.children.map(child => child?.type === 'resume-provider' ? child.props.children : child); return rendered; },
    settle() { for (let count = 0; dirty && count < 25; count++) this.render(); assert.equal(dirty, false, 'Bootstrap must settle'); return rendered; },
    timeout() { const pending = [...timers.entries()].find(([, item]) => item.delay === 12000); assert.ok(pending); timers.delete(pending[0]); now += pending[1].delay; pending[1].callback(); },
  };
}

test('ordinary MOBILE Home keeps loading until Auth, content and shell are ready beneath the same opening', () => {
  const h = bootstrap('mobile', false, '', true);
  let [app, presence] = h.render();
  assert.equal(app, null, 'Auth continues to own the App mount boundary');
  assert.equal(presence.props.children, null, 'No audience artwork is selected before Auth settles');
  assert.equal(h.settle()[2].props['data-mobile-startup-pending'], '');
  assert.equal(h.timers.size, 0, 'Home timeout starts only after its App can mount');
  h.authenticate(); h.auth.isInitializing = false;
  h.render(); [app, presence] = h.settle();
  const opening = presence.props.children;
  assert.equal(opening.type, 'mobile-splash');
  assert.equal(app.props.homeStartupPending, true);
  assert.equal(presence.props.children.key, opening.key);
  assert.equal(presence.props.children.props.loading, true, 'Auth alone cannot release the throw');
  app.props.onHomeStartupReady(true);
  [app, presence] = h.render();
  assert.equal(presence.props.children.props.loading, true, 'The real shell is also required');
  app.props.onHomeStartupShellReady(true);
  [app, presence] = h.render();
  assert.equal(presence.props.children.props.loading, false);
  assert.equal(presence.props.children.props.introCompleted, false, 'Readiness releases the still-mounted animation');
  presence.props.children.props.onComplete();
  [app, presence] = h.render();
  assert.equal(presence.props.children, null);
  assert.equal(app.props.homeStartupPending, false);
  assert.equal(h.timers.size, 0);
});

test('MOBILE Home timeout exposes Retry without claiming completion; retry rejects stale readiness and throws only after real readiness', () => {
  const h = bootstrap('mobile');
  let [app, presence] = h.render();
  const old = app.props;
  h.timeout();
  let tree = h.render();
  assert.equal(tree[1].props.children, null, 'A stalled Home cannot begin a successful throw');
  assert.equal(tree[3].props.children.type, 'error');
  tree[3].props.children.props.onRetry();
  [app, presence] = h.render();
  assert.equal(app.props.homeStartupAttempt, 1);
  assert.equal(presence.props.children.type, 'mobile-splash');
  assert.equal(presence.props.children.props.introCompleted, false, 'Timeout did not report a completed animation');
  assert.equal(presence.props.children.props.loading, true);
  old.onHomeStartupReady(true); old.onHomeStartupShellReady(true);
  [app, presence] = h.render();
  assert.equal(presence.props.children.props.loading, true, 'Prior attempt cannot release this opening');
  app.props.onHomeStartupReady(true); app.props.onHomeStartupShellReady(true);
  [app, presence] = h.render();
  assert.equal(presence.props.children.props.loading, false);
  assert.equal(h.render()[3], false, 'Late success replaces the Retry surface');
});

test('MOBILE readiness is account-scoped and does not gate guests, invitations or explicit routes on Home', () => {
  const h = bootstrap('mobile');
  const old = h.render()[0].props;
  h.auth.user = { id: 'second-account' }; h.auth.session = { user: h.auth.user };
  let [app, presence] = h.render();
  old.onHomeStartupReady(true); old.onHomeStartupShellReady(true);
  assert.equal(h.render()[1].props.children.props.loading, true);
  app.props.onHomeStartupReady(true); app.props.onHomeStartupShellReady(true);
  assert.equal(h.render()[1].props.children.props.loading, false);

  const guest = bootstrap('mobile', false, '');
  [, presence] = guest.render();
  assert.equal(presence.props.children.type, 'about-opening');
  assert.equal(presence.props.children.props.introPending, true);
  assert.equal(presence.props.children.props.loading, false, 'Settled guest needs no protected Home reads');
  const guestKey = presence.props.children.key;
  presence.props.children.props.onComplete();
  [, presence] = guest.render();
  assert.equal(presence.props.children.type, 'about-opening');
  assert.equal(presence.props.children.key, guestKey);
  assert.equal(presence.props.children.props.introPending, false);
  assert.equal(presence.props.children.props.landing.ready, true, 'Account choices follow without a circular readiness gate');

  for (const path of ['/messages', '/studio', '/p/another']) {
    const direct = bootstrap('mobile', true, '', false, path);
    [, presence] = direct.render();
    assert.equal(presence.props.children.props.loading, false, `${path} keeps its own route readiness`);
    assert.equal(direct.timers.size, 0);
  }
  const invite = bootstrap('mobile', false, '?welcome=1');
  assert.equal(invite.render()[1].props.children.type, 'about-opening', 'Explicit mobile invitation uses the same Hello World destination');
});

test('WEB Home timeout reveals Retry while the readiness-controlled opening is pending, and retry rejects stale readiness', () => {
  const h = bootstrap('web');
  let [app, presence] = h.render();
  const opening = presence.props.children, old = app.props;
  assert.equal(opening.type, 'desktop-splash');
  assert.equal(opening.props.introCompleted, false);
  assert.equal(opening.props.loading, true);
  assert.equal(app.props.homeStartupPending, true);
  h.timeout();
  const timeout = h.render();
  assert.equal(timeout[1].props.children, null, 'A pending spin must not cover the existing Retry surface');
  assert.equal(timeout[3].props.children.type, 'error');
  timeout[3].props.children.props.onRetry();
  [app, presence] = h.render();
  assert.equal(app.props.homeStartupAttempt, 1);
  assert.equal(presence.props.children.type, 'desktop-splash');
  assert.equal(presence.props.children.props.introCompleted, false, 'Timeout did not claim a completed throw');
  assert.equal(presence.props.children.props.loading, true);
  old.onHomeStartupReady(true); old.onHomeStartupShellReady(true);
  assert.equal(h.render()[1].props.children.props.loading, true, 'Prior attempt cannot release the new throw');
  app.props.onHomeStartupReady(true);
  assert.equal(h.render()[1].props.children.props.loading, true, 'The current shell must also be ready');
  app.props.onHomeStartupShellReady(true);
  [app, presence] = h.render();
  assert.equal(presence.props.children.props.loading, false);
  assert.equal(presence.props.children.props.introCompleted, false, 'Readiness releases the pending opening');
  assert.equal(h.render()[3], false);
  presence.props.children.props.onComplete();
  assert.equal(h.render()[1].props.children, null);
});

test('restored WEB keeps playing even when Home is already ready', () => {
 const h=bootstrap('web');let [app,presence]=h.render();
 const splash=presence.props.children;
 app.props.onHomeStartupReady(true);app.props.onHomeStartupShellReady(true);
 [app,presence]=h.render();assert.equal(app.props.homeStartupPending,false);
 assert.equal(presence.props.children.key,splash.key);assert.equal(presence.props.children.type,'desktop-splash');assert.equal(presence.props.children.props.introCompleted,false);
 splash.props.onComplete();assert.equal(h.render()[1].props.children,null);
});

test('exceptionally completed WEB opening stays visible without replay until Home content and shell settle', () => {
 const h=bootstrap('web');let [app,presence]=h.render();const opening=presence.props.children;
 assert.equal(opening.type,'desktop-splash');assert.equal(opening.props.introCompleted,false);
 assert.equal(opening.props.loading,true,'Home readiness remains pending during the desktop intro');
 opening.props.onComplete();[app,presence]=h.render();
 assert.equal(presence.props.children.key,opening.key);
 assert.equal(presence.props.children.props.loading,true);
 assert.equal(presence.props.children.type,'desktop-splash');assert.equal(presence.props.children.props.introCompleted,true,'The completed desktop artwork remains visible without replay');
 app.props.onHomeStartupReady(true);[app,presence]=h.render();
 assert.equal(presence.props.children.props.loading,true);
 app.props.onHomeStartupShellReady(true);[app,presence]=h.render();
 assert.equal(app.props.homeStartupPending,false);
 assert.equal(presence.props.children,null);
});

test('ordinary signed-out WEB keeps the intro mounted until account choices can appear', () => {
 const h=bootstrap('web',false,'');const splash=h.render()[1].props.children;
 assert.equal(splash.type,'splash');
 assert.equal(splash.props.landing,undefined);
 assert.equal(splash.props.stillOnly,false);
 splash.props.onComplete();const accountEntry=h.render()[1].props.children;
 assert.equal(accountEntry.type,'splash');assert.equal(accountEntry.key,splash.key);
 assert.equal(accountEntry.props.landing.ready,true);
});

test('resolved guests receive Hello World before sign-in and retain MOBILE entry and WEB Home readiness', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = bootstrap(presentation, false, '?welcome=1', true);
    let [app, presence] = h.render();
    assert.equal(app, null);
    assert.equal(presence.props.children, null, 'Unresolved authentication shows no speculative opening');
    assert.ok(h.settle()[2], 'Session restoration retains neutral progress');
    h.auth.isInitializing = false;
    h.render(); [app, presence] = h.settle();
    assert.equal(presence.props.children.type, presentation === 'mobile' ? 'about-opening' : 'splash', 'Both account openings use Hello World');
    if (presentation === 'mobile') {
      assert.equal(presence.props.children.props.introPending, true);
      assert.equal(presence.props.children.props.landing.hideMedia, true, 'About is prepared beneath its own opening');
    } else assert.equal(presence.props.children.props.landing, undefined);
    presence.props.children.props.onComplete();
    [app, presence] = h.render();
    assert.equal(presence.props.children.props.stillOnly, false);
    const landing = presence.props.children.props.landing;
    assert.equal(landing.onContinue, undefined); assert.equal(landing.onDismiss, undefined);
    landing.onSignIn(); assert.deepEqual(h.requested, ['signIn']);
    assert.equal(h.render()[1].props.children.props.hidden, true, 'The existing account form owns focus during sign-in');
    h.authenticate();
    [app, presence] = h.render();
    if (presentation === 'mobile') {
      [app, presence] = h.render();
      assert.equal(presence.props.children, null, 'An authenticated MOBILE account enters without the WEB Home wait');
      assert.equal(app.props.homeStartupPending, false);
      continue;
    }
    assert.equal(presence.props.children.props.landing, undefined);
    assert.equal(presence.props.children.props.welcomeHandoff, true);
    assert.equal(presence.props.children.props.stillOnly, false, 'The existing workspace handoff remains until real Home readiness');
    app.props.onHomeStartupReady(true); app.props.onHomeStartupShellReady(true);
    h.render(); assert.equal(h.render()[1].props.children, null);
  }
});


test('a signed-in WEB auth dialog owns the opening handoff without being mistaken for ready Home', () => {
  const h = bootstrap('web');
  let [app, presence] = h.render();
  assert.equal(presence.props.children.props.hidden, false);
  h.auth.pendingView = 'signIn';
  [app, presence] = h.render();
  assert.equal(presence.props.children.props.hidden, true, 'The signed-in dialog owns focus and cancels its decorative opening');
  assert.equal(app.props.homeStartupPending, true, 'A dialog cannot manufacture content or shell readiness');
});

test('ordinary unresolved WEB selects only the text-free pending artwork until the session audience settles', () => {
  const h = bootstrap('web', false, '', true);
  let [app, presence] = h.render();
  assert.equal(app, null);
  assert.equal(presence.props.children, null);
  const pending = h.settle()[2];
  assert.equal(pending.type, 'startup-artwork');
  assert.equal(pending.props.presentation, 'web');
  assert.equal(pending.props.personOnly, true);
  assert.equal(h.timers.size, 0);
  h.authenticate(); h.auth.isInitializing = false;
  h.render(); [app, presence] = h.settle();
  assert.equal(presence.props.children.type, 'desktop-splash');
  assert.equal(presence.props.children.props.loading, true);
});
