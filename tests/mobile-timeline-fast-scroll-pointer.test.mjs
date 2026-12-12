import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

function events() {
  const listeners = new Map();
  return {
    addEventListener(type, callback, options) { if (!listeners.has(type)) listeners.set(type, new Map()); listeners.get(type).set(callback, options); },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    emit(type, extra = {}) { for (const callback of [...listeners.get(type)?.keys() ?? []]) callback({ type, target: this, ...extra }); },
    count() { return [...listeners.values()].reduce((sum, handlers) => sum + handlers.size, 0); },
  };
}

test('the complete Timeline touch target stays beyond a nonzero left safe area', () => {
  const f = fixture({ nested: false });
  f.shell.style.getPropertyValue = key => key === '--safe-area-left' ? '44px' : '0px';
  assert.equal(f.tree.props.style.left, 60, 'The rail starts16px inside the safe content area.');
  assert.equal(f.tree.props['aria-controls'], 'fixture-timeline');
  f.dispose();
});

/** The actual component owns handlers/effects; this DOM models only layout,
 * pointer capture and native scroll events. No controller behavior is copied. */
function fixture({ nested = true, presentation = 'mobile', screenActive = true, parentRefAttachAfterChildLayout = false, ...initial } = {}) {
  let document, window, scrollOwner;
  const writes = [], captures = [], releases = [], availability = [], observers = [], frames = new Map(), styleWrites = [], queries = [];
  const slots = [];
  let cursor = 0, dirty = true, layoutEffects = [], effects = [], tree, nextFrame = 0, disposed = false;
  let parentRefsAttached = !parentRefAttachAfterChildLayout;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (callback, deps, queue) => {
    const index = cursor++;
    if (!same(slots[index]?.deps, deps)) {
      const previous = slots[index]; slots[index] = { deps };
      queue.push(() => { previous?.cleanup?.(); slots[index].cleanup = callback(); });
    }
  };
  const react = { ...React,
    useState(initial) { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slots[index].value, next => { const value = typeof next === 'function' ? next(slots[index].value) : next; if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }]; },
    useRef(value) { const index = cursor++; slots[index] ??= { current: value }; return slots[index]; },
    useEffect(callback, deps) { effect(callback, deps, effects); },
    useLayoutEffect(callback, deps) { effect(callback, deps, layoutEffects); },
  };

  class Element {
    constructor({ parent = null, top = 0, bottom = 912, left = 0, right = 420, moving = false, style = {}, ...attributes } = {}) {
      Object.assign(this, events(), { parentElement: parent, bounds: { top, bottom, left, right }, moving, isConnected: true,
        hidden: false, blocked: false, tagName: 'DIV', scrollTop: 0, scrollHeight: bottom - top,
        clientHeight: bottom - top, clientWidth: right - left, id: '', ...attributes });
      const declarations = new Map();
      this.style = { overflowY: 'visible', visibility: 'visible', display: 'block',
        getPropertyValue: key => declarations.get(key) ?? (key === '--safe-area-bottom' ? '0px' : ''),
        setProperty: (key, value) => { declarations.set(key, String(value)); styleWrites.push({ target: this, key, value: String(value) }); },
        removeProperty: key => { const previous = declarations.get(key) ?? ''; declarations.delete(key); styleWrites.push({ target: this, key, value: null }); return previous; },
        ...style };
      this.captured = new Set();
    }
    getBoundingClientRect() { const delta = this.moving ? scrollOwner.scrollTop : 0; return { ...this.bounds, top: this.bounds.top - delta, bottom: this.bounds.bottom - delta, width: this.bounds.right - this.bounds.left, height: this.bounds.bottom - this.bounds.top }; }
    getClientRects() { return this.hidden || this.style.display === 'none' ? [] : [this.getBoundingClientRect()]; }
    closest(selector) {
      for (let node = this; node; node = node.parentElement) {
        if (selector.includes('.codex-shell') && node.shell) return node;
        if (selector.includes('[data-profile-page]') && node.profilePage) return node;
        if (selector.includes('[hidden]') && (node.blocked || node.hidden || node.retained)) return node;
      }
      return null;
    }
    querySelector(selector) {
      queries.push({ target: this, selector });
      if (selector.includes('profile-header-region')) return this.header ?? null;
      if (selector.includes('mobile-floating-navigation')) return this.dock ?? null;
      if (selector === '.mobile-timeline-fast-scroll-thumb') return this.thumb ?? null;
      return null;
    }
    querySelectorAll(selector) {
      queries.push({ target: this, selector });
      return selector === '.mobile-timeline-fast-scroll-ticks > i' ? this.ticks ?? [] : [];
    }
    matches(selector) { return selector.includes('input') && ['INPUT', 'TEXTAREA', 'SELECT'].includes(this.tagName); }
    focus(options) { this.focusOptions = options; document.activeElement = this; document.emit('focusin', { target: this }); }
    setPointerCapture(id) { if (this.rejectCapture) throw new Error('Capture unavailable'); captures.push(id); this.captured.add(id); }
    hasPointerCapture(id) { return this.captured.has(id); }
    releasePointerCapture(id) { releases.push(id); this.captured.delete(id); }
    scrollTo(options) { writes.push({ target: this, ...options }); this.scrollTop = options.top; document.emit('scroll', { target: this }); }
  }
  const documentRoot = new Element({ scrollHeight: 5600, clientHeight: 912 });
  const body = new Element({ parent: documentRoot });
  const shell = new Element({ parent: body, shell: true });
  const owner = new Element({ parent: shell, top: 80, bottom: 900, scrollHeight: 5600, clientHeight: 820, style: { overflowY: nested ? 'auto' : 'visible' } });
  scrollOwner = nested ? owner : documentRoot;
  const scope = new Element({ parent: owner, top: nested ? 80 : 0, bottom: 5600, moving: true, profilePage: true });
  const header = new Element({ parent: scope, top: 80, bottom: 320 }); scope.header = header;
  const toolbar = new Element({ parent: header, top: 240, bottom: 320 });
  const root = new Element({ parent: scope, top: 320, bottom: 5600, moving: true, id: 'fixture-timeline' });
  const target = new Element({ parent: root });
  target.ticks = Array.from({ length: 41 }, () => new Element({ parent: target }));
  target.thumb = new Element({ parent: target });
  const focused = new Element({ parent: toolbar, tagName: 'BUTTON' });
  const viewport = Object.assign(events(), { offsetTop: 0, offsetLeft: 0, width: 420, height: 912, scale: 1 });
  document = Object.assign(events(), { documentElement: documentRoot, body, scrollingElement: documentRoot,
    visibilityState: 'visible', activeElement: focused, modals: [], querySelectorAll() { return this.modals; } });
  window = Object.assign(events(), { innerWidth: 420, innerHeight: 912, visualViewport: viewport,
    scrollTo(options) { writes.push({ target: 'window', ...options }); documentRoot.scrollTop = options.top; document.emit('scroll', { target: documentRoot }); } });
  const schedule = callback => { frames.set(++nextFrame, callback); return nextFrame; }, cancel = id => frames.delete(id);
  Object.assign(window, { requestAnimationFrame: schedule, cancelAnimationFrame: cancel });
  class Observer {
    constructor(callback) { this.callback = callback; this.disconnected = false; this.targets = new Set(); observers.push(this); }
    observe(node) { this.targets.add(node); }
    disconnect() { this.disconnected = true; this.targets.clear(); }
    emit() { if (!this.disconnected) this.callback([]); }
  }
  const geometry = sourceModule('src/features/journey/timelineFastScrollGeometry.ts');
  const { MobileTimelineFastScroll } = sourceModule('src/features/journey/MobileTimelineFastScroll.tsx', {
    react,
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    '../../presentation/mobile/MobileBackNavigation': { useMobileScreenActive: () => screenActive },
    './timelineFastScrollGeometry': geometry,
    './timeline-fast-scroll.css': {},
  }, { window, document, HTMLElement: Element, Element,
    getComputedStyle: node => node.style, ResizeObserver: Observer, MutationObserver: Observer,
    requestAnimationFrame: schedule, cancelAnimationFrame: cancel });
  let props = { enabled: true, paused: false, rootRef: { current: parentRefsAttached ? root : null }, toolbarRef: { current: parentRefsAttached ? toolbar : null }, contentKey: 'first', onAvailabilityChange: value => availability.push(value), ...initial };
  const render = () => {
    for (let count = 0; dirty && !disposed; count++) {
      assert.ok(count < 20, 'The real component settles without a render loop.');
      cursor = 0; dirty = false; layoutEffects = []; effects = []; tree = MobileTimelineFastScroll(props);
      layoutEffects.forEach(callback => callback());
      // React commits child layout effects before attaching the parent host
      // refs supplied to that child. Passive effects run after those refs exist.
      if (!parentRefsAttached) {
        props.rootRef.current = root; props.toolbarRef.current = toolbar; parentRefsAttached = true;
      }
      effects.forEach(callback => callback());
    }
    return tree;
  };
  const flush = () => {
    render();
    for (let count = 0; frames.size && !disposed; count++) {
      assert.ok(count < 12, 'Scroll/observer work coalesces rather than continuously polling.');
      const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); render();
    }
    return tree;
  };
  const event = (type, y, extra = {}) => ({ type, clientY: y, pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', target, currentTarget: target, prevented: 0, stopped: 0,
    preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; }, ...extra });
  const pointer = (handler, y, extra = {}) => {
    const component = flush(); assert.ok(component, 'A visible rail owns this interaction.');
    const type = { onPointerDown: 'pointerdown', onPointerMove: 'pointermove', onPointerUp: 'pointerup', onPointerCancel: 'pointercancel', onLostPointerCapture: 'lostpointercapture' }[handler];
    const e = event(type, y, extra);
    if (type === 'pointerdown') document.emit(type, e);
    component.props[handler](e); flush(); return e;
  };
  return { window, document, documentRoot, owner, shell, scope, header, toolbar, root, target, focused, viewport, observers, frames, writes, styleWrites, queries, captures, releases, availability, event,
    get tree() { return flush(); }, get top() { return scrollOwner.scrollTop; }, get maximum() { return scrollOwner.scrollHeight - scrollOwner.clientHeight; },
    flush, pointer,
    update(next) { props = { ...props, ...next }; dirty = true; return flush(); },
    screen(value) { screenActive = value; dirty = true; return flush(); },
    presentation(value) { presentation = value; dirty = true; return flush(); },
    nativeScroll(top) { scrollOwner.scrollTop = top; document.emit('scroll', { target: scrollOwner }); return flush(); },
    mutation() { observers.forEach(observer => observer.emit()); return flush(); },
    key(key) { const component = flush(); assert.ok(component); const e = event('keydown', 0, { key }); component.props.onKeyDown(e); flush(); return e; },
    dispose() { if (disposed) return; slots.forEach(slot => slot?.cleanup?.()); disposed = true; },
  };
}

