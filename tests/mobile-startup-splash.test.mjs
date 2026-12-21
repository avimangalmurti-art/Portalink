import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const motion = sourceModule('src/components/ui/mobileSplashMotion.ts');
const startupPoster = sourceModule('src/components/ui/mobileStartupPoster.ts');
const { MOBILE_SPLASH_HANDOFF_MS: HANDOFF, MOBILE_SPLASH_LAND_MS: LAND,
  MOBILE_SPLASH_MORPH_MS: MORPH, MOBILE_SPLASH_END_MS: END,
  MOBILE_SPLASH_HOLD_MS: HOLD, MOBILE_SPLASH_SPIN_MS: SPIN, MOBILE_SPLASH_THROW_MS: THROW,
  MOBILE_SPLASH_FLIGHT_MS: FLIGHT,
  MOBILE_SPLASH_SETTLE_MS: SETTLE, MOBILE_SPLASH_SETTLE_DEGREES: SETTLE_DEGREES,
  MOBILE_SPLASH_ASSET_TIMEOUT_MS: DEADLINE, mobileSplashStage, mobileSplashScene, mobileSplashPoint } = motion;
const FRAME = SPIN / 16;
const PENDING_FRAME_THREE = 3.5 * FRAME;
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const byClass = (tree, name) => nodes(tree).find(node => node.props.className?.split(' ').includes(name));
const assertPoster = (tree, theme) => assert.ok(byClass(tree, 'mobile-startup-character').props.style.backgroundImage === `url('${startupPoster.MOBILE_STARTUP_POSTER[theme]}')`,
  `The ${theme} figure-only inline poster must remain visible before playback is ready`);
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
function harness({ theme = 'light', reduced: initialReduced = false, nativeAnimation = false,
  target: initialTarget = { left: 67.46, top: 22, width: 16, height: 16 }, ...initialProps } = {}) {
  const slots = [], images = [], frames = new Map(), timers = new Map(), focus = [], properties = new Map(), animations = [];
  const preference = { ...events(), matches: false };
  const document = { ...events(), hidden: false, documentElement: { dataset: { appearance: theme }, style: {
    setProperty: (name, value) => properties.set(name, value), removeProperty: name => properties.delete(name),
  } } };
  const window = { ...events(), innerWidth: 420, innerHeight: 912, matchMedia: () => preference };
  let now = 0, id = 0, cursor = 0, dirty = false, reduced = initialReduced, target = initialTarget;
  let effects = [], layouts = [], mounted = true, completed = 0, removed = 0, videoStopped = 0;
  let stage = mobileSplashStage(420, 912);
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
  Object.defineProperty(nativeFrame, 'offsetWidth', { get: () => target?.layoutWidth ?? target?.width });
  if (nativeAnimation) nativeFrame.animate = (keyframes, options) => {
    if (nativeAnimation === 'throw') throw new Error('Unsupported animation');
    let resolve;
    const animation = { keyframes, options, currentTime: 0, cancelled: false, paused: false,
      finished: new Promise(done => { resolve = done; }),
      cancel() { this.cancelled = true; resolve(); }, pause() { this.paused = true; }, play() { this.paused = false; },
      finish() { resolve(); } };
    animations.push(animation); return animation;
  };
  document.getElementById = name => name === 'portalink-preboot' ? removed ? null : { remove() { removed++; } }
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
    './mobileSplashMotion': motion, './mobileStartupPoster': startupPoster, './mobile-startup-splash.css': {},
  }, { document, window, Image: ImageFixture, Event: class { constructor(type) { this.type = type; } }, performance: { now: () => now } });
  const api = {
    images, frames, timers, focus, properties, document, window, animations, preference,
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
    load(image) { for (const asset of image ? [image] : images) asset.onload?.(); },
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
const atlasFrame = tree => {
  const art = byClass(tree, 'mobile-startup-character');
  assert.match(art.props.style.backgroundImage, /atlas-/);
  const [x, y] = art.props.style.backgroundPosition.split(' ').map(Number.parseFloat);
  return Math.round(x * 3 / 100) + Math.round(y * 6 / 100) * 4;
};

test('the automatic mobile throw ignores Escape, lands on Explore’s glyph, then releases focus and startup', () => {
  const h = harness(); let tree = h.render();
  assert.equal(tree.props['data-presentation'], 'mobile'); assert.equal(tree.props['data-phase'], 'hold');
  assert.equal(tree.props.role, 'dialog'); assert.equal(h.focus.at(-1).enabled, false);
  assert.equal(tree.props.style.visibility, undefined, 'The same inline figure stays visible while playback assets download');
  assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 1);
  assert.equal(nodes(tree).some(node => node.type === 'h1'), false, 'The MOBILE opening has no Portalink Networks heading');
  assert.equal(nodes(tree).some(node => node.type === 'button'), false, 'The opening has no manual skip control');
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 0, 'Escape cannot complete the intro while artwork loads');
  assert.equal(h.removed, 0); assert.equal(h.videoStopped, 1, 'A cached legacy clip is stopped rather than adopted');
  assertPoster(tree, 'light');
  assert.equal(h.images[0].src, '/desktop-splash/atlas-light.webp');
  assert.equal(h.images[1].src, '/desktop-splash/globe-light.svg');
  h.load(); tree = h.render();
  assert.equal(h.removed, 1); assert.equal(tree.props.style.visibility, undefined); assert.equal(h.focus.at(-1).enabled, true);
  h.frameAt(HANDOFF); tree = h.render();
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
  h.frameAt(END - 1); assert.equal(h.completed, 0);
  h.frameAt(END); tree = h.render();
  assert.equal(END, 1200); assert.equal(h.completed, 1); assert.equal(tree.props['data-phase'], 'complete');
  assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); assertRestored(h);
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

