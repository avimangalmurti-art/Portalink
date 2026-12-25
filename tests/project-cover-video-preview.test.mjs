import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const same = (left, right) => left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index]));

/** Runs the actual cover components with committed refs and native media events.
 * This controls the media clock; it does not establish browser decoding behavior. */
function harness(component, initial = {}, { frames = true, blocked = false, canvasAvailable = true } = {}) {
  const props = { sources: ['/compatible.mp4', '/original.mov'], fit: 'cover', showFirstFrame: false, previewSeconds: 5, ...initial };
  const slots = [], elements = [], observers = [], resizes = [], documentListeners = new Map(), timers = new Map();
  let cursor = 0, dirty = true, mounted = true, tree, effects, native, canvas, nextFrame = 0, nextTimer = 0;
  const document = { visibilityState: 'visible', timeline: { currentTime: 100 }, addEventListener: (name, fn) => documentListeners.set(name, fn), removeEventListener: name => documentListeners.delete(name) };
  const react = { ...React, lazy: () => () => null,
    useRef(value) { return slots[cursor++] ??= { current: value }; },
    useState(value) {
      const index = cursor++, slot = slots[index] ??= { value: typeof value === 'function' ? value() : value };
      return [slot.value, update => {
        if (!mounted) return;
        const next = typeof update === 'function' ? update(slot.value) : update;
        if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
      }];
    },
    useEffect(fn, dependencies) {
      const index = cursor++, previous = slots[index];
      if (same(previous?.dependencies, dependencies)) return;
      const slot = { dependencies }; slots[index] = slot;
      effects.push({ previous, slot, fn });
    },
  };
  const exports = {};
  const source = readFileSync(new URL('../src/components/media/ProjectCover.tsx', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source + '\nexports.PlayingCoverVideo=PlayingCoverVideo;exports.VisibleCoverVideo=VisibleCoverVideo;', { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText, { exports, document,
    window: { devicePixelRatio: 2, setTimeout(fn, delay) { timers.set(++nextTimer, { fn, delay }); return nextTimer; }, clearTimeout(id) { timers.delete(id); } },
    ResizeObserver: class { constructor(callback) { this.callback = callback; resizes.push(this); } observe(host) { this.host = host; } disconnect() { this.closed = true; } },
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe(host) { this.host = host; }
      disconnect() { this.closed = true; }
    },
    require(name) {
      if (name === 'react') return react;
      if (name === 'lucide-react') return { FileIcon: 'file-icon' };
      if (name.endsWith('/ResponsiveImage')) return { ResponsiveImage: 'responsive-image' };
      if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon: 'interface-icon' };
      if (name.endsWith('/coverFrame')) return { normalizeProjectCoverFrame: value => value };
      if (name.endsWith('/coverThumbnailSources')) return { coverThumbnailSources: value => value ? { src: '/poster.webp' } : undefined };
      if (name.endsWith('/mediaUrlCache')) return { signedProjectImagePath: () => null };
      if (name === './DesktopCatalogueCoverImage') return { DesktopCatalogueCoverImage: 'catalogue-cover' };
      assert.fail(`Unexpected cover dependency: ${name}`);
    },
  });
  function detach() {
    if (!native) return;
    native.ref.current = null; native.node.connected = false; native = null;
  }
  function commit(element) {
    if (!element || element.key !== native?.key) detach();
    if (!element) return;
    if (!native) {
      const listeners = new Map(), callbacks = new Map();
      const node = { currentTime: 0, duration: 20, videoWidth: 1920, videoHeight: 1080, readyState: 4, playbackRate: 1, ended: false, paused: true, playCalls: 0, pauseCalls: 0, connected: true, listeners, callbacks,
        addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name),
        play() { this.playCalls++; assert.equal(this.muted, true); assert.equal(this.defaultMuted, true); if (blocked) return Promise.reject(new Error('NotAllowedError')); this.paused = false; this.ended = false; return Promise.resolve(); },
        pause() { this.pauseCalls++; this.paused = true; },
        ...(frames ? { requestVideoFrameCallback(fn) { callbacks.set(++nextFrame, fn); return nextFrame; }, cancelVideoFrameCallback(id) { callbacks.delete(id); } } : {}),
      };
      elements.push(node); native = { key: element.key, node, ref: element.ref };
    }
    native.node.props = element.props; element.ref.current = native.node;
  }
  function detachCanvas() { if (canvas) { canvas.ref.current = null; canvas.node.connected = false; canvas = null; } }
  function commitCanvas(element) {
    if (!element || canvas?.key !== element.key) detachCanvas();
    if (!element) return;
    if (!canvas) {
      const node = { connected: true, width: 300, height: 150, box: { width: 400, height: 225 }, dataset: {}, draws: [],
        getBoundingClientRect() { return this.box; },
        getContext() { return canvasAvailable ? { drawImage: (video, ...size) => node.draws.push({ time: video.currentTime, size }) } : null; },
      };
      canvas = { key: element.key, ref: element.ref, node };
    }
    canvas.node.props = element.props; element.ref.current = canvas.node;
  }
  function flush() {
    for (let pass = 0; mounted && dirty && pass < 15; pass++) {
      dirty = false; cursor = 0; effects = [];
      tree = exports[component](props);
      effects.forEach(effect => effect.previous?.cleanup?.());
      if (component === 'PlayingCoverVideo') { commit(nodes(tree).find(node => node.type === 'video')); commitCanvas(nodes(tree).find(node => node.type === 'canvas')); }
      else for (const element of nodes(tree)) if (element.ref) element.ref.current ??= {};
      effects.forEach(effect => { effect.slot.cleanup = effect.fn(); });
    }
    assert.equal(mounted && dirty, false, 'The cover must settle');
    return tree;
  }
  const api = { props, elements, observers, resizes, document, documentListeners, timers,
    get tree() { return tree; }, get video() { return native?.node; },
    get canvas() { return canvas?.node; }, get opacity() { return api.video?.props.style.opacity; },
    update(changes) { Object.assign(props, changes); dirty = true; return flush(); },
    emit(type, node = api.video) {
      node.listeners.get(type)?.();
      const event = { currentTarget: node, target: node };
      node.props[{ error: 'onError', playing: 'onPlaying', pause: 'onPause', loadeddata: 'onLoadedData' }[type]]?.(event);
      return flush();
    },
    frame(time, node = api.video) { node.currentTime = time; const batch = [...node.callbacks.values()]; node.callbacks.clear(); batch.forEach(fn => fn(0, { mediaTime: time })); return flush(); },
    runDeadlines() { const batch = [...timers.values()]; timers.clear(); batch.forEach(timer => timer.fn()); return flush(); },
    resize(box) { Object.assign(api.canvas.box, box); resizes.filter(observer => !observer.closed).forEach(observer => observer.callback()); },
    intersect(visible) { observers.at(-1).callback([{ isIntersecting: visible, intersectionRatio: visible ? 1 : 0 }]); return flush(); },
    visibility(state) { document.visibilityState = state; documentListeners.get('visibilitychange')?.(); return flush(); },
    unmount() { if (!mounted) return; mounted = false; slots.forEach(slot => slot?.cleanup?.()); detach(); detachCanvas(); },
  };
  flush(); return api;
}