const waveScale = node => Number(node.style.getPropertyValue('--timeline-tick-scale'));
const hasWave = f => [...f.target.ticks, f.target.thumb].some(node => waveScale(node) > 1);
const assertWaveCleared = (ticks, thumb) => {
  assert.ok([...ticks, thumb].every(node => node.style.getPropertyValue('--timeline-tick-scale') === ''), 'Retired gestures remove every cached custom scale');
};
const pointerAtTick = (rail, index) => rail.props.style.top + 14 + index / 40 * (rail.props.style.height - 28);

test('a cold mobile mount waits for parent host refs without needing a rerender or toolbar change', () => {
  for (const nested of [false, true]) {
    const f = fixture({ nested, parentRefAttachAfterChildLayout: true });
    const rail = f.tree;
    assert.ok(rail, 'The actual rail initializes after parent refs attach in the same commit.');
    assert.equal(rail.props['aria-controls'], 'fixture-timeline');
    assert.equal(f.availability.at(-1), true);
    assert.ok(f.document.count() > 0, 'Native scroll tracking attaches on the first mobile mount.');
    f.pointer('onPointerDown', rail.props.style.top + 90);
    f.pointer('onPointerMove', rail.props.style.top + 190);
    assert.ok(f.top > 0);
    const writes = f.writes.length;
    f.dispose();
    assert.equal(f.target.captured.size, 0);
    assert.equal(f.document.count() + f.window.count() + f.viewport.count(), 0);
    assert.ok(f.observers.every(observer => observer.disconnected));
    assert.equal(f.frames.size, 0);
    rail.props.onPointerMove(f.event('pointermove', 1800));
    assert.equal(f.writes.length, writes, 'Old callbacks cannot scroll after passive-effect cleanup.');
  }
});

