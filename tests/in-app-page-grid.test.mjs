import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function fixture({ width = 1000, projectId = 'a', enabled = true, focused = false, active = true, screenActive = true } = {}) {
  const slots = [], effects = [], layouts = [], frames = new Map(), listeners = new Map(), observers = [], mutations = [];
  const captures = [], restores = [], animations = [], motions = [], attributes = new Map();
  let cursor = 0, dirty = false, clock = 1000, frameId = 0;
  const props = { projectId, enabled, focused, active, screenActive };
  let pages = [], focusedDOM = false, capturePage = 4, visiblePages = null;
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const effect = queue => (callback, deps) => {
    const i = cursor++, previous = slots[i];
    if (!equal(previous?.deps, deps)) {
      slots[i] = { deps, cleanup: previous?.cleanup };
      queue.push(() => { slots[i].cleanup?.(); slots[i].cleanup = callback(); });
    }
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, next => {
        const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; }
      }];
    },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i]; },
    useCallback(callback, deps) {
      const i = cursor++;
      if (!equal(slots[i]?.deps, deps)) slots[i] = { deps, callback };
      return slots[i].callback;
    },
    useEffect: effect(effects), useLayoutEffect: effect(layouts),
  };
  const surface = {
    isConnected: true, clientWidth: width, clientHeight: 700, querySelectorAll: () => pages,
    querySelector: () => focusedDOM ? { inside: true } : null,
    getBoundingClientRect: () => ({ left: 0, top: 64, width: surface.clientWidth, height: 700 }),
    contains: node => node === surface || node?.inside === true,
    closest: () => null,
    setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key),
    addEventListener(name, callback, options) { assert.equal(listeners.has(name), false); listeners.set(name, { callback, options }); },
    removeEventListener(name, callback) { if (listeners.get(name)?.callback === callback) listeners.delete(name); },
  };
  const document = { activeElement: surface };
  const windowEvents = new Map();
  const globals = { document, performance: { now: () => clock },
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe(node) { assert.ok(node === surface || node.inside); }
      unobserve() {}
      disconnect() { this.disconnected = true; }
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; mutations.push(this); }
      observe(node) { assert.equal(node, surface); }
      disconnect() { this.disconnected = true; }
    },
    window: { innerHeight: 912, innerWidth: width,
      get localStorage() { assert.fail('Grid choices must not write persistent browser storage'); },
      get sessionStorage() { assert.fail('Leaving the project must reset its choice'); },
      addEventListener: (name, callback) => windowEvents.set(name, callback),
      removeEventListener: name => windowEvents.delete(name),
    },
  };
  const api = sourceModule('src/components/media/useInAppPageGrid.ts', {
    react,
    './contentPinchMotion': {
      touchMidpoint: touches => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 }),
      beginContentPinch() { const motion = { updates: [], cancellations: 0, update(...args) { this.updates.push(args); }, cancel() { this.cancellations++; } }; motions.push(motion); return motion; },
    },
    './inAppPageGridAnchor': {
      captureActivatedInAppGridSnapshot(target, activated, point) {
        assert.equal(target, surface);
        const page = activated?.closest?.('[data-project-page-number][data-project-page-total]');
        if (!page) return null;
        captures.push(point);
        return { anchor: { surface, attachmentId: 'pdf-b', partId: 'part-b', pageNumber: page.pageNumber, point: point ?? { x: 100, y: 80 } }, pages: [] };
      },
      captureInAppGridSnapshot(target, point) {
        assert.equal(target, surface); captures.push(point);
        // The actual helper honors a retained visible page before comparing row areas.
        const preferred = Number(attributes.get('data-in-app-anchor-page'));
        const pageNumber = !point && Number.isSafeInteger(preferred) && preferred > 0
          && (preferred === capturePage || visiblePages?.has(preferred)) ? preferred : capturePage;
        return { anchor: { surface, attachmentId: 'pdf-b', partId: 'part-b', pageNumber, point: point ?? { x: 100, y: 80 } }, pages: [] };
      },
      restoreInAppGridAnchor(anchor) { restores.push(anchor); if (!focusedDOM) capturePage = anchor.pageNumber; return true; },
      animateInAppGridChange(snapshot) { animations.push(snapshot); return () => {}; },
    },
    '../../presentation/motion/motion': { motionMs: () => 120 },
    './projectPageScroll': { projectPageSelector: '[data-project-page-number][data-project-page-total]' },
  }, globals);
  const surfaceRef = { current: surface };
  let value;
  const render = (changes = {}) => {
    Object.assign(props, changes);
    for (let pass = 0; pass < 15; pass++) {
      cursor = 0; dirty = false;
      value = api.useInAppPageGrid({ ...props, surfaceRef });
      layouts.splice(0).forEach(callback => callback()); effects.splice(0).forEach(callback => callback());
      if (!dirty) return value;
    }
    assert.fail('Grid state must settle');
  };
  const dispatch = (type, detail = {}) => {
    const event = { type, target: surface, cancelable: true, defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false,
      clientX: 200, clientY: 150, deltaX: 0, deltaY: 0, deltaMode: 0,
      button: 0, pointerId: 1, isPrimary: true,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...detail };
    listeners.get(type)?.callback(event);
    return event;
  };
  return { api, surface, document, props, listeners, observers, mutations, window: globals.window, windowEvents, attributes, captures, restores, animations, motions,
    render, dispatch,
    flush() { for (let pass = 0; frames.size && pass < 10; pass++) { const jobs = [...frames.values()]; frames.clear(); clock += 16; jobs.forEach(fn => fn()); } },
    advance(ms = 150) { clock += ms; },
    resize(next) { surface.clientWidth = next; observers.at(-1).callback([{ target: surface, contentRect: { width: next, height: surface.clientHeight } }]); return render(); },
    resizeHeight(next) { surface.clientHeight = next; observers.at(-1).callback([{ target: surface, contentRect: { width: surface.clientWidth, height: next } }]); return render(); },
    setPages(next) { pages = next; mutations.at(-1).callback([]); },
    setCapturePage(next) { capturePage = next; },
    setVisiblePages(next) { visiblePages = new Set(next); },
    pageTarget(pageNumber) {
      const node = { inside: true, pageNumber, closest: selector => selector === '[data-project-page-number][data-project-page-total]' ? node : null };
      return node;
    },
    setFocusedDOM(next) { focusedDOM = next; pages = [{ inside: true }]; mutations.at(-1).callback([]); },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('actual surface thresholds and a temporary choice clamp without replacing the requested columns', () => {
  const h = fixture();
  assert.equal(h.render().columns, 3); h.flush();
  for (const [width, expected] of [[750, 3], [749, 2], [480, 2], [479, 1]]) assert.equal(h.resize(width).columns, expected);
  h.resize(1000);
  for (let i = 0; i < 3; i++) { h.dispatch('keydown', { key: '-' }); h.render(); }
  assert.equal(h.render().requestedColumns, 6); assert.equal(h.render().columns, 6);
  assert.equal(h.resize(300).columns, 2); assert.equal(h.render().requestedColumns, 6);
  assert.equal(h.resize(1000).columns, 6);
  assert.equal(h.render({ projectId: 'b' }).requestedColumns, null);
  assert.equal(h.render({ projectId: 'a' }).columns, 3, 'Leaving a project discards the temporary choice');
  h.unmount();
});

test('modified wheel owns only the overview surface and leaves ordinary scrolling and focused zoom intact', () => {
  const h = fixture(); h.render(); h.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.listeners.get('wheel').options)), { capture: true, passive: false });
  const ordinary = h.dispatch('wheel', { deltaY: 80 }); assert.equal(ordinary.stopped, undefined);
  const zoom = h.dispatch('wheel', { ctrlKey: true, deltaY: -30, defaultPrevented: true });
  assert.equal(zoom.stopped, true, 'The global app zoom boundary may already have cancelled the default');
  assert.equal(h.render().columns, 2);
  h.advance(); h.dispatch('wheel', { metaKey: true, deltaY: 2, deltaMode: 1 }); assert.equal(h.render().columns, 3);
  h.render({ focused: true });
  const focused = h.dispatch('wheel', { ctrlKey: true, deltaY: -50 });
  assert.equal(focused.stopped, undefined); assert.equal(h.render().requestedColumns, 3);
  const control = h.dispatch('wheel', { ctrlKey: true, deltaY: -50, target: { closest: () => ({}) } });
  assert.equal(control.stopped, undefined);
  h.unmount(); assert.equal(h.listeners.size, 0); assert.ok(h.observers.every(observer => observer.disconnected));
});

