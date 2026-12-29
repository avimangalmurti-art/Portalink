import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { matchPath } from 'react-router-dom';
import { sourceModule } from './helpers/source-module.mjs';

const shareModel = sourceModule('src/features/sharing/shareModel.ts');
const registration = sourceModule('src/features/auth/registration.ts', {
  '../sharing/shareModel': shareModel,
  '../profile/validation': sourceModule('src/features/profile/validation.ts', { '../sharing/shareModel': shareModel }),
});
const sharedSettings = sourceModule('src/features/sharing/sharedSettings.ts', { '../auth/registration': registration, './shareModel': shareModel });
const routes = {
  home: { path: '/' },
  profileEditor: { path: '/profile/edit' },
  sharedCollaboration: { path: '/share/:profileId/collaboration' }, sharedProject: { path: '/share/:profileId/c/:categoryId/:projectId' },
  sharedProfileCategory: { path: '/share/:profileId/c/:categoryId' }, sharedProfile: { path: '/share/:profileId' }, controlCenter: { path: '/settings' },
};
function events() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(handler); },
    removeEventListener(type, handler) { listeners.get(type)?.delete(handler); },
    dispatchEvent(event) { for (const handler of [...listeners.get(event.type) ?? []]) handler(event); },
    count() { return [...listeners.values()].reduce((sum, items) => sum + items.size, 0); },
  };
}

