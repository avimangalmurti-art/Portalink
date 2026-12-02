import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const motion = sourceModule('src/components/ui/mobileSplashMotion.ts');
const { MOBILE_SPLASH_HANDOFF_MS: HANDOFF, MOBILE_SPLASH_LAND_MS: LAND,
  MOBILE_SPLASH_MORPH_MS: MORPH, MOBILE_SPLASH_END_MS: END,
  MOBILE_SPLASH_ASSET_TIMEOUT_MS: DEADLINE, mobileSplashStage, mobileSplashScene, mobileSplashPoint } = motion;
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const byClass = (tree, name) => nodes(tree).find(node => node.props.className?.split(' ').includes(name));
function events() {
  const listeners = new Map();
  return { listeners,
    addEventListener(type, callback) { const group = listeners.get(type) ?? new Set(); group.add(callback); listeners.set(type, group); },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); if (!listeners.get(type)?.size) listeners.delete(type); },
    emit(type) { for (const callback of [...listeners.get(type) ?? []]) callback(); },
  };
}

// Execute the production component against controlled frames and native control
// geometry. No real services, timers, browser requests or account data are used.
function harness({ theme = 'light', reduced: initialReduced = false,
  target: initialTarget = { left: 67.46, top: 22, width: 16, height: 16 }, ...initialProps } = {}) {
  const slots = [], images = [], frames = new Map(), timers = new Map(), focus = [], properties = new Map();
  const document = { ...events(), hidden: false, documentElement: { dataset: { appearance: theme }, style: {
    setProperty: (name, value) => properties.set(name, value), removeProperty: name => properties.delete(name),
  } } };
  const window = { ...events(), innerWidth: 420, innerHeight: 912 };
  let now = 0, id = 0, cursor = 0, dirty = false, reduced = initialReduced, target = initialTarget;
  let effects = [], layouts = [], mounted = true, completed = 0, removed = 0, videoStopped = 0;
  let stage = { left: 38, top: (912 - 508.8333333333333) / 2, width: 344, height: 508.8333333333333 };
  const props = { onComplete: () => completed++, ...initialProps };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (queue, callback, dependencies) => {
    const index = cursor++, prior = slots[index];
    if (same(prior?.dependencies, dependencies)) return;
    const slot = { dependencies }; slots[index] = slot;
    queue.push(() => { prior?.cleanup?.(); slot.cleanup = callback(); });
  };
  const react = { ...React,
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useState(initial) {
      const index = cursor++, slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, next => {
        if (!mounted) return;
        const value = typeof next === 'function' ? next(slot.value) : next;
        if (!Object.is(value, slot.value)) { slot.value = value; dirty = true; }
      }];
    },
    useCallback(callback, dependencies) {
      const index = cursor++;
      if (!same(slots[index]?.dependencies, dependencies)) slots[index] = { dependencies, callback };
      return slots[index].callback;
    },
    useLayoutEffect(callback, dependencies) { effect(layouts, callback, dependencies); },
    useEffect(callback, dependencies) { effect(effects, callback, dependencies); },
  };
  class ImageFixture { constructor() { images.push(this); } }
  const button = { closest: () => target?.unsafe ? {} : null };
  let nativeFrame = { closest: () => button,
    getBoundingClientRect: () => ({ ...target, right: target.left + target.width, bottom: target.top + target.height }) };
  document.getElementById = name => name === 'portalink-preboot' ? { remove() { removed++; } }
    : name === 'portalink-preboot-video' ? { dispatchEvent() {}, pause() { videoStopped++; } } : null;
  document.querySelector = selector => {
    assert.match(selector, /data-presentation="mobile"/);
    assert.match(selector, /\.app-screen-layer\.screen-active/);
    assert.match(selector, /\[data-mobile-splash-target\] \[data-mobile-splash-glyph\]/);
    return target ? nativeFrame : null;
  };
  window.setTimeout = (callback, delay) => { const key = ++id; timers.set(key, { callback, due: now + delay }); return key; };
  window.clearTimeout = key => timers.delete(key);
  window.requestAnimationFrame = callback => { const key = ++id; frames.set(key, callback); return key; };
  window.cancelAnimationFrame = key => frames.delete(key);
  const { MobileStartupSplash } = sourceModule('src/components/ui/MobileStartupSplash.tsx', {
    react, 'framer-motion': { motion: { div: 'motion-div' }, useReducedMotion: () => reduced },
    '../../hooks/useModalFocus': { useModalFocus(enabled, ref, dismiss) { focus.push({ enabled, ref, dismiss }); } },
    './mobileSplashMotion': motion, './mobile-startup-splash.css': {},
  }, { document, window, Image: ImageFixture, Event: class { constructor(type) { this.type = type; } }, performance: { now: () => now } });
  const api = {
    images, frames, timers, focus, properties, document, window,
    get completed() { return completed; }, get removed() { return removed; }, get videoStopped() { return videoStopped; },
    render(changes = {}) {
      Object.assign(props, changes);
      for (let attempt = 0; attempt < 8; attempt++) {
        cursor = 0; dirty = false; layouts = []; effects = [];
        const tree = MobileStartupSplash(props); tree.ref.current = { focus() {} };
        byClass(tree, 'mobile-startup-stage').ref.current = { getBoundingClientRect: () => stage };
        layouts.forEach(run => run()); effects.forEach(run => run());
        if (!dirty) return tree;
      }
      assert.fail('Mobile intro did not settle');
    },
    load(image = images.at(-1)) { image.onload?.(); },
    fail(image = images.at(-1)) { image.onerror?.(); },
    frameAt(time) { now = time; const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(now)); },
    advance(milliseconds) {
      const until = now + milliseconds;
      for (let guard = 0; guard < 20; guard++) {
        const next = [...timers.entries()].filter(([, timer]) => timer.due <= until).sort((a, b) => a[1].due - b[1].due)[0];
        if (!next) { now = until; return; }
        now = next[1].due; timers.delete(next[0]); next[1].callback();
      }
      assert.fail('Startup deadline must remain bounded');
    },
    setHidden(value) { document.hidden = value; document.emit('visibilitychange'); },
    setReduced(value) { reduced = value; }, setTarget(value) { target = value; },
    replaceTarget(value) { target = value; nativeFrame = { ...nativeFrame }; },
    resize(width, height, rect = stage) { window.innerWidth = width; window.innerHeight = height; stage = rect; window.emit('resize'); },
    cleanup() { mounted = false; slots.forEach(slot => slot?.cleanup?.()); },
  };
  return api;
}
const assertRestored = h => {
  assert.equal(h.document.documentElement.dataset.mobileSplashFlight, undefined);
  assert.equal(h.properties.has('--mobile-splash-morph'), false);
};

