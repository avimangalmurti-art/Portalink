import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
const rowModel = sourceModule('src/components/profile/projectCardRows.ts');
const density = sourceModule('src/utils/projectGridDensity.ts');
const pinch = sourceModule('src/utils/pinchGesture.ts');
const nodes = tree => !React.isValidElement(tree) ? [] : [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)];
const items = Array.from({ length: 26 }, (_, i) => ({ key: 'project-' + i, ratio: [.7, 1.3, 1, .72, 1.5][i % 5], content: React.createElement('artwork', { id: i }) }));

// Actual wrapper/controller/packing; only scheduling and DOM measurement are controlled.
function harness({ profileOwner = true, viewportOwner = false, mobile = false, modelItems = items, footerHeight = 0 } = {}) {
  let width = 1200, time = 1000, active, nextId = 0, controller, lastView;
  let reads = 0, paints = 0, writes = 0, scrollWrites = 0, transformWrites = 0;
  const gridInstance = { slots: [] }, wallInstance = { slots: [] };
  const pending = [], wallListeners = [], registrations = [], removals = [], commits = [], anchors = [], restorations = [], stops = [];
  const registry = new Map(), frames = new Map(), timers = new Map(), windowEvents = new Map(), cells = new Map();
  const react = { ...React,
    useRef(initial) { return active.slots[active.cursor++] ??= { current: initial }; },
    useState(initial) { const instance = active, index = instance.cursor++;
      const slot = instance.slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, next => { if (instance === gridInstance) writes++; slot.value = typeof next === 'function' ? next(slot.value) : next; }]; },
    useMemo(create, deps) { const index = active.cursor++, previous = active.slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) active.slots[index] = { deps, value: create() };
      return active.slots[index].value; },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(effect, deps) { const instance = active, index = instance.cursor++, previous = instance.slots[index];
      if (!previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps[i])))
        pending.push(() => { previous?.cleanup?.(); instance.slots[index] = { deps, cleanup: effect() }; }); },
    lazy: () => 'reorder-wall',
  };
  react.useLayoutEffect = react.useEffect;
  const noStorage = new Proxy({}, { get() { assert.fail('Viewing density cannot persist preferences.'); } });
  const window = { performance: { now: () => time }, localStorage: noStorage,
    setTimeout(run, delay) { const id = ++nextId; timers.set(id, { run, at: time + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(run) { const id = ++nextId; frames.set(id, run); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    addEventListener(type, fn) { windowEvents.set(type, fn); },
    removeEventListener(type, fn) { if (windowEvents.get(type) === fn) windowEvents.delete(type); },
  };
  const globals = { window, performance: window.performance, localStorage: noStorage,
    getComputedStyle(element) { reads++; return { overflowY: element.scrollable ? 'auto' : 'visible', width: width + 'px', marginTop: '0px', scale: '1' }; } };
  function style(paint = false) {
    const values = {}, priorities = {}, api = { getPropertyValue: name => values[name] ?? '', getPropertyPriority: name => priorities[name] ?? '',
      setProperty(name, value, priority = '') { values[name] = String(value); priorities[name] = priority; if (paint && name === 'height') paints++; },
      removeProperty(name) { delete values[name]; delete priorities[name]; } };
    return new Proxy(api, { get: (target, name) => name in target ? target[name] : values[name] ?? '',
      set(_target, name, value) { values[name] = String(value); delete priorities[name]; if (paint && name === 'height') paints++;
        if (name === 'transform') transformWrites++; return true; } });
  }
  function element() {
    const listeners = new Map(), attrs = new Map();
    const target = { clientHeight: 800, scrollTop: 0, parentElement: null, isConnected: true, profile: false, blocked: false, dialog: false, dataset: {}, style: style(),
      get clientWidth() { reads++; return width; }, getBoundingClientRect() { reads++; return { width, top: 0 }; },
      contains(node) { for (let value = node; value; value = value.parentElement) if (value === target) return true; return false; },
      closest(selector) { for (let value = target; value; value = value.parentElement) {
        if (selector === '[data-profile-page]' && value.profile) return value;
        if (selector.includes('[hidden]') && value.blocked) return value;
        if (selector.includes('[role="dialog"]') && value.dialog) return value;
        if (selector === '[data-catalogue-zoom-preview]' && value.hasAttribute(selector.slice(1, -1))) return value;
      } return null; },
      setAttribute(name, value) { attrs.set(name, value); }, removeAttribute(name) { attrs.delete(name); }, hasAttribute: name => attrs.has(name),
      querySelector: () => null,
      querySelectorAll(selector) { assert.equal(selector, '[data-profile-page]'); return [...registry.keys()].filter(node => node.profile && target.contains(node)); },
      addEventListener(type, fn, options) { assert.equal(listeners.has(type), false); if (type === 'wheel') assert.equal(options.passive, false);
        registrations.push([target, type]); listeners.set(type, fn); },
      removeEventListener(type, fn) { assert.equal(listeners.get(type), fn); removals.push([target, type]); listeners.delete(type); },
    };
    let scrollTop = 0;
    Object.defineProperty(target, 'scrollTop', { get: () => scrollTop, set: value => { scrollWrites++; scrollTop = value; } });
    registry.set(target, listeners); return target;
  }
  const profile = element(), grid = element(), other = element(), viewport = element(), blank = element(), innerBlank = element(), wall = element();
  profile.profile = true; other.profile = true; viewport.scrollable = true;
  grid.parentElement = profileOwner ? profile : null;
  if (viewportOwner && profileOwner) profile.parentElement = viewport;
  blank.parentElement = viewport; innerBlank.parentElement = profile; wall.parentElement = grid;
  wall.style = style(true);
  wall.querySelectorAll = selector => { assert.equal(selector, '[data-project-card-key]'); return [...cells.values()]; };
  grid.querySelector = selector => { assert.equal(selector, '[data-stable-catalogue-wall]'); return wall; };
  const listeners = registry.get(profileOwner ? viewportOwner ? viewport : profile : grid);
  const contentZoom = sourceModule('src/hooks/useContentZoom.ts', { react, '../utils/pinchGesture': pinch,
    '../utils/projectGridDensity': density, '../presentation/usePresentation': { usePresentation: () => 'web' } }, globals);
  const { JustifiedImageWall } = sourceModule('src/components/profile/JustifiedImageWall.tsx', {
    react, '../../hooks/useElementSize': { useElementSize: () => ({ width, ref: { current: null } }) },
    '../../hooks/useContentZoom': { useContentZoom: contentZoom.useContentZoom },
    '../ui/ZoomReadout': { ZoomReadout: 'zoom-readout' }, '../../presentation/usePresentation': { usePresentation: () => 'web' },
    '../../presentation/web/WebGalleryControls': { WebGalleryControls: 'gallery-controls' },
    './ImageWallLayout': { ImageWallRows: 'wall-rows', WALL_GAP: 4 },
    './ProjectPageBrowsingContext': { ProjectPageBrowsingProvider: 'page-browsing' }, './projectCardRows': rowModel,
    './useProjectCardMetadata': { useProjectCardMetadata: () => ({ heights: Object.fromEntries(modelItems.map(item => [item.key, footerHeight])), compactKeys: new Set() }) },
  }, globals);
  const geometry = sourceModule('src/components/profile/catalogueGridGesture.ts', {
    './ImageWallLayout': { WALL_GAP: 4 }, './projectCardRows': rowModel,
  }, globals);
  const { CatalogueProjectGrid } = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
    react, 'react-dom': { flushSync(run) { commits.push(grid.hasAttribute('data-catalogue-zoom-preview')); run(); render(); } },
    './JustifiedImageWall': { JustifiedImageWall: 'wall' }, '../../utils/pinchGesture': pinch,
    '../../presentation/usePresentation': { usePresentation: () => mobile ? 'mobile' : 'web' },
    './catalogueGridGesture': { createCatalogueGridGesture: options => controller = geometry.createCatalogueGridGesture(options) },
    './ProjectPageBrowsingContext': {
      captureCatalogueDensityAnchor(surface) { assert.equal(surface, grid); anchors.push(grid.hasAttribute('data-catalogue-zoom-preview')); return { projectId: 'project-0', offset: 20 }; },
      restoreCatalogueDensityAnchor(surface) { assert.equal(surface, grid); restorations.push(grid.hasAttribute('data-catalogue-zoom-preview')); return () => stops.push(true); },
    },
  }, globals);
  function component(instance, run) { active = instance; instance.cursor = 0; return run(); }
  function render(nextWidth = width, reorderMode) {
    width = nextWidth;
    const gridTree = component(gridInstance, () => CatalogueProjectGrid({ items: modelItems, label: 'Creator projects', reorderMode }));
    gridTree.ref.current = grid;
    const wallProps = nodes(gridTree).find(node => node.type === 'wall').props;
    const tree = component(wallInstance, () => JustifiedImageWall(wallProps));
    tree.ref.current = { addEventListener: type => wallListeners.push(type), removeEventListener() {} };
    const list = nodes(tree).find(node => node.props['data-profile-wall-columns'] !== undefined);
    const rows = nodes(tree).find(node => ['wall-rows', 'reorder-wall'].includes(node.type));
    geometry.cancelCatalogueGridGestureForLayout(grid);
    const layout = rowModel.positionImageWallRows(rows.props.rows);
    wall.style.height = layout.height + 'px';
    for (const cell of layout.cells) {
      let node = cells.get(cell.item.key);
      if (!node) { node = element(); node.dataset.projectCardKey = cell.item.key; node.parentElement = wall; cells.set(cell.item.key, node); }
      Object.assign(node.style, { left: cell.x + 'px', top: cell.y + 'px', width: cell.item.width + 'px' });
      node.style.setProperty('--project-cover-height', cell.item.height + 'px');
      if (footerHeight > 0) {
        node.querySelector = selector => selector === '[data-project-card-metadata]' ? {
          closest: () => null, getBoundingClientRect: () => { reads++; return { height: footerHeight }; },
        } : null;
        node.getBoundingClientRect = () => { reads++; return { width: parseFloat(node.style.width),
          height: parseFloat(node.style.getPropertyValue('--project-cover-height')) + footerHeight, top: parseFloat(node.style.top) }; };
      }
    }
    pending.splice(0).forEach(effect => effect());
    lastView = { tree, gridTree, wallProps, list, ...rows.props }; return lastView;
  }
  function dispatch(type, details = {}) {
    time += 4;
    const event = { type, cancelable: true, defaultPrevented: false, prevented: 0, timeStamp: time, target: grid, ...details,
      preventDefault() { this.defaultPrevented = true; this.prevented++; }, stopPropagation() { assert.fail('Gestures must keep propagation.'); } };
    for (let target = event.target; target; target = target.parentElement) registry.get(target)?.get(type)?.(event);
    return event;
  }
  return { render, grid, profile, other, blank, innerBlank, viewport, wall, cells, listeners, commits, anchors, restorations, stops, frames, timers, registrations, removals, wallListeners,
    get controller() { return controller; }, get reads() { return reads; }, get paints() { return paints; }, get writes() { return writes; },
    get scrollWrites() { return scrollWrites; }, get transformWrites() { return transformWrites; }, get view() { return lastView; },
    advance(ms) { time += ms; },
    wheel(details = {}) { return dispatch('wheel', { ctrlKey: true, metaKey: false, deltaMode: 0, deltaY: 10, deltaX: 0, ...details }); },
    gesture(type, scale = 1, details = {}) { return dispatch(type, { scale, ...details }); },
    touch(type, distance = 100, details = {}) { return dispatch(type, { touches: distance === null ? [] : [{ clientX: 0, clientY: 0 }, { clientX: distance, clientY: 0 }], ...details }); },
    pointer(details = {}) { return dispatch('pointerdown', { pointerType: 'mouse', ...details }); },
    key(key) { return dispatch('keydown', { key }); },
    paint() { const batch = [...frames.values()]; frames.clear(); batch.forEach(run => run(time)); },
    idle(ms = 160) { time += ms; for (const [id, timer] of [...timers]) if (timer.at <= time) { timers.delete(id); timer.run(); } return lastView; },
    resize() { windowEvents.get('resize')?.(); },
    cleanup() { [gridInstance, wallInstance].forEach(instance => instance.slots.forEach(slot => slot?.cleanup?.())); assert.equal(windowEvents.size, 0); },
  };
}
function verifyPacking(view, width, expectedColumns) {
  assert.equal(view.list.props['data-profile-wall-columns'], expectedColumns);
  assert.equal(nodes(view.tree).find(node => node.type === 'page-browsing').props.columns, expectedColumns);
  assert.deepEqual(Array.from(view.rows).flatMap(row => Array.from(row.items, item => item.key)), items.map(item => item.key));
  for (const row of view.rows) for (const item of row.items) assert.ok(Math.abs(item.width / item.height - item.ratio) < .0001);
  for (const row of view.rows.filter(row => row.items.length === expectedColumns))
    assert.ok(Math.abs(row.items.reduce((sum, item) => sum + item.width, 4 * (row.items.length - 1)) - width) < .001);
}
function projected(cell) {
  const match = /translate3d\(([^,]+), ([^,]+), 0\) scale\(([^)]+)\)/.exec(cell.style.transform);
  const x = match ? parseFloat(match[1]) : 0, y = match ? parseFloat(match[2]) : 0, scale = match ? Number(match[3]) : 1;
  return { x: parseFloat(cell.style.left) + x, y: parseFloat(cell.style.top) + y,
    width: parseFloat(cell.style.width) * scale, height: parseFloat(cell.style.getPropertyValue('--project-cover-height')) * scale };
}
test('desktop defaults retain stable artwork with no persistence or extra layout controls', () => {
  const h = harness(), view = h.render(); verifyPacking(view, 1200, 5);
  assert.equal(view.wallProps.stableCards, true); assert.equal(view.wallProps.allowZoom, false);
  assert.equal(view.wallProps.allowLayoutControls, false); assert.equal(view.wallProps.showDensityControl, false);
  assert.equal(view.wallProps.onColumnsChange, undefined); assert.deepEqual(h.wallListeners, []);
  assert.deepEqual([...h.listeners.keys()], ['wheel', 'gesturestart', 'gesturechange', 'gestureend', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'keydown']);
  assert.equal(h.frames.size, 0); assert.equal(h.commits.length, 0); h.cleanup(); assert.equal(h.listeners.size, 0);
});
test('many tiny wheel packets produce one paint per frame with no intermediate React writes or geometry reads', () => {
  const h = harness(); h.render(); const identities = [...h.cells.values()];
  const intrinsic = identities.map(cell => [cell.style.left, cell.style.top, cell.style.width, cell.style.getPropertyValue('--project-cover-height')]);
  h.wheel({ deltaY: -.2 }); const reads = h.reads, paints = h.paints;
  for (let i = 0; i < 99; i++) h.wheel({ deltaY: -.2, defaultPrevented: true });
  assert.equal(h.reads, reads); assert.equal(h.frames.size, 1); assert.equal(h.commits.length, 0); assert.equal(h.writes, 0);
  h.paint(); assert.equal(h.paints, paints); assert.equal(h.transformWrites, items.length); assert.equal(h.reads, reads);
  assert.equal(h.scrollWrites, 0); assert.ok(Math.abs(h.controller.value - 3) < 1e-10);
  const target = rowModel.positionImageWallRows(rowModel.packProjectCardRows(items, 1200, 3, 1200 / 3 / .82));
  for (const [index, cell] of [...h.cells.values()].entries()) {
    assert.equal(cell, identities[index]);
    assert.deepEqual([cell.style.left, cell.style.top, cell.style.width, cell.style.getPropertyValue('--project-cover-height')], intrinsic[index]);
    const visible = projected(cell), expected = target.cells[index];
    assert.ok(Math.abs(visible.width / visible.height - items[index].ratio) < 1e-9);
    assert.ok(Math.abs(visible.x - expected.x) < 1e-8); assert.ok(Math.abs(visible.y - expected.y) < 1e-8);
    assert.ok(Math.abs(visible.width - expected.item.width) < 1e-8);
  }
  h.idle(159); assert.equal(h.commits.length, 0); h.idle(1);
  verifyPacking(h.view, 1200, 3); assert.deepEqual(h.commits, [true]); assert.deepEqual(h.anchors, [true]); assert.deepEqual(h.restorations, [false]);
  assert.equal(h.grid.hasAttribute('data-catalogue-zoom-preview'), false); h.cleanup();
});
test('fractional preview follows tiny reversals immediately and snaps only once at wheel idle', () => {
  const h = harness(); h.render(); const cell = h.cells.get('project-0'), initial = parseFloat(cell.style.width);
  h.wheel({ deltaY: -.3 }); h.paint(); assert.ok(projected(cell).width > initial);
  h.wheel({ deltaY: .6 }); h.paint(); assert.ok(projected(cell).width < initial);
  assert.equal(h.commits.length, 0); h.idle(); verifyPacking(h.view, 1200, 5); assert.equal(h.commits.length, 1); h.cleanup();
});
test('gentle twelve-pixel gestures select one column in either direction', () => {
  const h = harness(); h.render(); for (let i = 0; i < 6; i++) h.wheel({ deltaY: -2 });
  h.idle(); verifyPacking(h.view, 1200, 4);
  for (let i = 0; i < 6; i++) h.wheel({ deltaY: 2 }); h.idle(); verifyPacking(h.view, 1200, 5); h.cleanup();
});
test('native frame streams commit once on end and clamp their final integer', () => {
  const h = harness(); h.render(); h.gesture('gesturestart');
  for (let i = 1; i <= 100; i++) { h.gesture('gesturechange', 1 + i / 500); if (i % 4 === 0) h.paint(); }
  assert.equal(h.commits.length, 0); assert.equal(h.writes, 0); h.gesture('gestureend');
  verifyPacking(h.view, 1200, 3); assert.equal(h.commits.length, 1);
  h.gesture('gesturestart'); h.gesture('gesturechange', .001); h.gesture('gestureend'); verifyPacking(h.view, 1200, 13);
  h.gesture('gesturestart'); h.gesture('gesturechange', 100); h.gesture('gestureend'); verifyPacking(h.view, 1200, 3); h.cleanup();
});
test('Apple native ordering and duplicate wheel packets use one channel, including partial-wheel takeover', () => {
  const h = harness(); h.render(); h.wheel({ deltaY: -2 }); h.gesture('gesturestart'); h.touch('touchstart');
  h.gesture('gesturechange', 1.1); h.touch('touchmove', 120); h.wheel({ deltaY: -12 }); h.paint();
  assert.equal(h.controller.value, 4); assert.equal(h.commits.length, 0);
  h.gesture('gestureend'); h.touch('touchend', null); h.wheel({ deltaY: -12 }); verifyPacking(h.view, 1200, 4);
  assert.equal(h.commits.length, 1); h.advance(221); h.wheel({ deltaY: 10 }); h.idle(); verifyPacking(h.view, 1200, 5); h.cleanup();
});
test('wheel feedback owns duplicate native forms and touch-first ownership remains stable', () => {
  const h = harness(); h.render(); h.wheel({ deltaY: -10 }); h.gesture('gesturestart'); h.gesture('gesturechange', 1.2);
  h.touch('touchstart'); h.touch('touchmove', 120); h.idle(); verifyPacking(h.view, 1200, 4); assert.equal(h.commits.length, 1); h.cleanup();
  const touch = harness(); touch.render(); touch.touch('touchstart'); touch.gesture('gesturestart');
  touch.touch('touchmove', 110); touch.gesture('gesturechange', 1.2); touch.wheel({ deltaY: -12 });
  assert.equal(touch.commits.length, 0); touch.touch('touchend', null); verifyPacking(touch.view, 1200, 4);
  touch.touch('touchstart'); touch.touch('touchmove', 90); touch.touch('touchend', null); verifyPacking(touch.view, 1200, 5); touch.cleanup();
});
test('nearest scrollport includes exposed canvas but excludes other profiles, dialogs and hidden content', () => {
  const h = harness({ viewportOwner: true }); h.render();
  assert.deepEqual([...new Set(h.registrations.map(([target]) => target))], [h.viewport]);
  h.wheel({ target: h.blank, deltaY: 12 }); h.idle(); verifyPacking(h.view, 1200, 6);
  h.other.parentElement = h.viewport;
  assert.equal(h.wheel({ target: h.other }).prevented, 0); assert.equal(h.wheel({ target: h.blank }).prevented, 0);
  h.other.blocked = true; h.wheel({ target: h.blank }); h.idle(); verifyPacking(h.view, 1200, 7);
  h.blank.dialog = true; assert.equal(h.wheel({ target: h.blank }).prevented, 0); h.blank.dialog = false;
  for (const element of [h.profile, h.grid]) { element.blocked = true; assert.equal(h.wheel({ target: h.blank }).prevented, 0); element.blocked = false; }
  h.profile.isConnected = false; assert.equal(h.wheel({ target: h.blank }).prevented, 0); h.cleanup();
  assert.deepEqual(h.removals, h.registrations);
});
test('profile canvas and isolated grids retain scoped wheel behavior and complete cleanup', () => {
  for (const profileOwner of [true, false]) {
    const h = harness({ profileOwner }); h.render();
    h.wheel({ target: profileOwner ? h.innerBlank : h.grid, deltaY: 400 }); h.idle(); verifyPacking(h.view, 1200, 13);
    h.wheel({ deltaY: -400 }); h.idle(); verifyPacking(h.view, 1200, 3);
    h.wheel(); assert.equal(h.frames.size, 1); h.cleanup(); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    assert.equal(h.grid.hasAttribute('data-catalogue-zoom-preview'), false);
  }
});
test('ordinary scroll and malformed zoom remain inert while line/page modes normalize', () => {
  const h = harness(); h.render();
  for (const deltaMode of [0, 1, 2]) assert.equal(h.wheel({ ctrlKey: false, deltaMode, deltaY: 80 }).prevented, 0);
  h.wheel({ deltaY: 0, deltaX: 80 }); h.wheel({ deltaY: NaN });
  assert.equal(h.touch('touchstart', 100, { touches: [{ clientX: 0, clientY: 0 }] }).prevented, 0);
  h.gesture('gesturestart', 0); h.gesture('gesturechange', Infinity);
  assert.equal(h.controller.active, false); assert.equal(h.commits.length, 0); h.cleanup();
  for (const details of [{ deltaMode: 1, deltaY: .625 }, { deltaMode: 2, deltaY: .0125 }]) {
    const unit = harness(); unit.render(); unit.wheel(details); unit.idle(); verifyPacking(unit.view, 1200, 6); unit.cleanup();
  }
});
test('reorder, resize, hidden state and mobile cancel preview without density commits', () => {
  const h = harness(); h.render(); h.wheel({ deltaY: 12 }); h.paint();
  h.render(1200, { enabled: true, onMove() {} }); assert.equal(h.listeners.size, 0); assert.equal(h.commits.length, 0);
  assert.equal(h.grid.hasAttribute('data-catalogue-zoom-preview'), false);
  h.render(); h.gesture('gesturestart'); h.gesture('gesturechange', 1.1); h.resize();
  assert.equal(h.frames.size, 0); assert.equal(h.controller.active, false); assert.equal(h.commits.length, 0);
  h.wheel(); h.profile.blocked = true; h.idle(); assert.equal(h.commits.length, 0); h.cleanup();
  const mobile = harness({ mobile: true }); verifyPacking(mobile.render(), 1200, 5); assert.equal(mobile.listeners.size, 0);
  mobile.wheel(); mobile.gesture('gesturestart'); mobile.gesture('gesturechange', 2); mobile.touch('touchstart'); mobile.touch('touchmove', 200);
  assert.equal(mobile.frames.size, 0); assert.equal(mobile.commits.length, 0); mobile.cleanup();
});
test('external same-column commits cancel before mutation and cannot restore stale width or ratios', () => {
  const h = harness(); h.render(); h.wheel({ deltaY: 2 }); h.paint();
  verifyPacking(h.render(800), 800, 5);
  const widthAfter = h.cells.get('project-0').style.width;
  h.idle(); assert.equal(h.cells.get('project-0').style.width, widthAfter); assert.equal(h.commits.length, 0);
  h.wheel({ deltaY: 2 }); h.paint();
  const previousRatio = items[0].ratio; items[0].ratio = 1.9;
  try { verifyPacking(h.render(800), 800, 5); h.idle(); assert.equal(h.commits.length, 0); }
  finally { items[0].ratio = previousRatio; h.cleanup(); }
});
test('deep-scroll preview retains a visible card offset using cached positions and initial extent', () => {
  const h = harness({ viewportOwner: true }); h.render(); h.viewport.scrollTop = 600;
  h.wall.getBoundingClientRect = () => ({ width: 1200, top: -600 });
  const cell = [...h.cells.values()].find(node => parseFloat(node.style.top) + parseFloat(node.style.getPropertyValue('--project-cover-height')) > 600);
  const offset = parseFloat(cell.style.top) - h.viewport.scrollTop, extent = h.wall.style.height;
  h.wheel({ deltaY: 12 }); h.paint();
  assert.ok(Math.abs(projected(cell).y - h.viewport.scrollTop - offset) < 1e-8);
  assert.ok(parseFloat(h.wall.style.getPropertyValue('min-height')) >= parseFloat(extent));
  h.idle(); assert.equal(h.wall.style.getPropertyValue('min-height'), ''); h.cleanup();
});
test('narrow fitting retains requested density and new input stops restoration', () => {
  const h = harness(); h.render(); h.wheel({ deltaY: 400 }); h.idle(); verifyPacking(h.view, 1200, 13);
  for (const [width, count] of [[800, 13], [360, 6], [120, 2], [50, 1], [1200, 13]]) {
    const view = h.render(width); assert.equal(view.wallProps.columns, 13); verifyPacking(view, width, count);
  }
  assert.equal(h.stops.length, 0); h.wheel({ deltaY: -10 }); assert.equal(h.stops.length, 1); h.idle(); verifyPacking(h.view, 1200, 12); h.cleanup();
});
test('ordinary scrolling yields before default and cannot be undone by a pending frame, idle or restoration', () => {
  const h = harness({ viewportOwner: true }); h.render();
  h.wheel({ deltaY: 12 }); h.paint(); h.wheel({ deltaY: 1 });
  const scroll = h.wheel({ ctrlKey: false, deltaY: 100 });
  assert.equal(scroll.prevented, 0); assert.equal(h.commits.length, 1); assert.equal(h.frames.size, 0);
  assert.equal(h.timers.size, 0); assert.ok(h.stops.length > 0);
  h.viewport.scrollTop = 350; h.paint(); h.idle(300);
  assert.equal(h.viewport.scrollTop, 350); verifyPacking(h.view, 1200, 6); h.cleanup();
});
test('one-finger continuation and pointer/key input stop preview correction without consuming the new input', () => {
  const h = harness({ viewportOwner: true }); h.render();
  h.touch('touchstart'); h.touch('touchmove', 110); h.touch('touchend', null);
  const single = h.touch('touchmove', 100, { touches: [{ clientX: 0, clientY: 20 }] });
  assert.equal(single.prevented, 0); assert.ok(h.stops.length > 0);
  h.viewport.scrollTop = 180; h.paint(); h.idle(300); assert.equal(h.viewport.scrollTop, 180); h.cleanup();
  for (const action of [unit => unit.pointer(), unit => unit.key('PageDown')]) {
    const unit = harness({ viewportOwner: true }); unit.render(); unit.wheel({ deltaY: 12 });
    assert.equal(action(unit).prevented, 0); assert.equal(unit.commits.length, 1);
    unit.viewport.scrollTop = 280; unit.paint(); unit.idle(300); assert.equal(unit.viewport.scrollTop, 280); unit.cleanup();
  }
});
test('preview reserves a bounded maximum row extent once and never writes its height during frames', () => {
  const h = harness(); h.render(); h.gesture('gesturestart');
  const expected = Math.max(...Array.from({ length: 11 }, (_, index) => {
    const count = index + 3;
    return rowModel.positionImageWallRows(rowModel.packProjectCardRows(items, 1200, count, 1200 / count / .82)).height;
  }));
  assert.ok(Math.abs(parseFloat(h.wall.style.height) - expected) < 1e-8);
  assert.equal(h.wall.style.getPropertyValue('min-height'), h.wall.style.height);
  const paints = h.paints, reserved = h.wall.style.height;
  for (const scale of [.7, .95, 1.2, 1.05]) { h.gesture('gesturechange', scale); h.paint(); assert.equal(h.wall.style.height, reserved); }
  assert.equal(h.paints, paints); assert.equal(h.commits.length, 0);
  h.gesture('gestureend'); assert.equal(h.wall.style.getPropertyValue('min-height'), '');
  verifyPacking(h.view, 1200, 4); h.cleanup();
});
test('finish and cancellation restore exact prior compositor styles and leave intrinsic boxes unchanged', () => {
  for (const finish of [h => h.idle(), h => h.resize()]) {
    const h = harness(); h.render(); const cell = h.cells.get('project-0');
    cell.style.setProperty('transform', 'translateX(2px)', 'important');
    cell.style.setProperty('transform-origin', '50% 50%'); cell.style.setProperty('will-change', 'opacity');
    const intrinsic = [cell.style.left, cell.style.top, cell.style.width, cell.style.getPropertyValue('--project-cover-height')];
    h.wheel({ deltaY: 2 }); h.paint();
    assert.deepEqual([cell.style.left, cell.style.top, cell.style.width, cell.style.getPropertyValue('--project-cover-height')], intrinsic);
    assert.match(cell.style.transform, /translate3d.*scale/);
    assert.equal(cell.style.getPropertyValue('transform-origin'), '0 0'); assert.equal(cell.style.getPropertyValue('will-change'), 'transform');
    finish(h);
    assert.equal(cell.style.transform, 'translateX(2px)'); assert.equal(cell.style.getPropertyPriority('transform'), 'important');
    assert.equal(cell.style.getPropertyValue('transform-origin'), '50% 50%'); assert.equal(cell.style.getPropertyValue('will-change'), 'opacity');
    assert.equal(h.grid.hasAttribute('data-catalogue-zoom-preview'), false); h.cleanup();
  }
});
test('integer compositor preview packs complete scaled cards without footer overlap and preserves artwork ratios', () => {
  const squares = Array.from({ length: 15 }, (_, index) => ({ key: 'square-' + index, ratio: 1,
    content: React.createElement('artwork', { id: index }) }));
  const h = harness({ modelItems: squares, footerHeight: 40 }); h.render();
  const cells = [...h.cells.values()], intrinsic = cells.map(cell => ({ width: parseFloat(cell.style.width),
    height: parseFloat(cell.style.getPropertyValue('--project-cover-height')) + 40 }));
  h.gesture('gesturestart'); h.gesture('gesturechange', 1.21); h.paint();
  assert.ok(Math.abs(h.controller.value - 3) < 1e-8); assert.equal(h.commits.length, 0);
  for (let index = 0; index < cells.length; index++) {
    const card = projected(cells[index]);
    assert.ok(Math.abs(card.width / card.height - 1) < 1e-10);
    if (index < cells.length - 3) {
      const completeHeight = intrinsic[index].height * card.width / intrinsic[index].width;
      assert.ok(projected(cells[index + 3]).y - (card.y + completeHeight) >= 4 - 1e-8,
        'A scaled forty-pixel footer must remain above the next row.');
    }
  }
  assert.ok(squares.every(item => item.ratio === 1), 'Preview ratios must not replace the authored artwork ratios.');
  h.gesture('gestureend'); assert.equal(h.view.list.props['data-profile-wall-columns'], 3);
  assert.equal(h.view.rows.flatMap(row => row.items).length, 15);
  assert.ok(h.view.rows.every(row => Math.abs(row.height - row.items[0].height - 40) < 1e-8),
    'The final React layout keeps normal, unscaled footer measurements.');
  h.cleanup();
});
