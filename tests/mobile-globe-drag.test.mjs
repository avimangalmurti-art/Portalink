import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const cities = [
  { id: 'city:london', destinationId: 'london', kind: 'city', name: 'London', latitude: 51.5, longitude: -0.12 },
  { id: 'city:paris', destinationId: 'paris', kind: 'city', name: 'Paris', latitude: 48.86, longitude: 2.35 },
];
function hooks(updates = []) {
  const slots = [], effects = [];
  let cursor = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  return {
    react: { ...React,
      useState(initial) {
        const index = cursor++;
        slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
        return [slots[index].value, next => {
          const value = typeof next === 'function' ? next(slots[index].value) : next;
          slots[index].value = value; updates.push(value);
        }];
      },
      useRef(initial) { return slots[cursor++] ??= { current: initial }; },
      useMemo: factory => factory(),
      useEffect(effect, deps) {
        const index = cursor++, previous = slots[index];
        if (same(previous?.deps, deps)) return;
        const slot = slots[index] = { deps };
        effects.push(() => { previous?.cleanup?.(); slot.cleanup = effect(); });
      },
    },
    render(component, props) { cursor = 0; const tree = component(props); effects.splice(0).forEach(effect => effect()); return tree; },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

/** Real page and marker layer; only geography projection, DOM capture and RAF are controlled. */
function harness(mode, embedded, selections = []) {
  const frames = new Map(), updates = [], viewportModes = [], captures = new Set(), captureCalls = [], releaseCalls = [];
  const pageHooks = hooks(updates), layerHooks = hooks();
  let frameId = 0, tree, globe, layer;
  const { GeographicLayer } = sourceModule('src/components/portalink/GeographicLayer.tsx', {
    react: layerHooks.react,
    '../../utils/geoScene': { resolveScene: ({ cities: records }) => ({
      cities: records.map((city, index) => ({ id: city.id, city, point: { x: 40 + index * 5, y: 50 } })), dotRadius: 1, hitRadius: 3,
    }) },
    './GeoMarker': { GeoMarker: 'geo-marker' },
  });
  const { PortalinkPage } = sourceModule('src/components/PortalinkPage.tsx', {
    react: pageHooks.react,
    '../presentation/mobile/MobileBackNavigation': { ScreenBack: 'screen-back' },
    './CityGlobe': { buildLandPaths: () => [], buildPolarCaps: () => [], isNightAt: () => false, GLOBE_ATMOSPHERE: {}, GLOBE_COLORS: {}, LAND_TONES_DAY: [], LAND_TONES_NIGHT: [], GLOBE_CENTER: 52, GLOBE_RADIUS: 50 },
    './portalink/GeographicLayer': { GeographicLayer },
    './portalink/WorldViewToggle': { WorldViewToggle: 'world-toggle' },
    '../data/geography': { toCityDestination: id => cities.find(city => city.destinationId === id) },
    '../contexts/ServicesContext': { useServices: () => ({ geography: { readLocalGeography: () => ({ cities }) } }) },
    '../app/splashLifecycle': { PORTALINK_SPLASH_EXIT_EVENT: 'splash-exit' },
    './profile/LocationSearch': { LocationSearch: 'location-search' },
    '../data/locationDirectory': { placeLabel: place => place.name },
    '../presentation/usePresentation': { usePresentation: () => mode },
    '../hooks/useDialogViewport': { useDialogViewport: enabled => { viewportModes.push(enabled); return { current: null }; } },
  }, {
    document: { querySelector: () => null },
    window: { requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame: id => frames.delete(id) },
  });
  const target = {
    setPointerCapture(id) { captures.add(id); captureCalls.push(id); },
    hasPointerCapture: id => captures.has(id),
    releasePointerCapture(id) { captures.delete(id); releaseCalls.push(id); },
  };
  const render = () => {
    tree = pageHooks.render(PortalinkPage, { onBack() {}, onSelectCity: city => selections.push(city), ...(embedded === undefined ? {} : { embedded }) });
    globe = nodes(tree).find(node => node.props.role === 'group');
    globe.ref.current = target;
    layer = nodes(tree).find(node => node.type === GeographicLayer);
    return tree;
  };
  const marker = (index = 0) => nodes(layerHooks.render(GeographicLayer, layer.props)).filter(node => node.props.role === 'button')[index];
  const event = (x = 0, id = 1, overrides = {}) => ({
    pointerId: id, pointerType: 'touch', isPrimary: id === 1, button: 0, clientX: x, clientY: 0, currentTarget: target, target,
    defaultPrevented: false, stopped: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...overrides,
  });
  const pointer = (phase, x = 0, { city, id = 1, ...overrides } = {}) => {
    render();
    const e = event(x, id, overrides), name = `onPointer${phase}`;
    const markerTarget = city !== undefined && !captures.has(id) ? { marker: city } : null;
    if (markerTarget) e.target = markerTarget;
    if (phase === 'Down') {
      e.currentTarget = { world: true };
      tree.props.onPointerDownCapture?.(e);
    }
    // Native capture retargets subsequent events to the globe, including releases over a different point.
    if (city !== undefined && !captures.has(id)) {
      e.currentTarget = markerTarget;
      marker(city).props[name]?.(e);
    }
    if (!e.stopped) { e.currentTarget = target; globe.props[name]?.(e); }
    if (phase === 'Cancel') captures.delete(id);
    render(); return e;
  };
  render();
  return {
    frames, updates, viewportModes, selections, captures, captureCalls, releaseCalls, event, pointer, marker, render,
    get tree() { return tree; }, get globe() { return globe; }, get camera() { return layer.props.camera; },
    flushFrame() { const [id, callback] = [...frames][0]; frames.delete(id); callback(); render(); },
    lostCapture(id = 1, descendant = false) {
      if (!descendant) captures.delete(id);
      globe.props.onLostPointerCapture(event(0, id, { target: descendant ? { marker: 0 } : target })); render();
    },
    worldDown(id = 2) { tree.props.onPointerDownCapture?.(event(0, id, { currentTarget: { world: true }, target: { search: true } })); render(); },
    setMode(value) { mode = value; render(); },
    dispose() { pageHooks.dispose(); layerHooks.dispose(); },
  };
}

test('mobile drag coalesces the latest position per frame and ignores another pointer movement', () => {
  const h = harness('mobile'); h.pointer('Down'); h.updates.length = 0;
  h.pointer('Move', 10); h.pointer('Move', 20);
  assert.equal(h.frames.size, 1); assert.equal(h.updates.length, 0);
  h.pointer('Move', 100, { id: 2 }); h.flushFrame();
  assert.deepEqual(h.updates, [-27, 18]);
  h.pointer('Move', 30); h.pointer('Up', 30);
  assert.equal(h.frames.size, 0); assert.equal(h.camera.centerLongitude, -30.5);
  h.pointer('Move', 40); assert.equal(h.frames.size, 0); assert.deepEqual(h.selections, []);
});

test('rotating from an actual city target captures the globe and never opens that city', () => {
  const h = harness('mobile'); h.pointer('Down', 0, { city: 0 });
  assert.deepEqual(h.captureCalls, [1], 'The marker must delegate ownership to the globe element');
  h.pointer('Move', 24, { city: 1 }); h.flushFrame(); h.pointer('Up', 30, { city: 1 });
  assert.equal(h.camera.centerLongitude, -30.5); assert.deepEqual(h.selections, []);
  assert.equal(h.captures.size, 0); assert.deepEqual(h.releaseCalls, [1]);
});

test('a city gesture that crosses the drag threshold stays a drag after moving back', () => {
  const h = harness('mobile'); h.pointer('Down', 0, { city: 0 });
  h.pointer('Move', 20); h.pointer('Move', 0); h.pointer('Up', 0, { city: 0 });
  assert.deepEqual(h.selections, []); assert.equal(h.frames.size, 0);
});

test('the final pointer-up distance rejects a city tap and applies rotation without a move event', () => {
  const h = harness('mobile'); h.pointer('Down', 0, { city: 0 }); h.pointer('Up', 24, { city: 1 });
  assert.deepEqual(h.selections, []); assert.equal(h.camera.centerLongitude, -28.4); assert.equal(h.frames.size, 0);
});

test('a small deliberate city tap opens its own destination once and repeated releases do nothing', () => {
  for (const pointerType of ['touch', 'pen', 'mouse']) {
    const h = harness('mobile'); h.pointer('Down', 0, { city: 1, pointerType }); h.pointer('Up', 3, { city: 0, clientY: 4, pointerType });
    assert.deepEqual(h.selections, [cities[1]], `${pointerType}: capture preserves the originally pressed destination`);
    h.pointer('Up', 3, { city: 0, pointerType }); h.pointer('Up', 3, { city: 1, pointerType });
    assert.deepEqual(h.selections, [cities[1]]); assert.equal(h.captures.size, 0);
  }
});

test('unmatched city releases and drags that started on empty ocean cannot open a point', () => {
  const h = harness('mobile'); h.pointer('Up', 0, { city: 0 });
  h.pointer('Down', 0); h.pointer('Up', 0, { city: 1 });
  assert.deepEqual(h.selections, []);
});

for (const interruption of ['Cancel', 'LostPointerCapture']) test(`${interruption} clears the city candidate, capture and pending rotation`, () => {
  for (const distance of [0, 20]) {
    const h = harness('mobile'); h.pointer('Down', 0, { city: 0 });
    if (distance) h.pointer('Move', distance);
    if (interruption === 'Cancel') h.pointer('Cancel', distance); else h.lostCapture();
    assert.equal(h.frames.size, 0); assert.equal(h.captures.size, 0);
    h.pointer('Up', 0, { city: 0 }); assert.deepEqual(h.selections, []);
    h.pointer('Down', 0, { city: 1 }); h.pointer('Up', 0); assert.deepEqual(h.selections, [cities[1]], 'A fresh gesture still works');
  }
});

test('another finger invalidates tap intent without ending or moving the owning drag', () => {
  const h = harness('mobile'); h.pointer('Down', 0, { city: 0 }); h.pointer('Down', 0, { city: 1, id: 2 });
  h.pointer('Move', 100, { id: 2 }); h.pointer('Up', 0, { city: 1, id: 2 });
  assert.ok(h.captures.has(1)); assert.equal(h.camera.centerLongitude, -20); assert.equal(h.frames.size, 0);
  h.pointer('Up', 0); assert.deepEqual(h.selections, []); assert.equal(h.captures.size, 0);
});

test('a foreign release alone cannot finish a valid pending city tap', () => {
  const h = harness('mobile'); h.pointer('Down', 0, { city: 0 }); h.pointer('Up', 0, { city: 1, id: 2 });
  assert.deepEqual(h.selections, []); assert.ok(h.captures.has(1));
  h.pointer('Up', 0); assert.deepEqual(h.selections, [cities[0]]);
});

test('another finger on the surrounding search area also cancels city tap intent', () => {
  const h = harness('mobile'); h.pointer('Down', 0, { city: 0 }); h.worldDown();
  assert.ok(h.captures.has(1)); h.pointer('Up', 0);
  assert.deepEqual(h.selections, []); assert.equal(h.captures.size, 0);
});

test('losing a descendant marker capture during transfer does not cancel the globe-owned gesture', () => {
  const h = harness('mobile'); h.pointer('Down', 0, { city: 0 }); h.lostCapture(1, true);
  assert.ok(h.captures.has(1)); h.pointer('Up', 0);
  assert.deepEqual(h.selections, [cities[0]]);
});

test('nonprimary and non-left presses cannot begin a MOBILE city tap', () => {
  for (const overrides of [{ isPrimary: false }, { button: 2 }]) {
    const h = harness('mobile'); h.pointer('Down', 0, { city: 0, ...overrides }); h.pointer('Up', 0, { city: 0, ...overrides });
    assert.deepEqual(h.captureCalls, []); assert.deepEqual(h.selections, []);
  }
});

test('returning to World and repeating gestures never reopens the previous city during rotation', () => {
  const visits = [], first = harness('mobile', undefined, visits);
  first.pointer('Down', 0, { city: 0 }); first.pointer('Up', 0); first.dispose();
  const returned = harness('mobile', undefined, visits);
  returned.pointer('Down', 0, { city: 0 }); returned.pointer('Move', 25); returned.pointer('Up', 25);
  assert.deepEqual(visits, [cities[0]]);
  returned.pointer('Down', 0, { city: 1 }); returned.pointer('Up', 0);
  returned.pointer('Down', 0, { city: 0 }); returned.pointer('Move', 20); returned.pointer('Up', 20);
  assert.deepEqual(visits, [cities[0], cities[1]]);
});

test('actual city markers retain Enter/Space activation and ignore unrelated keys on both presentations', () => {
  for (const mode of ['mobile', 'web']) {
    const h = harness(mode), marker = h.marker(1);
    for (const key of ['Enter', ' ', 'ArrowRight']) {
      const event = { key, prevented: false, preventDefault() { this.prevented = true; } };
      marker.props.onKeyDown(event); assert.equal(event.prevented, key !== 'ArrowRight');
    }
    assert.deepEqual(h.selections, [cities[1], cities[1]]); assert.deepEqual(h.captureCalls, []);
  }
});

test('WEB retains immediate ocean rotation and its existing marker pointer activation', () => {
  const h = harness('web'); h.pointer('Down'); h.updates.length = 0; h.pointer('Move', 20);
  assert.deepEqual(h.updates, [-27, 18]); assert.equal(h.frames.size, 0); h.pointer('Up', 20);
  h.pointer('Down', 0, { city: 1 }); assert.equal(h.captures.size, 0);
  h.pointer('Up', 0, { city: 1 }); assert.deepEqual(h.selections, [cities[1]]);
});

test('crossing the presentation boundary during a gesture cannot revive a MOBILE city candidate', () => {
  const mobile = harness('mobile'); mobile.pointer('Down', 0, { city: 0 }); mobile.setMode('web');
  mobile.pointer('Move', 24); mobile.pointer('Up', 24, { city: 0 });
  assert.deepEqual(mobile.selections, []); assert.equal(mobile.captures.size, 0);
  const web = harness('web'); web.pointer('Down', 0); web.setMode('mobile'); web.pointer('Up', 0, { city: 0 });
  assert.deepEqual(web.selections, [], 'A WEB-started rotation has no city candidate to activate after switching to MOBILE');
});

test('a stale guest embedding prop cannot disable the normal viewport, directory selection or rotation', () => {
  for (const mode of ['mobile', 'web']) {
    const normal = harness(mode), stale = harness(mode, true);
    assert.equal(stale.tree.props['data-guest-world'], undefined); assert.equal(stale.tree.props.className, normal.tree.props.className);
    assert.deepEqual(normal.viewportModes, [mode === 'mobile']); assert.deepEqual(stale.viewportModes, [mode === 'mobile']);
    nodes(stale.tree).find(node => node.type === 'location-search').props.onSelect(cities[0]);
    assert.deepEqual(stale.selections, [cities[0]]);
  }
  const h = harness('mobile', true); h.pointer('Down'); h.pointer('Move', 20); assert.equal(h.frames.size, 1);
  h.flushFrame(); assert.equal(h.camera.centerLongitude, -27);
});
