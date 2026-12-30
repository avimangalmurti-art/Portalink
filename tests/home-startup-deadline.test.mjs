import assert from 'node:assert/strict';
import React from 'react';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

// Exercise ApplicationBootstrap's real state, effects and public App callbacks.
// Frame delivery is explicit so background time can pass while Home's eventual
// content-readiness signal remains withheld, without mocking the deadline logic.
function bootstrapDeadline(presentation, visibility = 'visible') {
  const slots = [], timers = new Map(), frames = new Map(), listeners = new Map();
  let cursor = 0, effects = [], dirty = true, rendered;
  let now = 0, timerId = 0, frameId = 0;
  const react = {
    ...React,
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, next => {
        const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; }
      }];
    },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i]; },
    useMemo(factory, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((dep, n) => !Object.is(dep, slots[i].deps[n]))) slots[i] = { deps, value: factory() };
      return slots[i].value;
    },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(effect, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((dep, n) => !Object.is(dep, slots[i].deps[n]))) {
        const old = slots[i]; slots[i] = { deps };
        effects.push(() => { old?.cleanup?.(); slots[i].cleanup = effect(); });
      }
    },
  };
  const document = {
    visibilityState: visibility,
    get hidden() { return this.visibilityState !== 'visible'; },
    getElementById: () => null,
    addEventListener(name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
    },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback); },
  };
  const window = {
    dispatchEvent() {},
    sessionStorage: { getItem: () => null, removeItem() {} },
    setTimeout(callback, delay) { timers.set(++timerId, { callback, due: now + delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  const user = { id: 'first-account' };
  const auth = {
    isInitializing: false, isAuthenticated: true, isSessionUnavailable: false,
    user, session: { user }, pendingView: null,
  };
  const { HOME_STARTUP_TIMEOUT_MS } = sourceModule('src/app/homeStartup.ts');
  assert.equal(HOME_STARTUP_TIMEOUT_MS, 12_000, 'This change preserves the existing visible deadline');
  const { ApplicationBootstrap } = sourceModule('src/app/ApplicationBootstrap.tsx', {
    react,
    'framer-motion': { AnimatePresence: 'presence' },
    'react-router-dom': { Navigate: 'navigate', matchPath: () => null, useLocation: () => ({ pathname: '/', search: '', hash: '' }) },
    '../App': { App: 'app' },
    '../components/ui/PortalinkSplashLoader': { PortalinkSplashLoader: 'splash' },
    '../components/ui/DesktopStartupSplash': { DesktopStartupSplash: 'desktop-splash' },
    '../components/ui/MobileStartupSplash': { MobileStartupSplash: 'mobile-splash' },
    '../components/ui/MobileAboutOpening': { MobileAboutOpening: 'about-opening' },
    '../components/ui/StartupArtwork': { StartupArtwork: 'startup-artwork' },
    '../components/auth/ProfessionalEntry': { ProfessionalEntry: 'professional-entry' },
    '../components/ui/StateViews': { ErrorState: 'error' },
    '../contexts/AuthContext': { useAuth: () => auth },
    './routes': { routes: { sharedCollaboration: {}, sharedProject: {}, sharedProfileCategory: {}, sharedProfile: {}, controlCenter: { path: '/settings' } }, buildPath: () => '/share' },
    './splashLifecycle': { PORTALINK_SPLASH_EXIT_EVENT: 'splash-exit' },
    './screenModules': { warmScreenForPath: () => Promise.resolve() },
    './homeStartup': { HOME_STARTUP_TIMEOUT_MS },
    '../features/sharing/shareModel': { handleFromPath: () => null },
    '../features/sharing/sharedSettings': { sharedSettingsPath: () => undefined },
    '../presentation/useViewportPresentation': { useViewportPresentation: () => presentation },
    '../presentation/usePresentation': { PresentationContext: { Provider: 'presentation-provider' } },
    '../features/install/useMobileInstall': { useMobileInstallCapture() {} },
    '../presentation/mobile/useMobileResumeSession': { useMobileResumeSession: () => ({ resumeTo: null, launchRecord: null }) },
    '../presentation/mobile/MobileResumeContext': { MobileResumeProvider: 'resume-provider' },
  }, { document, window, performance: { now: () => now }, Event: class { constructor(type) { this.type = type; } } });
  const harness = {
    auth,
    render() {
      cursor = 0; effects = []; dirty = false;
      const tree = ApplicationBootstrap();
      effects.forEach(effect => effect());
      rendered = tree.props.children.map(child => child?.type === 'resume-provider' ? child.props.children : child);
      return rendered;
    },
    settle() {
      for (let count = 0; dirty && count < 25; count++) this.render();
      assert.equal(dirty, false, 'ApplicationBootstrap must settle');
      return rendered;
    },
    app() { return this.settle()[0]; },
    hasRetry() { return this.settle().some(child => child?.props?.['data-home-startup-retry'] === ''); },
    retry() {
      const surface = this.settle().find(child => child?.props?.['data-home-startup-retry'] === '');
      assert.ok(surface, 'Retry is only available after a genuine deadline');
      surface.props.children.props.onRetry();
      return this.settle();
    },
    advance(milliseconds) {
      const target = now + milliseconds;
      for (let count = 0; ; count++) {
        assert.ok(count < 100, 'The fake clock must not spin on repeated zero-delay timers');
        const next = [...timers.entries()].filter(([, item]) => item.due <= target).sort((a, b) => a[1].due - b[1].due || a[0] - b[0])[0];
        if (!next) break;
        now = next[1].due; timers.delete(next[0]); next[1].callback(); this.settle();
      }
      now = target;
      return this.settle();
    },
    elapseWithoutTimers(milliseconds) { now += milliseconds; return this.settle(); },
    visibility(next) {
      document.visibilityState = next;
      for (const callback of [...(listeners.get('visibilitychange') ?? [])]) callback();
      return this.settle();
    },
    queueContentReadiness() {
      const report = this.app().props.onHomeStartupReady;
      window.requestAnimationFrame(() => report(true));
    },
    deliverFrames() {
      const callbacks = [...frames.values()]; frames.clear();
      callbacks.forEach(callback => callback(now));
      return this.settle();
    },
    captureDeadline() {
      const deadline = [...timers.values()].sort((a, b) => a.due - b.due)[0];
      assert.ok(deadline, 'Visible pending Home has a deadline');
      return deadline.callback;
    },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
    visibilityListenerCount() { return listeners.get('visibilitychange')?.size ?? 0; },
    pendingTimerCount() { return timers.size; },
  };
  harness.settle();
  return harness;
}

for (const presentation of ['web', 'mobile']) {
  test(`${presentation}: hidden launch cannot time out while content frames are withheld`, () => {
    const h = bootstrapDeadline(presentation, 'hidden');
    h.app().props.onHomeStartupShellReady(true);
    h.queueContentReadiness();
    h.advance(60_000);
    assert.equal(h.hasRetry(), false, 'Hidden wall-clock time must not expose Home Retry');
    h.visibility('visible');
    h.deliverFrames();
    assert.equal(h.hasRetry(), false);
    assert.equal(h.app().props.homeStartupAttempt, 0, 'Foreground readiness releases the original attempt');
    h.unmount();
  });

  test(`${presentation}: hidden intervals pause rather than reset the remaining visible budget`, () => {
    const h = bootstrapDeadline(presentation);
    h.advance(4_000);
    h.visibility('hidden');
    h.advance(60_000);
    assert.equal(h.hasRetry(), false, 'An inactive interval must not consume the remaining eight seconds');
    h.visibility('visible');
    h.advance(3_000);
    h.visibility('hidden');
    h.advance(60_000);
    assert.equal(h.hasRetry(), false);
    h.visibility('visible');
    h.advance(4_999);
    assert.equal(h.hasRetry(), false, 'Eleven seconds and 999ms of visible waiting is below the deadline');
    h.advance(1);
    assert.equal(h.hasRetry(), true, 'Twelve total visible seconds still expose genuine stalled Home');
    h.unmount();
  });

  test(`${presentation}: an already queued timer cannot expire Home after the page is hidden`, () => {
    const h = bootstrapDeadline(presentation);
    const queued = h.captureDeadline();
    h.elapseWithoutTimers(12_000);
    h.visibility('hidden');
    queued();
    assert.equal(h.hasRetry(), false, 'Recheck visibility even if clearTimeout could not retract an already queued callback');
    h.unmount();
  });

  test(`${presentation}: a superseded callback cannot expire the rearmed visible budget`, () => {
    const h = bootstrapDeadline(presentation);
    const previous = h.captureDeadline();
    h.advance(4_000);
    h.visibility('hidden');
    h.advance(60_000);
    h.visibility('visible');
    previous();
    assert.equal(h.hasRetry(), false, 'A superseded timer cannot expire the current remaining budget after foregrounding');
    h.advance(7_999);
    assert.equal(h.hasRetry(), false);
    h.advance(1);
    assert.equal(h.hasRetry(), true, 'The replacement timer expires only after the original eight visible seconds remain');
    h.unmount();
  });

  test(`${presentation}: a genuine visible deadline recovers automatically when both current parts become ready`, () => {
    const h = bootstrapDeadline(presentation);
    h.advance(11_999);
    assert.equal(h.hasRetry(), false);
    h.advance(1);
    assert.equal(h.hasRetry(), true, 'Visible pending Home retains its existing timeout');
    const app = h.app();
    app.props.onHomeStartupReady(true);
    assert.equal(h.hasRetry(), true, 'Content alone cannot clear a pending shell');
    app.props.onHomeStartupShellReady(true);
    assert.equal(h.hasRetry(), false, 'Current-attempt late readiness clears Retry without a click');
    assert.equal(h.app().props.homeStartupAttempt, 0);
    assert.equal(h.pendingTimerCount(), 0, 'Ready Home releases the deadline timer');
    h.unmount();
  });

  test(`${presentation}: retry rejects obsolete timer and readiness callbacks`, () => {
    const h = bootstrapDeadline(presentation);
    const previous = h.app().props, queued = h.captureDeadline();
    h.advance(12_000);
    h.retry();
    assert.equal(h.app().props.homeStartupAttempt, 1);
    queued();
    previous.onHomeStartupReady(true); previous.onHomeStartupShellReady(true);
    assert.equal(h.hasRetry(), false, 'An expired prior attempt cannot expire the replacement');
    assert.equal(h.app().props.homeStartupPending, true, 'Prior readiness cannot release the replacement');
    h.advance(11_999);
    assert.equal(h.hasRetry(), false);
    h.advance(1);
    assert.equal(h.hasRetry(), true, 'The new attempt owns a fresh visible budget');
    h.unmount();
  });

  test(`${presentation}: account changes reject obsolete callbacks and cleanup cancels deadline work`, () => {
    const h = bootstrapDeadline(presentation);
    const previous = h.app().props, queued = h.captureDeadline();
    h.advance(4_000);
    h.auth.user = { id: 'second-account' }; h.auth.session = { user: h.auth.user };
    h.render(); h.settle();
    queued();
    previous.onHomeStartupReady(true); previous.onHomeStartupShellReady(true);
    assert.equal(h.hasRetry(), false, 'The prior account cannot expire the current Home');
    assert.equal(h.app().props.homeStartupPending, true, 'The prior account cannot mark the current Home ready');
    h.advance(11_999);
    assert.equal(h.hasRetry(), false);
    h.advance(1);
    assert.equal(h.hasRetry(), true, 'The current account keeps its own visible deadline');
    h.unmount();
    assert.equal(h.pendingTimerCount(), 0);
    assert.equal(h.visibilityListenerCount(), 0, 'Unmount removes the visibility subscription');
  });

  test(`${presentation}: unmount cancels a pending visible deadline and its visibility subscription`, () => {
    const h = bootstrapDeadline(presentation);
    h.advance(4_000);
    assert.equal(h.pendingTimerCount(), 1, 'The visible pending attempt is still armed before cleanup');
    h.unmount();
    assert.equal(h.pendingTimerCount(), 0, 'Unmount cancels the pending timer before it can expire');
    assert.equal(h.visibilityListenerCount(), 0, 'Unmount removes the visibility subscription');
  });
}