test('the automatic mobile throw ignores Escape, lands on Explore’s glyph, then releases focus and startup', () => {
  const h = harness(); let tree = h.render();
  assert.equal(tree.props['data-presentation'], 'mobile'); assert.equal(tree.props['data-phase'], 'hold');
  assert.equal(tree.props.role, 'dialog'); assert.equal(h.focus.at(-1).enabled, true);
  assert.equal(nodes(tree).some(node => node.type === 'button'), false, 'The opening has no manual skip control');
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 0, 'Escape cannot complete the intro while artwork loads');
  assert.equal(h.removed, 1); assert.equal(h.videoStopped, 1, 'A cached legacy clip is stopped rather than adopted');
  assert.match(byClass(tree, 'mobile-startup-character').props.style.backgroundImage, /poster-light/);
  assert.equal(h.images[0].src, '/desktop-splash/atlas-light.webp');
  h.load(); h.frameAt(HANDOFF); tree = h.render();
  assert.equal(tree.props['data-phase'], 'flight'); assert.ok(byClass(tree, 'mobile-startup-earth'));
  assert.equal(nodes(tree).some(node => node.type === 'button'), false);
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 0, 'Escape cannot short-circuit the flight');
  assert.equal(h.document.documentElement.dataset.mobileSplashFlight, '');
  assert.equal(h.properties.get('--mobile-splash-morph'), '0');
  h.frameAt(LAND); tree = h.render();
  const earth = byClass(tree, 'mobile-startup-earth');
  assert.equal(earth.props.src, '/desktop-splash/globe-light.svg');
  assert.equal(earth.props.style.width, 16); assert.match(earth.props.style.transform, /^translate3d\(67\.46px,22px,0\)/);
  h.frameAt(LAND + MORPH / 2); h.render();
  assert.equal(Number(h.properties.get('--mobile-splash-morph')), .5, 'The native Earth fades in while the flying Earth fades out');
  h.frameAt(LAND + MORPH); assert.equal(byClass(h.render(), 'mobile-startup-earth'), undefined); assertRestored(h);
  assert.equal(h.completed, 0); h.frameAt(END); tree = h.render();
  assert.equal(END, 2200); assert.equal(h.completed, 1); assert.equal(tree.props['data-phase'], 'complete');
  assert.equal(tree.props['aria-hidden'], true); assert.equal(h.focus.at(-1).enabled, false);
  assert.equal(byClass(tree, 'mobile-startup-skip'), undefined);
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); h.focus.at(-1).dismiss(); assert.equal(h.completed, 1); h.cleanup();
});

