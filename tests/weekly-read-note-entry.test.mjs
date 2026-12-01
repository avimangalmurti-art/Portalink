import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { deferred } from './helpers/hook-harness.mjs';
import { sourceModule } from './helpers/source-module.mjs';

const SPLASH_EXIT = 'portalink:splash-exited';
const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const content = [{ projectId: 'work', weekly: { opened: 48, finished: 6 } }];
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(initial = {}) {
  const state = { presentation: 'mobile', screenActive: true, hiddenAncestor: false, splash: false, reduced: false, visibility: 'visible', accountId: 'account', session: {}, week: 'week-one', computedOpacity: '1', computedTransform: 'none', ...initial };
  const query = { loading: false, data: content, error: undefined, retry() {} }, services = { reads: {} };
  const slots = [], effects = [], layoutEffects = [], layoutPaints = [], frames = new Map(), listeners = new Map(), animations = [], reports = [], routes = [], scales = [], intersections = [], mutations = [];
  let cursor = 0, frameId = 0, generation = 0, mounted = true, dirty = true, tree, attachedRefs = new Set();
  const props = { startupPending: true, startupAttempt: 0, onStartupSettled: settled => reports.push(settled) };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (callback, deps, queue = effects) => {
    const index = cursor++, previous = slots[index];
    if (same(previous?.deps, deps)) return;
    const slot = slots[index] = { deps };
    queue.push(() => { previous?.cleanup?.(); slot.cleanup = callback(); });
  };
  const react = { ...React, useCallback: callback => callback, useEffect: effect, useLayoutEffect: (callback, deps) => effect(callback, deps, layoutEffects),
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) {
      const index = cursor++, scope = generation;
      slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, next => {
        if (!mounted || scope !== generation) return;
        const value = typeof next === 'function' ? next(slots[index].value) : next;
        if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; }
      }];
    },
  };
  const requestFrame = callback => { frames.set(++frameId, callback); return frameId; };
  const cancelFrame = id => frames.delete(id);
  const events = {
    addEventListener(name, callback, options) {
      if (!listeners.has(name)) listeners.set(name, new Map());
      listeners.get(name).set(callback, Boolean(options?.once));
    },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback); },
  };
  const mediaAttributes = new Map();
  const video = {
    playCalls: 0, pauseCalls: 0, loads: 0, paused: true,
    play() { this.playCalls++; this.paused = false; return Promise.resolve(); },
    pause() { this.pauseCalls++; this.paused = true; }, load() { this.loads++; },
    getAttribute: name => mediaAttributes.get(name) ?? null,
    setAttribute: (name, value) => mediaAttributes.set(name, value), removeAttribute: name => mediaAttributes.delete(name),
  };
  Object.defineProperty(video, 'src', { get: () => mediaAttributes.get('src') ?? '', set: value => mediaAttributes.set('src', value) });
  const card = {
    style: { overflow: '', pointerEvents: '', opacity: '' },
    closest: selector => selector === '[data-presentation="mobile"]' ? state.presentation === 'mobile' ? {} : null
      : selector.includes('[inert]') && state.hiddenAncestor ? {} : null,
    getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 180, right: 388, height: 180, width: 388 }),
    animate(keyframes, options) {
      const pending = deferred(); pending.promise.catch(() => {});
      const record = { keyframes: plain(keyframes), options: plain(options), accountId: state.accountId, cancelled: 0,
        finished: pending.promise, finish: () => pending.resolve(), cancel() { this.cancelled++; pending.reject(Error('Animation cancelled')); } };
      animations.push(record); return record;
    },
  };
  const mql = { get matches() { return state.reduced; },
    addEventListener: (name, callback) => events.addEventListener(`media:${name}`, callback),
    removeEventListener: (name, callback) => events.removeEventListener(`media:${name}`, callback),
  };
  const { WeeklyReadNote } = sourceModule('src/features/reads/WeeklyReadNote.tsx', {
    react, 'react-router-dom': { useNavigate: () => path => routes.push(path) },
    '../../contexts/ServicesContext': { useServices: () => services },
    '../../contexts/AuthContext': { useAuth: () => ({ user: state.accountId ? { id: state.accountId } : null, loginSession: state.session }) },
    '../library/useAccountQuery': { useAccountQuery: () => query },
    '../../presentation/usePresentation': { usePresentation: () => state.presentation },
    '../../presentation/mobile/MobileBackNavigation': { useMobileScreenActive: () => state.screenActive },
    '../../presentation/motion/motion': {
      motionMs: scale => { scales.push(scale); return state.reduced ? 0 : scale === 'slow' ? 340 : 200; },
      motionEase: (direction = 'enter') => `${direction}-curve`,
    },
    '../../app/splashLifecycle': { PORTALINK_SPLASH_EXIT_EVENT: SPLASH_EXIT },
    './weekly-earth-hq.mp4': '/weekly-earth-hq.mp4', './weekly-earth-hq-poster.webp': '/weekly-earth-hq-poster.webp',
    './readSignal': { currentWeek: () => state.week }, '../../components/ui/Button': { Button: 'button' }, './reads.css': {},
  }, {
    document: { ...events, documentElement: {}, get visibilityState() { return state.visibility; }, get hidden() { return state.visibility !== 'visible'; }, querySelector: () => state.splash ? {} : null },
    window: { ...events, innerWidth: 420, innerHeight: 912, matchMedia: () => mql, requestAnimationFrame: requestFrame, cancelAnimationFrame: cancelFrame },
    IntersectionObserver: initial.intersection ? class {
      constructor(callback) { this.callback = callback; intersections.push(this); }
      observe() {} disconnect() { this.closed = true; }
    } : undefined,
    MutationObserver: class {
      constructor(callback) { this.callback = callback; mutations.push(this); }
      observe() {} disconnect() { this.closed = true; }
    },
    requestAnimationFrame: requestFrame, cancelAnimationFrame: cancelFrame,
    getComputedStyle: () => animations.some(animation => animation.options.easing === 'enter-curve' && !animation.cancelled)
      ? { opacity: state.computedOpacity, transform: state.computedTransform }
      : { opacity: card.style.opacity || '1', transform: 'none' },
    localStorage: { getItem: () => null, setItem: () => assert.fail('Entry or dismissal must not persist between logins') },
  });
  const render = () => {
    if (!mounted) return null;
    for (let count = 0; count < 20; count++) {
      dirty = false; cursor = 0; tree = WeeklyReadNote(props);
      const refs = new Set();
      for (const node of nodes(tree)) if (node.ref && typeof node.ref === 'object') {
        refs.add(node.ref); node.ref.current = node.type === 'video' ? video : card;
      }
      attachedRefs.forEach(ref => { if (!refs.has(ref)) ref.current = null; }); attachedRefs = refs;
      layoutEffects.splice(0).forEach(callback => callback());
      layoutPaints.push({ opacity: card.style.opacity, mounted: Boolean(tree) });
      effects.splice(0).forEach(callback => callback());
      if (!dirty) return tree;
    }
    assert.fail('Weekly note effects did not settle');
  };
  const flush = async () => { for (let count = 0; count < 8; count++) { await Promise.resolve(); if (dirty) render(); } };
  const dispose = () => {
    slots.forEach(slot => slot?.cleanup?.());
    attachedRefs.forEach(ref => { ref.current = null; }); attachedRefs.clear(); mounted = false; generation++;
  };
  render();
  return {
    state, query, props, animations, reports, routes, frames, scales, layoutPaints, card, video, render, flush, dispose,
    get tree() { return tree; },
    get listenerCount() { return [...listeners.values()].reduce((sum, callbacks) => sum + callbacks.size, 0); },
    listenerCountFor(name) { return listeners.get(name)?.size ?? 0; },
    update(change = {}, queryChange = {}) { Object.assign(state, change); Object.assign(query, queryChange); return render(); },
    async paint() { const batch = [...frames.values()]; frames.clear(); batch.forEach(callback => callback()); await flush(); },
    emit(name) {
      for (const [callback, once] of [...(listeners.get(name) ?? [])]) {
        if (once) listeners.get(name).delete(callback);
        callback();
      }
    },
    intersect(visible) { intersections.filter(observer => !observer.closed).forEach(observer => observer.callback([{ isIntersecting: visible }])); },
    mutate() { mutations.filter(observer => !observer.closed).forEach(observer => observer.callback([])); },
    emitSplashExit() {
      state.splash = false;
      this.emit(SPLASH_EXIT);
    },
    button(label) { return nodes(tree).find(node => node.type === 'button' && node.props.children === label); },
    remount() { dispose(); slots.length = 0; effects.length = 0; layoutEffects.length = 0; mounted = true; dirty = true; return render(); },
  };
}