/** Real bootstrap and real resume hook/state; only browser, Auth and child rendering are controlled. */
function fixture({ presentation = 'mobile', installed = false, installedHomeIntro = false, authoring = false, authenticated = true, initializing = true, path = '/', search = '', hash = '', state = null, savedPath = '/p/creator/c/work/project', pendingView = null, phase = authenticated ? 'authenticated' : 'guest', sessionUnavailable = false, storage = new Map() } = {}) {
  const slots = [], timers = new Map(), captures = [], trace = [], sessionStorage = new Map();
  let cursor = 0, effects = [], dirty = true, rendered, timerId = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
  const react = { ...React,
    useState(initial) { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, update => { const next = typeof update === 'function' ? update(slots[index].value) : update; if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; } }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useMemo(factory, dependencies) { const index = cursor++; if (!same(slots[index]?.dependencies, dependencies)) slots[index] = { dependencies, value: factory() }; return slots[index].value; },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    useEffect(effect, dependencies) { const index = cursor++, prior = slots[index]; if (!same(prior?.dependencies, dependencies)) { slots[index] = { dependencies }; effects.push(() => { prior?.cleanup?.(); slots[index].cleanup = effect(); }); } },
  };
  const local = { getItem: key => storage.get(key) ?? null, setItem(key, value) { storage.set(key, value); }, removeItem(key) { storage.delete(key); } };
  const window = { ...events(), localStorage: local, sessionStorage: { getItem: key => sessionStorage.get(key) ?? null, setItem(key, value) { sessionStorage.set(key, value); }, removeItem(key) { sessionStorage.delete(key); } },
    setTimeout(callback, delay) { timers.set(++timerId, { callback, delay }); return timerId; }, clearTimeout(id) { timers.delete(id); }, location: { replace: value => trace.push(['replace', value]) } };
  const dispatch = window.dispatchEvent; window.dispatchEvent = event => { trace.push(['window-event', event.type]); dispatch(event); };
  let bootRemoved = false;
  const document = { ...events(), documentElement: { dataset: { appearance: 'light' }, hasAttribute: name => (installed && name === 'data-standalone') || (installedHomeIntro && name === 'data-installed-home-launch') }, querySelector: () => authoring ? {} : null, visibilityState: 'visible', getElementById(id) {
    if (id === 'portalink-preboot') return bootRemoved ? null : { remove() { bootRemoved = true; trace.push(['remove-preboot']); } };
    if (id === 'portalink-preboot-video') return bootRemoved ? null : { dispatchEvent: event => trace.push(['video-event', event.type]), pause: () => trace.push(['pause-video']) };
    assert.fail(`Unexpected DOM read ${id}`);
  } };
  class BrowserEvent { constructor(type) { this.type = type; } }
  // This fixture does not advance time or deliver timer callbacks.
  const globals = { window, document, performance: { now: () => 0 }, Event: BrowserEvent };
  const resumeState = sourceModule('src/presentation/mobile/mobileResumeState.ts', {}, globals);
  if (savedPath) assert.equal(resumeState.saveMobileResumeRoute('account', savedPath), true);
  const messageDrafts = sourceModule('src/presentation/mobile/mobileMessageDrafts.ts', {}, globals);
  const resumeHook = sourceModule('src/presentation/mobile/useMobileResumeSession.ts', { react, './mobileResumeState': resumeState, './mobileMessageDrafts': messageDrafts }, globals);
  const auth = { isInitializing: initializing, isAuthenticated: authenticated, isSessionUnavailable: sessionUnavailable, pendingView, phase,
    user: authenticated ? { id: 'account' } : null, session: authenticated ? { user: { id: 'account' } } : null,
    requestAuth(view) { trace.push(['request-auth', view]); auth.pendingView = view; } };
  const location = { pathname: path, search, hash, state, key: 'default' };
  const { ApplicationBootstrap } = sourceModule('src/app/ApplicationBootstrap.tsx', {
    react, 'framer-motion': { AnimatePresence: 'presence' }, 'react-router-dom': { Navigate: 'navigate', matchPath, useLocation: () => location },
    '../App': { App: 'app' }, '../components/ui/PortalinkSplashLoader': { PortalinkSplashLoader: 'splash' },
    '../components/ui/DesktopStartupSplash': { DesktopStartupSplash: 'desktop-splash' },
    '../components/ui/MobileStartupSplash': { MobileStartupSplash: 'mobile-splash' },
    '../components/ui/MobileAboutOpening': { MobileAboutOpening: 'about-opening' },
    '../components/ui/StartupArtwork': { StartupArtwork: 'startup-artwork' },
    '../components/auth/ProfessionalEntry': { ProfessionalEntry: 'professional-entry' }, '../presentation/usePresentation': { PresentationContext: { Provider: 'presentation-provider' } },
    '../components/ui/StateViews': { LoadingState: 'loading', ErrorState: 'error' }, '../contexts/AuthContext': { useAuth: () => auth },
    './routes': { routes, buildPath: (_name, params) => `/share/${params.profileId}` }, './splashLifecycle': { PORTALINK_SPLASH_EXIT_EVENT: 'splash-exited' },
    './screenModules': { warmScreenForPath: value => { trace.push(['warm', value]); return Promise.resolve(); } }, './homeStartup': { HOME_STARTUP_TIMEOUT_MS: 12000 },
    '../features/sharing/shareModel': shareModel, '../features/sharing/sharedSettings': sharedSettings, '../presentation/useViewportPresentation': { useViewportPresentation: () => presentation },
    '../features/install/useMobileInstall': { useMobileInstallCapture: enabled => captures.push(enabled) },
    '../presentation/mobile/useMobileResumeSession': resumeHook, '../presentation/mobile/MobileResumeContext': { MobileResumeProvider: 'resume-provider' },
  }, globals);
  const render = () => { cursor = 0; effects = []; dirty = false; rendered = ApplicationBootstrap(); for (const effect of effects) effect(); return rendered; };
  return { auth, location, trace, captures, storage, sessionStorage, timers, window, document,
    render,
    settle() { for (let attempts = 0; dirty && attempts < 25; attempts++) render(); assert.equal(dirty, false, 'Bootstrap must settle without a render loop'); return rendered; },
    rerender() { dirty = true; return render(); },
    visibility(value) { document.visibilityState = value; document.dispatchEvent({ type: 'visibilitychange' }); return this.settle(); },
    setPresentation(value) { presentation = value; dirty = true; },
    authenticate() { auth.isAuthenticated = true; auth.pendingView = null; auth.phase = 'authenticated'; auth.user = { id: 'account' }; auth.session = { user: auth.user }; dirty = true; },
    get destination() { return rendered.props.children[0]; },
    get app() { const item = rendered.props.children[0]; return item?.type === 'resume-provider' ? item.props.children : item; },
    get splash() { return rendered.props.children[1].props.children; },
    get catalogWelcome() { return rendered.props.children.find(child => child?.type === 'catalog-welcome') ?? false; },
    get waiting() { return rendered.props.children[2]; },
    get homeRedirect() { return rendered.props.children.at(-1); },
    completeIntro() { const intro = rendered.props.children[1].props.children; assert.ok(['splash', 'mobile-splash', 'desktop-splash', 'about-opening'].includes(intro?.type)); if (intro.type === 'about-opening') assert.equal(intro.props.introPending, true, 'Complete the dedicated Hello World opening, not the later About screen'); else assert.equal(intro.props.landing, undefined, 'Complete the opening, not the later account screen'); intro.props.onComplete(); dirty = true; render(); return this.settle(); },
    dispose() { for (const slot of slots) slot?.cleanup?.(); },
  };
}

