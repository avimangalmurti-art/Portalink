import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const motion = sourceModule('src/components/ui/desktopSplashMotion.ts');
const { DESKTOP_SPLASH_END_MS: END, DESKTOP_SPLASH_HANDOFF_MS: HANDOFF,
  DESKTOP_SPLASH_LAND_MS: LAND, DESKTOP_SPLASH_ASSET_TIMEOUT_MS: ASSET_TIMEOUT,
  desktopSplashPoint, desktopSplashScene } = motion;
const nodes = tree => React.isValidElement(tree)
  ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const byClass = (tree, name) => nodes(tree).find(node => node.props.className?.split(' ').includes(name));
const stageRect = { left: 500, top: 100, width: 300, height: 444 };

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

// Run the real React component with controlled assets, animation frames and
// visibility. No application services, network calls or account data are used.
function harness({ theme = 'light', reduced: initialReduced = false, target: initialTarget = { left: 20, top: 28, width: 40, height: 40 }, ...initialProps } = {}) {
  const slots = [], images = [], frames = new Map(), timers = new Map(), focus = [];
  const document = { ...eventTarget(), hidden: false, documentElement: { dataset: { appearance: theme } } };
  const window = { ...eventTarget(), innerWidth: 1440, innerHeight: 900 };
  let now = 0, id = 0, cursor = 0, dirty = false, reduced = initialReduced, target = initialTarget;
  let layouts = [], effects = [], mounted = true, completed = 0, prebootRemovals = 0;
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
  document.getElementById = name => name === 'portalink-preboot' ? { remove() { prebootRemovals++; } } : null;
  document.querySelector = selector => {
    assert.equal(selector, '[data-desktop-splash-target]');
    if (!target) return null;
    return {
      closest: selector => { assert.equal(selector, '[hidden], [inert]'); return target.inert ? {} : null; },
      getBoundingClientRect: () => ({ ...target, right: target.left + target.width, bottom: target.top + target.height }),
    };
  };
  window.setTimeout = (callback, delay) => { const timer = ++id; timers.set(timer, { callback, delay, due: now + delay }); return timer; };
  window.clearTimeout = timer => timers.delete(timer);
  window.requestAnimationFrame = callback => { const frame = ++id; frames.set(frame, callback); return frame; };
  window.cancelAnimationFrame = frame => frames.delete(frame);
  const { DesktopStartupSplash } = sourceModule('src/components/ui/DesktopStartupSplash.tsx', {
    react, 'framer-motion': { motion: { div: 'motion-div' }, useReducedMotion: () => reduced },
    '../../hooks/useModalFocus': { useModalFocus(enabled, ref, dismiss) { focus.push({ enabled, ref, dismiss }); } },
    './desktopSplashMotion': motion, './desktop-startup-splash.css': {},
  }, { document, window, Image: ImageFixture, performance: { now: () => now } });
  return {
    images, frames, timers, document, window, focus,
    get completed() { return completed; }, get prebootRemovals() { return prebootRemovals; },
    setReduced(value) { reduced = value; },
    setTarget(value) { target = value; },
    render(changes = {}) {
      Object.assign(props, changes);
      for (let attempt = 0; attempt < 8; attempt++) {
        cursor = 0; dirty = false; layouts = []; effects = [];
        const tree = DesktopStartupSplash(props);
        tree.ref.current = { focus() {} };
        byClass(tree, 'desktop-startup-stage').ref.current = { getBoundingClientRect: () => stageRect };
        layouts.forEach(effect => effect()); effects.forEach(effect => effect());
        if (!dirty) return tree;
      }
      assert.fail('Splash did not settle after effects');
    },
    load(image = images.at(-1)) { image.complete = true; image.naturalWidth = 2304; image.onload?.(); },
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

test('the automatic desktop intro ignores Escape, completes once and lands on the current sidebar slot', () => {
  const h = harness();
  let tree = h.render();
  assert.equal(h.prebootRemovals, 1);
  assert.equal(tree.props['data-theme'], 'light');
  assert.equal(tree.props['data-phase'], 'throw');
  assert.equal(tree.props.role, 'dialog');
  assert.equal(h.focus.at(-1).enabled, true);
  assert.equal(nodes(tree).some(node => node.type === 'button'), false, 'The opening has no manual skip control');
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 0, 'Escape cannot complete the intro while artwork loads');
  assert.equal(h.images.length, 1); assert.equal(h.images[0].src, '/desktop-splash/atlas-light.webp');
  assert.match(byClass(tree, 'desktop-startup-character').props.style.backgroundImage, /poster-light/);
  h.load(); h.frameAt(16); tree = h.render();
  assert.match(byClass(tree, 'desktop-startup-character').props.style.backgroundImage, /atlas-light/);
  h.frameAt(HANDOFF); tree = h.render();
  assert.equal(tree.props['data-phase'], 'flight');
  assert.ok(byClass(tree, 'desktop-startup-earth'));
  assert.equal(nodes(tree).some(node => node.type === 'button'), false);
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 0, 'Escape cannot short-circuit the flight');
  assert.equal(h.document.documentElement.dataset.desktopSplashFlight, '');
  h.setTarget({ left: 32, top: 56, width: 36, height: 36 }); h.window.emit('resize');
  h.frameAt(LAND); tree = h.render();
  const earth = byClass(tree, 'desktop-startup-earth');
  assert.equal(earth.props.style.width, 36);
  assert.match(earth.props.style.transform, /^translate3d\(32px,56px,0\)/, 'Landing follows the visible slot after layout changes');
  assert.equal(h.document.documentElement.dataset.desktopSplashFlight, undefined, 'The native glyph is restored when the globe lands');
  assert.equal(h.completed, 0);
  h.frameAt(END); tree = h.render();
  assert.equal(tree.props['data-phase'], 'complete'); assert.equal(h.completed, 1);
  assert.equal(byClass(tree, 'desktop-startup-skip'), undefined);
  h.frameAt(END + 500); h.focus.at(-1).dismiss();
  assert.equal(h.completed, 1);
  h.cleanup();
});

