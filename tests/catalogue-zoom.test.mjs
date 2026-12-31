import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const rowModel = sourceModule('src/components/profile/projectCardRows.ts');
const density = sourceModule('src/utils/projectGridDensity.ts');
const pinch = sourceModule('src/utils/pinchGesture.ts');
const nodes = tree => !React.isValidElement(tree) ? [] : [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)];
const items = Array.from({ length: 26 }, (_, index) => ({
  key: 'project-' + index, ratio: [.7, 1.3, 1, .72, 1.5][index % 5],
  content: React.createElement('artwork', { id: index }),
}));

// Run the real wrapper, wall, zoom hook and packing model. Only React scheduling,
// element measurement and metadata are controlled; no service/backend is loaded.
function harness({ profileOwner = true, viewportOwner = false, mobile = false } = {}) {
  let width = 1200, time = 1000, active;
  const gridInstance = { slots: [] }, wallInstance = { slots: [] };
  const pending = [], wallListeners = [], callbacks = [], registrationTargets = [], removalTargets = [];
  const registry = new Map();
  const react = { ...React,
    useRef(initial) { return active.slots[active.cursor++] ??= { current: initial }; },
    useState(initial) {
      const index = active.cursor++, slots = active.slots;
      const slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
    },
    useMemo(create, deps) {
      const index = active.cursor++, slots = active.slots, previous = slots[index];
      if (!previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps[i]))) slots[index] = { deps, value: create() };
      return slots[index].value;
    },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(effect, deps) {
      const index = active.cursor++, slots = active.slots, previous = slots[index];
      if (!previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        pending.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: effect() }; });
      }
    },
    lazy: () => 'reorder-wall',
  };
  react.useLayoutEffect = react.useEffect;
  const noStorage = new Proxy({}, { get() { assert.fail('Catalogue zoom must not read or write saved layout preferences.'); } });
  const clock = { now: () => time };
  const window = { performance: clock,
    setTimeout() { assert.fail('The local catalogue gesture does not schedule persistence or shared zoom timers.'); },
    clearTimeout() {}, localStorage: noStorage,
  };
  const globals = { performance: clock, window, localStorage: noStorage,
    getComputedStyle: element => ({ overflowY: element.scrollable ? 'auto' : 'visible' }),
    WheelEvent: { DOM_DELTA_PIXEL: 0, DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 } };
  function element() {
    const eventListeners = new Map();
    const target = { clientHeight: 800, parentElement: null, isConnected: true, profile: false, blocked: false, dialog: false,
      get clientWidth() { return width; }, getBoundingClientRect: () => ({ width }),
      contains(node) { for (let value = node; value; value = value.parentElement) if (value === target) return true; return false; },
      closest(selector) {
        for (let value = target; value; value = value.parentElement) {
          if (selector === '[data-profile-page]' && value.profile) return value;
          if (selector.includes('[hidden]') && value.blocked) return value;
          if (selector.includes('[role="dialog"]') && value.dialog) return value;
        }
        return null;
      },
      querySelectorAll(selector) { assert.equal(selector, '[data-profile-page]'); return [...registry.keys()].filter(node => node.profile && target.contains(node)); },
      addEventListener(type, callback, options) {
        assert.equal(eventListeners.has(type), false, 'The profile must own only one listener per event.');
        if (type === 'wheel') assert.equal(options.passive, false);
        registrationTargets.push(target); eventListeners.set(type, callback);
      },
      removeEventListener(type, callback) {
        assert.equal(eventListeners.get(type), callback);
        removalTargets.push(target); eventListeners.delete(type);
      },
    };
    registry.set(target, eventListeners);
    return target;
  }
  const profileSurface = element(), surface = element(), otherProfileSurface = element(), viewport = element();
  profileSurface.profile = true; otherProfileSurface.profile = true; viewport.scrollable = true;
  surface.parentElement = profileOwner ? profileSurface : null;
  if (viewportOwner && profileOwner) profileSurface.parentElement = viewport;
  const emptyCanvas = element(); emptyCanvas.parentElement = profileSurface;
  const viewportCanvas = element(); viewportCanvas.parentElement = viewport;
  const listeners = registry.get(profileOwner ? viewportOwner ? viewport : profileSurface : surface);
  const gridListeners = registry.get(surface), profileListeners = registry.get(profileSurface);
  const wallSurface = { addEventListener(type) { wallListeners.push(type); }, removeEventListener() {} };
  const contentZoom = sourceModule('src/hooks/useContentZoom.ts', {
    react, '../utils/pinchGesture': pinch, '../utils/projectGridDensity': density,
    '../presentation/usePresentation': { usePresentation: () => 'web' },
  }, globals);
  const { JustifiedImageWall } = sourceModule('src/components/profile/JustifiedImageWall.tsx', {
    react,
    '../../hooks/useElementSize': { useElementSize: () => ({ width, ref: { current: null } }) },
    '../../hooks/useContentZoom': { useContentZoom: (...args) => { callbacks.push(args); return contentZoom.useContentZoom(...args); } },
    '../ui/ZoomReadout': { ZoomReadout: 'zoom-readout' },
    '../../presentation/usePresentation': { usePresentation: () => 'web' },
    '../../presentation/web/WebGalleryControls': { WebGalleryControls: 'gallery-controls' },
    './ImageWallLayout': { ImageWallRows: 'wall-rows', WALL_GAP: 4 },
    './ProjectPageBrowsingContext': { ProjectPageBrowsingProvider: 'page-browsing' },
    './projectCardRows': rowModel,
    './useProjectCardMetadata': { useProjectCardMetadata: () => ({ heights: {}, compactKeys: new Set() }) },
  }, globals);
  const { CatalogueProjectGrid } = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
    react, './JustifiedImageWall': { JustifiedImageWall: 'wall' }, '../../utils/pinchGesture': pinch,
    '../../utils/projectGridDensity': density,
    '../../presentation/usePresentation': { usePresentation: () => mobile ? 'mobile' : 'web' },
  }, globals);
  function component(instance, render) { active = instance; active.cursor = 0; return render(); }
  function dispatch(type, details = {}) {
    time += 16;
    const event = { type, cancelable: true, defaultPrevented: false, timeStamp: time, prevented: 0, target: surface, ...details,
      preventDefault() { this.defaultPrevented = true; this.prevented++; },
      stopPropagation() { assert.fail('Grid density must not swallow propagation.'); },
    };
    for (let target = event.target; target; target = target.parentElement) registry.get(target)?.get(type)?.(event);
    return event;
  }
  return { listeners, wallListeners, callbacks, surface, profileSurface, emptyCanvas, otherProfileSurface, viewport, viewportCanvas,
    gridListeners, profileListeners, registrationTargets, removalTargets,
    advance(milliseconds) { time += milliseconds; },
    wheel(details = {}) {
      return dispatch('wheel', { ctrlKey: true, metaKey: false, deltaMode: 0, deltaY: 10, deltaX: 0, ...details });
    },
    gesture(type, scale = 1, details = {}) { return dispatch(type, { scale, ...details }); },
    touch(type, distance = 100, details = {}) { return dispatch(type, { touches: distance === null ? [] : [{ clientX: 0, clientY: 0 }, { clientX: distance, clientY: 0 }], ...details }); },
    render(nextWidth = width, reorderMode) {
      width = nextWidth;
      const gridTree = component(gridInstance, () => CatalogueProjectGrid({ items, label: 'Creator projects', reorderMode }));
      if (gridTree.ref) gridTree.ref.current = surface;
      const wallProps = nodes(gridTree).find(node => node.type === 'wall').props;
      const tree = component(wallInstance, () => JustifiedImageWall(wallProps));
      tree.ref.current = wallSurface;
      pending.splice(0).forEach(effect => effect());
      const list = nodes(tree).find(node => node.props['data-profile-wall-columns'] !== undefined);
      const rows = nodes(tree).find(node => ['wall-rows', 'reorder-wall'].includes(node.type));
      return { tree, gridTree, wallProps, list, ...rows.props };
    },
    cleanup() { for (const instance of [gridInstance, wallInstance]) instance.slots.forEach(slot => slot?.cleanup?.()); },
  };
}