test('MOBILE weekly note settles startup before entry and waits for the actual splash exit', async () => {
  const h = fixture({ splash: true });
  assert.equal(h.reports.at(-1), true, 'Entry must not hold Home startup readiness');
  assert.equal(h.tree.props['data-ui-shape'], 'row');
  assert.equal(h.animations.length, 0); assert.equal(h.frames.size, 0); assert.equal(h.listenerCountFor(SPLASH_EXIT), 1);
  await h.paint(); assert.equal(h.animations.length, 0);
  h.emitSplashExit();
  await h.paint();
  assert.equal(h.animations.length, 1); assert.equal(h.animations[0].options.duration, 340);
  assert.equal(h.animations[0].options.easing, 'enter-curve');
  assert.deepEqual(h.animations[0].keyframes.map(frame => Number(frame.transform.match(/translateY\(([+-]?[\d.]+)(?:px)?\)/)?.[1])), [-12, 2, 0]);
  assert.ok(h.scales.includes('slow')); h.dispose(); await h.flush();
});

test('layout effects hide pending first entry before passive effects and restore opacity on reveal or mode/reduction changes', async () => {
  const h = fixture({ splash: true });
  assert.equal(h.layoutPaints[0].opacity, '0', 'The first paint must already be hidden before passive media/entry effects');
  assert.equal(h.card.style.opacity, '0'); h.emitSplashExit(); await h.paint();
  assert.equal(h.card.style.opacity, ''); assert.equal(h.animations.length, 1);
  h.update({ session: {} }); assert.equal(h.card.style.opacity, '0');
  h.update({ reduced: true }); h.emit('media:change'); assert.equal(h.card.style.opacity, '');
  h.dispose(); await h.flush(); assert.equal(h.card.style.opacity, '');
  const switched = fixture({ splash: true }); assert.equal(switched.card.style.opacity, '0');
  switched.update({ presentation: 'web' }); assert.equal(switched.card.style.opacity, '', 'MOBILE pending opacity cannot leak into WEB');
  switched.dispose(); await switched.flush();
});