test('installed MOBILE opens Home from a bare launch even with a saved reader', () => {
  const h = fixture({ installed: true });
  h.render();
  assert.equal(h.app, null);
  h.auth.isInitializing = false;
  h.rerender();
  h.settle();
  assert.equal(h.app.type, 'app');
  assert.equal(h.destination.props.record, null);
  assert.equal(h.app.props.installedHomeOpening.refresh, false);
  h.app.props.installedHomeOpening.complete();
  h.settle();
  assert.equal(h.app.props.installedHomeOpening, null);
  h.dispose();
});

test('both presentations await Auth before selecting one correct opening family and never release the app early', () => {
  for (const presentation of ['mobile', 'web']) for (const authenticated of [false, true]) {
    const h = fixture({ presentation, authenticated, initializing: true, savedPath: null });
    h.render(); h.settle();
    assert.equal(h.app, null);
    if (presentation === 'mobile') {
      assert.equal(h.splash, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
    } else {
      assert.equal(h.splash, null); assert.equal(h.waiting.type, 'startup-artwork'); assert.equal(h.waiting.props.presentation, presentation);
      assert.equal(h.waiting.props.onComplete, undefined);
    }
    assert.equal(h.timers.size, 0, 'Unresolved Auth cannot start the Home timeout');
    const pendingKey = h.splash?.key;
    h.rerender(); h.settle();
    assert.equal(h.app, null); assert.equal(h.splash?.key, pendingKey);
    h.setPresentation(presentation === 'mobile' ? 'web' : 'mobile'); h.rerender(); h.settle();
    if (presentation === 'mobile') { assert.equal(h.splash, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], ''); }
    else { assert.equal(h.waiting.type, 'startup-artwork'); assert.equal(h.splash, null); }
    h.setPresentation(presentation); h.auth.isInitializing = false; h.rerender(); h.settle();
    assert.equal(h.waiting, false);
    assert.equal(h.splash.type, presentation === 'mobile' ? authenticated ? 'mobile-splash' : 'about-opening' : authenticated ? 'desktop-splash' : 'splash');
    const introKey = h.splash.key;
    if (presentation === 'mobile' && !authenticated) { assert.equal(h.splash.props.introPending, true); assert.equal(h.splash.props.landing.hideMedia, true, 'One About destination prepares beneath Hello World'); }
    else assert.equal(h.splash.props.landing, undefined, 'Auth resolution cannot consume the remaining intro');
    if (presentation === 'mobile') assert.equal(h.splash.props.loading, authenticated, 'A restored account still needs Home readiness; a guest needs no protected feed');
    h.rerender(); h.settle(); assert.equal(h.splash.key, introKey);
    if (authenticated) {
      h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle();
      assert.equal(h.splash.key, introKey, 'Ready content cannot truncate the intro');
    }
    h.completeIntro();
    if (authenticated) {
      assert.equal(h.splash, null); assert.equal(h.app.type, 'app');
      h.auth.isInitializing = true; h.rerender(); h.settle();
      if (presentation === 'mobile') {
        assert.equal(h.splash.key, introKey); assert.equal(h.splash.props.introCompleted, true); assert.equal(h.splash.props.loading, true);
        assert.equal(h.waiting, false, 'Revalidation retains PN artwork without a Hello World holding stage');
      } else {
        assert.equal(h.splash.key, introKey); assert.equal(h.splash.props.introCompleted, true, 'WEB retains its completed frame during session revalidation');
        assert.equal(h.waiting, false);
      }
      h.auth.isInitializing = false; h.rerender(); h.settle();
      assert.equal(h.splash, null, 'Transient revalidation cannot replay the completed intro');
    } else {
      if (presentation === 'web') assert.equal(h.splash.key, introKey);
      assert.equal(h.splash.type, presentation === 'mobile' ? 'about-opening' : 'splash'); assert.equal(h.splash.props.landing.ready, true); assert.equal(h.splash.props.landing.hideMedia, true);
      if (presentation === 'mobile') { assert.equal(h.splash.key, introKey); assert.equal(h.splash.props.introPending, false); }
      assert.equal(typeof h.splash.props.landing.onSignIn, 'function');
    }
    assert.equal(h.trace.some(item => item[0] === 'request-auth'), false);
    h.dispose();
  }
});