test('plus/minus are scoped to page focus and preserve browser keyboard zoom and controls', () => {
  const h = fixture(); h.render(); h.flush();
  for (const detail of [{ key: '+', ctrlKey: true }, { key: '+', metaKey: true }, { key: '-', target: { closest: () => ({}) } }]) {
    const event = h.dispatch('keydown', detail); assert.equal(event.defaultPrevented, false);
  }
  h.document.activeElement = {}; h.dispatch('keydown', { key: '-' }); assert.equal(h.render().requestedColumns, null);
  h.document.activeElement = h.surface;
  assert.equal(h.dispatch('keydown', { key: '+' }).defaultPrevented, true); assert.equal(h.render().columns, 2);
  for (let i = 0; i < 12; i++) { h.dispatch('keydown', { key: '-' }); h.render(); }
  assert.equal(h.render().columns, 6);
  h.unmount();
});

test('two-touch manipulation previews content and commits once at release; cancellation restores the old choice', () => {
  const h = fixture(); h.render(); h.flush();
  const touches = (length, x = 200, y = 150) => [{ clientX: x - length / 2, clientY: y }, { clientX: x + length / 2, clientY: y }];
  h.dispatch('touchstart', { touches: touches(100) });
  h.dispatch('touchmove', { touches: touches(200, 220, 180) });
  assert.equal(h.render().requestedColumns, null, 'Do not replace page nodes during the gesture');
  assert.equal(h.motions[0].updates.length, 1);
  h.dispatch('touchend', { touches: [] }); assert.equal(h.render().columns, 2); h.flush();
  assert.equal(h.restores.at(-1).point.x, 220); assert.equal(h.restores.at(-1).point.y, 180);
  h.dispatch('touchstart', { touches: touches(100) }); h.dispatch('touchmove', { touches: touches(25) });
  h.dispatch('touchcancel', { touches: [] }); assert.equal(h.render().columns, 2);
  assert.ok(h.motions.every(motion => motion.cancellations > 0)); h.unmount();
});

