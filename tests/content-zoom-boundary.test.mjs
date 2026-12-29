import { sourceModule } from './helpers/source-module.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
const actionMap = sourceModule('src/presentation/mobile/contextActions.ts', { 'lucide-react': new Proxy({}, { get: (_, key) => key }) });

function compile(path, require, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require, ...globals });
  return exports;
}

test('app boundary contains browser zoom before popup handlers without swallowing content gestures or scrolling', () => {
  let cleanup;
  const listeners = new Map();
  const document = {
    addEventListener(type, callback, options) {
      assert.equal(options.capture, true, 'Comments and portalled popups may stop bubbling');
      assert.equal(options.passive, false);
      listeners.set(type, callback);
    },
    removeEventListener(type, callback, capture) {
      assert.equal(capture, true);
      assert.equal(listeners.get(type), callback);
      listeners.delete(type);
    },
  };
  compile('../src/presentation/useAppZoomBoundary.ts', () => ({ useEffect: effect => { cleanup = effect(); } }), { document }).useAppZoomBoundary();
  const dispatch = (type, details = {}) => {
    const event = { cancelable: true, defaultPrevented: false, ...details,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { assert.fail('Content must still receive its own gestures'); },
    };
    listeners.get(type)(event);
    return event.defaultPrevented;
  };
  assert.equal(dispatch('wheel', { ctrlKey: true }), true);
  assert.equal(dispatch('wheel', { metaKey: true }), true);
  assert.equal(dispatch('wheel', { deltaY: 100 }), false);
  assert.equal(dispatch('touchmove', { touches: [{}, {}] }), true);
  assert.equal(dispatch('touchmove', { touches: [{}] }), false);
  assert.equal(dispatch('gesturestart'), true);
  assert.equal(dispatch('gesturechange'), true);
  assert.equal(dispatch('gesturechange', { cancelable: false }), false);
  assert.equal(listeners.has('keydown'), false, 'Browser accessibility shortcuts remain available');
  cleanup();
  assert.equal(listeners.size, 0);
});

