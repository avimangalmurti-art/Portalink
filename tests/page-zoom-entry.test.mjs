import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';

function harness({ pages: customPages, onEnter, overviewTaps = false, flattened = false, desktopDensity } = {}) {
  const events = new Map(), entries = [], motions = [], removals = [];
  const documentEvents = new Map();
  let time = 1000;
  class Element {
    constructor(control = false) { this.control = control; }
    closest() { return this.control ? this : null; }
  }
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const page = (number, left, top, width = 180, height = 250) => ({
    dataset: { projectPageNumber: String(number) },
    getBoundingClientRect: () => box(left, top, width, height),
  });
  const pages = customPages ?? [page(1, 0, -300), page(2, 0, 20), page(3, 200, 20), page(4, 0, 290), page(5, 200, 290)];
  const grid = { getBoundingClientRect: () => box(0, 0, 400, 540), querySelectorAll: () => [page(99, 200, 290)] };
  const densitySurface = { dataset: { desktopPageDensity: desktopDensity === undefined ? undefined : String(desktopDensity) } };
  const surface = {
    ownerDocument: {
      addEventListener: (name, handler) => documentEvents.set(name, handler),
      removeEventListener: (name) => documentEvents.delete(name),
    },
    querySelectorAll: () => pages,
    closest: selector => selector === '[data-desktop-page-density]'
      ? desktopDensity === undefined ? null : densitySurface
      : flattened && selector === '[data-mobile-ordered-page-grid]' ? grid : null,
    getBoundingClientRect: () => flattened ? box(0, 0, 0, 0) : box(0, 0, 400, 540),
    addEventListener(name, fn, options) { assert.equal(events.has(name), false); events.set(name, { fn, options }); },
    removeEventListener(name, fn) { if (events.get(name)?.fn === fn) events.delete(name); removals.push(name); },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/pageZoomEntry.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, Element, performance: { now: () => time }, WheelEvent: { DOM_DELTA_PIXEL: 0, DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 },
    require(name) {
      if (name.endsWith('/pinchGesture')) return {
        pinchDistance: touches => touches.length === 2 ? Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY) : null,
      };
      assert.ok(name.endsWith('/contentPinchMotion'), `Unexpected import ${name}`);
      return {
        touchMidpoint: touches => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 }),
        beginContentPinch(target, point, mode) {
          assert.equal(target, flattened ? grid : surface);
          const motion = { point, mode, updates: [], cancellations: 0, settlements: [],
            update(scale, center) { this.updates.push({ scale, center }); },
            cancel() { this.cancellations++; },
            settle(preserve) { this.settlements.push(preserve); },
          };
          motions.push(motion);
          return motion;
        },
      };
    },
  });
  const install = overviewTaps ? exports.installOverviewPageTaps : exports.installPageZoomEntry;
  const cleanup = install(surface, (pageNumber, zoom) => {
    entries.push({ pageNumber, zoom });
    onEnter?.(pageNumber, zoom);
  });
  const event = (type, detail = {}) => ({ type, target: new Element(), cancelable: true, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...detail });
  const dispatch = input => { events.get(input.type)?.fn(input); return input; };
  const touches = (distance, count = 2, x = 290, y = 130) => Array.from({ length: count }, (_, index) => ({
    identifier: index, clientX: x + (index === 0 ? -distance / 2 : distance / 2), clientY: y,
  }));
  return { entries, motions, events, removals, cleanup, Element, page, documentEvents,
    setDesktopDensity(value) { desktopDensity = value; densitySurface.dataset.desktopPageDensity = value === undefined ? undefined : String(value); },
    advance(milliseconds) { time += milliseconds; },
    overviewPointer(type, pageNumber, detail = {}) {
      const target = { closest: selector => selector === '[data-project-page-number]' ? { dataset: { projectPageNumber: String(pageNumber) } } : null };
      return dispatch(event(type, { target, pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 290, clientY: 130, ...detail }));
    },
    pointerUp(detail = {}) { return dispatch(event('pointerup', { pointerType: 'touch', ...detail })); },
    wheel(detail = {}) { return dispatch(event('wheel', { deltaY: -40, deltaMode: 0, ctrlKey: true, metaKey: false, clientX: 290, clientY: 130, ...detail })); },
    touch(type, distance = 100, count = 2, detail = {}) { return dispatch(event(type, { touches: touches(distance, count), ...detail })); },
    touches,
  };
}

test('mobile overview page taps are interrupted by pinch, drag, or a tap on another page', () => {
  const h = harness({ overviewTaps: true });
  const touch = (type, page = 3, detail) => h.overviewPointer(`pointer${type}`, page, detail);
  const tap = (page = 3) => { touch('down', page); h.advance(30); touch('up', page); };

  tap();
  touch('down');
  h.documentEvents.get('touchstart')({ touches: h.touches(100) });
  assert.equal(touch('up').stopped, true);
  touch('up', 3, { pointerId: 2, isPrimary: false });
  tap();
  assert.deepEqual(h.entries, []);

  touch('down');
  touch('move', 3, { clientX: 275 });
  touch('up');
  tap(4);
  tap(3);
  assert.deepEqual(h.entries, []);
  tap(3);
  assert.deepEqual(h.entries, [{ pageNumber: 3, zoom: undefined }]);
  h.cleanup();
  assert.equal(h.events.size, 0);
  assert.equal(h.documentEvents.size, 0);
});