test('native trackpad gestures use the same release boundary and inactive retained views remove every listener', () => {
  const h = fixture(); h.render(); h.flush();
  h.dispatch('gesturestart'); h.dispatch('gesturechange', { scale: 0.5 });
  assert.equal(h.render().columns, 3);
  h.dispatch('gestureend'); assert.equal(h.render().columns, 6);
  h.render({ active: false }); assert.equal(h.listeners.size, 0);
  h.render({ active: true }); assert.equal(h.render().columns, 6);
  h.unmount();
});

test('anchors pin exact attachment identity through passive resize and clear on real navigation intent', () => {
  const h = fixture(); h.render(); h.flush();
  h.dispatch('keydown', { key: '+' }); h.render(); h.flush();
  assert.equal(h.attributes.get('data-in-app-anchor-attachment'), 'pdf-b');
  assert.equal(h.attributes.get('data-in-app-anchor-part'), 'part-b');
  assert.equal(h.attributes.get('data-in-app-anchor-page'), '4');
  assert.ok(h.restores.length > 0);
  h.resize(600); h.flush(); assert.equal(h.attributes.get('data-in-app-anchor-page'), '4');
  h.dispatch('wheel', { deltaY: 10 }); assert.equal(h.attributes.size, 0);
  h.unmount();
});

test('before-paint and observed width use the same visible canvas including its padding', () => {
  const h = fixture({ width: 750 });
  assert.equal(h.render().columns, 3);
  h.observers[0].callback([{ target: h.surface, contentRect: { width: 718, height: 668 } }]);
  assert.equal(h.render().width, 750); assert.equal(h.render().columns, 3);
  h.unmount();
});

test('height-only viewport changes and late page aspect changes restore the retained page without observer loops', () => {
  const h = fixture(); h.render(); h.flush();
  const emit = (target, width, height) => h.observers[0].callback([{ target, contentRect: { width, height } }]);
  emit(h.surface, 1000, 700); h.render(); h.flush();
  const initial = h.restores.length;
  h.resizeHeight(500); h.flush(); assert.ok(h.restores.length > initial);
  const afterHeight = h.restores.length;
  h.window.innerHeight = 500; h.windowEvents.get('resize')(); h.render(); h.flush();
  assert.ok(h.restores.length > afterHeight);
  const page = { inside: true };
  h.setPages([page]); h.render(); h.flush();
  emit(page, 300, 400); h.render(); h.flush();
  const beforeAspect = h.restores.length;
  emit(page, 300, 900); h.render(); h.flush(); assert.ok(h.restores.length > beforeAspect);
  const settled = h.restores.length, captures = h.captures.length;
  for (let i = 0; i < 20; i++) emit(page, 300, 900);
  h.render(); h.flush();
  assert.equal(h.restores.length, settled); assert.equal(h.captures.length, captures);
  h.unmount(); assert.ok(h.mutations.every(observer => observer.disconnected));
});