test('all 41 Timeline ticks start uniform and native scrolling does not activate a finger wave', () => {
  const f = fixture();
  const [ticks] = React.Children.toArray(f.tree.props.children);
  const marks = React.Children.toArray(ticks.props.children);
  assert.equal(marks.length, 41);
  assert.ok(marks.every(mark => mark.props['data-major'] === undefined), 'No periodically longer marks remain at rest');
  assert.deepEqual(marks.map(mark => mark.props.style.top), Array.from({ length: 41 }, (_, index) => `${index * 2.5}%`));
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.nativeScroll(1600);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.dispose();
});

test('the held wave follows fractional finger positions symmetrically and clears its previous neighborhood', () => {
  for (const nested of [true, false]) {
    const f = fixture({ nested }), rail = f.tree;
    f.pointer('onPointerDown', pointerAtTick(rail, 17.25));
    assert.ok(waveScale(f.target.ticks[17]) > waveScale(f.target.ticks[18]), 'The nearer tick is longer before crossing the midpoint');
    f.pointer('onPointerMove', pointerAtTick(rail, 17.5));
    for (const [left, right] of [[17, 18], [16, 19], [15, 20]]) {
      assert.ok(Math.abs(waveScale(f.target.ticks[left]) - waveScale(f.target.ticks[right])) < 1e-12, `Symmetric pair ${left}/${right}`);
    }
    assert.ok(waveScale(f.target.ticks[17]) > waveScale(f.target.ticks[16]));
    assert.ok(waveScale(f.target.ticks[16]) > waveScale(f.target.ticks[15]));
    assert.equal(waveScale(f.target.ticks[12]), 1);
    assert.equal(waveScale(f.target.ticks[23]), 1);
    f.pointer('onPointerMove', pointerAtTick(rail, 29.75));
    assert.equal(waveScale(f.target.ticks[17]), 1, 'The former peak returns to its normal length while the same gesture continues');
    assert.ok(waveScale(f.target.ticks[30]) > waveScale(f.target.ticks[29]));
    assert.equal(waveScale(f.target.ticks[0]), 1);
    assert.equal(waveScale(f.target.ticks[40]), 1);
    assert.equal(f.queries.filter(entry => entry.target === f.target && entry.selector === '.mobile-timeline-fast-scroll-ticks > i').length, 1, 'Tick elements are cached once per gesture');
    assert.equal(f.queries.filter(entry => entry.target === f.target && entry.selector === '.mobile-timeline-fast-scroll-thumb').length, 1, 'The current-position element is cached once per gesture');
    f.pointer('onPointerCancel', 0);
    assertWaveCleared(f.target.ticks, f.target.thumb);
    f.dispose();
  }
});

