import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const motion = sourceModule('src/components/ui/desktopSplashMotion.ts');
const poster = sourceModule('src/components/ui/mobileStartupPoster.ts');
const { DESKTOP_SPLASH_END_MS: END, DESKTOP_SPLASH_HANDOFF_MS: HANDOFF,
  DESKTOP_SPLASH_LAND_MS: LAND, DESKTOP_SPLASH_ASSET_TIMEOUT_MS: ASSET_TIMEOUT,
  DESKTOP_SPLASH_HOLD_MS: HOLD, DESKTOP_SPLASH_SPIN_MS: SPIN, DESKTOP_SPLASH_THROW_MS: THROW,
  desktopSplashPoint, desktopSplashScene } = motion;
const nodes = tree => React.isValidElement(tree)
  ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const byClass = (tree, name) => nodes(tree).find(node => node.props.className?.split(' ').includes(name));
const stageRect = { left: 500, top: 100, width: 300, height: 444 };
const assertPoster = (tree, theme) => assert.ok(byClass(tree, 'desktop-startup-character').props.style.backgroundImage === `url('${poster.MOBILE_STARTUP_POSTER[theme]}')`,
  'The themed text-free inline figure remains available without a network poster request');
const atlasFrame = tree => {
  const art = byClass(tree, 'desktop-startup-character');
  assert.match(art.props.style.backgroundImage, /atlas-/);
  const [x, y] = art.props.style.backgroundPosition.split(' ').map(Number.parseFloat);
  return Math.round(x * 3 / 100) + Math.round(y * 6 / 100) * 4;
};

function eventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) {
      listeners.get(type)?.delete(callback);
      if (!listeners.get(type)?.size) listeners.delete(type);
    },
    emit(type) { [...listeners.get(type) ?? []].forEach(callback => callback()); },
  };
}