test('entry plays once per login/week across navigation remounts and can play for a new week or login', async () => {
  const h = fixture(); assert.equal(h.animations.length, 0); await h.paint(); assert.equal(h.animations.length, 1);
  h.animations[0].finish(); await h.flush(); h.remount(); await h.paint(); assert.equal(h.animations.length, 1);
  h.update({ week: 'week-two' }); await h.paint(); assert.equal(h.animations.length, 2);
  h.animations[1].finish(); await h.flush(); h.update({ session: {} }); await h.paint(); assert.equal(h.animations.length, 3);
  h.dispose(); await h.flush();
});

test('removing splash DOM cannot reveal the card before the actual splash-exit event', async t => {
  const h = fixture({ splash: true }); t.after(async () => { h.dispose(); await h.flush(); });
  h.update({ splash: false }); h.mutate(); await h.paint();
  assert.equal(h.animations.length, 0, 'Class/visibility observers must not bypass the pending splash-exit signal');
  assert.equal(h.video.playCalls, 0); assert.equal(h.video.getAttribute('src'), null);
  h.emitSplashExit(); await h.paint(); assert.equal(h.animations.length, 1); assert.ok(h.video.playCalls > 0);
});

test('reduced motion skips entry without delaying readiness or replaying in the same login/week', async () => {
  const h = fixture({ reduced: true }); await h.paint();
  assert.equal(h.animations.length, 0); assert.equal(h.reports.at(-1), true);
  assert.equal(h.video.playCalls, 0); assert.equal(h.video.getAttribute('src'), null);
  h.update({ reduced: false }); h.remount(); await h.paint(); assert.equal(h.animations.length, 0);
  h.dispose();
});

