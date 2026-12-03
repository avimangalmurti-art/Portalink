import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const media = sourceModule('src/components/ui/mobileSplashMedia.ts');
const phaseMedia = sourceModule('src/components/ui/mobileAboutSplashMedia.ts');
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const byType = (tree, type) => nodes(tree).find(node => node.type === type);
const videoNode = (tree, phase) => nodes(tree).find(node => node.props['data-about-phase'] === phase);
function events() {
  const listeners = new Map();
  return { listeners,
    addEventListener(type, callback) { const set = listeners.get(type) ?? new Set(); set.add(callback); listeners.set(type, set); },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); if (!listeners.get(type)?.size) listeners.delete(type); },
    emit(type) { for (const callback of [...listeners.get(type) ?? []]) callback({ type, currentTarget: this }); },
  };
}
function harness({ loading = true, theme = 'light', reduced: initialReduced = false, nativeFrames = true, posterCached = true, ready = true, playResult, throwPlayResult, ...options } = {}) {
  const slots = [], frames = new Map(), animation = new Map(), timers = new Map(), focus = [], seeks = [];
  let cursor = 0, now = 0, id = 0, mounted = true, dirty = false, completed = 0, removed = 0, reduced = initialReduced;
  let effects = [], layouts = [];
  const document = { ...events(), hidden: false, documentElement: { dataset: { appearance: theme } }, getElementById: () => ({ remove() { removed++; } }) };
  const makeVideo = phase => {
    let time = 0;
    return { ...events(), phase, paused: true, seeking: false, ended: false, error: null, readyState: ready ? 2 : 0,
      plays: 0, pauses: 0, duration: (phase === 'hold' ? 16 : 14) / 30, videoWidth: ready ? 1152 : 0, videoHeight: ready ? 1704 : 0,
      get currentTime() { return time; }, set currentTime(value) { time = value; seeks.push({ phase, value }); },
      advanceNative(seconds) { time = this.loop ? (time + seconds) % this.duration : Math.min(this.duration, time + seconds); },
      setNativeTime(value) { time = value; },
      play() { this.plays++; const setting = phase === 'throw' ? throwPlayResult : playResult; const result = typeof setting === 'function' ? setting() : setting; if (!result || result.state !== 'blocked') this.paused = false; return result?.promise; },
      pause() { this.pauses++; this.paused = true; }, setAttribute() {},
      ...(nativeFrames ? { requestVideoFrameCallback(callback) { const key = ++id; callback.native = this; frames.set(key, callback); return key; }, cancelVideoFrameCallback(key) { frames.delete(key); } } : {}),
    };
  };
  const hold = makeVideo('hold'), throwing = makeVideo('throw'), poster = { complete: posterCached, naturalWidth: posterCached ? 1152 : 0 };
  const window = {
    setTimeout(callback, delay) { const key = ++id; timers.set(key, { callback, due: now + delay }); return key; }, clearTimeout(key) { timers.delete(key); },
    requestAnimationFrame(callback) { const key = ++id; animation.set(key, callback); return key; }, cancelAnimationFrame(key) { animation.delete(key); },
  };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (queue, callback, deps) => { const index = cursor++, prior = slots[index]; if (same(prior?.deps, deps)) return; const slot = { deps }; slots[index] = slot; queue.push(() => { prior?.cleanup?.(); slot.cleanup = callback(); }); };
  const react = { ...React,
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useState(initial) { const index = cursor++, slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slot.value, next => { if (!mounted) return; const value = typeof next === 'function' ? next(slot.value) : next; if (!Object.is(value, slot.value)) { slot.value = value; dirty = true; } }]; },
    useCallback(callback, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { callback, deps }; return slots[index].callback; },
    useEffect(callback, deps) { effect(effects, callback, deps); }, useLayoutEffect(callback, deps) { effect(layouts, callback, deps); },
  };
  const { MobileAboutSplash } = sourceModule('src/components/ui/MobileAboutSplash.tsx', {
    react, 'framer-motion': { useReducedMotion: () => reduced }, './mobileSplashMedia': media, './mobileAboutSplashMedia': phaseMedia, './mobile-about-splash.css': {},
    '../../hooks/useModalFocus': { useModalFocus(enabled) { focus.push(enabled); } },
  }, { document, window, performance: { now: () => now } });
  const props = { loading, hidden: false, onComplete: () => completed++, ...options };
  const api = { hold, throwing, poster, document, frames, animation, timers, focus, seeks,
    get completed() { return completed; }, get removed() { return removed; },
    render(changes = {}) {
      Object.assign(props, changes);
      for (let attempt = 0; attempt < 20; attempt++) {
        cursor = 0; dirty = false; effects = []; layouts = [];
        const tree = MobileAboutSplash(props); tree.ref.current = {};
        videoNode(tree, 'hold').ref.current = hold; videoNode(tree, 'throw').ref.current = throwing; byType(tree, 'img').ref.current = poster;
        layouts.forEach(run => run()); effects.forEach(run => run()); if (!dirty) return tree;
      }
      throw new Error('Splash render did not settle');
    },
    mediaAt(time, { presented = true, phase = throwing.plays ? 'throw' : 'hold' } = {}) {
      const native = phase === 'hold' ? hold : throwing; native.setNativeTime(time);
      if (presented && nativeFrames) { const pending = [...frames.entries()].filter(([, callback]) => callback.native === native); pending.forEach(([key]) => frames.delete(key)); pending.forEach(([, callback]) => callback(now, { mediaTime: time })); }
      else native.emit('timeupdate');
      return api.render();
    },
    endThrow() { throwing.setNativeTime(throwing.duration); throwing.ended = true; throwing.emit('ended'); return api.render(); },
    frameAfter(ms) { now += ms; const pending = [...animation.values()]; animation.clear(); pending.forEach(callback => callback(now)); return api.render(); },
    advance(ms) { const end = now + ms; for (;;) { const next = [...timers.entries()].filter(([, t]) => t.due <= end).sort((a, b) => a[1].due - b[1].due)[0]; if (!next) break; timers.delete(next[0]); now = next[1].due; next[1].callback(); } now = end; return api.render(); },
    visibility(hidden) { document.hidden = hidden; document.emit('visibilitychange'); return api.render(); },
    setReduced(value) { reduced = value; return api.render(); },
    cleanup() { mounted = false; for (const slot of slots) slot?.cleanup?.(); },
  };
  return api;
}
function mp4Facts(bytes) {
  const result = {};
  function walk(start, end) {
    for (let at = start; at + 8 <= end;) {
      const size = bytes.readUInt32BE(at), kind = bytes.toString('ascii', at + 4, at + 8), data = at + 8;
      assert.ok(size >= 8 && at + size <= end);
      if (kind === 'tkhd') { result.width = bytes.readUInt32BE(at + size - 8) / 65536; result.height = bytes.readUInt32BE(at + size - 4) / 65536; }
      if (kind === 'mdhd') { assert.equal(bytes[data], 0); result.duration = bytes.readUInt32BE(data + 16) / bytes.readUInt32BE(data + 12); }
      if (kind === 'stts') { let samples = 0; for (let i = 0; i < bytes.readUInt32BE(data + 4); i++) samples += bytes.readUInt32BE(data + 8 + i * 8); result.frames = samples; }
      if (['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(kind)) walk(data, at + size);
      at += size;
    }
  }
  walk(0, bytes.length); return result;
}

test('phase sources are actual HQ16-frame hold and14-frame throw files with content-addressed URLs; originals stay unchanged', () => {
  for (const theme of ['light', 'dark']) for (const phase of ['hold', 'throw']) {
    const url = phaseMedia.MOBILE_ABOUT_PHASE_MEDIA[theme][phase], bytes = readFileSync(new URL('../public' + url, import.meta.url));
    const facts = mp4Facts(bytes), count = phase === 'hold' ? 16 : 14;
    assert.equal(facts.width, 1152); assert.equal(facts.height, 1704); assert.equal(facts.frames, count); assert.equal(facts.duration, count / 30);
    assert.ok(url.includes(createHash('sha256').update(bytes).digest('hex').slice(0, 8)));
  }
  for (const [theme, hash] of [['light', 'd7ee9aaa'], ['dark', '9742ce75']]) assert.ok(createHash('sha256').update(readFileSync(new URL('../public/splash-mobile-hq/' + theme + '.mp4', import.meta.url))).digest('hex').startsWith(hash));
});

test('Hello World keeps atomic themed artwork and two stable preloaded native phase elements', () => {
  for (const theme of ['light', 'dark']) {
    const h = harness({ theme }), tree = h.render(), image = byType(tree, 'img'), hold = videoNode(tree, 'hold'), throwing = videoNode(tree, 'throw');
    assert.equal(tree.props['data-theme'], theme); assert.equal(tree.props['data-presentation'], 'mobile');
    assert.equal(image.props.src, media.MOBILE_SPLASH_MEDIA[theme].poster);
    for (const [node, phase] of [[hold, 'hold'], [throwing, 'throw']]) { assert.equal(node.props.src, phaseMedia.MOBILE_ABOUT_PHASE_MEDIA[theme][phase]); assert.equal(node.props.preload, 'auto'); assert.equal(node.props.width, 1152); assert.equal(node.props.height, 1704); assert.equal(node.props.style.opacity, 0); }
    assert.equal(hold.props.loop, true); assert.equal(h.hold.loop, true); assert.equal(h.throwing.loop, false); assert.equal(h.throwing.plays, 0);
    assert.equal(nodes(tree).filter(node => node.type === 'img').length, 1); assert.equal(nodes(tree).filter(node => node.type === 'h1').length, 0);
    h.render({ loading: false }); assert.equal(videoNode(h.render(), 'hold').ref.current, h.hold); assert.equal(videoNode(h.render(), 'throw').ref.current, h.throwing); h.cleanup();
  }
  const css = readFileSync(new URL('../src/components/ui/mobile-about-splash.css', import.meta.url), 'utf8');
  assert.match(css, /width:min\(calc\(100vw - 76px\),344px,calc\(86svh \* \.676\)\)/);
  assert.match(css, /--mobile-about-canvas:#fff/); assert.match(css, /--mobile-about-canvas:#000/);
  assert.match(css, /outline:0!important/); assert.doesNotMatch(css, /filter:|mask-image|mix-blend-mode/);
});

test('a cold poster and decoded phase reveal atomically only after a real presented frame', () => {
  const stage = tree => nodes(tree).find(node => node.props.className === 'mobile-about-splash-stage');
  const h = harness({ posterCached: false, ready: false }); let tree = h.render();
  assert.equal(tree.props.style.visibility, undefined, 'The full-screen canvas cannot reveal the staged destination before artwork paints');
  assert.equal(tree.props.style.opacity, 1); assert.equal(stage(tree).props.style.visibility, 'hidden'); assert.equal(h.removed, 0);
  h.hold.readyState = 2; h.hold.videoWidth = 1152; h.hold.videoHeight = 1704; h.hold.emit('loadeddata'); tree = h.render();
  assert.equal(videoNode(tree, 'hold').props.style.opacity, 0); assert.equal(stage(tree).props.style.visibility, 'hidden');
  tree = h.mediaAt(.04); assert.equal(videoNode(tree, 'hold').props.style.opacity, 1); assert.equal(stage(tree).props.style.visibility, undefined); h.cleanup();
});

test('native holding stays safe through arbitrarily busy JavaScript and healthy repeated rotations', () => {
  const h = harness(); h.render(); h.mediaAt(.1);
  // Simulate native media advancing off-thread with no JS frame/event delivery.
  h.hold.advanceNative(30); assert.ok(h.hold.currentTime < 16 / 30); assert.equal(h.throwing.plays, 0);
  assert.equal(h.hold.loop, true); assert.equal(h.seeks.length, 0);
  for (let rotation = 0; rotation < 20; rotation++) { h.mediaAt(.1); h.frameAfter(200); const tree = h.mediaAt(.5); h.frameAfter(200); assert.equal(tree.props['data-phase'], 'spinning'); assert.equal(h.completed, 0); assert.equal(h.throwing.plays, 0); }
  assert.equal(h.seeks.length, 0, 'Native loop requires no JS seeks'); h.cleanup();
});

test('a delayed watchdog recognizes native progress before fresh frame callbacks can run', () => {
  const h = harness(); h.render(); h.mediaAt(.1);
  h.hold.advanceNative(10); h.advance(2200);
  assert.equal(h.render().props['data-phase'], 'spinning'); assert.equal(h.throwing.plays, 0); assert.equal(h.completed, 0);
  h.advance(2200); assert.equal(h.render().props['data-phase'], 'poster', 'An actually stationary native player still reaches bounded fallback'); h.cleanup();
});

test('ready finishes the rotation, starts one throw, retains held artwork until throw paint, then fades the whole frame', () => {
  const h = harness(); h.render(); h.mediaAt(.25); h.render({ loading: false });
  let tree = h.mediaAt(.49); assert.equal(tree.props['data-phase'], 'spinning'); assert.equal(h.throwing.plays, 0);
  tree = h.mediaAt(.5); assert.equal(tree.props['data-phase'], 'throw'); assert.equal(h.hold.paused, true); assert.equal(h.throwing.plays, 1);
  assert.equal(videoNode(tree, 'hold').props.style.opacity, 1); assert.equal(videoNode(tree, 'throw').props.style.opacity, 0);
  h.throwing.emit('loadeddata'); tree = h.render(); assert.equal(videoNode(tree, 'throw').props.style.opacity, 0);
  tree = h.mediaAt(.02); assert.equal(videoNode(tree, 'hold').props.style.opacity, 0); assert.equal(videoNode(tree, 'throw').props.style.opacity, 1);
  tree = h.endThrow(); assert.equal(tree.props['data-phase'], 'exiting'); assert.equal(h.throwing.paused, true);
  tree = h.frameAfter(100); assert.equal(tree.props.style.opacity, .5); assert.equal(h.completed, 0);
  tree = h.frameAfter(100); assert.equal(tree.props['data-phase'], 'complete'); assert.equal(h.completed, 1);
  assert.equal(h.frames.size, 0); assert.equal(h.animation.size, 0); assert.equal(h.timers.size, 0); h.cleanup();
});

test('default-ready opening still shows the complete first held rotation', () => {
  const h = harness({ loading: false }); h.render();
  assert.equal(h.mediaAt(.49).props['data-phase'], 'spinning'); assert.equal(h.throwing.plays, 0);
  assert.equal(h.mediaAt(.5).props['data-phase'], 'throw'); h.mediaAt(.1); h.endThrow(); h.frameAfter(200); assert.equal(h.completed, 1); h.cleanup();
});

test('a native rotation wrap releases once even when its last presented frame callback was dropped', () => {
  const h = harness({ loading: false }); h.render();
  assert.equal(h.mediaAt(14 / 30).props['data-phase'], 'spinning'); assert.equal(h.throwing.plays, 0);
  assert.equal(h.mediaAt(1 / 30).props['data-phase'], 'throw'); assert.equal(h.throwing.plays, 1);
  h.mediaAt(.1); h.endThrow(); h.frameAfter(200); assert.equal(h.completed, 1); h.cleanup();
});

test('readiness regression during throw/exit retires it and later fades only the poster without replay', () => {
  for (const inExit of [false, true]) {
    const h = harness({ loading: false }); h.render(); h.mediaAt(.5); h.mediaAt(.1); if (inExit) { h.endThrow(); h.frameAfter(70); }
    let tree = h.render({ loading: true }); assert.equal(tree.props['data-phase'], 'poster'); assert.equal(tree.props.style.opacity, 1);
    assert.equal(videoNode(tree, 'hold').props.style.opacity, 0); assert.equal(videoNode(tree, 'throw').props.style.opacity, 0);
    h.advance(20_000); assert.equal(h.completed, 0); const plays = h.throwing.plays;
    tree = h.render({ loading: false }); assert.equal(tree.props['data-phase'], 'exiting'); h.frameAfter(200); assert.equal(h.completed, 1); assert.equal(h.throwing.plays, plays); h.cleanup();
  }
});

test('queued holding callbacks cannot reveal old media or terminate the selected throw', () => {
  const h = harness({ loading: false }); h.render(); h.mediaAt(.4);
  const staleFrame = [...h.frames.values()][0], staleRAF = [...h.animation.values()][0], staleHoldEnd = [...h.hold.listeners.get('ended')][0];
  h.mediaAt(.5); h.mediaAt(.1); staleFrame(100, { mediaTime: 10 }); staleRAF(100); staleHoldEnd({ currentTarget: h.hold });
  let tree = h.render(); assert.equal(tree.props['data-phase'], 'throw'); assert.equal(videoNode(tree, 'throw').props.style.opacity, 1); assert.equal(h.completed, 0);
  h.endThrow(); h.frameAfter(200); assert.equal(h.completed, 1); h.cleanup();
});

test('motion-preference changes while backgrounded cannot restart a throw', () => {
  const h = harness({ loading: false }); h.render(); h.mediaAt(.5); h.visibility(true); h.setReduced(true); h.setReduced(false); assert.equal(h.completed, 0);
  const plays = h.throwing.plays; h.visibility(false); assert.equal(h.render().props['data-phase'], 'exiting'); h.frameAfter(200); assert.equal(h.completed, 1); assert.equal(h.throwing.plays, plays); h.cleanup();
});

test('native load failure/stall/autoplay rejection uses only the correct poster and waits for readiness', async () => {
  for (const mode of ['error', 'load-timeout', 'stall', 'blocked']) {
    const h = harness({ ready: mode !== 'load-timeout', ...(mode === 'blocked' ? { playResult: () => ({ state: 'blocked', promise: Promise.reject(new Error('NotAllowedError')) }) } : {}) }); h.render();
    if (mode === 'blocked') { await Promise.resolve(); await Promise.resolve(); } else if (mode === 'error') { h.hold.error = { code: 3 }; h.hold.emit('error'); } else if (mode === 'load-timeout') h.advance(4000); else { h.mediaAt(.1); h.hold.emit('stalled'); h.advance(2200); }
    const tree = h.render(); assert.equal(tree.props['data-phase'], 'poster', mode); assert.equal(videoNode(tree, 'hold').props.style.opacity, 0); assert.equal(h.throwing.plays, 0);
    h.advance(10_000); assert.equal(h.completed, 0); h.render({ loading: false }); h.frameAfter(200); assert.equal(h.completed, 1); h.cleanup();
  }
});

test('a blocked or stalled throw releases safely to the poster without replaying either native clip', async () => {
  for (const mode of ['blocked', 'stall']) {
    const h = harness({ loading: false, ...(mode === 'blocked' ? { throwPlayResult: () => ({ state: 'blocked', promise: Promise.reject(new Error('NotAllowedError')) }) } : {}) }); h.render(); h.mediaAt(.5);
    if (mode === 'blocked') { await Promise.resolve(); await Promise.resolve(); } else h.advance(4000);
    const tree = h.render(); assert.equal(tree.props['data-phase'], 'exiting'); assert.equal(videoNode(tree, 'hold').props.style.opacity, 0); assert.equal(videoNode(tree, 'throw').props.style.opacity, 0);
    h.frameAfter(200); assert.equal(h.completed, 1); assert.equal(h.hold.plays, 1); assert.equal(h.throwing.plays, 1); h.cleanup();
  }
});

test('natural throw completion wins over a delayed watchdog without replacing the final presented artwork', () => {
  const h = harness({ loading: false }); h.render(); h.mediaAt(.5); h.mediaAt(.2);
  h.throwing.setNativeTime(h.throwing.duration); h.throwing.ended = true; h.throwing.paused = true; h.advance(2200);
  const tree = h.render(); assert.equal(tree.props['data-phase'], 'exiting'); assert.equal(videoNode(tree, 'throw').props.style.opacity, 1);
  h.frameAfter(200); assert.equal(h.completed, 1); h.cleanup();
});

test('reduced motion keeps atomic poster until readiness, and hidden handoff may bypass motion', () => {
  const h = harness({ reduced: true }); assert.equal(h.render().props['data-phase'], 'poster'); assert.equal(h.hold.plays, 0); assert.equal(h.throwing.plays, 0);
  h.advance(30_000); assert.equal(h.completed, 0); h.render({ loading: false }); assert.equal(h.completed, 1); h.cleanup();
  const hidden = harness(); hidden.render(); hidden.render({ hidden: true }); assert.equal(hidden.completed, 1); hidden.cleanup();
});

test('background time consumes neither initial timeout nor a partially completed fade', () => {
  const h = harness({ ready: false }); h.render(); h.advance(900); h.visibility(true); h.advance(30_000); assert.equal(h.completed, 0); assert.equal(h.timers.size, 0);
  h.visibility(false); h.advance(3099); assert.equal(h.render().props['data-phase'], 'spinning'); h.advance(1); assert.equal(h.render().props['data-phase'], 'poster');
  h.render({ loading: false }); h.frameAfter(80); h.visibility(true); h.frameAfter(10_000); assert.equal(h.completed, 0);
  h.visibility(false); h.frameAfter(119); assert.equal(h.completed, 0); h.frameAfter(1); assert.equal(h.completed, 1); h.cleanup();
});

test('RAF fallback provides two paint opportunities before either native phase appears', () => {
  const h = harness({ nativeFrames: false, loading: false }); let tree = h.render();
  tree = h.frameAfter(16); assert.equal(videoNode(tree, 'hold').props.style.opacity, 0);
  tree = h.frameAfter(16); assert.equal(videoNode(tree, 'hold').props.style.opacity, 1);
  h.mediaAt(.5, { presented: false }); tree = h.frameAfter(16); assert.equal(tree.props['data-phase'], 'throw');
  tree = h.frameAfter(16); assert.equal(videoNode(tree, 'throw').props.style.opacity, 0);
  tree = h.frameAfter(16); assert.equal(videoNode(tree, 'throw').props.style.opacity, 1); h.endThrow(); h.frameAfter(200); assert.equal(h.completed, 1); h.cleanup();
});

test('cleanup retires both elements and all late native, frame and promise callbacks; completion uses latest owner once', async () => {
  let resolvePlay; const h = harness({ playResult: () => ({ promise: new Promise(resolve => { resolvePlay = resolve; }) }) }); h.render();
  const queuedFrame = [...h.frames.values()][0], staleError = [...h.hold.listeners.get('error')][0]; h.cleanup(); resolvePlay(); await Promise.resolve(); queuedFrame?.(100, { mediaTime: .5 }); staleError({ currentTarget: h.hold });
  assert.equal(h.completed, 0); assert.equal(h.hold.paused, true); assert.equal(h.throwing.paused, true); assert.equal(h.hold.listeners.size, 0); assert.equal(h.throwing.listeners.size, 0); assert.equal(h.document.listeners.size, 0);
  assert.equal(h.frames.size, 0); assert.equal(h.animation.size, 0); assert.equal(h.timers.size, 0);
  const latest = harness({ loading: false }); let calls = 0; latest.render(); latest.render({ onComplete: () => calls++ }); latest.mediaAt(.5); latest.mediaAt(.1); latest.endThrow(); latest.frameAfter(200); latest.endThrow();
  assert.equal(calls, 1); assert.equal(latest.completed, 0); latest.cleanup();
});