// Run the production component against controlled assets, animation frames and
// native glyph geometry. No services, browser requests or account data are used.
function harness({ theme = 'light', reduced: initialReduced = false,
  target: initialTarget = { left: 20, top: 28, width: 20, height: 20 }, ...initialProps } = {}) {
  const slots = [], images = [], frames = new Map(), timers = new Map(), focus = [], properties = new Map();
  const document = { ...eventTarget(), hidden: false, documentElement: { dataset: { appearance: theme }, style: {
    setProperty: (name, value) => properties.set(name, value), removeProperty: name => properties.delete(name),
  } } };
  const window = { ...eventTarget(), innerWidth: 1440, innerHeight: 900,
    getComputedStyle: () => ({ display: target?.hidden ? 'none' : 'block', visibility: target?.hidden ? 'hidden' : 'visible' }),
  };
  let now = 0, id = 0, cursor = 0, dirty = false, reduced = initialReduced, target = initialTarget;
  let layouts = [], effects = [], mounted = true, completed = 0, prebootRemovals = 0, videoStopped = 0, stage = stageRect;
  const props = { onComplete: () => completed++, ...initialProps };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const queueEffect = (queue, effect, deps) => {
    const index = cursor++, prior = slots[index];
    if (same(prior?.deps, deps)) return;
    const slot = { deps };
    slots[index] = slot;
    queue.push(() => { prior?.cleanup?.(); slot.cleanup = effect(); });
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
    useCallback(callback, deps) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { deps, callback };
      return slots[index].callback;
    },
    useLayoutEffect(effect, deps) { queueEffect(layouts, effect, deps); },
    useEffect(effect, deps) { queueEffect(effects, effect, deps); },
  };
  class ImageFixture {
    constructor() { this.complete = false; this.naturalWidth = 0; images.push(this); }
  }
  const rect = () => ({ ...target, right: target.left + target.width, bottom: target.top + target.height });
  const button = { closest: () => target?.inert || target?.hidden ? {} : null };
  let nativeNode;
  const makeTarget = () => {
    const node = {
      closest(selector) { return selector === 'button' || selector.includes('button[') ? button : target?.inert || target?.hidden ? {} : null; },
      getBoundingClientRect: rect,
      getClientRects: () => target?.hidden ? [] : [rect()],
      getAttribute: name => name === 'aria-hidden' ? 'true' : null,
    };
    Object.defineProperty(node, 'isConnected', { get: () => target?.connected !== false });
    Object.defineProperty(node, 'offsetWidth', { get: () => target?.layoutWidth ?? target?.width });
    return node;
  };
  nativeNode = makeTarget();
  document.getElementById = name => name === 'portalink-preboot' ? prebootRemovals ? null : { remove() { prebootRemovals++; } }
    : name === 'portalink-preboot-video' ? { dispatchEvent() {}, pause() { videoStopped++; } } : null;
  document.querySelector = selector => {
    assert.match(selector, /\.codex-shell\[data-presentation="web"\]/);
    assert.match(selector, /\[data-desktop-splash-target\]/);
    return target ? nativeNode : null;
  };
  window.setTimeout = (callback, delay) => { const timer = ++id; timers.set(timer, { callback, delay, due: now + delay }); return timer; };
  window.clearTimeout = timer => timers.delete(timer);
  window.requestAnimationFrame = callback => { const frame = ++id; frames.set(frame, callback); return frame; };
  window.cancelAnimationFrame = frame => frames.delete(frame);
  const { DesktopStartupSplash } = sourceModule('src/components/ui/DesktopStartupSplash.tsx', {
    react, 'framer-motion': { motion: { div: 'motion-div' }, useReducedMotion: () => reduced },
    '../../hooks/useModalFocus': { useModalFocus(enabled, ref, dismiss) { focus.push({ enabled, ref, dismiss }); } },
    './desktopSplashMotion': motion, './mobileStartupPoster': poster, './desktop-startup-splash.css': {},
  }, { document, window, Image: ImageFixture, performance: { now: () => now },
    Event: class { constructor(type) { this.type = type; } },
    getComputedStyle: () => ({ display: target?.hidden ? 'none' : 'block', visibility: target?.hidden ? 'hidden' : 'visible' }),
  });
  return {
    images, frames, timers, document, window, focus, properties,
    get completed() { return completed; }, get prebootRemovals() { return prebootRemovals; }, get videoStopped() { return videoStopped; },
    setReduced(value) { reduced = value; },
    setTarget(value) { target = value; },
    replaceTarget(value) { target = value; nativeNode = makeTarget(); },
    resize(width, height, rect = stage) { window.innerWidth = width; window.innerHeight = height; stage = rect; window.emit('resize'); },
    render(changes = {}) {
      Object.assign(props, changes);
      for (let attempt = 0; attempt < 8; attempt++) {
        cursor = 0; dirty = false; layouts = []; effects = [];
        const tree = DesktopStartupSplash(props);
        tree.ref.current = { focus() {} };
        byClass(tree, 'desktop-startup-stage').ref.current = { getBoundingClientRect: () => stage };
        layouts.forEach(effect => effect()); effects.forEach(effect => effect());
        if (!dirty) return tree;
      }
      assert.fail('Splash did not settle after effects');
    },
    load(image) { for (const asset of image ? [image] : images) { asset.complete = true; asset.naturalWidth = 2304; asset.onload?.(); } },
    fail(image = images.at(-1)) { image.onerror?.(); },
    frameAt(time) {
      now = time;
      const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(now));
    },
    advance(milliseconds) {
      const until = now + milliseconds;
      for (let guard = 0; guard < 20; guard++) {
        const pending = [...timers.entries()].filter(([, value]) => value.due <= until).sort((a, b) => a[1].due - b[1].due)[0];
        if (!pending) { now = until; return; }
        now = pending[1].due; timers.delete(pending[0]); pending[1].callback();
      }
      assert.fail('Splash timers did not remain bounded');
    },
    setDocumentHidden(value) { document.hidden = value; document.emit('visibilitychange'); },
    cleanup() { mounted = false; slots.forEach(slot => slot?.cleanup?.()); },
  };
}
const assertRestored = h => {
  assert.equal(h.document.documentElement.dataset.desktopSplashFlight, undefined);
  assert.equal(h.properties.has('--desktop-splash-morph'), false);
};
const decodePending = asset => {
  let resolve, reject;
  asset.decode = () => new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { resolve: () => resolve(), reject: () => reject(new Error('Decode failed')) };
};