test('modified zoom-in selects the page under the pointer and immediately starts above fitted size', () => {
  for (const modifier of [{ ctrlKey: true }, { ctrlKey: false, metaKey: true }]) {
    const h = harness(), event = h.wheel(modifier);
    assert.equal(event.defaultPrevented, true);
    assert.equal(event.stopped, true);
    assert.equal(h.entries.length, 1);
    assert.equal(h.entries[0].pageNumber, 3);
    assert.ok(h.entries[0].zoom > 1 && h.entries[0].zoom <= 4);
    h.cleanup();
  }
});

test('WEB overview entry releases zoom-in to density until one page per row without reinstalling listeners', () => {
  for (const modifier of [{ ctrlKey: true }, { ctrlKey: false, metaKey: true }]) {
    for (const [deltaMode, deltaY] of [[0, -40], [1, -3], [2, -1]]) {
      const h = harness({ desktopDensity: 3 });
      const listener = h.events.get('wheel').fn;
      for (const density of [3, 2]) {
        h.setDesktopDensity(density);
        const event = h.wheel({ ...modifier, deltaMode, deltaY });
        assert.equal(event.defaultPrevented, false, 'The overview entry must leave density-owned input untouched.');
        assert.notEqual(event.stopped, true);
        assert.deepEqual(h.entries, []);
      }
      h.setDesktopDensity(1);
      assert.equal(h.events.get('wheel').fn, listener, 'The handler reads the current parent density for every event.');
      const focused = h.wheel({ ...modifier, deltaMode, deltaY, defaultPrevented: true });
      assert.equal(focused.stopped, true, 'The app capture boundary may already have contained browser zoom.');
      assert.equal(h.entries[0].pageNumber, 3);
      assert.ok(h.entries[0].zoom > 1 && h.entries[0].zoom <= 4);
      h.cleanup();
    }
  }
});

test('removing a desktop density owner restores standalone entry while ordinary scrolling and zoom-out keep bubbling', () => {
  const h = harness({ desktopDensity: 4 });
  for (const density of [4, 1]) {
    h.setDesktopDensity(density);
    for (const detail of [{ ctrlKey: false }, { deltaY: 0 }, { deltaY: 40 }]) {
      const event = h.wheel(detail);
      assert.equal(event.defaultPrevented, false);
      assert.notEqual(event.stopped, true);
    }
  }
  assert.deepEqual(h.entries, []);
  h.setDesktopDensity(undefined);
  assert.equal(h.wheel().stopped, true, 'An unmarked standalone surface retains its existing entry behavior.');
  assert.equal(h.entries[0].pageNumber, 3);
  h.cleanup();
});

test('ordinary scrolling, horizontal-only input and zoom-out remain available to their existing handlers', () => {
  const h = harness();
  for (const detail of [{ ctrlKey: false }, { deltaY: 0 }, { deltaY: 40 }]) {
    const event = h.wheel(detail);
    assert.equal(event.defaultPrevented, false);
    assert.notEqual(event.stopped, true);
  }
  assert.deepEqual(h.entries, []);
  h.cleanup();
});

test('wheel delta modes honor their scale and repeated input before layout enters only once', () => {
  const pixel = harness(), line = harness(), page = harness();
  pixel.wheel({ deltaY: -1 }); line.wheel({ deltaY: -1, deltaMode: 1 }); page.wheel({ deltaY: -1, deltaMode: 2 });
  assert.ok(pixel.entries[0].zoom < line.entries[0].zoom);
  assert.ok(line.entries[0].zoom < page.entries[0].zoom);
  line.wheel(); line.wheel();
  assert.equal(line.entries.length, 1);
  for (const h of [pixel, line, page]) h.cleanup();
});

test('a gutter zoom chooses the nearest visible page rather than an offscreen page or the first page', () => {
  const h = harness();
  h.wheel({ clientX: 192, clientY: 410 });
  assert.equal(h.entries[0].pageNumber, 5);
  h.cleanup();
});

test('spreading previews under the fingers then opens that single page once on release', () => {
  const h = harness();
  h.touch('touchstart');
  assert.equal(h.motions.length, 0, 'Starting two touches must not steal density ownership before intent is known');
  const pending = h.touch('touchmove', 102);
  assert.equal(pending.defaultPrevented, true);
  assert.equal(pending.stopped, true);
  assert.deepEqual(h.entries, []);
  const spreading = h.touch('touchmove', 150);
  assert.equal(spreading.defaultPrevented, true);
  assert.equal(spreading.stopped, true);
  assert.equal(h.motions.length, 1);
  assert.ok(h.motions[0].updates.at(-1).scale >= 1.5);
  assert.deepEqual(h.entries, [], 'Keep the existing touch targets until release');
  const release = h.touch('touchend', 150, 1);
  assert.equal(release.stopped, true);
  assert.deepEqual(h.entries, [{ pageNumber: 3, zoom: 1.5 }]);
  h.touch('touchend', 0, 0);
  assert.equal(h.entries.length, 1);
  h.cleanup();
});