test('installed Home keeps neutral startup until Auth selects PN despite an obsolete document marker', () => {
  const h = fixture({ installed: true, installedHomeIntro: true });
  h.render();
  assert.equal(h.splash, null); assert.equal(h.app, null);
  assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
  assert.equal(h.trace.some(([action]) => action === 'remove-preboot'), false, 'The mobile component owns first-paint removal');
  h.auth.isInitializing = false;
  h.rerender(); h.settle();
  assert.equal(h.splash.type, 'mobile-splash');
  assert.equal(h.waiting, false);
  assert.equal(h.splash.props.loading, true, 'Session restoration alone cannot release the Home handoff');
  h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle();
  assert.equal(h.splash.props.loading, false);
  h.completeIntro();
  assert.equal(h.splash, null);
  assert.equal(h.waiting, false);
  assert.equal(h.app.type, 'app');
  assert.equal(h.app.props.installedHomeOpening.refresh, false);
  assert.equal(h.splash, null);
  h.dispose();
});

test('installed MOBILE replaces the current screen with Home once after foregrounding', () => {
  const h = fixture({ installed: true, initializing: false, path: '/messages', search: '?conversation=thread' });
  h.render();
  h.visibility('visible');
  assert.equal(h.homeRedirect, false);
  h.visibility('hidden');
  h.visibility('visible');
  assert.equal(h.homeRedirect.type, 'navigate');
  assert.equal(h.homeRedirect.props.to, '/');
  assert.equal(h.homeRedirect.props.replace, true);
  Object.assign(h.location, { pathname: '/', search: '', key: 'reopened' });
  h.rerender();
  assert.equal(h.homeRedirect, false);
  assert.equal(h.app.props.installedHomeOpening.refresh, true);
  h.app.props.installedHomeOpening.complete();
  h.settle();
  h.visibility('visible');
  assert.equal(h.app.props.installedHomeOpening, null);
  h.visibility('hidden');
  h.visibility('visible');
  assert.equal(h.homeRedirect, false, 'Home stays mounted when it is already selected');
  assert.equal(h.app.props.installedHomeOpening.refresh, true);
  h.dispose();
});

test('foregrounding preserves browser tabs, WEB, auth, active forms and newly delivered links', () => {
  for (const overrides of [{ installed: false }, { presentation: 'web' }, { pendingView: 'resetPassword' }, { search: '?code=callback' }, { path: '/profile/edit' }, { authoring: true }]) {
    const h = fixture({ installed: true, initializing: false, path: '/messages', ...overrides });
    h.render();
    h.visibility('hidden');
    h.visibility('visible');
    assert.equal(h.homeRedirect, false);
    h.dispose();
  }
  const h = fixture({ installed: true, initializing: false, path: '/messages' });
  h.render();
  h.visibility('hidden');
  Object.assign(h.location, { pathname: '/p/creator/c/work/project', search: '?page=2', key: 'incoming-link' });
  h.rerender();
  h.visibility('visible');
  assert.equal(h.homeRedirect, false);
  h.dispose();
});

test('authenticated WEB and MOBILE plain launches prepare Explore instead of a saved reader or profile', () => {
  for (const presentation of ['mobile', 'web']) for (const savedPath of ['/p/creator/c/work/project?media=pdf&page=6&view=page', '/p/creator?view=projects']) {
    const h = fixture({ presentation, savedPath }); h.render();
    assert.equal(h.app, null);
    if (presentation === 'mobile') { assert.equal(h.splash, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], ''); }
    else { assert.equal(h.splash, null); assert.equal(h.waiting.type, 'startup-artwork'); }
    h.auth.isInitializing = false; h.rerender(); h.settle();
    assert.equal(h.splash.type, presentation === 'mobile' ? 'mobile-splash' : 'desktop-splash');
    assert.equal(h.destination.type, 'resume-provider');
    assert.equal(h.app.type, 'app', `${presentation} prepares the root screen beneath its intro`);
    assert.equal(h.destination.props.enabled, presentation === 'mobile');
    assert.equal(h.destination.props.accountId, 'account');
    assert.equal(h.destination.props.record, null, 'A new visit cannot prime a previous reader or feed position');
    assert.equal(h.location.pathname + h.location.search + h.location.hash, '/');
    assert.deepEqual(h.trace.filter(item => ['video-event', 'pause-video', 'remove-preboot'].includes(item[0])), []);
    h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle();
    h.completeIntro();
    assert.equal(h.splash, null); assert.equal(h.app.props.homeStartupPending, false);
    assert.equal(h.homeRedirect, false); assert.equal(h.location.pathname, '/');
    h.dispose();
  }
});