test('landing follows safe-area/layout movement without navigation or an invented replacement target', () => {
  const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF);
  h.setTarget({ left: 80, top: 76, width: 20, height: 20 });
  h.resize(430, 932, { left: 43, top: 210, width: 344, height: 508.8333333333333 });
  h.frameAt(LAND); const earth = byClass(h.render(), 'mobile-startup-earth');
  assert.equal(earth.props.style.width, 20); assert.match(earth.props.style.transform, /^translate3d\(80px,76px,0\)/);
  h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
  for (const initial of [null, { left: 0, top: 0, width: 0, height: 16 }, { left: 20, top: 20, width: 16, height: 16, unsafe: true },
    { left: -1, top: 10, width: 16, height: 16 }, { left: 415, top: 10, width: 16, height: 16 }, { left: 10, top: 900, width: 16, height: 16 }]) {
    const missing = harness({ target: initial }); missing.render(); missing.load(); missing.frameAt(HANDOFF);
    assert.equal(byClass(missing.render(), 'mobile-startup-earth'), undefined); assertRestored(missing);
    missing.setTarget({ left: 60, top: 20, width: 16, height: 16 }); missing.frameAt(LAND);
    assert.equal(byClass(missing.render(), 'mobile-startup-earth'), undefined, 'A late unrelated glyph cannot become a destination');
    missing.frameAt(END); assert.equal(missing.completed, 1); missing.cleanup();
  }
});

test('a removed/replaced destination or failed globe restores the native icon and permanently cancels only its flight', () => {
  for (const action of ['remove', 'replace', 'error']) {
    const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF); const tree = h.render();
    if (action === 'remove') h.setTarget(null);
    else if (action === 'replace') h.replaceTarget({ left: 70, top: 22, width: 16, height: 16 });
    else byClass(tree, 'mobile-startup-earth').props.onError();
    h.frameAt(HANDOFF + 16); assert.equal(byClass(h.render(), 'mobile-startup-earth'), undefined); assertRestored(h);
    h.setTarget({ left: 70, top: 22, width: 16, height: 16 }); h.frameAt(LAND);
    assert.equal(byClass(h.render(), 'mobile-startup-earth'), undefined); assert.equal(h.completed, 0);
    h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
  }
});

test('asset loading and playback share one four-second visible opening budget and ignore stale callbacks', () => {
  assert.equal(DEADLINE, 4000);
  for (const mode of ['error', 'missing', 'late']) {
    const h = harness(); h.render(); const image = h.images[0], load = image.onload, error = image.onerror;
    if (mode === 'error') h.fail();
    else if (mode === 'late') { h.advance(3000); h.load(); h.frameAt(3016); h.advance(984); }
    else { h.advance(DEADLINE - 1); assert.equal(h.completed, 0); h.advance(1); }
    assert.equal(h.completed, 1, mode); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    load(); error(); h.render(); assert.equal(h.completed, 1); assertRestored(h);
    assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0); h.cleanup();
  }
});

