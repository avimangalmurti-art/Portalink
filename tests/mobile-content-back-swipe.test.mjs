import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

function harness(enabled = true) {
  const listeners = new Map(), calls = [];
  let install, cleanup, action, selected = false, modal = false;
  const root = { isConnected: true };
  class Element {
    constructor({ reserved = false, overflowX = 'visible', scrollWidth = 420, projectRow = null, attributes = {}, parentElement = root } = {}) {
      Object.assign(this, { reserved, overflowX, scrollWidth, projectRow, attributes, clientWidth: 420, parentElement });
    }
    closest(selector) {
      if (selector.startsWith('.codex-shell')) return root;
      if (selector === '[data-mobile-project-layout] [data-mobile-reorder-row]') return this.projectRow;
      // Resolve real attribute boundaries through the ancestry, using the hook's
      // actual selector. A boolean "reserved" mock alone missed the globe bug.
      for (let node = this; node && node !== root; node = node.parentElement) {
        if (selector.split(',').some(part => {
          const match = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part.trim());
          return match && Object.hasOwn(node.attributes, match[1]) && (match[2] === undefined || String(node.attributes[match[1]]) === match[2]);
        })) return node;
      }
      return this.reserved ? this : null;
    }
  }
  const window = { innerWidth: 420, location: { href: 'https://fixture.invalid/search' }, getSelection: () => ({ isCollapsed: !selected }) };
  const document = {
    querySelectorAll: () => modal ? [{ getClientRects: () => [{}], closest: () => null }] : [],
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => { if (listeners.get(name) === callback) listeners.delete(name); },
  };
  const navigation = sourceModule('src/presentation/mobile/useNavigationSwipe.ts');
  const api = sourceModule('src/presentation/mobile/useMobileBackSwipe.ts', {
    react: { useEffect: effect => { install = effect; }, useRef: value => action ??= { current: value } },
    './useNavigationSwipe': navigation,
    './backNavigationTransition': { markMobileBackNavigation: () => calls.push('mark') },
  }, { Element, window, document, getComputedStyle: node => ({ overflowX: node.overflowX }) });
  api.useMobileBackSwipe(enabled, () => calls.push('back')); cleanup = install();
  const point = (x, y = 350, identifier = 1) => ({ clientX: x, clientY: y, identifier });
  const event = (values = {}) => ({ target: new Element(), touches: [], changedTouches: [], timeStamp: 0, cancelable: true,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...values });
  const fire = (name, values) => { const result = event(values); listeners.get(name)?.(result); return result; };
  const start = (values = {}) => fire('touchstart', { touches: [point(210)], ...values });
  const move = (x, y = 350, values = {}) => fire('touchmove', { touches: [point(x, y)], timeStamp: 40, ...values });
  const end = (x, y = 350, values = {}) => fire('touchend', { changedTouches: [point(x, y)], timeStamp: 90, ...values });
  return { listeners, calls, root, Element, window, start, move, end, fire, point, action,
    selectText() { selected = true; }, showModal() { modal = true; }, cleanup() { cleanup?.(); } };
}

/** Read the gesture host from the real page; only unrelated boundaries are mocked. */
function globeHostAttributes(presentation = 'mobile') {
  const react = { ...React, useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}], useRef: value => ({ current: value }), useMemo: factory => factory(), useCallback: callback => callback, useEffect() {}, useLayoutEffect() {} };
  const { PortalinkPage } = sourceModule('src/components/PortalinkPage.tsx', {
    react,
    '../presentation/mobile/MobileBackNavigation': { ScreenBack: 'screen-back', useMobileScreenActive: () => true },
    './CityGlobe': { buildLandPaths: () => [], buildPolarCaps: () => [], isNightAt: () => false, GLOBE_ATMOSPHERE: {}, GLOBE_COLORS: {}, LAND_TONES_DAY: [], LAND_TONES_NIGHT: [], GLOBE_CENTER: 52, GLOBE_RADIUS: 50 },
    './portalink/GeographicLayer': { GeographicLayer: 'geographic-layer' },
    './portalink/WorldViewToggle': { WorldViewToggle: 'world-toggle' },
    '../data/geography': { toCityDestination: () => null },
    '../contexts/ServicesContext': { useServices: () => ({ geography: { readLocalGeography: () => ({ cities: [] }) } }) },
    '../app/splashLifecycle': { PORTALINK_SPLASH_EXIT_EVENT: 'splash-exit' },
    './profile/LocationSearch': { LocationSearch: 'location-search' },
    '../data/locationDirectory': { placeLabel: place => place.name },
    '../presentation/usePresentation': { usePresentation: () => presentation },
    '../hooks/useDialogViewport': { useDialogViewport: () => ({ current: null }) },
  }, { document: { querySelector: () => null } });
  const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
  const globe = nodes(PortalinkPage({ onBack() {}, onSelectCity() {} })).find(node => node.props.role === 'group');
  assert.ok(globe, 'The real page must expose its interactive globe group');
  return Object.fromEntries(Object.entries(globe.props).filter(([name, value]) => name.startsWith('data-') && value !== undefined));
}