test('pointer bursts coalesce wave paint into the existing frame and use the latest fractional position', () => {
  const f = fixture(), rail = f.tree;
  f.pointer('onPointerDown', pointerAtTick(rail, 10));
  assert.ok(hasWave(f));
  const writes = f.styleWrites.length, component = f.tree;
  for (let index = 0; index < 20; index++) {
    component.props.onPointerMove(f.event('pointermove', pointerAtTick(rail, 21 + index / 100)));
  }
  assert.equal(f.frames.size, 1);
  assert.equal(f.styleWrites.length, writes, 'Move handlers update the pending pointer position without painting between frames');
  f.flush();
  assert.ok(f.styleWrites.length > writes && f.styleWrites.length - writes <= 42, 'One frame paints at most the 41 ticks and current-position marker');
  assert.equal(waveScale(f.target.ticks[10]), 1);
  assert.ok(waveScale(f.target.ticks[21]) > waveScale(f.target.ticks[22]));
  const { timelineWaveScale } = sourceModule('src/features/journey/timelineFastScrollGeometry.ts');
  assert.ok(Math.abs(waveScale(f.target.ticks[21]) - timelineWaveScale(21, 21.19)) < 1e-12, 'The pending frame uses the final pointer position in the burst');
  f.dispose();
  assertWaveCleared(f.target.ticks, f.target.thumb);
});

test('the current-position marker joins the wave at its real scroll position while thumb grip remains unchanged', () => {
  const f = fixture(), rail = f.tree;
  f.pointer('onPointerDown', rail.props.style.top + 4);
  assert.equal(f.top, 0, 'Grabbing four pixels inside the existing 28px thumb does not jump');
  const y = pointerAtTick(rail, 16.25);
  f.pointer('onPointerMove', y);
  const { timelineWaveScale } = sourceModule('src/features/journey/timelineFastScrollGeometry.ts');
  const thumb = React.Children.toArray(f.tree.props.children).find(node => node.props.className === 'mobile-timeline-fast-scroll-thumb');
  const thumbIndex = thumb.props.style.top / (rail.props.style.height - 28) * 40;
  assert.ok(thumbIndex > 16.25, 'The preserved off-centre grip separates actual scroll position from the raw finger centre');
  assert.ok(Math.abs(waveScale(f.target.thumb) - timelineWaveScale(thumbIndex, 16.25)) < 1e-12);
  assert.ok(waveScale(f.target.thumb) > 1 && waveScale(f.target.thumb) < 3.5);
  f.pointer('onPointerUp', y);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.dispose();
});