test('background time consumes neither the animation nor its asset-loading deadline', () => {
  const loading = harness(); loading.render(); loading.advance(700); loading.setHidden(true);
  assert.equal(loading.timers.size, 0); loading.advance(10_000); assert.equal(loading.completed, 0);
  loading.setHidden(false); loading.advance(3299); assert.equal(loading.completed, 0);
  loading.advance(1); assert.equal(loading.completed, 1); loading.cleanup();
  const playing = harness(); playing.render(); playing.load(); playing.frameAt(1000);
  const staleFrame = [...playing.frames.values()][0]; playing.setHidden(true); playing.advance(10_000); staleFrame(11_000);
  assert.equal(playing.completed, 0); playing.setHidden(false); playing.frameAt(12_199); assert.equal(playing.completed, 0);
  playing.frameAt(12_200); assert.equal(playing.completed, 1); playing.cleanup();
});

test('hidden auth handoff and reduced/completed motion finish once without retaining download or focus work', () => {
  const hidden = harness(); hidden.render(); const staleLoad = hidden.images[0].onload;
  hidden.render({ hidden: true });
  staleLoad(); const ended = hidden.render(); assert.equal(hidden.completed, 1); assert.equal(ended.props['aria-hidden'], true);
  assert.equal(hidden.focus.at(-1).enabled, false); assert.equal(hidden.frames.size, 0); assert.equal(hidden.timers.size, 0);
  assertRestored(hidden); hidden.cleanup();
  for (const options of [{ reduced: true }, { introCompleted: true }]) {
    const h = harness(options); assert.equal(h.render().props['data-phase'], 'complete');
    assert.equal(h.images.length, 0); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    assert.equal(h.completed, options.introCompleted ? 0 : 1); h.cleanup();
  }
});

test('a completed opening holds visible PN artwork while Auth is pending without restarting its clock or atlas', () => {
  const h = harness({ loading: true }); const initial = h.render(); h.load();
  h.frameAt(HANDOFF); let tree = h.render();
  assert.equal(byClass(tree, 'mobile-startup-earth'), undefined, 'An unresolved account has no underlying destination for the Earth');
  h.frameAt(END); tree = h.render();
  assert.equal(tree.type, initial.type); assert.equal(h.completed, 1);
  assert.notEqual(tree.props['aria-hidden'], true); assert.equal(tree.props.role, 'dialog');
  assert.equal(h.focus.at(-1).enabled, true);
  for (const name of ['mobile-startup-canvas', 'mobile-startup-wordmark', 'mobile-startup-character']) {
    assert.equal(byClass(tree, name).props.style.opacity, 1, `${name} cannot fade into a blank pending screen`);
  }
  assert.match(byClass(tree, 'mobile-startup-character').props.style.backgroundImage, /poster-light/);
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.images.length, 1);
  h.resize(912, 420); h.setHidden(true); h.advance(20_000); h.setHidden(false); h.render();
  assert.equal(h.completed, 1); assert.equal(h.images.length, 1); assert.equal(h.frames.size, 0);
  tree = h.render({ loading: false });
  assert.equal(tree.props['aria-hidden'], true); assert.equal(h.focus.at(-1).enabled, false);
  assert.equal(h.completed, 1); assertRestored(h); h.cleanup();
});

test('Auth resolution during playback preserves elapsed time and a single completion', () => {
  const h = harness({ loading: true }); h.render(); h.load(); h.frameAt(500); h.render();
  h.render({ loading: false }); assert.equal(h.images.length, 1); assert.equal(h.completed, 0);
  h.frameAt(END - 1); assert.equal(h.completed, 0);
  h.frameAt(END); const tree = h.render(); assert.equal(h.completed, 1);
  assert.equal(tree.props['aria-hidden'], true); assert.equal(h.images.length, 1); h.cleanup();
});

test('session revalidation during the flight restores the native glyph without restarting the PN opening', () => {
  const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF); assert.ok(byClass(h.render(), 'mobile-startup-earth'));
  h.render({ loading: true }); h.frameAt(HANDOFF + 16); const pending = h.render();
  assert.equal(byClass(pending, 'mobile-startup-earth'), undefined); assertRestored(h);
  assert.equal(h.images.length, 1); assert.equal(h.completed, 0);
  h.frameAt(END); assert.equal(h.completed, 1); assert.notEqual(h.render().props['aria-hidden'], true);
  h.render({ loading: false }); assert.equal(h.images.length, 1); assert.equal(h.completed, 1); h.cleanup();
});