test('switching OS or in-app reduced motion on cancels an entrance that is already running', async t => {
  for (const preference of ['os', 'app']) {
    const h = fixture(); t.after(async () => { h.dispose(); await h.flush(); }); await h.paint();
    const entry = h.animations[0]; h.update({ reduced: true });
    if (preference === 'os') h.emit('media:change'); else h.mutate();
    assert.equal(entry.cancelled, 1, `${preference} reduced motion must stop the active entrance`);
    assert.equal(h.video.paused, true); await h.flush();
  }
});

test('Dismiss cancels an unfinished entry and performs only one base-duration exit', async () => {
  const h = fixture({ computedOpacity: '0.4', computedTransform: 'matrix(0.99, 0, 0, 0.99, 0, -5)' }); await h.paint(); const entry = h.animations[0];
  h.button('Dismiss').props.onClick(); h.button('Dismiss').props.onClick();
  assert.equal(entry.cancelled, 1); assert.equal(h.animations.length, 2);
  assert.equal(h.video.paused, true, 'Background playback stops as soon as dismissal begins');
  const exit = h.animations[1]; assert.equal(exit.options.duration, 200); assert.equal(exit.options.easing, 'exit-curve');
  assert.equal(exit.keyframes[0].opacity, '0.4');
  assert.equal(exit.keyframes[0].transform, 'matrix(0.99, 0, 0, 0.99, 0, -5)', 'Exit starts from the visible entrance paint captured before cancellation');
  assert.equal(exit.keyframes.at(-1).height, '0px'); assert.ok(h.render(), 'Exit keeps the card mounted while collapsing');
  exit.finish(); await h.flush(); assert.equal(h.tree, null);
  h.remount(); await h.paint(); assert.equal(h.tree, null); assert.equal(h.animations.length, 2);
  h.update({ session: {} }); assert.ok(h.tree); h.dispose();
});

test('unmount cancels waiting listeners, queued frames and running entry without consuming an unstarted entry', async () => {
  const waiting = fixture({ splash: true }); waiting.dispose(); assert.equal(waiting.listenerCount, 0);
  waiting.emitSplashExit(); await waiting.paint(); assert.equal(waiting.animations.length, 0);
  waiting.remount(); await waiting.paint(); assert.equal(waiting.animations.length, 1); waiting.dispose(); await waiting.flush();
  const queued = fixture(); assert.equal(queued.frames.size, 1); queued.dispose(); assert.equal(queued.frames.size, 0);
  queued.remount(); await queued.paint(); assert.equal(queued.animations.length, 1);
  const entry = queued.animations[0]; queued.dispose(); assert.equal(entry.cancelled, 1); await queued.flush();
});

test('account changes clean up old entry/exit work and never dismiss or suppress the new account note', async () => {
  const h = fixture(); await h.paint(); const oldEntry = h.animations[0];
  h.update({ accountId: 'other', session: {} }); assert.equal(oldEntry.cancelled, 1);
  await h.paint(); assert.equal(h.animations.length, 2); assert.equal(h.animations[1].accountId, 'other');
  h.button('Dismiss').props.onClick(); const oldExit = h.animations.at(-1);
  h.update({ accountId: 'third', session: {} }); assert.equal(oldExit.cancelled, 1);
  assert.equal(h.card.style.pointerEvents, ''); assert.equal(h.card.style.overflow, '', 'Old exit clipping must not leak into the new account card');
  oldExit.finish(); await h.flush(); assert.ok(h.tree, 'An old exit cannot remove a replacement account note');
  await h.paint(); assert.equal(h.animations.at(-1).accountId, 'third'); h.dispose(); await h.flush();
});