function verifyPacking(view, width, expectedColumns) {
  assert.equal(view.list.props['data-profile-wall-columns'], expectedColumns);
  assert.equal(nodes(view.tree).find(node => node.type === 'page-browsing').props.columns, expectedColumns);
  assert.deepEqual(Array.from(view.rows).flatMap(row => Array.from(row.items, item => item.key)), items.map(item => item.key));
  for (const row of view.rows) {
    const occupied = row.items.reduce((sum, item) => sum + item.width, 4 * (row.items.length - 1));
    assert.ok(occupied <= width + .001);
    if (row.items.length === expectedColumns) assert.ok(Math.abs(occupied - width) < .001);
    for (const item of row.items) {
      assert.ok(Math.abs(item.width / item.height - item.ratio) < .0001, 'Original artwork ratios are retained.');
      assert.equal(item.content, items.find(original => original.key === item.key).content);
    }
  }
}

test('desktop catalogue starts at five with local gestures and no extra controls or persistence', () => {
  const h = harness(), view = h.render();
  verifyPacking(view, 1200, 5);
  assert.equal(view.wallProps.items, items);
  assert.equal(view.wallProps.label, 'Creator projects');
  assert.equal(view.wallProps.columns, 5);
  assert.equal(view.wallProps.allowZoom, false, 'The desktop wrapper owns gestures; shared/mobile zoom is unchanged.');
  assert.equal(view.wallProps.allowLayoutControls, false);
  assert.equal(view.wallProps.showDensityControl, false);
  assert.equal(view.wallProps.onColumnsChange, undefined);
  assert.deepEqual([...h.listeners.keys()], ['wheel', 'gesturestart', 'gesturechange', 'gestureend', 'touchstart', 'touchmove', 'touchend', 'touchcancel']);
  assert.deepEqual(h.wallListeners, []);
  assert.ok(h.callbacks.every(([, enabled, , onChange]) => enabled === false && onChange === undefined));
  assert.equal(nodes(view.tree).some(node => node.props.role === 'slider' || node.type === 'input' || node.type === 'zoom-readout'), false);
  h.cleanup(); assert.equal(h.listeners.size, 0);
  const reopened = harness(); verifyPacking(reopened.render(), 1200, 5); reopened.cleanup();
});