test('the text-free desktop opening ignores Escape, waits for both assets and lands on the measured native glyph once', () => {
  const h = harness();
  let tree = h.render();
  assert.equal(tree.props['data-theme'], 'light');
  assert.equal(tree.props['data-phase'], 'hold');
  assert.equal(tree.props.role, 'dialog');
  assert.equal(nodes(tree).some(node => ['h1', 'button'].includes(node.type)), false);
  assert.equal(byClass(tree, 'desktop-startup-wordmark'), undefined);
  assert.equal(h.prebootRemovals, 0);
  assert.equal(h.videoStopped, 1, 'The old video is paused rather than adopted');
  assertPoster(tree, 'light');
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 0);
  assert.deepEqual(h.images.map(image => image.src), ['/desktop-splash/atlas-light.webp', '/desktop-splash/globe-light.svg']);
  h.load(h.images[0]); h.frameAt(HANDOFF); tree = h.render();
  assert.equal(h.prebootRemovals, 0); assert.equal(h.frames.size, 0); assertPoster(tree, 'light');
  h.load(h.images[1]); tree = h.render();
  assert.equal(h.prebootRemovals, 1); assert.equal(h.focus.at(-1).enabled, true);
  h.frameAt(HANDOFF * 2); tree = h.render();
  assert.equal(tree.props['data-phase'], 'flight');
  assert.ok(byClass(tree, 'desktop-startup-earth'));
  assert.equal(h.document.documentElement.dataset.desktopSplashFlight, '');
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 0);
  h.setTarget({ left: 32, top: 56, width: 18, height: 18 }); h.window.emit('resize');
  h.frameAt(HANDOFF + LAND); tree = h.render();
  const earth = byClass(tree, 'desktop-startup-earth');
  assert.equal(earth.props.style.width, 18);
  assert.match(earth.props.style.transform, /^translate3d\(32px,56px,0\)/);
  assert.equal(h.completed, 0);
  assert.equal(h.properties.get('--desktop-splash-morph'), '0');
  assert.equal(h.document.documentElement.dataset.desktopSplashFlight, '', 'The native glyph participates in the complete landing crossfade');
  h.frameAt(HANDOFF + LAND + 50); h.render();
  assert.equal(Number(h.properties.get('--desktop-splash-morph')), .5);
  h.frameAt(HANDOFF + END); tree = h.render();
  assert.equal(tree.props['data-phase'], 'complete'); assert.equal(h.completed, 1);
  assert.equal(h.focus.at(-1).enabled, false); assertRestored(h);
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
  h.frameAt(HANDOFF + END + 500); h.focus.at(-1).dismiss(); assert.equal(h.completed, 1);
  h.cleanup();
});

test('slow workspace readiness keeps complete held-Earth rotations, then releases a single throw without another download', () => {
  const h = harness({ theme: 'dark', loading: true }); h.render(); h.load();
  const visited = new Set();
  for (let time = HOLD; time < HOLD + SPIN * 12; time += SPIN / 32) {
    h.frameAt(time); const tree = h.render();
    const frame = atlasFrame(tree); visited.add(frame);
    assert.ok(frame < 16, 'A pending workspace must never enter wind-up or release frames');
    assert.equal(byClass(tree, 'desktop-startup-earth'), undefined);
  }
  assert.equal(visited.size, 16); assert.equal(h.completed, 0); assert.equal(h.timers.size, 0);
  const before = h.images.length;
  h.render({ loading: false });
  h.frameAt(HOLD + SPIN * 12); h.render();
  h.frameAt(HOLD + SPIN * 12 + HANDOFF - THROW);
  assert.ok(byClass(h.render(), 'desktop-startup-earth'));
  h.frameAt(HOLD + SPIN * 12 + END - THROW);
  assert.equal(h.completed, 1); assert.equal(h.images.length, before);
  h.cleanup();
});

test('readiness between frames finishes the current rotation before its wind-up', () => {
  const h = harness({ loading: true }); h.render(); h.load();
  h.frameAt(HOLD + SPIN / 4); let tree = h.render();
  assert.equal(atlasFrame(tree), 4);
  h.render({ loading: false }); h.frameAt(HOLD + SPIN / 2); tree = h.render();
  assert.equal(atlasFrame(tree), 8); assert.equal(byClass(tree, 'desktop-startup-earth'), undefined);
  h.frameAt(THROW); tree = h.render();
  assert.equal(atlasFrame(tree), 16);
  h.frameAt(HANDOFF); assert.ok(byClass(h.render(), 'desktop-startup-earth'));
  h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
});