test('HQ background media loads only after splash/on-screen visibility and pauses for hidden/offscreen/reduced states', async () => {
  const h = fixture({ splash: true, intersection: true });
  const video = nodes(h.tree).find(node => node.type === 'video');
  assert.ok(video); assert.equal(video.props.src, undefined); assert.equal(video.props.preload, 'none');
  assert.equal(video.props.muted, true); assert.equal(video.props.loop, true); assert.equal(video.props.playsInline, true);
  assert.equal(h.video.getAttribute('src'), null); assert.equal(h.video.playCalls, 0);
  h.emitSplashExit(); await h.paint(); assert.equal(h.video.playCalls, 0, 'An offscreen card cannot load/play when the splash leaves');
  h.intersect(true); await h.paint(); assert.ok(h.video.getAttribute('src')); assert.ok(h.video.playCalls > 0);
  assert.equal(h.animations.length, 1);
  h.update({ visibility: 'hidden' }); h.emit('visibilitychange'); assert.equal(h.video.paused, true);
  h.update({ visibility: 'visible' }); h.emit('visibilitychange'); await h.paint(); assert.equal(h.video.paused, false);
  h.intersect(false); assert.equal(h.video.paused, true);
  h.intersect(true); await h.paint(); assert.equal(h.animations.length, 1, 'Returning onscreen must not replay entry');
  h.update({ reduced: true }); h.emit('media:change'); assert.equal(h.video.paused, true);
  h.update({ reduced: false }); h.emit('media:change'); await h.paint(); assert.equal(h.video.paused, false);
  h.update({ reduced: true }); h.mutate(); assert.equal(h.video.paused, true, 'In-app reduction must also pause the animation');
  h.dispose(); assert.equal(h.listenerCount, 0); assert.equal(h.video.paused, true); await h.flush();
});

test('retained inactive MOBILE Home cannot load media or consume entry before becoming active', async () => {
  const h = fixture({ screenActive: false }); await h.paint();
  assert.equal(h.reports.at(-1), true); assert.equal(h.listenerCount, 0); assert.equal(h.animations.length, 0);
  assert.equal(h.video.getAttribute('src'), null); assert.equal(h.video.playCalls, 0);
  h.update({ screenActive: true }); await h.paint(); assert.equal(h.animations.length, 1); assert.ok(h.video.playCalls > 0);
  const entry = h.animations[0]; h.update({ screenActive: false });
  assert.equal(entry.cancelled, 1); assert.equal(h.video.paused, true); assert.equal(h.listenerCount, 0);
  h.update({ screenActive: true }); await h.paint(); assert.equal(h.animations.length, 1, 'Retained-screen reactivation resumes media without replaying entry');
  h.dispose(); await h.flush();
});

test('a hidden/inert/exiting ancestor blocks entry and media until its visibility mutation clears', async () => {
  const h = fixture({ hiddenAncestor: true }); await h.paint();
  assert.equal(h.animations.length, 0); assert.equal(h.video.getAttribute('src'), null);
  h.update({ hiddenAncestor: false }); h.mutate(); await h.paint(); assert.equal(h.animations.length, 1);
  h.update({ hiddenAncestor: true }); h.mutate();
  assert.equal(h.animations[0].cancelled, 1); assert.equal(h.video.paused, true);
  h.dispose(); await h.flush();
});

test('WEB keeps its existing markup/routing and never schedules MOBILE entry', async () => {
  const h = fixture({ presentation: 'web', splash: true });
  assert.equal(h.tree.props['data-ui-shape'], undefined); assert.ok(nodes(h.tree).some(node => node.type === 'h2'));
  assert.equal(nodes(h.tree).some(node => node.type === 'video'), false);
  assert.equal(h.listenerCount, 0); assert.equal(h.frames.size, 0); await h.paint(); assert.equal(h.animations.length, 0);
  h.button('See reads').props.onClick(); assert.deepEqual(h.routes, ['/insights?project=work']);
  h.update({}, { data: [] }); assert.ok(h.tree, 'WEB retains its zero-activity greeting');
  assert.equal(h.reports.at(-1), true); h.dispose();
});