test('zoom owns only its profile canvas and remains available outside the shortened grid', () => {
  const h = harness(); h.render();
  assert.deepEqual([...new Set(h.registrationTargets)], [h.profileSurface]);
  assert.equal(h.gridListeners.size, 0, 'The nested grid cannot receive a second density handler.');
  h.wheel({ target: h.emptyCanvas, deltaY: 320 }); verifyPacking(h.render(), 1200, 13);
  h.wheel({ target: h.emptyCanvas, deltaY: -400 }); verifyPacking(h.render(), 1200, 3);
  const outside = h.wheel({ target: h.otherProfileSurface, deltaY: 400 });
  assert.equal(outside.prevented, 0);
  verifyPacking(h.render(), 1200, 3);
  assert.deepEqual([...new Set(h.registrationTargets)], [h.profileSurface], 'Unrelated profiles never acquire this listener.');
  h.cleanup();
  assert.deepEqual(h.removalTargets, h.registrationTargets);
  assert.equal(h.profileListeners.size, 0); assert.equal(h.gridListeners.size, 0);
});

test('an isolated grid without a profile owner retains the same gesture and cleanup behavior', () => {
  const h = harness({ profileOwner: false }); h.render();
  assert.deepEqual([...new Set(h.registrationTargets)], [h.surface]);
  assert.equal(h.profileListeners.size, 0);
  h.wheel(); verifyPacking(h.render(), 1200, 6);
  h.cleanup();
  assert.deepEqual(h.removalTargets, h.registrationTargets);
  assert.equal(h.gridListeners.size, 0);
});