test('unavailable artwork has a four-second visible download deadline and ignores callbacks after completion', () => {
  assert.equal(DEADLINE, 4000);
  for (const mode of ['error', 'missing']) {
    const h = harness(); h.render(); const image = h.images[0], load = image.onload, error = image.onerror;
    if (mode === 'error') h.fail();
    else { h.advance(DEADLINE - 1); assert.equal(h.completed, 0); h.advance(1); }
    assert.equal(h.completed, 1, mode); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    load(); error(); h.render(); assert.equal(h.completed, 1); assertRestored(h);
    assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0); h.cleanup();
  }
});

test('late loaded artwork cancels the download deadline and can spin beyond it until the destination settles', () => {
  const h = harness({ loading: true }); h.render(); h.advance(3000); h.load(); let tree = h.render();
  assert.equal(h.removed, 1); assert.equal(h.timers.size, 0); assert.equal(h.frames.size, 1);
  h.advance(10_000); assert.equal(h.completed, 0);
  h.frameAt(13_000); tree = h.render();
  assert.equal(h.completed, 0); assert.equal(tree.props['data-phase'], 'spinning');
  assert.ok(atlasFrame(tree) < 16); assert.equal(h.images.length, 2); assert.equal(h.timers.size, 0);
  assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); assertRestored(h); h.cleanup();
});

test('the matching preboot frame remains until asynchronous atlas decoding can paint the whole stage', async () => {
  const h = harness({ loading: true, theme: 'dark' }); let tree = h.render();
  let resolveDecode; h.images[0].decode = () => new Promise(resolve => { resolveDecode = resolve; });
  h.load(); h.advance(1500); tree = h.render();
  assert.equal(tree.props.style.visibility, undefined); assert.equal(h.removed, 0); assertPoster(tree, 'dark');
  assert.equal(h.frames.size, 0); assert.equal(h.focus.at(-1).enabled, false); assert.equal(h.timers.size, 1);
  resolveDecode(); await Promise.resolve(); tree = h.render();
  assert.equal(tree.props.style.visibility, undefined); assert.equal(h.removed, 1); assert.equal(h.focus.at(-1).enabled, true);
  assert.match(byClass(tree, 'mobile-startup-character').props.style.backgroundImage, /atlas-dark/);
  assert.equal(h.timers.size, 0); assert.equal(h.frames.size, 1); assert.equal(h.completed, 0);
  h.frameAt(1500 + HOLD + PENDING_FRAME_THREE); assert.equal(atlasFrame(h.render()), 3); h.cleanup();
});