test('authenticated MOBILE prepares Home beneath its intro with bounded real Home readiness', () => {
  const h = fixture({ initializing: false, savedPath: null }); h.render(); h.settle();
  assert.equal(h.app.type, 'app'); assert.equal(h.splash.type, 'mobile-splash'); assert.equal(h.app.props.homeStartupPending, true);
  assert.equal([...h.timers.values()].some(item => item.delay === 12000), true, 'A stalled Home has a bounded retry path');
  h.app.props.onHomeStartupReady(false); h.app.props.onHomeStartupShellReady(false); h.rerender(); h.settle();
  assert.equal(h.splash.type, 'mobile-splash'); assert.equal(h.splash.props.loading, true);
  h.app.props.onHomeStartupReady(true); h.rerender(); h.settle(); assert.equal(h.splash.props.loading, true, 'Content alone cannot release the throw');
  h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle(); assert.equal(h.splash.props.loading, false);
  assert.equal([...h.timers.values()].some(item => item.delay === 12000), false);
  h.completeIntro(); assert.equal(h.splash, null);
  assert.equal(h.app.props.homeStartupPending, false); h.dispose();
});

test('MOBILE account entry stays gated through cancellation and ignores another account’s saved route', () => {
  const h = fixture({ authenticated: false, initializing: false }); h.render(); h.settle();
  assert.equal(h.splash.type, 'about-opening'); assert.equal(h.splash.props.introPending, true); assert.equal(h.splash.props.landing.hideMedia, true); const key = h.splash.key; h.completeIntro();
  assert.equal(h.app.type, 'app'); assert.equal(h.splash.type, 'about-opening'); assert.equal(h.splash.key, key); assert.equal(h.splash.props.introPending, false);
  assert.equal(h.splash.props.landing.onContinue, undefined); assert.equal(h.splash.props.landing.continueLabel, undefined); assert.equal(h.splash.props.landing.onDismiss, undefined);
  assert.equal(h.trace.some(item => item[0] === 'pause-video'), false);
  h.splash.props.landing.onSignIn(); h.rerender(); h.settle(); assert.deepEqual(h.trace.find(item => item[0] === 'request-auth'), ['request-auth', 'signIn']);
  assert.equal(h.splash.props.hidden, true); assert.equal(h.destination.props.enabled, false);
  h.auth.pendingView = null; h.rerender(); h.settle(); assert.equal(h.splash.props.hidden, false);
  h.authenticate(); h.rerender(); h.settle();
  assert.equal(h.app.type, 'app'); assert.equal(h.splash, null); assert.equal(h.app.props.homeStartupPending, false); h.dispose();
});

test('authenticated WEB prepares Home under the intro without using MOBILE resume or install capture', () => {
  const h = fixture({ presentation: 'web', initializing: false }); h.render(); h.settle();
  assert.equal(h.app.type, 'app'); assert.equal(h.splash.type, 'desktop-splash');
  const key = h.splash.key;
  assert.equal(h.app.props.homeStartupPending, true); assert.equal(h.destination.props.enabled, false); assert.ok(h.captures.every(enabled => enabled === false));
  h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle(); assert.equal(h.app.props.homeStartupPending, true);
  h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle();
  assert.equal(h.splash.key, key); assert.equal(h.splash.props.introCompleted, false);
  assert.equal(h.trace.some(item => item[0] === 'pause-video'), false);
  h.splash.props.onComplete(); h.rerender(); h.settle(); assert.equal(h.splash, null);
  assert.equal(h.app.props.homeStartupPending, false);
  h.dispose();
});