test('many zoom packets before rendering reach both endpoints without stale-state loss', () => {
  const h = harness(); h.render();
  for (let packet = 0; packet < 30; packet++) h.wheel();
  verifyPacking(h.render(), 1200, 13);
  for (let packet = 0; packet < 30; packet++) h.wheel({ deltaY: -40 });
  verifyPacking(h.render(), 1200, 3);
  h.wheel({ deltaY: -400 }); verifyPacking(h.render(), 1200, 3);
  h.wheel({ deltaY: 400 }); verifyPacking(h.render(), 1200, 13);
  h.cleanup();
});

test('trackpad packets accumulate across renders and still work after capture prevents browser zoom', () => {
  const h = harness(); h.render(); const listener = h.listeners.get('wheel');
  for (let packet = 0; packet < 9; packet++) h.wheel({ deltaY: 1, defaultPrevented: true });
  verifyPacking(h.render(), 1200, 5);
  const zoom = h.wheel({ deltaY: 6, defaultPrevented: true });
  assert.equal(zoom.defaultPrevented, true);
  verifyPacking(h.render(), 1200, 6);
  assert.equal(h.listeners.get('wheel'), listener, 'A density render cannot discard the in-progress packet accumulator.');
  h.wheel({ deltaY: 5 }); verifyPacking(h.render(), 1200, 7);
  h.wheel({ ctrlKey: false, metaKey: true, deltaY: -10 }); verifyPacking(h.render(), 1200, 6);
  h.cleanup();
});

test('ordinary wheels and sideways trackpad movement remain native scrolling', () => {
  const h = harness(); h.render();
  for (const deltaMode of [0, 1, 2]) {
    const event = h.wheel({ ctrlKey: false, metaKey: false, deltaMode, deltaY: 80, deltaX: 50 });
    assert.equal(event.prevented, 0);
    assert.equal(event.defaultPrevented, false);
  }
  h.wheel({ deltaY: 0, deltaX: 80 });
  verifyPacking(h.render(), 1200, 5);
  h.cleanup();
});

test('direction reversal and idle gaps discard partial gestures while delta modes normalize', () => {
  const h = harness(); h.render();
  h.wheel({ deltaY: 6 }); h.wheel({ deltaY: -4 }); verifyPacking(h.render(), 1200, 5);
  h.wheel({ deltaY: -6 }); verifyPacking(h.render(), 1200, 4);
  h.wheel({ deltaY: 8 }); h.advance(221); h.wheel({ deltaY: 2 }); verifyPacking(h.render(), 1200, 4);
  h.wheel({ deltaY: 8 }); verifyPacking(h.render(), 1200, 5);
  h.cleanup();
  const lines = harness(); lines.render();
  lines.wheel({ deltaMode: 1, deltaY: .25 }); lines.wheel({ deltaMode: 1, deltaY: .25 }); verifyPacking(lines.render(), 1200, 5);
  lines.wheel({ deltaMode: 1, deltaY: .25 }); verifyPacking(lines.render(), 1200, 6); lines.cleanup();
  const pages = harness(); pages.render(); pages.wheel({ deltaMode: 2, deltaY: .0125 }); verifyPacking(pages.render(), 1200, 6); pages.cleanup();
});

test('narrow fitting retains the local thirteen-column choice and original artwork on return', () => {
  const h = harness(); h.render();
  for (let packet = 0; packet < 8; packet++) h.wheel();
  verifyPacking(h.render(), 1200, 13);
  for (const [width, columns] of [[800, 13], [360, 6], [120, 2], [50, 1], [0, 1], [1200, 13]]) {
    const view = h.render(width);
    assert.equal(view.wallProps.columns, 13, 'Rendering a narrow fallback never overwrites the viewer choice.');
    if (width > 0) verifyPacking(view, width, columns);
    else { assert.equal(view.list.props['data-profile-wall-columns'], columns); assert.equal(view.rows.length, 0); }
  }
  h.cleanup();
});