test('workspace loading cannot postpone intro completion, and the completed scene can remain as an accessible loading state', () => {
  const h = harness({ theme: 'dark', loading: true }); h.render(); h.load(); h.frameAt(16); h.frameAt(END);
  let tree = h.render();
  assert.equal(h.completed, 1, 'Readiness still belongs to Bootstrap, not the decorative animation');
  assert.equal(tree.props['data-theme'], 'dark');
  assert.equal(tree.props['data-phase'], 'loading');
  assert.ok(byClass(tree, 'desktop-startup-loading'));
  assert.equal(nodes(tree).some(node => node.type === 'button'), false, 'The completed loading scene has no skip control');
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 1);
  assert.equal(nodes(tree).find(node => node.props.role === 'status').props.children, 'Opening your workspace…');
  tree = h.render({ loading: false });
  assert.equal(tree.props['data-phase'], 'complete'); assert.equal(h.completed, 1);
  assert.equal(byClass(tree, 'desktop-startup-loading'), undefined);
  h.cleanup();
});

test('a completed intro and reduced motion avoid atlas downloads and never replay', () => {
  const completed = harness({ introCompleted: true, loading: true });
  const tree = completed.render();
  assert.equal(tree.props['data-phase'], 'loading'); assert.equal(completed.completed, 0);
  assert.equal(completed.images.length, 0); assert.equal(completed.frames.size, 0); assert.equal(completed.timers.size, 0);
  assert.equal(byClass(tree, 'desktop-startup-skip'), undefined);
  completed.render({ loading: false }); assert.equal(completed.completed, 0); completed.cleanup();
  const reduced = harness({ reduced: true });
  assert.equal(reduced.render().props['data-phase'], 'complete');
  assert.equal(reduced.completed, 1); assert.equal(reduced.images.length, 0);
  assert.equal(reduced.frames.size, 0); assert.equal(reduced.timers.size, 0);
  reduced.render(); assert.equal(reduced.completed, 1); reduced.cleanup();
});