test('both themes preload the atlas and flight Earth in parallel and retain preboot until both are ready', () => {
  for (const theme of ['light', 'dark']) for (const first of [0, 1]) {
    const h = harness({ theme }); h.render();
    assert.deepEqual(h.images.map(image => image.src), [`/desktop-splash/atlas-${theme}.webp`, `/desktop-splash/globe-${theme}.svg`]);
    assert.equal(h.timers.size, 1, 'The two required assets share one visible download deadline');
    h.load(h.images[first]); h.advance(3000); h.frameAt(3000); let tree = h.render();
    assert.equal(tree.props.style.visibility, undefined); assert.equal(h.removed, 0); assertPoster(tree, theme);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 1); assert.equal(h.completed, 0);
    assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); assertRestored(h);
    h.load(h.images[1 - first]); tree = h.render();
    assert.equal(tree.props.style.visibility, undefined); assert.equal(h.removed, 1);
    assert.equal(h.frames.size, 1); assert.equal(h.timers.size, 0);
    h.frameAt(3000 + HANDOFF); tree = h.render();
    assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 0);
    assert.equal(byClass(tree, 'mobile-startup-earth').props.src, `/desktop-splash/globe-${theme}.svg`);
    h.frameAt(3000 + END - 1); assert.equal(h.completed, 0);
    h.frameAt(3000 + END); assert.equal(h.completed, 1); assert.equal(h.images.length, 2);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assertRestored(h); h.cleanup();
  }
});

test('a decoded atlas cannot start the clock or hide the stage until the flight Earth decode resolves', async () => {
  const h = harness(); h.render(); let resolveDecode;
  h.images[1].decode = () => new Promise(resolve => { resolveDecode = resolve; });
  h.load(); h.advance(2000); h.frameAt(2000); let tree = h.render();
  assert.equal(tree.props.style.visibility, undefined); assert.equal(h.removed, 0); assertPoster(tree, 'light');
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 1); assert.equal(h.completed, 0);
  assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); assertRestored(h);
  resolveDecode(); await Promise.resolve(); tree = h.render();
  assert.equal(tree.props.style.visibility, undefined); assert.equal(h.removed, 1);
  assert.equal(h.frames.size, 1); assert.equal(h.timers.size, 0);
  h.frameAt(2000 + HANDOFF - 1); tree = h.render();
  assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 1);
  h.frameAt(2000 + HANDOFF); assert.ok(byClass(h.render(), 'mobile-startup-earth'));
  h.frameAt(2000 + END - 1); assert.equal(h.completed, 0);
  h.frameAt(2000 + END); assert.equal(h.completed, 1); assertRestored(h); h.cleanup();
});

test('flight Earth load and decode failures complete once on the retained poster without starting a clock or flight', async () => {
  for (const mode of ['load', 'decode']) {
    const h = harness({ loading: true, theme: 'dark' }); h.render();
    h.load(h.images[0]);
    if (mode === 'load') h.fail(h.images[1]);
    else {
      h.images[1].decode = () => Promise.reject(new Error('fixture Earth decode failure'));
      h.load(h.images[1]); await Promise.resolve();
    }
    let tree = h.render();
    assert.equal(h.completed, 1); assert.equal(h.removed, 1);
    assertPoster(tree, 'dark');
    assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 1);
    assert.equal(byClass(tree, 'mobile-startup-earth'), undefined);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assertRestored(h);
    tree = h.render({ loading: false }); assert.equal(tree.props['aria-hidden'], true);
    assert.equal(h.completed, 1); h.cleanup();
  }
});