test('reduced motion, failed assets and completed revalidation retain pending artwork without a replay or deadlock', () => {
  for (const mode of ['reduced', 'error', 'deadline', 'completed']) {
    const h = harness({ loading: true, reduced: mode === 'reduced', introCompleted: mode === 'completed' });
    let tree = h.render();
    if (mode === 'error') h.fail();
    if (mode === 'deadline') h.advance(DEADLINE);
    tree = h.render();
    assert.notEqual(tree.props['aria-hidden'], true, mode); assert.equal(h.focus.at(-1).enabled, true);
    assert.equal(byClass(tree, 'mobile-startup-character').props.style.opacity, 1);
    assert.equal(byClass(tree, 'mobile-startup-earth'), undefined);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    assert.equal(h.completed, mode === 'completed' ? 0 : 1);
    assert.equal(h.images.length, ['reduced', 'completed'].includes(mode) ? 0 : 1);
    tree = h.render({ loading: false }); assert.equal(tree.props['aria-hidden'], true);
    h.render({ loading: true, hidden: true }); assert.equal(h.focus.at(-1).enabled, false);
    assert.equal(h.completed, mode === 'completed' ? 0 : 1); h.cleanup();
  }
});

test('the latest completion callback wins and unmount retires even queued native/asset callbacks', () => {
  const calls = [], h = harness({ onComplete: () => calls.push('old') }); h.render();
  const image = h.images[0], load = image.onload, error = image.onerror;
  h.render({ onComplete: () => calls.push('new') }); assert.equal(h.images.length, 1);
  h.load(); h.frameAt(HANDOFF); const staleFrame = [...h.frames.values()][0];
  h.frameAt(END); assert.deepEqual(calls, ['new']); h.cleanup();
  load(); error(); staleFrame(END + 1000); assert.deepEqual(calls, ['new']); assertRestored(h);
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0);
  const pending = harness(); pending.render(); const pendingLoad = pending.images[0].onload;
  pending.cleanup(); pendingLoad(); assert.equal(pending.completed, 0); assert.equal(pending.frames.size, 0); assert.equal(pending.timers.size, 0);
});

test('mobile artwork fits representative phones and source release/arc/morph land on the measured glyph', () => {
  for (const [width, height] of [[390, 844], [420, 912], [430, 932], [912, 420]]) {
    const stage = mobileSplashStage(width, height);
    assert.ok(stage.left >= 0 && stage.top >= 0); assert.ok(stage.left + stage.width <= width && stage.top + stage.height <= height);
    assert.ok(Math.abs(stage.width / stage.height - 576 / 852) < 1e-12);
    const target = { x: 75.46, y: 30, size: 16 }, start = mobileSplashPoint(HANDOFF, stage, target);
    assert.equal(start.x, stage.left + stage.width * .4507); assert.equal(start.y, stage.top + stage.height * .3228);
    const mid = mobileSplashPoint((HANDOFF + LAND) / 2, stage, target), ease = mid.angle / 180;
    assert.ok(mid.y < start.y + (target.y - start.y) * ease, 'The mobile Earth arcs above the straight path');
    assert.ok(mid.size > target.size && mid.size < start.size);
    const end = mobileSplashPoint(LAND + MORPH, stage, target);
    assert.equal(end.x, target.x); assert.equal(end.y, target.y); assert.equal(end.size, 16); assert.equal(end.scale, 1);
  }
  const baseline = mobileSplashStage(420, 912); assert.equal(baseline.width, 344); assert.ok(Math.abs(baseline.height - 508.8333333333333) < 1e-9);
  for (const time of [-10_000, 0, HANDOFF, LAND, END, 1e12]) {
    const scene = mobileSplashScene(time); assert.ok(Number.isInteger(scene.frame) && scene.frame >= 0 && scene.frame < 28);
    for (const opacity of [scene.fade, scene.brand, scene.art, scene.morph]) assert.ok(opacity >= 0 && opacity <= 1);
  }
});