test('atlas and Earth asynchronous decoding both finish before the preboot or clock is released', async () => {
  const h = harness(); h.render();
  const atlas = decodePending(h.images[0]), globe = decodePending(h.images[1]);
  h.load(); h.render();
  assert.equal(h.frames.size, 0); assert.equal(h.prebootRemovals, 0);
  atlas.resolve(); await Promise.resolve(); h.render();
  assert.equal(h.frames.size, 0); assert.equal(h.prebootRemovals, 0);
  globe.resolve(); await Promise.resolve(); h.render();
  assert.equal(h.frames.size, 1); assert.equal(h.prebootRemovals, 1);
  h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
});

test('asset errors, decode failures and a four-second visible deadline finish once on the embedded poster', async () => {
  assert.equal(ASSET_TIMEOUT, 4000);
  for (const mode of ['atlas', 'globe', 'decode', 'timeout']) {
    const h = harness({ loading: true }); h.render();
    const pending = mode === 'decode' ? decodePending(h.images[1]) : null;
    const callbacks = h.images.map(image => ({ load: image.onload, error: image.onerror }));
    if (mode === 'timeout') { h.advance(ASSET_TIMEOUT - 1); assert.equal(h.completed, 0); h.advance(1); }
    else if (mode === 'decode') { h.load(); pending.reject(); await Promise.resolve(); }
    else h.fail(h.images[mode === 'atlas' ? 0 : 1]);
    const tree = h.render();
    assert.equal(h.completed, 1, mode); assert.equal(tree.props['data-phase'], 'loading');
    assertPoster(tree, 'light'); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assertRestored(h);
    for (const callback of callbacks) { callback.load?.(); callback.error?.(); }
    h.render(); assert.equal(h.completed, 1); assert.equal(h.frames.size, 0);
    h.cleanup();
  }
});

test('a late decoded Earth cannot revive an opening retired by timeout, auth handoff or unmount', async () => {
  for (const mode of ['timeout', 'hidden', 'unmount']) {
    const h = harness(); h.render();
    const pending = decodePending(h.images[1]);
    h.load(); h.render();
    assert.equal(h.frames.size, 0); assert.equal(h.prebootRemovals, 0);
    if (mode === 'timeout') h.advance(ASSET_TIMEOUT);
    else if (mode === 'hidden') h.render({ hidden: true });
    else h.cleanup();
    const completed = h.completed;
    pending.resolve(); await Promise.resolve();
    assert.equal(h.completed, completed);
    assert.equal(h.frames.size, 0); assertRestored(h);
    if (mode !== 'unmount') { h.render(); assert.equal(h.prebootRemovals, 1); h.cleanup(); }
  }
});

test('backgrounding pauses the timeline and its visible asset-loading deadline', () => {
  const pending = harness(); pending.render(); pending.advance(1000); pending.setDocumentHidden(true);
  pending.advance(10_000); assert.equal(pending.completed, 0);
  pending.setDocumentHidden(false); pending.advance(2999); assert.equal(pending.completed, 0);
  pending.advance(1); assert.equal(pending.completed, 1); pending.cleanup();
  const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF);
  const staleFrame = [...h.frames.values()][0];
  h.setDocumentHidden(true); assert.equal(h.frames.size, 0);
  h.advance(10_000); staleFrame(HANDOFF + 10_000); assert.equal(h.completed, 0);
  h.setDocumentHidden(false); h.frameAt(HANDOFF + 10_000 + END - HANDOFF - 1); assert.equal(h.completed, 0);
  h.frameAt(10_000 + END); assert.equal(h.completed, 1); h.cleanup();
});

test('reduced motion and a completed intro avoid downloads and retain a text-free pending still without replay', () => {
  for (const options of [{ introCompleted: true, loading: true }, { reduced: true, loading: true }]) {
    const h = harness(options); let tree = h.render();
    assert.equal(tree.props['data-phase'], 'loading'); assertPoster(tree, 'light');
    assert.equal(h.images.length, 0); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    assert.equal(nodes(tree).some(node => ['h1', 'button'].includes(node.type)), false);
    const calls = h.completed;
    tree = h.render({ loading: false });
    assert.equal(tree.props['data-phase'], 'complete'); assert.equal(h.completed, calls); assert.equal(h.focus.at(-1).enabled, false);
    h.cleanup();
  }
  const h = harness({ reduced: true }); h.render(); assert.equal(h.completed, 1); h.render(); assert.equal(h.completed, 1); h.cleanup();
});