test('reorder preserves geometry and callbacks, suspends gestures and clears partial packets', () => {
  const h = harness(), moved = []; h.render(); h.wheel({ deltaY: 15 });
  const normal = h.render(), reorderMode = { enabled: true, onMove: (...args) => moved.push(args), onMoveByOffset() {} };
  verifyPacking(normal, 1200, 6);
  const reordered = h.render(1200, reorderMode);
  assert.deepEqual(reordered.rows, normal.rows);
  assert.equal(reordered.reorderMode, reorderMode);
  assert.equal(h.listeners.size, 0);
  reordered.reorderMode.onMove('project-0', 'project-4');
  assert.deepEqual(moved, [['project-0', 'project-4']]);
  h.wheel({ deltaY: 400 }); verifyPacking(h.render(1200, reorderMode), 1200, 6);
  verifyPacking(h.render(), 1200, 6);
  h.wheel({ deltaY: 5 }); verifyPacking(h.render(), 1200, 6);
  h.wheel({ deltaY: 5 }); verifyPacking(h.render(), 1200, 7);
  h.cleanup(); assert.equal(h.listeners.size, 0);
});

test('a gentle physical-sized wheel gesture responds below the former forty-pixel threshold', () => {
  const h = harness(); h.render();
  for (let packet = 0; packet < 6; packet++) h.wheel({ deltaY: -2 });
  verifyPacking(h.render(), 1200, 4);
  for (let packet = 0; packet < 6; packet++) h.wheel({ deltaY: 2 });
  verifyPacking(h.render(), 1200, 5);
  h.cleanup();
});

test('the nearest profile scrollport covers exposed canvas and excludes other, hidden and dialog scopes', () => {
  const h = harness({ viewportOwner: true }); h.render();
  assert.deepEqual([...new Set(h.registrationTargets)], [h.viewport]);
  assert.equal(h.profileListeners.size, 0);
  h.wheel({ target: h.viewportCanvas, deltaY: 12 }); verifyPacking(h.render(), 1200, 6);
  h.otherProfileSurface.parentElement = h.viewport;
  assert.equal(h.wheel({ target: h.otherProfileSurface }).prevented, 0);
  assert.equal(h.wheel({ target: h.viewportCanvas }).prevented, 0, 'Ambiguous shared canvas belongs to neither profile.');
  verifyPacking(h.render(), 1200, 6);
  h.otherProfileSurface.blocked = true;
  h.wheel({ target: h.viewportCanvas }); verifyPacking(h.render(), 1200, 7);
  h.viewportCanvas.dialog = true;
  assert.equal(h.wheel({ target: h.viewportCanvas }).prevented, 0); verifyPacking(h.render(), 1200, 7);
  h.viewportCanvas.dialog = false;
  for (const element of [h.profileSurface, h.surface]) {
    element.blocked = true;
    assert.equal(h.wheel({ target: h.viewportCanvas }).prevented, 0); verifyPacking(h.render(), 1200, 7);
    element.blocked = false;
  }
  h.profileSurface.isConnected = false;
  assert.equal(h.wheel({ target: h.viewportCanvas }).prevented, 0);
  h.cleanup(); assert.equal(h.listeners.size, 0); assert.deepEqual(h.removalTargets, h.registrationTargets);
});