test('content replacement resets the cached old tick elements rather than leaving a wave on a retired tree', () => {
  const f = fixture();
  f.pointer('onPointerDown', pointerAtTick(f.tree, 20));
  assert.ok(hasWave(f));
  const ticks = f.target.ticks, thumb = f.target.thumb;
  f.target.ticks = ticks.map(node => new node.constructor({ parent: f.target }));
  f.target.thumb = new thumb.constructor({ parent: f.target });
  ticks.forEach(node => { node.isConnected = false; }); thumb.isConnected = false;
  f.update({ contentKey: 'replaced-timeline' });
  assertWaveCleared(ticks, thumb);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.pointer('onPointerDown', pointerAtTick(f.tree, 6));
  assert.ok(hasWave(f), 'The new committed elements can own a new wave');
  assertWaveCleared(ticks, thumb);
  f.dispose();
  assertWaveCleared(f.target.ticks, f.target.thumb);
});

test('captured touch drag writes continuous bounded positions and releases at pointerup', () => {
  for (const nested of [true, false]) {
    const f = fixture({ nested });
    const rail = f.tree; assert.equal(rail.props.role, 'scrollbar'); assert.equal(rail.props['aria-controls'], 'fixture-timeline');
    assert.equal(rail.props['aria-valuenow'], 0);
    const start = rail.props.style.top + 8;
    const down = f.pointer('onPointerDown', start);
    assert.equal(down.prevented, 1); assert.equal(down.stopped, 1); assert.deepEqual(f.captures, [1]);
    assert.equal(f.document.activeElement, f.target); assert.equal(f.target.focusOptions.preventScroll, true);
    assert.equal(f.top, 0, 'Grabbing inside the thumb preserves the grip rather than jumping.');
    for (const y of [start + 60, start + 160, start + 260]) { const previous = f.top; f.pointer('onPointerMove', y); assert.ok(f.top > previous); }
    f.pointer('onPointerMove', 2000); assert.ok(f.top > 0 && f.top <= f.maximum);
    assert.ok(f.root.getBoundingClientRect().bottom <= f.window.innerHeight,
      'The end of Timeline is visible without scrubbing beyond its content into unrelated page space.');
    assert.ok(hasWave(f));
    f.pointer('onPointerUp', 2000); assert.deepEqual(f.releases, [1]); assert.equal(f.tree.props['data-dragging'], undefined);
    assertWaveCleared(f.target.ticks, f.target.thumb);
    assert.equal(f.tree.props['aria-valuenow'], 100);
    assert.ok(f.writes.every(write => write.behavior === 'instant' && write.target === (nested ? f.owner : 'window')));
    f.dispose();
  }
});

test('a held finger keeps its track stable through sticky-header collapse until release', () => {
  const f = fixture(); const before = f.tree.props.style;
  f.pointer('onPointerDown', before.top + 80);
  f.header.bounds.bottom = 180; f.toolbar.bounds.bottom = 180;
  f.mutation(); assert.deepEqual(f.tree.props.style, before);
  const previous = f.top; f.pointer('onPointerMove', before.top + 180); assert.ok(f.top > previous);
  f.pointer('onPointerUp', before.top + 180); assert.ok(f.tree.props.style.top < before.top);
  f.dispose();
});

test('cancel and lost capture retire the gesture without a final jump or stale writes', () => {
  for (const handler of ['onPointerCancel', 'onLostPointerCapture']) {
    const f = fixture(); const y = f.tree.props.style.top + 120;
    f.pointer('onPointerDown', y); const before = f.top, calls = f.writes.length;
    assert.ok(hasWave(f));
    f.pointer(handler, 2000); assert.equal(f.top, before); assert.equal(f.writes.length, calls);
    f.pointer('onPointerMove', 1800); assert.equal(f.writes.length, calls);
    f.pointer('onPointerUp', 1800); assert.equal(f.writes.length, calls);
    assert.equal(f.target.captured.size, 0); assertWaveCleared(f.target.ticks, f.target.thumb); f.dispose();
  }
});