test('hidden surfaces finish once, and queued asset callbacks cannot restart them', () => {
  const h = harness(); h.render();
  const staleLoad = h.images[0].onload;
  h.render({ hidden: true });
  assert.equal(h.completed, 1);
  staleLoad(); const tree = h.render();
  assert.equal(h.frames.size, 0); assert.equal(h.images.length, 1);
  assert.match(byClass(tree, 'desktop-startup-character').props.style.backgroundImage, /poster-light/);
  assert.equal(tree.props['aria-hidden'], true); assert.equal(tree.props.style.display, 'none'); assert.equal(h.focus.at(-1).enabled, false);
  h.focus.at(-1).dismiss(); assert.equal(h.completed, 1); h.cleanup();
});

test('asset failure and the four-second loading deadline release startup once and ignore late successful loads', () => {
  assert.equal(ASSET_TIMEOUT, 4000);
  for (const error of [false, true]) {
    const h = harness({ loading: true }); h.render();
    const image = h.images[0], staleLoad = image.onload;
    if (error) h.fail();
    else { h.advance(ASSET_TIMEOUT - 1); assert.equal(h.completed, 0); h.advance(1); }
    assert.equal(h.completed, 1); assert.equal(h.timers.size, 0);
    image.complete = true; image.naturalWidth = 2304; staleLoad();
    const tree = h.render();
    assert.equal(tree.props['data-phase'], 'loading'); assert.equal(h.frames.size, 0);
    assert.match(byClass(tree, 'desktop-startup-character').props.style.backgroundImage, /poster-light/);
    h.advance(ASSET_TIMEOUT); assert.equal(h.completed, 1); h.cleanup();
  }
});

test('backgrounding pauses the timeline and foreground resumes from its remaining time', () => {
  const h = harness(); h.render(); h.load(); h.frameAt(16); h.frameAt(1000);
  const staleFrame = [...h.frames.values()][0];
  h.setDocumentHidden(true); assert.equal(h.frames.size, 0);
  h.advance(10_000); staleFrame(11_000);
  assert.equal(h.completed, 0);
  h.setDocumentHidden(false); h.frameAt(11_000 + END - 1000 - 1);
  assert.equal(h.completed, 0, 'Time spent hidden does not consume the visible sequence');
  h.frameAt(11_000 + END - 1000); assert.equal(h.completed, 1);
  h.cleanup();
});

test('completion uses the latest callback, while unmount clears requests, timers, frames and event listeners', () => {
  const calls = [], h = harness({ onComplete: () => calls.push('old') }); h.render();
  const image = h.images[0], staleLoad = image.onload, staleError = image.onerror;
  h.render({ onComplete: () => calls.push('current') });
  assert.equal(h.images.length, 1, 'Changing the callback does not restart the asset or sequence');
  h.load(); h.frameAt(16); const staleFrame = [...h.frames.values()][0];
  h.frameAt(END); assert.deepEqual(calls, ['current']);
  h.cleanup();
  assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
  assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0);
  assert.equal(image.onload, null); assert.equal(image.onerror, null);
  staleLoad(); staleError(); staleFrame(END + 1000);
  assert.deepEqual(calls, ['current']); assert.equal(h.frames.size, 0);
  const pending = harness(); pending.render();
  assert.equal(pending.timers.size, 1);
  const pendingLoad = pending.images[0].onload;
  pending.cleanup(); pending.images[0].complete = true; pending.images[0].naturalWidth = 2304; pendingLoad();
  assert.equal(pending.completed, 0); assert.equal(pending.timers.size, 0);
  assert.equal(pending.frames.size, 0);
  assert.equal(pending.document.listeners.size, 0); assert.equal(pending.window.listeners.size, 0);
});