test('native scale gestures spread to fewer projects, contract to more, clamp and clean up', () => {
  const h = harness(); h.render();
  const start = h.gesture('gesturestart', 1, { defaultPrevented: true }); assert.equal(start.prevented, 1);
  h.gesture('gesturechange', 1.1); verifyPacking(h.render(), 1200, 4);
  h.gesture('gesturechange', .8); verifyPacking(h.render(), 1200, 7);
  h.gesture('gesturechange', 100); verifyPacking(h.render(), 1200, 3);
  h.gesture('gesturechange', .001); verifyPacking(h.render(), 1200, 13);
  h.gesture('gestureend');
  h.gesture('gesturestart'); h.gesture('gesturechange', 1.1); verifyPacking(h.render(), 1200, 12);
  h.gesture('gesturechange', NaN); h.gesture('gesturechange', Infinity); h.gesture('gesturechange', 0);
  verifyPacking(h.render(), 1200, 12);
  h.cleanup(); assert.equal(h.listeners.size, 0);
});

test('desktop two-touch pinches work while single-finger scroll, cancellation and mobile stay unchanged', () => {
  const h = harness(); h.render();
  assert.equal(h.touch('touchstart', 100, { touches: [{ clientX: 0, clientY: 0 }] }).prevented, 0);
  h.touch('touchstart', 100); h.touch('touchmove', 110); verifyPacking(h.render(), 1200, 4);
  h.touch('touchmove', 90); verifyPacking(h.render(), 1200, 6);
  h.touch('touchcancel', null); h.touch('touchmove', 200); verifyPacking(h.render(), 1200, 6);
  h.touch('touchstart', 100); h.touch('touchmove', 150); verifyPacking(h.render(), 1200, 3);
  h.touch('touchend', null); h.cleanup(); assert.equal(h.listeners.size, 0);
  const mobile = harness({ mobile: true }); verifyPacking(mobile.render(), 1200, 5);
  assert.equal(mobile.listeners.size, 0);
  mobile.wheel({ deltaY: -12 }); mobile.gesture('gesturestart'); mobile.gesture('gesturechange', 2);
  mobile.touch('touchstart'); mobile.touch('touchmove', 200); verifyPacking(mobile.render(), 1200, 5); mobile.cleanup();
});

test('Apple native gesture ordering owns simultaneous touch/wheel packets and can take over partial wheel noise', () => {
  const h = harness(); h.render(); h.wheel({ deltaY: -2 });
  h.gesture('gesturestart'); h.touch('touchstart', 100);
  h.gesture('gesturechange', 1.1); h.touch('touchmove', 120); h.wheel({ deltaY: -12 });
  verifyPacking(h.render(), 1200, 4);
  h.gesture('gestureend'); h.touch('touchend', null); h.wheel({ deltaY: -12 });
  verifyPacking(h.render(), 1200, 4);
  h.advance(221); h.wheel({ deltaY: 10 }); verifyPacking(h.render(), 1200, 5); h.cleanup();
  const touch = harness(); touch.render(); touch.touch('touchstart'); touch.gesture('gesturestart');
  touch.touch('touchmove', 110); touch.gesture('gesturechange', 1.2); touch.wheel({ deltaY: -12 });
  verifyPacking(touch.render(), 1200, 4); touch.touch('touchend', null); touch.cleanup();
});

test('a committed wheel stream owns duplicates while a fresh native gesture works after the stream', () => {
  const h = harness(); h.render(); h.wheel({ deltaY: -10 });
  h.gesture('gesturestart'); h.touch('touchstart'); h.gesture('gesturechange', 1.1); h.touch('touchmove', 110);
  verifyPacking(h.render(), 1200, 4);
  h.wheel({ deltaY: -10 }); verifyPacking(h.render(), 1200, 3);
  h.gesture('gestureend'); h.touch('touchend', null); h.advance(221);
  h.gesture('gesturestart'); h.gesture('gesturechange', .8); verifyPacking(h.render(), 1200, 5);
  h.render(1200, { enabled: true }); assert.equal(h.listeners.size, 0);
  h.gesture('gesturechange', 2); verifyPacking(h.render(1200, { enabled: true }), 1200, 5);
  h.render(); h.gesture('gesturestart'); h.gesture('gesturechange', 1.1); verifyPacking(h.render(), 1200, 4);
  h.cleanup(); assert.equal(h.listeners.size, 0);
});