test('capped covers stay muted and loop the opening five seconds from the native media clock', t => {
  const h = harness('PlayingCoverVideo'); t.after(() => h.unmount());
  const video = h.video;
  assert.equal(video.props.preload, 'metadata'); assert.equal(video.props.playsInline, true); assert.equal(video.props.loop, true);
  assert.equal(video.props.muted, true); assert.equal(video.props.controls, undefined); assert.equal(video.props.style.opacity, 0);
  h.emit('playing'); assert.equal(h.video.props.style.opacity, 0); assert.equal(h.canvas.draws.length, 0);
  h.frame(4.99); assert.equal(video.currentTime, 4.99); assert.equal(video.playCalls, 1); assert.equal(h.canvas.dataset.lastDrawnTime, '4.99');
  h.frame(5.01); assert.equal(video.currentTime, 0); assert.equal(video.playCalls, 2);
  h.frame(5); assert.equal(video.currentTime, 0); assert.equal(video.playCalls, 3);
});

test('late native or frame clocks cannot paint beyond the opening segment, preserving the last valid frame', async () => {
  const h = harness('PlayingCoverVideo'), video = h.video;
  await Promise.resolve();
  h.frame(4.8); const drawn = h.canvas.draws.length;
  assert.equal(h.canvas.dataset.lastDrawnTime, '4.8'); assert.equal(h.opacity, 0);
  video.currentTime = 5.49;
  for (const callback of [...video.callbacks.values()]) callback(0, { mediaTime: 4.9 });
  assert.equal(h.canvas.draws.length, drawn, 'A stale pre-boundary callback cannot draw an already advanced native frame');
  assert.equal(h.canvas.dataset.lastDrawnTime, '4.8');
  h.emit('timeupdate'); assert.equal(video.currentTime, 0); assert.equal(h.canvas.draws.length, drawn);
  video.currentTime = 1;
  for (const callback of [...video.callbacks.values()]) callback(0, { mediaTime: 5.1 });
  assert.equal(h.canvas.draws.length, drawn, 'Both clocks must be inside the segment');
  video.currentTime = 0; video.seeking = true; h.emit('seeked'); assert.equal(h.canvas.draws.length, drawn);
  video.seeking = false; h.emit('seeked'); h.frame(0); assert.equal(h.canvas.dataset.lastDrawnTime, '0');
  h.unmount(); assert.ok(h.resizes.every(observer => observer.closed));
});