test('hidden auth handoff, asset failure and unmount restore a glyph hidden during flight and retire queued work', () => {
  for (const action of ['hidden', 'error', 'unmount']) {
    const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF); h.render();
    assert.equal(h.document.documentElement.dataset.desktopSplashFlight, '');
    const callbacks = h.images.map(image => ({ load: image.onload, error: image.onerror }));
    const staleFrame = [...h.frames.values()][0];
    if (action === 'hidden') h.render({ hidden: true });
    else if (action === 'error') h.fail();
    else h.cleanup();
    assertRestored(h);
    if (action === 'hidden') {
      const tree = h.render(); assert.equal(tree.props['aria-hidden'], true); assert.equal(tree.props.style.display, 'none');
      assert.equal(h.focus.at(-1).enabled, false);
    }
    if (action !== 'unmount') h.cleanup();
    for (const callback of callbacks) { callback.load?.(); callback.error?.(); }
    staleFrame?.(END + 1000);
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0);
  }
});

test('the latest callback wins, and revalidation retires the flight onto its pending still without replay', () => {
  const calls = [], h = harness({ onComplete: () => calls.push('old') }); h.render(); h.load(); h.frameAt(HANDOFF); h.render();
  h.render({ onComplete: () => calls.push('current'), loading: true }); h.frameAt(HANDOFF + 16);
  assert.equal(byClass(h.render(), 'desktop-startup-earth'), undefined); assertRestored(h);
  assert.deepEqual(calls, ['current'], 'Revalidation retires the current opening exactly once');
  h.render({ loading: false }); h.frameAt(LAND);
  assert.equal(byClass(h.render(), 'desktop-startup-earth'), undefined, 'A retired landing cannot reattach during session refresh');
  h.frameAt(END); assert.deepEqual(calls, ['current']); assert.equal(h.images.length, 2);
  h.cleanup();
  for (const image of h.images) { assert.equal(image.onload, null); assert.equal(image.onerror, null); }
});

test('desktop layout movement follows the same native glyph and mobile-boundary resize never replays the opening', () => {
  const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF); h.render();
  h.setTarget({ left: 32, top: 56, width: 18, height: 18 });
  h.resize(900, 700, { left: 210, top: 90, width: 270, height: 400 });
  h.frameAt(LAND);
  const earth = byClass(h.render(), 'desktop-startup-earth');
  assert.equal(earth.props.style.width, 18); assert.match(earth.props.style.transform, /^translate3d\(32px,56px,0\)/);
  h.resize(420, 912); assert.equal(h.images.length, 2); assert.equal(h.completed, 0);
  h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
});

test('missing, hidden, inert, disconnected, non-finite and offscreen glyphs never create a landing target', () => {
  for (const target of [null, { left: 0, top: 0, width: 0, height: 20 }, { left: 20, top: 20, width: 20, height: 20, inert: true },
    { left: 20, top: 20, width: 20, height: 20, hidden: true }, { left: 20, top: 20, width: 20, height: 20, connected: false },
    { left: NaN, top: 20, width: 20, height: 20 }, { left: -20, top: 20, width: 20, height: 20 },
    { left: 1430, top: 20, width: 20, height: 20 }, { left: 20, top: 895, width: 20, height: 20 }]) {
    const h = harness({ target }); h.render(); h.load(); h.frameAt(HANDOFF);
    assert.equal(byClass(h.render(), 'desktop-startup-earth'), undefined); assertRestored(h);
    assert.equal(h.completed, 1, 'An unavailable native destination releases the decorative overlay');
    h.setTarget({ left: 20, top: 20, width: 20, height: 20 }); h.frameAt(LAND);
    assert.equal(byClass(h.render(), 'desktop-startup-earth'), undefined, 'An unrelated late glyph cannot be adopted');
    h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
  }
});