test('unresolved flight Earth load or decode uses the shared deadline and stale callbacks cannot revive a retired opening', async () => {
  for (const assetState of ['loading', 'decoding']) for (const mode of ['timeout', 'hidden', 'unmount']) {
    const h = harness({ loading: true }); h.render();
    const globe = h.images[1], staleLoad = globe.onload, staleError = globe.onerror;
    let resolveDecode;
    if (assetState === 'decoding') globe.decode = () => new Promise(resolve => { resolveDecode = resolve; });
    h.load(h.images[0]);
    if (assetState === 'decoding') h.load(globe);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 1); assert.equal(h.removed, 0);
    if (mode === 'timeout') {
      h.advance(DEADLINE - 1); assert.equal(h.completed, 0); assert.equal(h.removed, 0);
      h.advance(1); h.render();
    } else if (mode === 'hidden') h.render({ hidden: true });
    else h.cleanup();
    assert.equal(h.completed, mode === 'unmount' ? 0 : 1);
    resolveDecode?.(); await Promise.resolve(); staleLoad(); staleError(); await Promise.resolve();
    if (mode !== 'unmount') {
      const tree = h.render();
      assertPoster(tree, 'light');
      assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); h.cleanup();
    }
    assert.equal(h.completed, mode === 'unmount' ? 0 : 1);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.images.length, 2);
    assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0);
    assert.ok(h.images.every(image => image.onload === null && image.onerror === null)); assertRestored(h);
  }
});

test('a delayed decode cannot revive artwork after its deadline, a hidden handoff or unmount', async () => {
  for (const mode of ['timeout', 'hidden', 'unmount']) {
    const h = harness({ loading: true }); h.render();
    let resolveDecode; h.images[0].decode = () => new Promise(resolve => { resolveDecode = resolve; });
    h.load();
    if (mode === 'timeout') { h.advance(DEADLINE); h.render(); }
    else if (mode === 'hidden') h.render({ hidden: true });
    else h.cleanup();
    assert.equal(h.completed, mode === 'unmount' ? 0 : 1);
    resolveDecode(); await Promise.resolve();
    if (mode !== 'unmount') {
      const tree = h.render(); assertPoster(tree, 'light');
      assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); h.cleanup();
    }
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.images.length, 2);
    assert.equal(h.completed, mode === 'unmount' ? 0 : 1); assertRestored(h);
    assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0);
  }
});

test('a decode failure completes once on the retained poster without starting a flight', async () => {
  const h = harness({ loading: true }); h.render();
  h.images[0].decode = () => Promise.reject(new Error('fixture decode failure'));
  h.load(); await Promise.resolve(); let tree = h.render();
  assert.equal(h.completed, 1); assert.equal(h.removed, 1);
  assertPoster(tree, 'light');
  assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 1);
  assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); assertRestored(h);
  tree = h.render({ loading: false }); assert.equal(tree.props['aria-hidden'], true);
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.completed, 1); h.cleanup();
});