test('missing canvas support retains the poster and uncapped media keeps its native display', t => {
  const h = harness('PlayingCoverVideo', {}, { canvasAvailable: false }); t.after(() => h.unmount());
  h.emit('playing'); assert.equal(h.opacity, 0); assert.equal(h.canvas.draws.length, 0);
  const full = harness('PlayingCoverVideo', { previewSeconds: undefined }); t.after(() => full.unmount());
  full.emit('playing'); assert.equal(full.opacity, 1); assert.equal(full.video.props.autoPlay, true);
  assert.equal(full.canvas, undefined);
});

test('canvas sizing follows displayed dimensions and DPR with an800px limit, without clearing valid art after the endpoint', t => {
  const h = harness('PlayingCoverVideo', {}, { frames: false }); t.after(() => h.unmount());
  h.emit('playing'); assert.equal(h.canvas.width, 800); assert.equal(h.canvas.height, 450);
  h.resize({ width: 120, height: 67.5 }); assert.equal(h.canvas.width, 240); assert.equal(h.canvas.height, 135);
  h.resize({ width: 2000, height: 1125 }); assert.equal(h.canvas.width, 800); assert.equal(h.canvas.height, 450);
  const count = h.canvas.draws.length;
  h.video.currentTime = 5.5; h.resize({ width: 120, height: 67.5 });
  assert.equal(h.canvas.width, 800); assert.equal(h.canvas.height, 450); assert.equal(h.canvas.draws.length, count);
});

test('capped sources add only a native temporal fragment and preserve every signed request byte', t => {
  const signed = 'https://media.example.invalid/video.mp4?token=synthetic%2Fvalue&download=0';
  const sources = [signed + '#t=10,20'];
  const h = harness('PlayingCoverVideo', { sources }); t.after(() => h.unmount());
  assert.equal(h.video.props.src, signed + '#t=0,5');
  assert.equal(sources[0], signed + '#t=10,20', 'No source or stored attachment is rewritten');
  const full = harness('PlayingCoverVideo', { sources, previewSeconds: undefined }); t.after(() => full.unmount());
  assert.equal(full.video.props.src, sources[0], 'Uncapped callers retain their exact full source');
});

