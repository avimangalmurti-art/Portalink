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
  const writes = [], captures = [], releases = [], availability = [], observers = [], frames = new Map();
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
      this.style = { overflowY: 'visible', visibility: 'visible', display: 'block',
        getPropertyValue: key => key === '--safe-area-bottom' ? '0px' : '', ...style };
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
    querySelector(selector) { if (selector.includes('profile-header-region')) return this.header ?? null; if (selector.includes('mobile-floating-navigation')) return this.dock ?? null; return null; }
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
  return { window, document, documentRoot, owner, shell, scope, header, toolbar, root, target, focused, viewport, observers, frames, writes, captures, releases, availability, event,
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
    f.pointer('onPointerUp', 2000); assert.deepEqual(f.releases, [1]); assert.equal(f.tree.props['data-dragging'], undefined);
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
    f.pointer(handler, 2000); assert.equal(f.top, before); assert.equal(f.writes.length, calls);
    f.pointer('onPointerMove', 1800); assert.equal(f.writes.length, calls);
    f.pointer('onPointerUp', 1800); assert.equal(f.writes.length, calls);
    assert.equal(f.target.captured.size, 0); f.dispose();
  }
});

test('secondary pointers stop an existing drag; nonprimary/right-button presses cannot start one', () => {
  const f = fixture(); const y = f.tree.props.style.top + 100;
  for (const invalid of [{ isPrimary: false }, { button: 2 }]) {
    const e = f.pointer('onPointerDown', y, invalid); assert.equal(e.prevented, 0); assert.equal(f.writes.length, 0);
  }
  f.pointer('onPointerDown', y); const writes = f.writes.length;
  f.pointer('onPointerMove', 1000, { pointerId: 9 }); assert.equal(f.writes.length, writes);
  f.document.emit('pointerdown', { pointerId: 2, isPrimary: false }); f.flush();
  assert.equal(f.target.captured.size, 0); f.pointer('onPointerMove', 1800); assert.equal(f.writes.length, writes);
  f.dispose();
});

test('pause, disabled, inactive and WEB transitions release capture and all listener ownership', () => {
  for (const [transition, retainedLayout] of [[f => f.update({ paused: true }), true], [f => f.update({ enabled: false }), true], [f => f.screen(false), true], [f => f.presentation('web'), false]]) {
    const f = fixture(); const previous = f.tree;
    f.pointer('onPointerDown', previous.props.style.top + 100); const writes = f.writes.length;
    transition(f); assert.equal(f.tree, null); assert.equal(f.target.captured.size, 0); assert.equal(f.availability.at(-1), retainedLayout,
      'Temporarily hidden mobile controls retain their layout so the underlying timeline does not reflow.');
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
    if (condition === 'retained') f.scope.retained = true;
    if (condition === 'blocked') f.scope.blocked = true;
    if (condition === 'hidden') f.document.visibilityState = 'hidden';
    if (condition === 'zoom') f.viewport.scale = 2;
    f.mutation(); assert.equal(f.tree, null); assert.equal(f.target.captured.size, 0); assert.equal(f.writes.length, before);
    assert.equal(f.availability.at(-1), true, 'Temporary suppression cannot remove the reserved content gutter.');
    f.scope.retained = false; f.scope.blocked = false; f.document.visibilityState = 'visible'; f.viewport.scale = 1;
    f.viewport.emit('resize'); f.flush(); assert.ok(f.tree); f.dispose();
  }
});

test('visible modal or editing focus suppresses scrubbing until that interaction ends', () => {
  const f = fixture(); assert.ok(f.tree);
  f.document.modals = [f.target]; f.mutation(); assert.equal(f.tree, null); assert.equal(f.availability.at(-1), true);
  f.document.modals = [];
  // Use a real fixture HTMLElement so the same instanceof boundary is exercised.
  f.target.tagName = 'INPUT'; f.document.activeElement = f.target; f.document.emit('focusin'); f.flush(); assert.equal(f.tree, null);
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
  f.document.emit('scroll'); assert.equal(f.frames.size, 1); f.dispose();
  assert.equal(f.frames.size, 0); assert.equal(f.target.captured.size, 0);
  assert.equal(f.document.count() + f.window.count() + f.viewport.count(), 0);
  assert.ok(f.observers.every(observer => observer.disconnected));
  old.props.onPointerUp(f.event('pointerup', 1800)); assert.equal(f.writes.length, calls);
});

test('content identity replacement and pointer-capture failure cannot retain an old drag', () => {
  const f = fixture(); const y = f.tree.props.style.top + 100;
  f.target.rejectCapture = true; f.pointer('onPointerDown', y); assert.equal(f.writes.length, 0); assert.equal(f.target.captured.size, 0);
  f.target.rejectCapture = false; f.pointer('onPointerDown', y); const calls = f.writes.length;
  f.update({ contentKey: 'new-content' }); assert.equal(f.target.captured.size, 0);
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