function densityHarness({ readOnly = false, mobile = false, controlled = true, publicView = true, attachments: customAttachments } = {}) {
  let cursor = 0, effectCursor = 0, pages = 3, projectId = 'project';
  const motions = [], gridCalls = [];
  const slots = [], effects = [], pending = [], listeners = new Map(), timers = new Map(), commits = [], frames = new Map(), windowEvents = new Map();
  let timerId = 0, time = 1000;
  const surface = {
    dataset: {},
    querySelectorAll: () => [], querySelector: () => null,
    getBoundingClientRect: () => ({ top: 0, bottom: 800, left: 0, right: 1280, width: 1280, height: 800 }),
    addEventListener: (type, callback) => listeners.set(type, callback),
    removeEventListener: (type, callback) => { if (listeners.get(type) === callback) listeners.delete(type); },
  };
  const react = { ...React, useCallback: fn => fn, useMemo: factory => factory(), useId: () => 'project-response-content',
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    },
    useEffect(fn, deps) {
      const i = effectCursor++;
      if (!effects[i] || deps.some((dep, j) => !Object.is(dep, effects[i].deps[j]))) {
        pending.push(() => { effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: fn() }; });
      }
    },
  };
  react.useLayoutEffect = react.useEffect;
  const pinch = compile('../src/utils/pinchGesture.ts', () => ({}));
  const layout = compile('../src/features/projects/pageLayout.ts', () => ({}));
  const { ProjectMediaViewer } = compile('../src/components/media/ProjectMediaViewer.tsx', name => {
    if (name.endsWith('/publicOrigin')) return { PUBLIC_ORIGIN: 'https://portalinknetworks.com' };
    if (name === 'react') return react;
    if (name.endsWith('/contextActions')) return actionMap;
    if (name.endsWith('/useProjectReach')) return { useProjectReach() {} };
    if (name.endsWith('/useInAppPageGrid')) return { useInAppPageGrid: options => { gridCalls.push(options); return { columns: 3, width: 1280, requestedColumns: null, adoptOverview() {} }; } };
    if (name.endsWith('/MobileBackNavigation')) return { useMobileScreenActive: () => true };
    if (name === 'react-router-dom') return { useNavigate: () => () => {} };
    if (name.endsWith('/AuthContext')) return { useAuth: () => ({ isInitializing: false, viewerProfileId: null }) };
    if (name.endsWith('/ProfileDataContext')) return { useProfileQuery: () => ({ profile: undefined }) };
    if (name.endsWith('/contentPinchMotion')) return { touchMidpoint: touches => ({ x: touches[1].clientX / 2, y: 0 }), beginContentPinch: () => { const m = { updates: [], settled: [], cancelled: false, update(...args) { this.updates.push(args); }, settle(value) { this.settled.push(value); }, cancel() { this.cancelled = true; } }; motions.push(m); return m; } };
    if (name.endsWith('/pinchGesture')) return pinch;
    if (name.endsWith('/pageLayout')) return layout;
    if (name.endsWith('/viewerMemory')) return { readViewerMemory: () => ({}), updateViewerMemory() {} };
    if (name.endsWith('/useProjectEngagement')) return { useProjectEngagement: () => ({ isPending: () => false, isEngaged: () => false }) };
    if (name.endsWith('/useCiteProject')) return { useCiteProject: () => ({ isOpen: false, surface: null, open() {} }) };
    if (name.endsWith('/ProjectSharePathContext')) return { ProjectSharePathContext: React.createContext(undefined) };
    if (name.endsWith('/MobilePageContext')) return { MobilePageContext: React.createContext(null) };
    if (name.endsWith('/useProjectComments')) return { useProjectComments: () => ({}) };
    if (name.endsWith('/useProjectPageComments')) return { useProjectPageComments: () => ({ phase: 'ready', items: [], totalCount: 0, error: null, hasMore: false, isLoadingMore: false, loadMore() {}, reload() {} }) };
    if (name.endsWith('/useOpenedPageComments')) return { useOpenedPageComments: () => ({ target: null, totalCount: null }) };
    if (name.endsWith('/useProjectDetailsTabs')) return { useProjectDetailsTabs: () => ({ tab: 'about', positions: { current: { about: 0, comments: 0 } }, select() {} }) };
    if (name.endsWith('/InAppOpenedPageContext')) return { InAppOpenedPageContext: React.createContext(null) };
    if (name.endsWith('/useOpenedProjectPageHistory')) return { useOpenedProjectPageHistory: () => ({ open() {}, replace() {}, close() {} }) };
    return new Proxy({}, { get: () => () => null });
  }, { URL, URLSearchParams, MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: callback => { frames.set(++timerId, callback); return timerId; }, cancelAnimationFrame: id => frames.delete(id),
    performance: { now: () => time }, WheelEvent: { DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 },
    window: { history: { state: null }, addEventListener: (name, callback) => windowEvents.set(name, callback), removeEventListener: (name, callback) => { if(windowEvents.get(name) === callback)windowEvents.delete(name); }, location: { search: '', hash: '', pathname: '/p/creator/c/category/project', origin: 'https://portalink.test' }, setTimeout(fn) { timers.set(++timerId, fn); return timerId; }, clearTimeout(id) { timers.delete(id); } },
  });
  const attachments = customAttachments ?? ['one', 'two'].map(id => ({ id, kind: 'image', displayName: id, typeLabel: 'Image' }));
  const setPages = next => { pages = next; };
  const commit = next => commits.push(next);
  function attach(node) {
    if (!React.isValidElement(node)) return;
    if ('data-page-density-surface' in node.props) {
      node.ref.current = surface;
      const density = node.props['data-desktop-page-density'];
      if (density === undefined) delete surface.dataset.desktopPageDensity;
      else surface.dataset.desktopPageDensity = String(density);
    }
    React.Children.toArray(node.props.children).forEach(attach);
  }
  function render() {
    cursor = effectCursor = 0;
    attach(ProjectMediaViewer({ projectId, projectTitle: 'Work', attachments, pageCount: null,
      readOnlyShare: publicView, mobileNavigation: mobile ? { index: null, isIndexOpen: false } : undefined, responseRailWidth: { width: 52 }, singlePanel: null, pagesPerRow: pages, onPagesPerRowChange: controlled ? setPages : undefined,
      onPagesPerRowCommit: readOnly ? undefined : commit,
      processing: { resolveState: () => 'ready', resolveMessage: () => '', canRetry: () => false, retrying: [] },
      isRailOpen: false, onRailOpenChange() {}, onClose() {},
    }));
    pending.splice(0).forEach(fn => fn());
  }
  render();
  const touches = distance => [{ clientX: 0, clientY: 0 }, { clientX: distance, clientY: 0 }];
  return { motions, gridCalls, commits, timers, listeners, render, surface, get pages() { return pages; },
    advance(milliseconds) { time += milliseconds; },
    start(distance) { listeners.get('touchstart')({ touches: touches(distance) }); },
    move(distance) {
      const event = { touches: touches(distance), cancelable: true, defaultPrevented: true, preventDefault() { this.prevented = true; } };
      listeners.get('touchmove')(event);
      return event;
    },
    end() { listeners.get('touchend')(); },
    changeProject() { projectId = 'another'; render(); },
    cleanup() { effects.forEach(effect => effect.cleanup?.()); },
  };
}