test('the opening deadline loops without waiting for a frame or coarse timeupdate and follows buffering and rate changes', async () => {
  const h = harness('PlayingCoverVideo'), video = h.video;
  await Promise.resolve();
  assert.equal([...h.timers.values()][0].delay, 5000);
  video.currentTime = 5; h.runDeadlines();
  assert.equal(video.currentTime, 0); assert.equal(video.playCalls, 2);
  video.currentTime = 2; h.emit('waiting'); assert.equal(h.timers.size, 0);
  h.emit('playing'); assert.equal([...h.timers.values()][0].delay, 3000);
  video.playbackRate = 2; h.emit('ratechange'); assert.equal([...h.timers.values()][0].delay, 1500);
  video.paused = true; h.emit('pause'); assert.equal(h.timers.size, 0); assert.equal(video.playCalls, 2, 'An early native pause does not restart playback');
  video.currentTime = 5; h.emit('pause'); assert.equal(video.currentTime, 0); assert.equal(video.playCalls, 3, 'A fragment-end pause rewinds before playing again');
  await Promise.resolve();
  const stale = [...h.timers.values()][0].fn;
  h.unmount(); assert.equal(h.timers.size, 0); stale(); assert.equal(video.playCalls, 3); assert.equal(h.timers.size, 0);
});

test('short clips loop at their natural end and timeupdate provides a non-frame-callback fallback', t => {
  const h = harness('PlayingCoverVideo', {}, { frames: false }); t.after(() => h.unmount());
  const video = h.video; video.duration = 2;
  video.currentTime = 1.9; h.emit('timeupdate'); assert.equal(video.currentTime, 1.9);
  video.currentTime = 2; video.ended = true; h.emit('ended'); assert.equal(video.currentTime, 0); assert.equal(video.playCalls, 2);
  video.duration = 12; video.currentTime = 5.1; h.emit('timeupdate'); assert.equal(video.currentTime, 0);
});

test('unbounded callers retain full-loop preload and do not acquire segment listeners', t => {
  const h = harness('PlayingCoverVideo', { previewSeconds: undefined }); t.after(() => h.unmount());
  const video = h.video;
  assert.equal(video.props.preload, 'auto'); assert.equal(video.props.loop, true);
  assert.equal(video.listeners.size, 0); assert.equal(video.callbacks.size, 0);
  video.currentTime = 9; h.emit('timeupdate'); assert.equal(video.currentTime, 9);
});

test('source errors fall back once, while stale old events and frame callbacks cannot restart retired media', t => {
  const h = harness('PlayingCoverVideo'); t.after(() => h.unmount());
  const old = h.video, oldCanvas = h.canvas, staleFrame = [...old.callbacks.values()][0];
  h.frame(1); const oldDraws = oldCanvas.draws.length;
  h.emit('playing'); h.emit('error');
  assert.notEqual(h.video, old); assert.equal(h.video.props.src, '/original.mov#t=0,5'); assert.equal(h.video.props.style.opacity, 0);
  assert.notEqual(h.canvas, oldCanvas); assert.equal(oldCanvas.connected, false); assert.equal(h.canvas.draws.length, 0);
  assert.equal(h.resizes[0].closed, true);
  assert.equal(old.paused, true); assert.equal(old.callbacks.size, 0); assert.equal(old.listeners.size, 0);
  staleFrame(0, { mediaTime: 6 }); h.emit('error', old);
  assert.equal(oldCanvas.draws.length, oldDraws); assert.equal(h.canvas.draws.length, 0);
  assert.equal(h.video.props.src, '/original.mov#t=0,5'); assert.equal(old.playCalls, 1);
  const last = h.video; h.emit('error'); assert.equal(h.video, undefined); assert.equal(last.paused, true);
});