test('background time consumes neither the animation nor its asset-loading deadline', () => {
  const loading = harness(); loading.render(); loading.advance(700); loading.setHidden(true);
  assert.equal(loading.timers.size, 0); loading.advance(10_000); assert.equal(loading.completed, 0);
  loading.setHidden(false); loading.advance(3299); assert.equal(loading.completed, 0);
  loading.advance(1); assert.equal(loading.completed, 1); loading.cleanup();
  const playing = harness(); playing.render(); playing.load(); playing.frameAt(HANDOFF);
  const staleFrame = [...playing.frames.values()][0]; playing.setHidden(true); playing.advance(10_000); staleFrame(10_000 + HANDOFF);
  assert.equal(playing.completed, 0); playing.setHidden(false); playing.frameAt(10_000 + END - 1); assert.equal(playing.completed, 0);
  playing.frameAt(10_000 + END); assert.equal(playing.completed, 1); playing.cleanup();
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

test('slow Auth and Home readiness keep frames zero through fifteen rotating beyond four seconds before one throw', () => {
  const h = harness({ loading: true }); const initial = h.render(); h.load(); let tree = h.render();
  assert.equal(h.removed, 1); assert.equal(h.focus.at(-1).enabled, true);
  for (const rotations of [0, 1, 8, 20]) {
    h.frameAt(HOLD + rotations * SPIN + PENDING_FRAME_THREE); tree = h.render({ loading: true });
    assert.equal(tree.type, initial.type); assert.equal(tree.props['data-phase'], 'spinning');
    assert.equal(atlasFrame(tree), 3, 'Both a slow Auth result and later Home loading retain the same rotating frames');
    assert.equal(byClass(tree, 'mobile-startup-earth'), undefined);
    assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 1);
    assert.equal(byClass(tree, 'mobile-startup-canvas').props.style.opacity, 1);
    assert.equal(h.completed, 0); assert.equal(h.images.length, 2); assert.equal(h.timers.size, 0); assertRestored(h);
  }
  h.render({ loading: false });
  const release = HOLD + 21 * SPIN;
  h.frameAt(release - 1); tree = h.render(); assert.equal(atlasFrame(tree), 15); assert.equal(h.completed, 0);
  h.frameAt(release); tree = h.render(); assert.equal(atlasFrame(tree), 16); assert.equal(tree.props['data-phase'], 'throw');
  h.frameAt(release + HANDOFF - THROW); tree = h.render(); assert.ok(byClass(tree, 'mobile-startup-earth'));
  h.frameAt(release + END - THROW); tree = h.render(); assert.equal(h.completed, 1);
  assert.equal(tree.props['aria-hidden'], true); assert.equal(h.focus.at(-1).enabled, false);
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.images.length, 2); assertRestored(h); h.cleanup();
});

test('each pending rotation visits all sixteen held-Earth frames and wraps without entering the throw frames', () => {
  const h = harness({ loading: true }); h.render(); h.load();
  for (let rotation = 0; rotation < 2; rotation++) for (let frame = 0; frame < 16; frame++) {
    h.frameAt(HOLD + rotation * SPIN + (frame + .5) * FRAME); const tree = h.render();
    assert.equal(atlasFrame(tree), frame); assert.equal(tree.props['data-phase'], 'spinning');
    assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); assert.equal(h.completed, 0);
  }
  assert.equal(h.frames.size, 1); assert.equal(h.timers.size, 0); assert.equal(h.images.length, 2); h.cleanup();
});

test('backgrounding pauses the same pending rotation without spending a deadline or replaying loaded artwork', () => {
  const h = harness({ loading: true }); h.render(); h.load(); h.frameAt(HOLD + PENDING_FRAME_THREE);
  assert.equal(atlasFrame(h.render()), 3); const staleFrame = [...h.frames.values()][0];
  h.setHidden(true); h.advance(100_000); staleFrame(100_000 + HOLD + PENDING_FRAME_THREE);
  assert.equal(atlasFrame(h.render()), 3); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
  h.setHidden(false); h.frameAt(100_000 + HOLD + 4.5 * FRAME);
  assert.equal(atlasFrame(h.render()), 4); assert.equal(h.images.length, 2); assert.equal(h.completed, 0);
  h.render({ loading: false });
  h.frameAt(100_000 + THROW - .001); assert.equal(h.render().props['data-phase'], 'spinning');
  h.frameAt(100_000 + THROW + .001); assert.equal(h.render().props['data-phase'], 'throw');
  h.frameAt(100_000 + END + .001); assert.equal(h.completed, 1); assertRestored(h); h.cleanup();
});

test('readiness between frames finishes the displayed rotation instead of jumping directly to the wind-up', () => {
  for (const readyAt of [HOLD - 1, THROW - 1, THROW, THROW + 1, HOLD + 4 * SPIN + PENDING_FRAME_THREE]) {
    const h = harness({ loading: true }); h.render(); h.load(); h.frameAt(readyAt); const before = h.render();
    const frame = atlasFrame(before); h.advance(.25); h.render({ loading: false });
    assert.equal(atlasFrame(h.render()), frame, 'Updating readiness alone cannot reset or advance artwork');
    const release = HOLD + (Math.floor(Math.max(0, readyAt - HOLD) / SPIN) + 1) * SPIN;
    h.frameAt(release - .001); const spinning = h.render();
    assert.equal(spinning.props['data-phase'], 'spinning'); assert.equal(atlasFrame(spinning), 15); assert.equal(h.completed, 0);
    h.frameAt(release + .001); const throwing = h.render();
    assert.equal(throwing.props['data-phase'], 'throw'); assert.equal(atlasFrame(throwing), 16);
    h.frameAt(release + END - THROW); assert.equal(h.completed, 1); assert.equal(h.images.length, 2); h.cleanup();
  }
});