test('secondary pointers stop an existing drag; nonprimary/right-button presses cannot start one', () => {
  const f = fixture(); const y = f.tree.props.style.top + 100;
  for (const invalid of [{ isPrimary: false }, { button: 2 }]) {
    const e = f.pointer('onPointerDown', y, invalid); assert.equal(e.prevented, 0); assert.equal(f.writes.length, 0);
  }
  f.pointer('onPointerDown', y); const writes = f.writes.length;
  assert.ok(hasWave(f));
  f.pointer('onPointerMove', 1000, { pointerId: 9 }); assert.equal(f.writes.length, writes);
  f.document.emit('pointerdown', { pointerId: 2, isPrimary: false }); f.flush();
  assertWaveCleared(f.target.ticks, f.target.thumb);
  assert.equal(f.target.captured.size, 0); f.pointer('onPointerMove', 1800); assert.equal(f.writes.length, writes);
  f.dispose();
});

test('pause, disabled, inactive and WEB transitions release capture and all listener ownership', () => {
  for (const [transition, retainedLayout] of [[f => f.update({ paused: true }), true], [f => f.update({ enabled: false }), true], [f => f.screen(false), true], [f => f.presentation('web'), false]]) {
    const f = fixture(); const previous = f.tree;
    f.pointer('onPointerDown', previous.props.style.top + 100); const writes = f.writes.length;
    assert.ok(hasWave(f));
    transition(f); assert.equal(f.tree, null); assert.equal(f.target.captured.size, 0); assert.equal(f.availability.at(-1), retainedLayout,
      'Temporarily hidden mobile controls retain their layout so the underlying timeline does not reflow.');
    assertWaveCleared(f.target.ticks, f.target.thumb);
    assert.equal(f.document.count() + f.window.count() + f.viewport.count(), 0);
    assert.ok(f.observers.every(observer => observer.disconnected)); assert.equal(f.frames.size, 0);
    previous.props.onPointerMove(f.event('pointermove', 1800)); assert.equal(f.writes.length, writes);
    f.dispose();
  }
});

test('short/non-scrollable content has no rail and can become available after real resize', () => {
  for (const short of ['content', 'scroller']) {
    const f = fixture();
    if (short === 'content') f.root.bounds.bottom = 600;
    else f.owner.scrollHeight = f.owner.clientHeight;
    f.mutation(); assert.equal(f.tree, null); assert.equal(f.availability.at(-1), false); assert.equal(f.writes.length, 0);
    f.root.bounds.bottom = 5600; f.owner.scrollHeight = 5600; f.mutation(); assert.ok(f.tree); assert.equal(f.availability.at(-1), true);
    f.dispose();
  }
});

test('retained/inert, hidden and pinch-zoomed screens hide the rail and cancel an active gesture', () => {
  for (const condition of ['retained', 'blocked', 'hidden', 'zoom']) {
    const f = fixture(); f.pointer('onPointerDown', f.tree.props.style.top + 100); const before = f.writes.length;
    assert.ok(hasWave(f));
    if (condition === 'retained') f.scope.retained = true;
    if (condition === 'blocked') f.scope.blocked = true;
    if (condition === 'hidden') f.document.visibilityState = 'hidden';
    if (condition === 'zoom') f.viewport.scale = 2;
    f.mutation(); assert.equal(f.tree, null); assert.equal(f.target.captured.size, 0); assert.equal(f.writes.length, before);
    assertWaveCleared(f.target.ticks, f.target.thumb);
    assert.equal(f.availability.at(-1), true, 'Temporary suppression cannot remove the reserved content gutter.');
    f.scope.retained = false; f.scope.blocked = false; f.document.visibilityState = 'visible'; f.viewport.scale = 1;
    f.viewport.emit('resize'); f.flush(); assert.ok(f.tree); f.dispose();
  }
});