function overviewEntry(parent) {
  const listeners = new Map(), entries = [];
  const surface = {
    closest: selector => selector === '[data-desktop-page-density]' && parent.surface.dataset.desktopPageDensity !== undefined ? parent.surface : null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 540, width: 400, height: 540 }),
    querySelectorAll: () => [
      { dataset: { projectPageNumber: '2' }, getBoundingClientRect: () => ({ left: 0, top: 20, right: 180, bottom: 270, width: 180, height: 250 }) },
      { dataset: { projectPageNumber: '3' }, getBoundingClientRect: () => ({ left: 200, top: 20, right: 380, bottom: 270, width: 180, height: 250 }) },
    ],
    addEventListener: (type, callback) => listeners.set(type, callback),
    removeEventListener: (type, callback) => { if (listeners.get(type) === callback) listeners.delete(type); },
  };
  const { installPageZoomEntry } = compile('../src/components/media/pageZoomEntry.ts', name => {
    assert.ok(name.endsWith('/contentPinchMotion'));
    return { beginContentPinch() { assert.fail('This regression exercises native wheel handoff'); }, touchMidpoint() {} };
  });
  const cleanup = installPageZoomEntry(surface, (page, zoom) => entries.push({ page, zoom }));
  return { entries, listeners, cleanup,
    wheel(detail = {}) {
      const event = { deltaY: -40, deltaMode: 0, ctrlKey: true, metaKey: false, clientX: 290, clientY: 130,
        target: { closest: () => null }, cancelable: true, defaultPrevented: true, stopped: false,
        preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...detail };
      listeners.get('wheel')(event);
      if (!event.stopped) parent.listeners.get('wheel')?.(event);
      return event;
    },
  };
}

test('public reader: actual WEB page entry hands trackpad input to density for three to two to one before focusing the pointer page', () => {
  for (const readOnly of [false, true]) {
    for (const modifier of [{ ctrlKey: true }, { ctrlKey: false, metaKey: true }]) {
      const h = densityHarness({ readOnly }), entry = overviewEntry(h);
      const entryListener = entry.listeners.get('wheel');
      for (const next of [2, 1]) {
        const event = entry.wheel(modifier);
        assert.equal(event.stopped, false);
        assert.equal(h.pages, next);
        assert.deepEqual(entry.entries, [], 'A density step cannot also focus a page.');
        h.render(); h.advance(130);
      }
      assert.equal(h.surface.dataset.desktopPageDensity, '1');
      assert.equal(entry.listeners.get('wheel'), entryListener, 'Density changes do not require reinstalling the child listener.');
      const focused = entry.wheel(modifier);
      assert.equal(focused.stopped, true);
      assert.equal(h.pages, 1);
      assert.equal(entry.entries.length, 1);
      assert.equal(entry.entries[0].page, 3);
      assert.ok(entry.entries[0].zoom > 1);
      assert.deepEqual(h.commits, [], 'Viewer density and entry do not immediately persist owner layout.');
      entry.cleanup(); h.cleanup();
      assert.equal(entry.listeners.size, 0); assert.equal(h.listeners.size, 0); assert.equal(h.timers.size, 0);
    }
  }
});

test('public reader: WEB density keeps native scrolling and reverse pinch while exposing the parent density for mixed page renderers', () => {
  for (const [deltaMode, deltaY] of [[0, -40], [1, -2], [2, -1]]) {
    const h = densityHarness({ attachments: [
      { id: 'pdf', kind: 'document', displayName: 'PDF', metadata: { pageCount: 3 } },
      { id: 'image', kind: 'image', displayName: 'Image' },
    ] }), entry = overviewEntry(h);
    assert.equal(h.surface.dataset.desktopPageDensity, '3', 'The mixed overview owns density even though its child grids have one column.');
    const scroll = entry.wheel({ ctrlKey: false, deltaY: 40, defaultPrevented: false });
    assert.equal(scroll.defaultPrevented, false);
    assert.equal(scroll.stopped, false);
    assert.equal(h.pages, 3); assert.deepEqual(entry.entries, []);
    for (const next of [2, 1]) {
      entry.wheel({ deltaMode, deltaY });
      assert.equal(h.pages, next);
      h.render(); h.advance(130);
    }
    const inward = entry.wheel({ deltaMode, deltaY: -deltaY });
    assert.equal(inward.stopped, false);
    assert.equal(h.pages, 2, 'Zoom-out in the one-column overview increases density through its existing handler.');
    assert.deepEqual(entry.entries, []);
    entry.cleanup(); h.cleanup();
  }
});