for (const theme of ['light', 'dark']) test(`${theme} release removes the figure-only stage, keeps a solid flight canvas and reveals Home only at landing`, () => {
  const h = harness({ theme }); h.render(); h.load();
  h.frameAt(HANDOFF - 1); let tree = h.render();
  assert.equal(tree.props['data-theme'], theme);
  assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 1);
  assert.equal(byClass(tree, 'mobile-startup-canvas').props.style.opacity, 1);
  assert.equal(byClass(tree, 'mobile-startup-earth'), undefined);
  assert.equal(atlasFrame(tree), 20, 'The last held stage frame precedes release frame twenty-one');

  for (const time of [HANDOFF, HANDOFF + FLIGHT / 2, LAND - 1]) {
    h.frameAt(time); tree = h.render();
    assert.equal(atlasFrame(tree), Math.min(27, Math.floor((time - HOLD) / FRAME)));
    assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 0, 'The figure stage exits at release');
    assert.equal(byClass(tree, 'mobile-startup-wordmark'), undefined);
    assert.equal(nodes(tree).some(node => node.type === 'h1'), false);
    assert.equal(byClass(tree, 'mobile-startup-character').props.style.opacity, undefined);
    assert.equal(byClass(tree, 'mobile-startup-canvas').props.style.opacity, 1, 'Home must not show through before the Earth arrives');
    const earth = byClass(tree, 'mobile-startup-earth');
    assert.ok(earth); assert.equal(earth.props.src, `/desktop-splash/globe-${theme}.svg`);
    assert.equal(earth.props.style.opacity, 1); assert.equal(h.properties.get('--mobile-splash-morph'), '0');
    assert.equal(h.completed, 0);
  }
  assert.equal(mobileSplashScene(HANDOFF).frame, 21);
  h.frameAt(LAND); tree = h.render();
  assert.equal(byClass(tree, 'mobile-startup-canvas').props.style.opacity, 0);
  assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 0);
  assert.equal(byClass(tree, 'mobile-startup-earth').props.style.opacity, 1);
  assert.equal(byClass(tree, 'mobile-startup-earth').props.style.width, 16);
  h.frameAt(LAND + MORPH / 2); tree = h.render();
  assert.equal(byClass(tree, 'mobile-startup-canvas').props.style.opacity, 0);
  assert.equal(byClass(tree, 'mobile-startup-earth').props.style.opacity, .5);
  assert.equal(Number(h.properties.get('--mobile-splash-morph')), .5);
  h.frameAt(END - 1); assert.equal(h.completed, 0);
  h.frameAt(END); tree = h.render();
  assert.equal(h.completed, 1); assert.equal(tree.props['aria-hidden'], true);
  assert.equal(tree.props.transition.duration, 0, 'The root exit adds no tail after the native morph');
  assert.equal(byClass(tree, 'mobile-startup-earth'), undefined); assertRestored(h);
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); h.cleanup();
});

test('the ready mobile sequence finishes at 1200ms including its complete native morph', () => {
  assert.deepEqual([HOLD, SPIN, THROW, HANDOFF, FLIGHT, LAND, MORPH, END], [75, 400, 475, 600, 500, 1100, 100, 1200]);
  assert.equal(THROW, HOLD + SPIN);
  assert.equal(LAND, HANDOFF + FLIGHT);
  assert.equal(END, LAND + MORPH);
  assert.equal(FRAME, 25);
});