test('removed or replaced native nodes and a failed flight Earth cancel the landing permanently', () => {
  for (const action of ['remove', 'replace', 'error']) {
    const h = harness(); h.render(); h.load(); h.frameAt(HANDOFF); const tree = h.render();
    assert.ok(byClass(tree, 'desktop-startup-earth'));
    if (action === 'remove') h.setTarget(null);
    else if (action === 'replace') h.replaceTarget({ left: 22, top: 28, width: 20, height: 20 });
    else byClass(tree, 'desktop-startup-earth').props.onError();
    h.frameAt(HANDOFF + 16); assert.equal(byClass(h.render(), 'desktop-startup-earth'), undefined); assertRestored(h);
    assert.equal(h.completed, 1, 'Interrupted landings release the overlay without exposing an empty flight');
    h.setTarget({ left: 20, top: 28, width: 20, height: 20 }); h.frameAt(LAND);
    assert.equal(byClass(h.render(), 'desktop-startup-earth'), undefined);
    h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
  }
});

test('desktop scene uses the held frames before throw and lands exactly at the supplied destination', () => {
  assert.equal(HOLD, 75); assert.equal(SPIN, 400); assert.equal(THROW, 475); assert.equal(HANDOFF, 600); assert.equal(LAND, 1100); assert.equal(END, 1200);
  for (const time of [-10_000, 0, HOLD, HANDOFF, LAND, END, Number.MAX_SAFE_INTEGER]) {
    const scene = desktopSplashScene(time);
    assert.ok(Number.isInteger(scene.frame) && scene.frame >= 0 && scene.frame < 28);
  }
  assert.equal(desktopSplashScene(0).frame, 0); assert.equal(desktopSplashScene(THROW).frame, 16); assert.equal(desktopSplashScene(END).frame, 27);
  const target = { x: 40, y: 48, size: 20 };
  const start = desktopSplashPoint(HANDOFF, stageRect, target, 900);
  assert.equal(start.x, stageRect.left + .4507 * stageRect.width);
  assert.equal(start.y, stageRect.top + .3228 * stageRect.height);
  assert.equal(start.size, .2513 * stageRect.width);
  const mid = desktopSplashPoint(HANDOFF + (LAND - HANDOFF) / 2, stageRect, target, 900);
  assert.ok(mid.size > target.size && mid.size < start.size);
  assert.ok(mid.y < start.y && mid.y < Math.max(start.y, target.y), 'The thrown Earth follows an upward arc');
  for (const time of [LAND, END, END + 10_000]) {
    const end = desktopSplashPoint(time, stageRect, target, 900);
    assert.equal(end.x, target.x); assert.equal(end.y, target.y); assert.equal(end.size, target.size);
    assert.ok(end.scale > 0);
  }
  assert.equal(desktopSplashPoint(END, stageRect, target, 900).scale, 1);
});

function webpDimensions(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF'); assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', offset, offset + 4), size = bytes.readUInt32LE(offset + 4), data = offset + 8;
    if (kind === 'VP8X') return { width: 1 + bytes.readUIntLE(data + 4, 3), height: 1 + bytes.readUIntLE(data + 7, 3) };
    if (kind === 'VP8 ') return { width: bytes.readUInt16LE(data + 6) & 0x3fff, height: bytes.readUInt16LE(data + 8) & 0x3fff };
    if (kind === 'VP8L') { const bits = bytes.readUInt32LE(data + 1); return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }; }
    offset = data + size + size % 2;
  }
  assert.fail('WebP asset has no dimension chunk');
}

test('both theme atlases provide 28 poster-sized frames and the supplied globe assets retain their square proportions', () => {
  for (const theme of ['light', 'dark']) {
    const poster = webpDimensions(readFileSync(new URL(`../public/desktop-splash/poster-${theme}.webp`, import.meta.url)));
    const atlas = webpDimensions(readFileSync(new URL(`../public/desktop-splash/atlas-${theme}.webp`, import.meta.url)));
    assert.deepEqual(poster, { width: 576, height: 852 });
    assert.equal(atlas.width / poster.width, 4); assert.equal(atlas.height / poster.height, 7);
    const globe = readFileSync(new URL(`../public/desktop-splash/globe-${theme}.svg`, import.meta.url), 'utf8');
    assert.match(globe, /<svg[^>]*viewBox="0 0 398 398"[^>]*width="398" height="398"/);
  }
});