test('opened-page DOM cannot replace the retained overview before the parent focus flag catches up', () => {
  const h = fixture(); h.render(); h.flush();
  for (let i = 0; i < 3; i++) { h.dispatch('keydown', { key: '-' }); h.render(); }
  h.flush(); h.setCapturePage(120);
  h.dispatch('pointerdown', { isPrimary: true }); h.dispatch('click', { detail: 1 });
  const beforeFocus = h.captures.length;
  h.setCapturePage(1); h.setFocusedDOM(true); h.resizeHeight(80);
  const wheel = h.dispatch('wheel', { ctrlKey: true, deltaY: 30 });
  assert.equal(wheel.stopped, undefined, 'The focused renderer owns zoom even before its parent flag updates');
  h.render({ focused: true }); h.flush();
  assert.equal(h.captures.length, beforeFocus, 'Focused reflow and scroll must not capture page1 as an overview');
  assert.equal(h.attributes.size, 0, 'Overview counter pins are absent in the opened page');
  h.setFocusedDOM(false); h.render({ focused: false }); h.flush();
  assert.equal(h.restores.at(-1).pageNumber, 120);
  assert.equal(h.attributes.get('data-in-app-anchor-page'), '120');
  assert.equal(h.render().requestedColumns, 6);
  h.unmount();
});

test('an explicitly returned reader page supersedes suspended overview anchors and queued restore frames', () => {
  for (const order of ['before-parent-resume', 'after-parent-resume']) {
    const h = fixture(); h.render(); h.resizeHeight(700); h.flush();
    h.setCapturePage(4); h.dispatch('wheel', { deltaY: 20 }); h.flush();
    h.setFocusedDOM(true); h.render({ focused: true });
    h.setCapturePage(1); h.setFocusedDOM(false);
    if (order === 'after-parent-resume') {
      h.render({ focused: false });
      assert.equal(h.restores.at(-1).pageNumber, 4, 'The old grid restore is deliberately in flight');
    }
    h.setCapturePage(120); // The parent's explicit jump to the last viewed page.
    const beforeAdoption = h.restores.length;
    h.render().adoptOverview();
    h.render({ focused: false }); h.flush();
    assert.equal(h.restores.length, beforeAdoption, `${order}: queued old-anchor frames cannot overwrite the reader return`);
    assert.equal(h.attributes.size, 0, 'A stale preferred-page counter pin is cleared');
    h.resizeHeight(500); h.flush();
    assert.equal(h.restores.at(-1).pageNumber, 120, `${order}: later layout changes use the adopted reader position`);
    h.setFocusedDOM(true); h.render({ focused: true }); h.setCapturePage(1);
    h.setFocusedDOM(false); h.render({ focused: false }); h.flush();
    assert.equal(h.restores.at(-1).pageNumber, 120, 'A subsequent focus cycle also starts from the adopted baseline');
    h.unmount();
  }
});

test('adopting an explicit second-column tile preserves page5 instead of the earlier visible page4 across reflow and resize', () => {
  for (const order of ['before-parent-resume', 'after-parent-resume']) {
    const h = fixture(); h.render(); h.flush();
    h.setCapturePage(4); h.dispatch('wheel', { deltaY: 20 }); h.flush();
    h.setFocusedDOM(true); h.render({ focused: true });
    h.setFocusedDOM(false); h.setCapturePage(4); h.setVisiblePages([4, 5]);
    if (order === 'after-parent-resume') h.render({ focused: false });
    const adopted = h.pageTarget(5), before = h.restores.length;
    h.render().adoptOverview(adopted); h.render({ focused: false }); h.flush();
    assert.equal(h.restores.length, before, `${order}: suspended or queued page4 restoration cannot replay after adoption`);
    assert.equal(h.attributes.get('data-in-app-anchor-page'), '5');
    assert.equal(h.attributes.get('data-in-app-anchor-attachment'), 'pdf-b'); assert.equal(h.attributes.get('data-in-app-anchor-part'), 'part-b');
    h.setCapturePage(4); h.resize(600); h.flush();
    assert.equal(h.restores.at(-1).pageNumber, 5, 'Column reflow preserves the explicit tile even when page4 wins a raw visible-area tie');
    h.setCapturePage(4); h.resizeHeight(500); h.flush();
    assert.equal(h.restores.at(-1).pageNumber, 5); assert.equal(h.attributes.get('data-in-app-anchor-page'), '5');
    assert.ok(h.restores.slice(before).every(anchor => anchor.pageNumber === 5));
    h.setFocusedDOM(true); h.render({ focused: true }); h.setFocusedDOM(false); h.setCapturePage(4);
    h.render({ focused: false }); h.flush(); assert.equal(h.restores.at(-1).pageNumber, 5);
    h.unmount();
  }
});