test('session revalidation during the flight restores the native glyph without restarting the PN opening', () => {
  const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF); assert.ok(byClass(h.render(), 'mobile-startup-earth'));
  h.render({ loading: true }); h.frameAt(HANDOFF + 16); const pending = h.render();
  assert.equal(byClass(pending, 'mobile-startup-earth'), undefined); assertRestored(h);
  assert.equal(h.images.length, 2); assert.equal(h.completed, 0);
  h.frameAt(END); assert.equal(h.completed, 1); assert.notEqual(h.render().props['aria-hidden'], true);
  assert.equal(byClass(h.render({ loading: false }), 'mobile-startup-earth'), undefined);
  h.frameAt(END + 10_000); assert.equal(h.frames.size, 0); assert.equal(h.images.length, 2); assert.equal(h.completed, 1); h.cleanup();
});

test('reduced motion, failed assets and completed revalidation retain pending artwork without a replay or deadlock', () => {
  for (const mode of ['reduced', 'error', 'deadline', 'completed']) {
    const h = harness({ loading: true, reduced: mode === 'reduced', introCompleted: mode === 'completed' });
    let tree = h.render();
    if (mode === 'error') h.fail();
    if (mode === 'deadline') h.advance(DEADLINE);
    tree = h.render();
    assert.notEqual(tree.props['aria-hidden'], true, mode); assert.equal(h.focus.at(-1).enabled, true);
    assert.equal(byClass(tree, 'mobile-startup-stage').props.style.opacity, 1);
    assert.equal(byClass(tree, 'mobile-startup-character').props.style.opacity, undefined);
    assert.equal(byClass(tree, 'mobile-startup-earth'), undefined);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    assert.equal(h.completed, mode === 'completed' ? 0 : 1);
    assert.equal(h.images.length, ['reduced', 'completed'].includes(mode) ? 0 : 2);
    tree = h.render({ loading: false }); assert.equal(tree.props['aria-hidden'], true);
    h.render({ loading: true, hidden: true }); assert.equal(h.focus.at(-1).enabled, false);
    assert.equal(h.completed, mode === 'completed' ? 0 : 1); h.cleanup();
  }
});

test('the latest completion callback wins and unmount retires even queued native/asset callbacks', () => {
  const calls = [], h = harness({ onComplete: () => calls.push('old') }); h.render();
  const image = h.images[0], load = image.onload, error = image.onerror;
  h.render({ onComplete: () => calls.push('new') }); assert.equal(h.images.length, 2);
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
    const unit = stage.width / 576;
    assert.ok(stage.left + 142 * unit >= 0 && stage.top + 452 * unit >= 0);
    assert.ok(stage.left + 417 * unit <= width && stage.top + 783 * unit <= height);
    assert.ok(Math.abs(stage.left + 279.5 * unit - width / 2) < 1e-9);
    assert.ok(Math.abs(stage.top + 617.5 * unit - height / 2) < 1e-9);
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
    for (const opacity of [scene.fade, scene.opacity, scene.morph]) assert.ok(opacity >= 0 && opacity <= 1);
  }
});

test('landing adds exactly 1.5 progressively slower turns without moving the measured centre or extending startup', async () => {
  assert.equal(SETTLE_DEGREES, 540);
  const stage = mobileSplashStage(420, 912), target = { x: 75.46, y: 30, size: 16 };
  const samples = Array.from({ length: 5 }, (_, i) => mobileSplashPoint(LAND + SETTLE * i / 4, stage, target));
  assert.equal(samples.at(-1).angle - samples[0].angle, 540);
  const increments = samples.slice(1).map((p, i) => p.angle - samples[i].angle);
  assert.ok(increments.every((n, i) => i === 0 || n < increments[i - 1]));
  for (const p of samples) { assert.equal(p.x, target.x); assert.equal(p.y, target.y); assert.equal(p.size, target.size); }
  for (const theme of ['light', 'dark']) {
    const h = harness({ theme, nativeAnimation: true }); h.render(); h.load(); h.frameAt(HANDOFF);
    h.frameAt(LAND + 16); const tree = h.render(), animation = h.animations[0];
    assert.equal(h.animations.length, 1); assert.equal(animation.currentTime, 16);
    assert.equal(animation.keyframes[0].rotate, '-540deg'); assert.equal(animation.keyframes[1].rotate, '0deg');
    assert.equal(animation.options.duration, SETTLE); assert.match(animation.options.easing, /cubic-bezier/);
    const expected = mobileSplashPoint(LAND + 16, stage, target);
    assert.ok(byClass(tree, 'mobile-startup-earth').props.style.transform.includes(`rotate(${expected.angle}deg)`));
    h.frameAt(END); h.render(); assert.equal(h.completed, 1); assert.equal(h.focus.at(-1).enabled, false);
    assert.equal(h.animations.length, 1); assert.equal(animation.cancelled, false);
    h.cleanup(); assert.equal(animation.cancelled, false, 'Only the finite native flourish survives successful unmount');
    h.setHidden(true); assert.equal(animation.paused, true); h.setHidden(false); assert.equal(animation.paused, false);
    animation.finish(); await Promise.resolve();
    assert.equal(h.document.listeners.size, 0); assert.equal(h.preference.listeners.size, 0);
  }
});