test('actual globe descendants retain rightward touch gestures instead of arming global Back', () => {
  const h = harness(), attributes = globeHostAttributes();
  for (const descendant of ['ocean', 'city']) {
    const globe = new h.Element({ attributes }), svg = new h.Element({ parentElement: globe });
    const target = new h.Element({ parentElement: svg });
    h.fire('pointerdown', { pointerType: 'touch', target });
    h.start({ target });
    const move = h.move(320), release = h.fire('pointerup', { pointerType: 'touch', target });
    h.end(320);
    assert.deepEqual({ movementStolen: Boolean(move.prevented), releaseStopped: Boolean(release.stopped), navigation: h.calls },
      { movementStolen: false, releaseStopped: false, navigation: [] }, `${descendant}: rotation and its release belong to the globe, without Back`);
    assert.equal(h.fire('click', { detail: 1, target }).stopped, undefined);
    // A following short tap must also remain available to its destination owner.
    h.start({ target }); h.move(212); h.end(212);
    assert.equal(h.fire('pointerup', { pointerType: 'touch', target }).stopped, undefined);
  }
  h.start(); assert.equal(h.move(320).prevented, true); h.end(320);
  assert.deepEqual(h.calls, ['mark', 'back'], 'Ordinary surrounding content retains the established Back gesture');
});

test('Timeline scrollbar descendants keep a continuous drag without arming content Back', () => {
  const h = harness();
  const rail = new h.Element({ attributes: { role: 'scrollbar' } });
  const tick = new h.Element({ parentElement: rail });
  h.start({ target: tick });
  assert.equal(h.move(320).prevented, undefined);
  h.end(320);
  assert.deepEqual(h.calls, []);
  h.start(); h.move(320); h.end(320);
  assert.deepEqual(h.calls, ['mark', 'back'], 'Content outside the rail still supports Back.');
  h.cleanup();
});

test('WEB installs no Back gesture listeners around the actual globe boundary', () => {
  const h = harness(false), globe = new h.Element({ attributes: globeHostAttributes('web') });
  const target = new h.Element({ parentElement: globe });
  h.start({ target }); h.move(320); h.end(320);
  assert.equal(h.listeners.size, 0); assert.deepEqual(h.calls, []);
});

test('a short centre flick returns once and suppresses the dragged navigation control activation', () => {
  const h = harness(); h.start();
  assert.equal(h.move(240).prevented, true);
  const pointer = h.fire('pointerup', { pointerType: 'touch' }); assert.equal(pointer.stopped, true);
  h.end(246); h.end(246); assert.deepEqual(h.calls, ['mark', 'back']);
  assert.equal(h.fire('click', { detail: 1 }).stopped, true);
  assert.equal(h.fire('click', { detail: 1 }).stopped, undefined);
  h.cleanup(); assert.equal(h.listeners.size, 0);
});

test('vertical scrolling, leftward drags and slow incomplete swipes do not navigate', () => {
  const h = harness();
  for (const [x, y] of [[100, 350], [220, 430], [240, 385], [225, 350]]) {
    h.start(); h.move(x, y); h.end(x, y, { timeStamp: 500 });
  }
  h.start(); h.move(215, 380); h.move(320, 385); h.end(320, 385);
  assert.deepEqual(h.calls, []);
});

test('an active project reorder keeps sideways movement while an ordinary swipe still goes back', () => {
  const h = harness();
  let dragging = false;
  const target = new h.Element({ projectRow: { hasAttribute: name => name === 'data-dragging' && dragging } });
  h.start({ target });
  dragging = true;
  assert.equal(h.move(300, 350, { timeStamp: 500 }).prevented, undefined);
  h.end(300, 350, { timeStamp: 600 });
  assert.deepEqual(h.calls, []);

  dragging = false;
  h.start({ target });
  assert.equal(h.move(300).prevented, true);
  h.end(300);
  assert.deepEqual(h.calls, ['mark', 'back']);
});

test('page gestures, forms, horizontal scrollers, modal controls and browser edges retain ownership', () => {
  const h = harness();
  for (const values of [
    { target: new h.Element({ reserved: true }) },
    { target: new h.Element({ overflowX: 'auto', scrollWidth: 840 }) },
    { touches: [h.point(5)] }, { touches: [h.point(415)] },
  ]) { h.start(values); assert.equal(h.move(320).prevented, undefined); h.end(320); }
  h.showModal(); h.start(); h.move(320); h.end(320);
  assert.deepEqual(h.calls, []);
  const selection = harness(); selection.selectText(); selection.start(); selection.move(320); selection.end(320);
  assert.deepEqual(selection.calls, []);
});

test('pinch, native cancellation, changed screens and unmounted roots cancel pending Back', () => {
  const h = harness();
  h.start(); h.move(260); h.fire('touchcancel'); h.end(320);
  h.start(); h.move(260, 350, { touches: [h.point(260), h.point(290, 350, 2)] }); h.end(320);
  h.start(); h.move(260, 350, { cancelable: false }); h.end(320);
  h.start(); h.move(260); h.window.location.href += '?new'; h.end(320);
  h.start(); h.move(260); h.root.isConnected = false; h.end(320);
  assert.deepEqual(h.calls, []);
});

test('keyboard and mouse activations survive a cancelled touch and desktop installs no listeners', () => {
  const h = harness(); h.start(); h.move(250); h.fire('touchcancel');
  assert.equal(h.fire('click', { detail: 0 }).prevented, undefined);
  h.start(); h.move(250); h.fire('touchcancel'); h.fire('pointerdown', { pointerType: 'mouse' });
  assert.equal(h.fire('click', { detail: 1 }).prevented, undefined);
  const desktop = harness(false); assert.equal(desktop.listeners.size, 0);
});

test('a normal render uses the latest screen Back callback without installing more listeners', () => {
  const h = harness(); h.start(); h.move(250); h.action.current = () => h.calls.push('latest'); h.end(290);
  assert.deepEqual(h.calls, ['mark', 'latest']); assert.equal(h.listeners.size, 7);
});