test('blocked autoplay keeps the poster visible and unmount cancels every media callback', async () => {
  const h = harness('PlayingCoverVideo', {}, { blocked: true });
  const video = h.video; await Promise.resolve();
  assert.equal(video.props.style.opacity, 0);
  const stale = [...video.callbacks.values()][0]; h.unmount();
  assert.equal(video.paused, true); assert.equal(video.callbacks.size, 0); assert.equal(video.listeners.size, 0);
  stale(0, { mediaTime: 7 }); assert.equal(video.playCalls, 1);
});

test('video elements exist only for intersecting covers in a visible document and observers clean up', () => {
  const h = harness('VisibleCoverVideo');
  const playing = () => nodes(h.tree).find(node => node.type?.name === 'PlayingCoverVideo');
  assert.equal(playing(), undefined);
  h.intersect(true); assert.ok(playing()); assert.equal(playing().props.previewSeconds, 5);
  h.visibility('hidden'); assert.equal(playing(), undefined);
  h.visibility('visible'); assert.ok(playing());
  h.intersect(false); assert.equal(playing(), undefined);
  h.unmount(); assert.equal(h.observers[0].closed, true); assert.equal(h.documentListeners.size, 0);
});

test('the stored poster remains beneath an authorized capped player and unavailable sources never fall through to original video', t => {
  const h = harness('ProjectCover', { source: '/original.mov', thumbnail: { variants: [] }, alt: 'Work', kind: 'video', autoplaySources: ['/compatible.mp4'] }); t.after(() => h.unmount());
  assert.ok(nodes(h.tree).find(node => node.type === 'responsive-image'));
  const overlay = nodes(h.tree).find(node => node.type?.name === 'VisibleCoverVideo');
  assert.equal(overlay.props.previewSeconds, 5); assert.equal(overlay.props.showFirstFrame, false);
  nodes(h.tree).find(node => node.type === 'responsive-image').props.onError(); h.update({});
  assert.equal(nodes(h.tree).find(node => node.type?.name === 'VisibleCoverVideo').props.showFirstFrame, true, 'A failed poster allows the authorized video first frame as fallback');
  h.update({ source: '/refreshed.mov' });
  h.update({ autoplaySources: [] });
  assert.ok(nodes(h.tree).find(node => node.type === 'responsive-image'));
  assert.equal(nodes(h.tree).some(node => node.type === 'video' || node.type?.name === 'VisibleCoverVideo'), false);
  h.update({ thumbnail: undefined });
  assert.ok(nodes(h.tree).find(node => node.props['data-project-cover-placeholder'] !== undefined));
  assert.equal(nodes(h.tree).some(node => node.type === 'video'), false);
});

test('global and city Explore opt both presentations into video covers while retained MOBILE screens pause', () => {
  const source = ts.createSourceFile('HomeFeed.tsx', readFileSync(new URL('../src/components/home/HomeFeed.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let cells;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'cells') cells = node.initializer.getText(source);
    ts.forEachChild(node, visit);
  };
  visit(source); assert.ok(cells);
  for (const isMobile of [false, true]) for (const screenActive of [false, true]) for (const locationId of [undefined, 'city']) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule('exports.cells=' + cells, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText, {
      exports, React, ProjectFeedCard: 'feed-card', displayedProjects: [{ project: { id: 'project' }, creator: { id: 'creator' } }], isMobile, screenActive, locationId,
      isAuthenticated: false, viewerProfileId: null, startupPending: false, scrollRestored: true,
      onOpenProject() {}, onOpenCreator() {}, onWarmCreator() {},
    });
    assert.equal(exports.cells.length, 1);
    assert.equal(exports.cells[0].key, 'project', 'Video policy is applied to the displayed search results');
    assert.equal(exports.cells[0].content.props.videoCoverAutoplay, !isMobile || screenActive ? 'active' : 'paused');
    assert.equal(exports.cells[0].content.props.showCoverLoading, isMobile && !locationId);
  }
});