test('explicit projects, city pages and Settings/security links stay authoritative over saved route hints', () => {
  for (const presentation of ['mobile', 'web']) for (const [path, search, hash] of [['/p/other/c/work/chosen', '?page=2&media=image', ''], ['/p/other', '?view=portals', ''], ['/portalink/san-francisco', '', ''], ['/settings', '?section=account&security=1', ''], ['/', '?welcome=1', ''], ['/', '', '#projects']]) {
    const h = fixture({ presentation, initializing: false, path, search, hash }); h.render(); h.settle();
    assert.equal(h.destination.type, 'resume-provider'); assert.equal(h.app.type, 'app');
    assert.equal(h.location.pathname + h.location.search + h.location.hash, path + search + hash); assert.equal(h.destination.props.record, null); h.dispose();
  }
});

test('every WEB and MOBILE shared address hands off to the public entry before the main app can mount', () => {
  const profileId = '11111111-1111-4111-8111-111111111111';
  for (const presentation of ['web', 'mobile']) for (const authenticated of [false, true]) {
    for (const path of [`/share/${profileId}`, `/share/${profileId}/c/portal`, `/share/${profileId}/c/portal/project`, `/share/${profileId}/collaboration`, '/creator', '/creator/c/portal/project', '/share/invalid-profile']) {
      const h = fixture({ presentation, authenticated, initializing: true, path, search: '?via=friend&page=2&media=paper', hash: '#reading' });
      h.render(); h.settle();
      assert.equal(h.app, null, `${presentation}/${authenticated}/${path}`);
      assert.deepEqual(h.trace.filter(item => item[0] === 'replace'), [['replace', `${path}?via=friend&page=2&media=paper#reading`]]);
      assert.equal(h.trace.some(item => item[0] === 'warm'), false, 'Public routes do not download ordinary account destinations.');
      h.auth.isInitializing = false; h.rerender(); h.settle();
      assert.equal(h.app, null, 'Restored ownership cannot turn a public address into the signed-in platform.');
      assert.equal(h.trace.filter(item => item[0] === 'replace').length, 1); h.dispose();
    }
  }
});

test('legacy public Settings hand off to durable public Settings before rendering the account workspace', () => {
  const profileId = '11111111-1111-4111-8111-111111111111';
  for (const presentation of ['web', 'mobile']) for (const authenticated of [false, true]) for (const path of ['/settings', '/appearance']) {
    const h = fixture({ presentation, authenticated, initializing: false, path,
      search: '?section=account&security=1&panel=appearance&redirect=https%3A%2F%2Fevil.test',
      state: { settingsReturn: `/share/${profileId}/c/portal/project?media=paper&page=3&visitorPreview=1` } });
    h.render(); h.settle();
    assert.equal(h.app, null, `${presentation}/${authenticated}/${path}`);
    assert.deepEqual(h.trace.filter(item => item[0] === 'replace'), [['replace', `/share/${profileId}/c/portal/project?page=3&media=paper&settings=1&section=account&panel=appearance&security=1`]]);
    assert.equal(h.trace.some(item => item[0] === 'warm'), false);
    assert.equal(h.trace.some(item => item[0] === 'request-auth'), false); h.dispose();
  }
  const handle = fixture({ presentation: 'web', initializing: true, path: '/settings/', search: '?section=appearance&panel=system-grey', state: { settingsReturn: '/creator?view=projects' } });
  handle.render(); handle.settle();
  assert.equal(handle.app, null);
  assert.deepEqual(handle.trace.filter(item => item[0] === 'replace'), [['replace', '/creator?view=projects&settings=1&section=appearance&panel=system-grey']]); handle.dispose();
});

test('ordinary Settings and untrusted legacy return state retain the standard authenticated platform', () => {
  const invalidReturns = [undefined, '/studio', '/p/owner', '/cite/public-project', '//external.test/creator', 'https://external.test/creator', 'javascript:alert(1)', '/share/creator/../../settings', 123];
  for (const presentation of ['web', 'mobile']) for (const settingsReturn of invalidReturns) {
    const h = fixture({ presentation, initializing: false, path: '/settings', search: '?section=account&security=1', state: { settingsReturn } });
    h.render(); h.settle();
    assert.equal(h.app.type, 'app', `${presentation}/${String(settingsReturn)}`);
    assert.equal(h.trace.some(item => item[0] === 'replace'), false);
    assert.equal(h.location.search, '?section=account&security=1'); h.dispose();
  }
  for (const options of [{ search: '?code=callback' }, { hash: '#access_token=callback' }, { pendingView: 'resetPassword' }]) {
    const h = fixture({ initializing: false, savedPath: null, state: { settingsReturn: '/creator' }, ...options });
    h.render(); h.settle();
    assert.equal(h.app.type, 'app'); assert.equal(h.trace.some(item => item[0] === 'replace'), false);
    assert.equal(h.destination.props.enabled, false); h.dispose();
  }
});