test('MOBILE, uncontrolled and standalone surfaces never expose the WEB density ownership marker', () => {
  for (const options of [{ mobile: true }, { controlled: false }, { attachments: [{ id: 'one', kind: 'image', displayName: 'Image' }] }]) {
    const h = densityHarness(options);
    assert.equal(h.surface.dataset.desktopPageDensity, undefined);
    h.cleanup();
  }
});

test('public reader: project page pinch changes only content density across rerenders and commits its final bounded value', () => {
  const h = densityHarness();
  h.start(100);
  assert.equal(h.move(125).prevented, true);
  assert.equal(h.pages, 2, 'Spreading fingers makes pages larger');
  h.render(); h.move(1); assert.equal(h.pages, 9);
  h.render(); h.move(10000); assert.equal(h.pages, 1);
  h.render(); h.move(100); assert.equal(h.pages, 3);
  h.render(); h.move(125); assert.equal(h.pages, 2);
  assert.deepEqual(h.commits, [], 'No database writes while fingers are moving');
  h.end(); h.end();
  assert.deepEqual(h.commits, [2]);
  h.cleanup(); assert.equal(h.listeners.size, 0);
});

test('public reader: project gestures preserve native scrolling, read-only permissions and cancel on project navigation', () => {
  const h = densityHarness({ readOnly: true });
  h.listeners.get('wheel')({ deltaY: 100, preventDefault() { assert.fail('Native scroll'); } });
  h.listeners.get('touchstart')({ touches: [{ clientX: 0, clientY: 0 }] });
  h.listeners.get('touchmove')({ touches: [{ clientX: 0, clientY: 10 }], preventDefault() { assert.fail('Native scroll'); } });
  assert.equal(h.pages, 3);
  h.start(100); h.move(125); h.end();
  assert.equal(h.pages, 2); assert.deepEqual(h.commits, []);
  h.start(100); h.changeProject(); h.move(1);
  assert.equal(h.pages, 2, 'Old gesture cannot resize the next project');
  h.cleanup();
});


test('MOBILE vertical readers leave pinch and scrolling to their page renderers', () => {
  const h = densityHarness({ mobile: true });
  for (const event of ['wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel']) {
    assert.equal(h.listeners.has(event), false, `${event} must not also change the overview density`);
  }
  assert.equal(h.pages, 3, 'opening a mobile reader does not overwrite authored density');
  assert.deepEqual(h.motions, []);
  assert.deepEqual(h.commits, []);
  h.cleanup();
});

test('MOBILE project changes never reattach density gestures or schedule unintended saves', () => {
  for (const readOnly of [false, true]) {
    const h = densityHarness({ mobile: true, readOnly });
    h.render(); h.changeProject(); h.render();
    assert.equal(h.listeners.size, 0);
    assert.equal(h.timers.size, 0);
    assert.deepEqual(h.motions, []);
    assert.deepEqual(h.commits, []);
    assert.equal(h.pages, 3);
    h.cleanup();
    assert.equal(h.listeners.size, 0);
  }
});

test('in-app page grids delegate overview input to their temporary hook and exclude the old authoring gesture handler', () => {
  for (const mobile of [false, true]) for (const readOnly of [false, true]) {
    const h = densityHarness({ mobile, readOnly, publicView: false });
    assert.equal(h.gridCalls.at(-1).enabled, true);
    assert.equal(h.gridCalls.at(-1).active, true);
    assert.equal(h.gridCalls.at(-1).projectId, 'project');
    assert.equal(h.surface.dataset.desktopPageDensity, undefined, 'The old density-to-focus marker is absent');
    for (const event of ['wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      assert.equal(h.listeners.has(event), false, 'Only the separately exercised new grid hook owns '+event);
    }
    h.render(); h.changeProject(); h.render();
    assert.equal(h.gridCalls.at(-1).projectId, 'another');
    assert.deepEqual(h.commits, []); assert.equal(h.timers.size, 0);
    h.cleanup();
  }
  const publicReader = densityHarness({ publicView: true });
  assert.equal(publicReader.gridCalls.at(-1).enabled, false, 'Public layout still owns its existing gestures');
  assert.equal(publicReader.listeners.has('wheel'), true);
  publicReader.cleanup();
});