test('visible modal or editing focus suppresses scrubbing until that interaction ends', () => {
  const f = fixture(); assert.ok(f.tree);
  f.pointer('onPointerDown', pointerAtTick(f.tree, 12)); assert.ok(hasWave(f));
  f.document.modals = [f.target]; f.mutation(); assert.equal(f.tree, null); assert.equal(f.availability.at(-1), true);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.document.modals = [];
  f.mutation(); f.pointer('onPointerDown', pointerAtTick(f.tree, 14)); assert.ok(hasWave(f));
  // Use a real fixture HTMLElement so the same instanceof boundary is exercised.
  f.target.tagName = 'INPUT'; f.document.activeElement = f.target; f.document.emit('focusin'); f.flush(); assert.equal(f.tree, null);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.target.tagName = 'DIV'; f.document.activeElement = f.focused; f.document.emit('focusout'); f.flush(); assert.ok(f.tree);
  f.dispose();
});

test('keyboard arrows/pages and endpoints operate the same scroller without claiming unrelated keys', () => {
  const f = fixture(); const unrelated = f.key('Enter'); assert.equal(unrelated.prevented, 0); assert.equal(f.writes.length, 0);
  assert.equal(f.key('ArrowDown').prevented, 1); assert.equal(f.top, 44);
  f.key('ArrowUp'); assert.equal(f.top, 0);
  f.key('PageDown'); const page = f.top; assert.ok(page > 44);
  f.key('PageUp'); assert.ok(Math.abs(f.top) < 1e-9);
  f.key('End'); assert.ok(f.top > page && f.top <= f.maximum); assert.equal(f.tree.props['aria-valuenow'], 100);
  assert.ok(f.root.getBoundingClientRect().bottom <= f.window.innerHeight);
  f.key('Home'); assert.equal(f.top, 0); assert.equal(f.tree.props['aria-valuenow'], 0);
  assert.equal(f.document.activeElement, f.focused, 'Keyboard scrolling never forcibly moves focus.'); f.dispose();
});

test('native scroll updates ARIA without scroll writes and bursts coalesce; unmount retires observers/frames', () => {
  const f = fixture(); assert.ok(f.tree); assert.equal(f.writes.length, 0);
  f.nativeScroll(1600); assert.ok(f.tree.props['aria-valuenow'] > 0); assert.equal(f.writes.length, 0);
  for (let i = 0; i < 20; i++) f.document.emit('scroll', { target: f.owner });
  assert.equal(f.frames.size, 1); f.flush(); assert.equal(f.writes.length, 0);
  f.pointer('onPointerDown', f.tree.props.style.top + 120); const old = f.tree, calls = f.writes.length;
  assert.ok(hasWave(f));
  f.document.emit('scroll'); assert.equal(f.frames.size, 1); f.dispose();
  assert.equal(f.frames.size, 0); assert.equal(f.target.captured.size, 0);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  assert.equal(f.document.count() + f.window.count() + f.viewport.count(), 0);
  assert.ok(f.observers.every(observer => observer.disconnected));
  old.props.onPointerUp(f.event('pointerup', 1800)); assert.equal(f.writes.length, calls);
});

test('content identity replacement and pointer-capture failure cannot retain an old drag', () => {
  const f = fixture(); const y = f.tree.props.style.top + 100;
  f.target.rejectCapture = true; f.pointer('onPointerDown', y); assert.equal(f.writes.length, 0); assert.equal(f.target.captured.size, 0);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.target.rejectCapture = false; f.pointer('onPointerDown', y); const calls = f.writes.length;
  assert.ok(hasWave(f));
  f.update({ contentKey: 'new-content' }); assert.equal(f.target.captured.size, 0);
  assertWaveCleared(f.target.ticks, f.target.thumb);
  f.pointer('onPointerMove', 1800); assert.equal(f.writes.length, calls);
  f.dispose();
});

test('a captured drag clamps to newly reachable bounds when native content shrinks', () => {
  const f = fixture(); f.pointer('onPointerDown', f.tree.props.style.top + 100);
  f.owner.scrollHeight = f.owner.clientHeight + 80;
  f.pointer('onPointerMove', 2000);
  assert.equal(f.top, 80, 'A previously captured long range cannot overscroll the new native bounds.');
  assert.ok(f.writes.every(write => write.top >= 0));
  f.pointer('onPointerCancel', 2000); f.dispose();
});

test('initial WEB, disabled and inactive presentations install no rail or tracking listeners', () => {
  for (const options of [{ presentation: 'web' }, { enabled: false }, { screenActive: false }, { paused: true }]) {
    const f = fixture(options); assert.equal(f.tree, null);
    assert.equal(f.document.count() + f.window.count() + f.viewport.count(), 0);
    assert.equal(f.observers.length, 0); assert.equal(f.writes.length, 0); f.dispose();
  }
});