test('an explicit unavailable tile falls back to the measured overview while default adoption still clears the counter pin', () => {
  const h = fixture(); h.render(); h.flush(); h.setCapturePage(4);
  h.render().adoptOverview({ closest: () => null });
  assert.equal(h.attributes.get('data-in-app-anchor-page'), '4');
  h.setCapturePage(5); h.render().adoptOverview();
  assert.equal(h.attributes.size, 0, 'No-argument private adoption retains its established unpinned behavior.');
  h.resize(600); h.flush(); assert.equal(h.restores.at(-1).pageNumber, 5); h.unmount();
});

test('a temporary panel pause preserves choice while a retained screen leave resets it before POP reentry', () => {
  const h = fixture(); h.render(); h.dispatch('keydown', { key: '-' }); h.render();
  assert.equal(h.render().requestedColumns, 4);
  h.render({ active: false }); assert.equal(h.render({ active: true }).requestedColumns, 4);
  h.render({ active: false, screenActive: false });
  assert.equal(h.render().requestedColumns, null);
  const returned = h.render({ active: true, screenActive: true });
  assert.equal(returned.requestedColumns, null); assert.equal(returned.columns, 3);
  h.unmount();
});

test('stationary pointer, touch and keyboard page activation retain that exact shorter tile on overview return', () => {
  for (const mode of ['pointer', 'touch', 'keyboard', 'assistive']) {
    const h = fixture(); h.render(); h.flush(); h.setCapturePage(79);
    const target = h.pageTarget(80); h.document.activeElement = target;
    if (mode === 'keyboard') {
      assert.equal(h.dispatch('keydown', { key: 'Enter', target }).defaultPrevented, false, 'The child still receives its activation');
    } else if (mode === 'assistive') h.dispatch('click', { detail: 0, target });
    else {
      h.dispatch('pointerdown', { target, pointerType: mode === 'touch' ? 'touch' : 'mouse' });
      if (mode === 'touch') h.dispatch('touchstart', { target, touches: [{ clientX: 200, clientY: 150 }] });
      h.dispatch('pointerup', { target, pointerType: mode === 'touch' ? 'touch' : 'mouse' });
      h.dispatch('click', { detail: 1, target });
    }
    assert.equal(h.attributes.get('data-in-app-anchor-page'), '80', mode);
    h.setCapturePage(1); h.setFocusedDOM(true); h.render({ focused: true });
    h.setFocusedDOM(false); h.render({ focused: false }); h.flush();
    assert.equal(h.restores.at(-1).pageNumber, 80, mode);
    assert.equal(h.attributes.get('data-in-app-anchor-page'), '80', mode);
    h.unmount();
  }
});

test('hover, dragged clicks, scrolling and Tab never activate a page anchor', () => {
  const h = fixture(); h.render(); h.flush(); h.setCapturePage(79);
  const target = h.pageTarget(80); h.document.activeElement = target;
  h.dispatch('wheel', { deltaY: 20 });
  h.dispatch('pointermove', { target }); assert.equal(h.attributes.size, 0);
  h.dispatch('pointerdown', { target, clientY: 100 });
  h.dispatch('pointermove', { target, clientY: 180 });
  h.dispatch('pointerup', { target, clientY: 180 });
  h.dispatch('click', { target, detail: 1, clientY: 180 });
  assert.equal(h.attributes.size, 0, 'A drag-release click does not select page80');
  h.dispatch('keydown', { target, key: 'Tab' }); assert.equal(h.attributes.size, 0);
  h.unmount();
});