test('skipped landing frames start the native spin at its real phase, and rotation cannot enlarge the landing glyph', () => {
  const delayed = harness({ nativeAnimation: true }); delayed.render(); delayed.load(); delayed.frameAt(HANDOFF);
  delayed.frameAt(END); delayed.render(); assert.equal(delayed.animations.length, 1);
  assert.equal(delayed.animations[0].currentTime, MORPH); assert.equal(delayed.completed, 1);
  delayed.animations[0].finish(); delayed.cleanup();
  const h = harness({ nativeAnimation: true }); h.render(); h.load(); h.frameAt(HANDOFF); h.frameAt(LAND); h.render();
  // A rotated 16px square has a larger bounding box, but its centre/layout size are unchanged.
  h.setTarget({ left: 64.1463, top: 18.6863, width: 22.6274, height: 22.6274, layoutWidth: 16 });
  h.frameAt(LAND + 50); const earth = byClass(h.render(), 'mobile-startup-earth');
  assert.equal(earth.props.style.width, 16); assert.match(earth.props.style.transform, /^translate3d\(67\.46px,22px,0\)/);
  h.cleanup(); assert.equal(h.animations[0].cancelled, true);
});

test('interrupted landing cancels its own spin and unsupported animation never blocks the normal completion', async () => {
  for (const mode of ['unmount', 'loading', 'hidden', 'reduced', 'removed', 'replaced', 'error']) {
    const h = harness({ nativeAnimation: true }); h.render(); h.load(); h.frameAt(HANDOFF); h.frameAt(LAND); const tree = h.render();
    if (mode === 'unmount') h.cleanup();
    else if (mode === 'loading') { h.render({ loading: true }); h.frameAt(LAND + 16); }
    else if (mode === 'hidden') h.render({ hidden: true });
    else if (mode === 'reduced') { h.setReduced(true); h.render(); }
    else if (mode === 'error') byClass(tree, 'mobile-startup-earth').props.onError();
    else { if (mode === 'removed') h.setTarget(null); else h.replaceTarget({ left: 60, top: 20, width: 16, height: 16 }); h.frameAt(LAND + 16); }
    assert.equal(h.animations[0].cancelled, true, mode); h.cleanup(); await Promise.resolve();
    assert.equal(h.document.listeners.size, 0); assert.equal(h.preference.listeners.size, 0);
  }
  for (const nativeAnimation of [false, 'throw']) {
    const h = harness({ nativeAnimation }); h.render(); h.load(); h.frameAt(HANDOFF); h.frameAt(LAND); h.render();
    h.frameAt(END); assert.equal(h.completed, 1); h.cleanup(); assertRestored(h);
  }
  const h = harness({ nativeAnimation: true }); h.render(); h.load(); h.frameAt(HANDOFF); h.frameAt(END); h.render(); h.cleanup();
  h.preference.matches = true; h.preference.emit('change'); assert.equal(h.animations[0].cancelled, true);
  await Promise.resolve(); assert.equal(h.document.listeners.size, 0); assert.equal(h.preference.listeners.size, 0);
});