test('Auth callbacks, recovery, pending forms, unavailable sessions and transitional Auth phases block resume and bypass', () => {
  for (const options of [{ search: '?code=auth-callback' }, { hash: '#access_token=auth-callback' }, { pendingView: 'resetPassword' }, { pendingView: 'signIn' }, { sessionUnavailable: true }, { phase: 'authenticating' }, { phase: 'signing-out' }, { search: '?welcome=1' }]) {
    const h = fixture({ initializing: false, ...options }); h.render(); h.settle();
    assert.equal(h.app.type, 'app'); assert.equal(h.destination.props.enabled, false); assert.equal(h.destination.props.record, null);
    assert.ok(['splash', 'mobile-splash'].includes(h.splash.type)); assert.equal(h.trace.some(item => item[0] === 'pause-video'), false); h.dispose();
  }
  const recovered = fixture({ initializing: false }); recovered.auth.session.isPasswordRecovery = true; recovered.render(); recovered.settle();
  assert.equal(recovered.destination.props.enabled, false); assert.equal(recovered.destination.props.record, null); assert.equal(recovered.splash.type, 'splash'); recovered.dispose();
});

test('the completed MOBILE intro keeps guest account entry until sign-in, then enters without replay', () => {
  const h = fixture({ authenticated: false, initializing: false }); h.render(); h.settle(); h.completeIntro(); assert.equal(h.splash.type, 'about-opening');
  const accountEntryKey = h.splash.key;
  h.rerender(); h.settle();
  assert.equal(h.splash.key, accountEntryKey); assert.equal(h.splash.props.landing.ready, true);
  h.auth.isAuthenticated = true; h.auth.user = { id: 'account' }; h.auth.session = { user: h.auth.user }; h.auth.phase = 'authenticated'; h.rerender();
  assert.equal(h.splash, null); assert.equal(h.app.type, 'app'); assert.equal(h.app.props.homeStartupPending, false);
  assert.equal(h.location.pathname + h.location.search + h.location.hash, '/'); assert.equal(h.destination.props.record, null);
  assert.equal(h.trace.some(item => item[0] === 'pause-video'), false);
  h.settle(); assert.equal(h.splash, null); h.dispose();
});

test('bootstrap passes only MOBILE presentation to install capture, including later presentation changes', () => {
  const h = fixture({ initializing: false, savedPath: null }); h.render(); h.settle(); assert.ok(h.captures.every(Boolean));
  h.setPresentation('web'); h.rerender(); assert.equal(h.captures.at(-1), false);
  h.setPresentation('mobile'); h.rerender(); assert.equal(h.captures.at(-1), true); h.dispose();
});

test('a completed MOBILE intro stays complete when session revalidation temporarily returns to initializing', () => {
  const h = fixture({ initializing: false, savedPath: null }); h.render(); h.settle();
  h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle();
  h.completeIntro(); assert.equal(h.splash, null);
  h.auth.isInitializing = true; h.rerender(); h.settle();
  assert.equal(h.app, null); assert.equal(h.splash.type, 'mobile-splash'); assert.equal(h.waiting, false);
  assert.equal(h.splash.props.loading, true); assert.equal(h.splash.props.introCompleted, true); h.dispose();
});

test('Auth resolution selects the mobile family instead of stale account hints before any intro can complete', () => {
  for (const authenticated of [false, true]) {
    const h = fixture({ authenticated, initializing: true, savedPath: null }); h.render(); h.settle();
    assert.equal(h.splash, null); assert.equal(h.app, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], ''); assert.equal(h.timers.size, 0);
    h.visibility('hidden'); h.visibility('visible'); h.setPresentation('web'); h.rerender(); h.settle();
    assert.equal(h.splash, null); assert.equal(h.app, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
    h.auth.isInitializing = false; h.rerender(); h.settle();
    assert.equal(h.waiting, false); assert.equal(h.app.type, 'app');
    if (authenticated) {
      assert.equal(h.splash.type, 'mobile-splash'); assert.equal(h.splash.props.loading, true, 'The chosen PN opening must wait for its real Home destination');
      assert.equal(h.splash.props.introCompleted, false);
      h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true); h.rerender(); h.settle();
      h.completeIntro();
      assert.equal(h.splash, null);
    }
    else { assert.equal(h.splash.type, 'about-opening'); assert.equal(h.splash.props.introPending, true); h.completeIntro(); assert.equal(h.splash.props.introPending, false); assert.equal(h.splash.props.landing.hideMedia, true); assert.equal(h.splash.props.landing.ready, true); }
    h.dispose();
  }
});