test('an inward pinch retains density ownership even after it reverses direction', () => {
  const h = harness();
  h.touch('touchstart');
  for (const distance of [90, 80, 160]) {
    const move = h.touch('touchmove', distance);
    assert.equal(move.defaultPrevented, false);
    assert.notEqual(move.stopped, true);
  }
  h.touch('touchend', 0, 0);
  assert.deepEqual(h.entries, []);
  assert.equal(h.motions.length, 0);
  h.cleanup();
});

test('a later MOBILE ordered attachment with a boxless wrapper pinches its own page into focused zoom', () => {
  const pages = [1, 2].map((number, index) => ({
    dataset: { projectPageNumber: String(number) },
    getBoundingClientRect: () => ({ left: index * 200, top: 290, width: 180, height: 250, right: index * 200 + 180, bottom: 540 }),
  }));
  const h = harness({ flattened: true, pages });
  h.touch('touchstart', 100, 2, { touches: h.touches(100, 2, 290, 410) });
  h.touch('touchmove', 170, 2, { touches: h.touches(170, 2, 290, 410) });
  assert.equal(h.motions.length, 1);
  assert.equal(h.motions[0].mode, 'overview', 'The actual grid supplies visible preview geometry');
  assert.deepEqual(h.entries, []);
  h.touch('touchend', 0, 0);
  assert.deepEqual(h.entries, [{ pageNumber: 2, zoom: 1.7 }], 'The callback never selects another attachment from the preview grid');
  assert.equal(h.motions[0].cancellations, 1);
  h.cleanup();
  assert.equal(h.events.size, 0);
});

test('a translated outward pinch keeps the starting content point and suppresses a false double-tap', () => {
  const h = harness();
  h.touch('touchstart');
  h.touch('touchmove', 150, 2, { touches: h.touches(150, 2, 310, 150) });
  assert.equal(h.motions[0].point.x, 290);
  assert.equal(h.motions[0].point.y, 130);
  const last = h.motions[0].updates.at(-1);
  assert.equal(last.center.x, 310); assert.equal(last.center.y, 150);
  assert.equal(h.pointerUp().stopped, true);
  h.touch('touchend', 0, 0);
  assert.notEqual(h.pointerUp().stopped, true);
  assert.equal(h.entries[0].pageNumber, 3);
  h.cleanup();
});

test('a spreading pinch reversed back to fitted size cancels entry', () => {
  const h = harness();
  h.touch('touchstart'); h.touch('touchmove', 180); h.touch('touchmove', 100); h.touch('touchend', 0, 0);
  assert.deepEqual(h.entries, []);
  assert.ok(h.motions[0].cancellations > 0);
  h.cleanup();
});

test('cancelled, third-finger and unfinished pinches never focus or leave an active preview', () => {
  for (const cancel of ['touchcancel', 'third-finger', 'cleanup']) {
    const h = harness();
    h.touch('touchstart');
    h.touch('touchmove', 180);
    if (cancel === 'touchcancel') h.touch('touchcancel', 180, 2);
    else if (cancel === 'third-finger') h.touch('touchstart', 180, 3);
    else h.cleanup();
    h.touch('touchend', 0, 0);
    assert.deepEqual(h.entries, []);
    assert.ok(h.motions[0].cancellations > 0 || h.motions[0].settlements.length > 0);
    if (cancel !== 'cleanup') h.cleanup();
  }
  const h = harness();
  h.touch('touchstart'); h.touch('touchmove', 102); h.touch('touchend', 0, 0);
  assert.deepEqual(h.entries, []);
  h.cleanup();
});

test('controls do not enter page zoom and large gestures are bounded', () => {
  const h = harness(), control = new h.Element(true);
  const wheel = h.wheel({ target: control });
  assert.equal(wheel.defaultPrevented, false);
  h.touch('touchstart', 100, 2, { target: control });
  h.touch('touchmove', 180); h.touch('touchend', 0, 0);
  assert.deepEqual(h.entries, []);
  h.touch('touchstart'); h.touch('touchmove', 10000); h.touch('touchend', 0, 0);
  assert.equal(h.entries[0].zoom, 4);
  h.cleanup();
});

test('empty page surfaces are ignored and cleanup removes every registered listener', () => {
  const h = harness({ pages: [] });
  h.wheel(); h.touch('touchstart'); h.touch('touchmove', 150); h.touch('touchend', 0, 0);
  assert.deepEqual(h.entries, []);
  const listenerNames = [...h.events.keys()];
  assert.ok(listenerNames.includes('wheel') && listenerNames.includes('touchmove'));
  assert.equal(h.events.get('wheel').options.passive, false);
  assert.equal(h.events.get('touchmove').options.passive, false);
  h.cleanup();
  assert.equal(h.events.size, 0);
  assert.deepEqual(h.removals.sort(), listenerNames.sort());
});