test('hidden auth handoff, asset failure and unmount restore a native glyph hidden during flight', () => {
  for (const action of ['hidden', 'error', 'unmount']) {
    const h = harness(); h.render(); h.load(); h.frameAt(16); h.frameAt(HANDOFF);
    h.render();
    assert.equal(h.document.documentElement.dataset.desktopSplashFlight, '');
    if (action === 'hidden') h.render({ hidden: true });
    else if (action === 'error') h.fail();
    else h.cleanup();
    assert.equal(h.document.documentElement.dataset.desktopSplashFlight, undefined, action);
    if (action !== 'unmount') h.cleanup();
  }
});

test('resizing across the mobile boundary keeps the running desktop sequence instead of replaying or completing it', () => {
  const h = harness(); h.render(); h.load(); h.frameAt(16);
  h.window.innerWidth = 420; h.window.emit('resize');
  assert.equal(h.completed, 0); assert.equal(h.images.length, 1);
  h.frameAt(HANDOFF); assert.equal(h.render().props['data-phase'], 'flight');
  h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
});

test('missing, hidden, zero-sized or offscreen slots never invent a globe landing location', () => {
  for (const target of [null, { left: 0, top: 0, width: 0, height: 40 }, { left: 0, top: 0, width: 40, height: 40, inert: true },
    { left: -20, top: 20, width: 40, height: 40 }, { left: 1430, top: 20, width: 40, height: 40 }]) {
    const h = harness({ target }); h.render(); h.load(); h.frameAt(16); h.frameAt(HANDOFF); h.frameAt(LAND);
    assert.equal(byClass(h.render(), 'desktop-startup-earth'), undefined);
    h.frameAt(END); assert.equal(h.completed, 1); h.cleanup();
  }
  const lost = harness(); lost.render(); lost.load(); lost.frameAt(16); lost.frameAt(HANDOFF);
  assert.ok(byClass(lost.render(), 'desktop-startup-earth'));
  lost.setTarget(null); lost.frameAt(HANDOFF + 16);
  assert.equal(byClass(lost.render(), 'desktop-startup-earth'), undefined, 'A disappearing slot cannot leave a cached landing point');
  assert.equal(lost.document.documentElement.dataset.desktopSplashFlight, undefined);
  lost.frameAt(END); assert.equal(lost.completed, 1); lost.cleanup();
});

test('scene timing clamps to the 28 available atlas tiles and motion lands at the measured destination', () => {
  for (const time of [-10_000, 0, 450, HANDOFF, LAND, END, Number.MAX_SAFE_INTEGER]) {
    const scene = desktopSplashScene(time);
    assert.ok(Number.isInteger(scene.frame) && scene.frame >= 0 && scene.frame < 28);
    for (const opacity of [scene.background, scene.brand, scene.character]) assert.ok(opacity >= 0 && opacity <= 1);
  }
  assert.equal(desktopSplashScene(0).frame, 0); assert.equal(desktopSplashScene(END).frame, 27);
  const target = { x: 40, y: 48, size: 40 };
  const start = desktopSplashPoint(HANDOFF, stageRect, target, 900);
  assert.equal(start.x, stageRect.left + .4507 * stageRect.width);
  assert.equal(start.y, stageRect.top + .3228 * stageRect.height);
  assert.equal(start.size, .2513 * stageRect.width);
  const mid = desktopSplashPoint(HANDOFF + (LAND - HANDOFF) / 2, stageRect, target, 900);
  const ease = mid.angle / 360;
  assert.ok(mid.y < start.y + (target.y - start.y) * ease, 'The thrown globe arcs above the straight path');
  assert.ok(mid.size > target.size && mid.size < start.size);
  for (const time of [LAND, END, END + 10_000]) {
    const end = desktopSplashPoint(time, stageRect, target, 900);
    assert.equal(end.x, target.x); assert.equal(end.y, target.y); assert.equal(end.size, target.size);
    assert.equal(end.angle, 360); assert.ok(end.scale > 0);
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