test('MOBILE and WEB root visitors receive account-only company entry after any opening clip', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = fixture({ presentation, authenticated: false, initializing: false, savedPath: null }); h.render(); h.settle();
    if (presentation === 'web' || presentation === 'mobile') {
      if (presentation === 'mobile') { assert.equal(h.splash.type, 'about-opening'); assert.equal(h.splash.props.introPending, true); assert.equal(h.splash.props.landing.hideMedia, true); }
      else assert.equal(h.splash.props.landing, undefined);
      h.splash.props.onComplete(); h.rerender(); h.settle();
    }
    assert.equal(h.catalogWelcome, false); assert.equal(h.splash.props.hidden, false); assert.equal(h.splash.props.landing.ready, true);
    assert.equal(h.trace.some(item => item[0] === 'request-auth'), false); assert.equal(h.auth.pendingView, null);
    const landing = h.splash.props.landing;
    assert.equal(landing.content.props.children.type, 'professional-entry'); assert.equal(landing.content.props.children.props.onGuest, undefined);
    assert.equal(landing.onContinue, undefined); assert.equal(landing.continueLabel, undefined); assert.equal(landing.onDismiss, undefined); assert.equal(h.auth.pendingView, null);
    h.splash.props.landing.onSignIn(); assert.deepEqual(h.trace.filter(item => item[0] === 'request-auth'), [['request-auth', 'signIn']]);
    h.rerender(); h.settle(); assert.equal(h.splash.props.hidden, true);
    h.auth.pendingView = null; h.rerender(); h.settle(); assert.equal(h.splash.props.hidden, false);
    assert.equal(h.location.pathname, '/'); h.dispose();
  }
});

test('account entry preserves explicit public links, callback/recovery routes, signed-in users and open auth forms', () => {
  for (const presentation of ['mobile', 'web']) for (const change of [{ path: '/share/creator/c/work/project' }, { path: '/messages' }, { search: '?code=callback' }, { hash: '#access_token=callback' }, { pendingView: 'resetPassword' }, { pendingView: 'signIn' }, { pendingView: 'signUp' }, { authenticated: true }]) {
    const h = fixture({ presentation, authenticated: false, initializing: false, savedPath: null, ...change }); h.render(); h.settle();
    assert.equal(h.catalogWelcome, false, `${presentation}/${JSON.stringify(change)}`); assert.equal(h.trace.some(item => item[0] === 'request-auth'), false); h.dispose();
  }
});

test('a legacy browser-local entered marker cannot bypass account entry after cancellation or remount', () => {
  const legacyMarker = 'portalink:catalog-welcome:v1';
  const storage = new Map([[legacyMarker, 'done']]);
  const first = fixture({ authenticated: false, initializing: false, savedPath: null, storage }); first.render(); first.settle(); assert.equal(first.catalogWelcome, false);
  first.completeIntro();
  first.splash.props.landing.onCreateAccount(); first.rerender(); first.settle(); assert.equal(first.splash.props.hidden, true);
  first.auth.pendingView = null; first.rerender(); first.settle(); assert.equal(first.splash.props.hidden, false); first.dispose();
  const next = fixture({ presentation: 'web', authenticated: false, initializing: false, savedPath: null, storage }); next.render(); next.settle();
  assert.equal(next.splash.props.landing, undefined);
  next.splash.props.onComplete(); next.rerender(); next.settle();
  assert.equal(next.catalogWelcome, false); assert.equal(next.splash.props.hidden, false); assert.equal(next.splash.props.landing.onDismiss, undefined); assert.equal(next.splash.props.landing.onContinue, undefined); next.dispose();
  assert.equal(storage.get(legacyMarker), 'done');
});
