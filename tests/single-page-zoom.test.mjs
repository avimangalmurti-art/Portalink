import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';

function harness(mobile = true, { active: initialActive = true, entryReady: initialEntryReady = true, mounted = true, stayFocused = false, openedPage = false, initialMemory = {}, inlineOverviewZoom = true, overviewGesturesDisabled = false, entryCoolingDown = false } = {}) {
  let cursor = 0, zoom, exits = 0, key = 'one', now = 1000, dirty = false;
  let active = initialActive, entryReady = initialEntryReady;
  const slots = [], pending = [], layouts = [], events = new Map(), documentEvents = new Map(), motions = [], saved = [], entryAttachments = [], entryRequests = [], captures = [];
  const memory = new Map(Object.entries(initialMemory));
  class Element { constructor(page = true) { this.page = page; } closest() { return this.page ? this : null; } }
  const document = { addEventListener(name, handler) { documentEvents.set(name, handler); }, removeEventListener(name, handler) { if (documentEvents.get(name) === handler) documentEvents.delete(name); } };
  const surface = { isConnected: true, scrollLeft: 0, scrollTop: 0, clientWidth: 390, clientHeight: 600, scrollWidth: 390, scrollHeight: 600,
    ownerDocument: document, setPointerCapture: id => captures.push(id),
    getBoundingClientRect: () => ({ left: 0, top: 0 }), querySelector() { return this; }, addEventListener: (name, fn) => events.set(name, fn), removeEventListener(name, fn) { if (events.get(name) === fn) events.delete(name); } };
  const ref = { current: mounted ? surface : null }, doubleTapRef = { current: null };
  const effect = (fn, deps, queue = pending) => {
    const i = cursor++, old = slots[i];
    if (!old || deps.some((dep, j) => dep !== old.deps[j])) { slots[i] = { deps, cleanup: old?.cleanup }; queue.push(() => { slots[i].cleanup?.(); slots[i].cleanup = fn(); }); }
  };
  const react = { useRef(value) { return slots[cursor++] ??= { current: value }; }, useState(value) {
    const i = cursor++; if (!(i in slots)) slots[i] = typeof value === 'function' ? value() : value;
    return [slots[i], next => { const value = typeof next === 'function' ? next(slots[i]) : next; if (!Object.is(value, slots[i])) { slots[i] = value; dirty = true; } }];
  }, useEffect: effect, useLayoutEffect: (fn, deps) => effect(fn, deps, layouts), useCallback(fn, deps) {
    const i = cursor++; if (!slots[i] || deps.some((dep, j) => dep !== slots[i].deps[j])) slots[i] = { deps, fn };
    return slots[i].fn;
  } };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/useSinglePageZoom.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { exports, WheelEvent: { DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 }, Element, document, performance: { now: () => now }, require(name) {
    if (name === 'react') return react;
    if (name.endsWith('/usePresentation')) return { usePresentation: () => mobile ? 'mobile' : 'web' };
    if (name.endsWith('/viewerMemory')) return { readViewerMemory: key => memory.get(key) ?? {}, updateViewerMemory: (key, state) => { saved.push([key, state.zoom]); memory.set(key, { ...memory.get(key), ...state }); } };
    if (name.endsWith('/inAppPageEntry')) return { inAppPageEntryCoolingDown: () => entryCoolingDown };
    if (name.endsWith('/pageZoomEntry')) {
      function attach(target, onEnter, kind) {
      assert.equal(target, surface);
      const attachment = { onEnter, kind, cleanupCount: 0 };
      entryAttachments.push(attachment);
      return () => attachment.cleanupCount++;
      }
      return { installPageZoomEntry: (target, onEnter) => attach(target, onEnter, 'focus'), installOverviewPageTaps: (target, onEnter) => attach(target, onEnter, 'taps') };
    }
    return { touchMidpoint: t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: 100 }), beginContentPinch() {
      const m = { values: [], settleCount: 0, cancelled: false, update(ratio) { this.values.push(ratio); }, settle() { this.settleCount++; }, cancel() { this.cancelled = true; } }; motions.push(m); return m;
    } };
  } });
  function render() {
    // Layout updates finish before the committed output can paint. Passive
    // resets are deliberately left for a later render, as in the browser.
    for (let attempt = 0; attempt < 12; attempt++) {
      cursor = 0; dirty = false; zoom = exports.useSinglePageZoom({ surfaceRef: ref, active, entryReady, stayFocused, openedPage, inlineOverviewZoom, overviewGesturesDisabled, memoryKey: key, doubleTapRef,
        onEnter: (page, nextZoom) => entryRequests.push([page, nextZoom]), onExit: () => exits++ });
      layouts.splice(0).forEach(fn => fn()); if (!dirty) break;
    }
    pending.splice(0).forEach(fn => fn());
  }
  render();
  return { render, motions, saved, events, documentEvents, entryAttachments, entryRequests, doubleTapRef, surface, captures, Element, get zoom() { return zoom; }, get exits() { return exits; },
    setEntryCooldown(value) { entryCoolingDown = value; },
    setEntryState(next) {
      if ('active' in next) active = next.active;
      if ('entryReady' in next) entryReady = next.entryReady;
      if ('mounted' in next) ref.current = next.mounted ? surface : null;
      render();
    },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
    event(type, distance = 0, count = 2) { events.get(type)({ type, touches: Array.from({ length: count }, (_,i) => ({ clientX: i * distance, clientY: 100 })), preventDefault() {}, stopPropagation() {} }); },
    advance(ms) { now += ms; },
    pointer(type, detail = {}) { const event = { pointerType: 'mouse', button: 0, isPrimary: true, pointerId: 1, target: new Element(), clientX: 100, clientY: 100,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...detail }; events.get(type)?.(event); return event; },
    changePage(next = 'two') { key = next; render(); }, wheel(event) { events.get('wheel')(event); },
  };
}

test('MOBILE focused double taps zoom at the tapped point, persist magnification and return to fit', () => {
  const h = harness(); assert.equal(typeof h.doubleTapRef.current, 'function');
  h.doubleTapRef.current(100, 200);
  h.surface.scrollWidth = 975; h.surface.scrollHeight = 1500; h.render();
  assert.equal(h.zoom, 2.5); assert.deepEqual(h.saved, [['one', 2.5]]);
  assert.equal(h.surface.scrollLeft, 150); assert.equal(h.surface.scrollTop, 300);
  h.doubleTapRef.current(100, 200);
  h.surface.scrollWidth = 390; h.surface.scrollHeight = 600; h.render();
  assert.equal(h.zoom, 1); assert.equal(h.exits, 0); assert.equal(h.surface.scrollLeft, 0); assert.equal(h.surface.scrollTop, 0);
  h.unmount(); assert.equal(h.doubleTapRef.current, null);
  assert.equal(harness(false).doubleTapRef.current, null, 'WEB receives no new double-tap action');
  const overview = harness(true, { active: false }); assert.equal(overview.doubleTapRef.current, null);
  overview.setEntryState({ active: true }); assert.equal(typeof overview.doubleTapRef.current, 'function');
  overview.setEntryState({ active: false }); assert.equal(overview.doubleTapRef.current, null);
});

test('in-app overview delegates gestures while focused double-tap zoom ignores only its opening gesture', () => {
  const h = harness(true, { active: false, overviewGesturesDisabled: true, entryCoolingDown: true });
  assert.equal(h.entryAttachments.length, 0); assert.equal(h.events.size, 0);
  h.setEntryState({ active: true }); assert.equal(typeof h.doubleTapRef.current, 'function');
  h.doubleTapRef.current(100, 200); h.render(); assert.equal(h.zoom, 1); assert.deepEqual(h.saved, []);
  h.setEntryCooldown(false); h.doubleTapRef.current(100, 200); h.render();
  assert.equal(h.zoom, 2.5); assert.deepEqual(h.saved, [['one', 2.5]]);
  h.setEntryState({ active: false }); assert.equal(h.events.size, 0); assert.equal(h.entryAttachments.length, 0);
  h.unmount();
});

test('focused mobile pinch previews at finger speed and commits a single bounded zoom at release', () => {
  const h = harness(); h.event('touchstart', 100); h.event('touchmove', 173); h.render();
  assert.equal(h.zoom, 1); assert.deepEqual(h.saved, []); assert.deepEqual(h.motions[0].values, [1.73]);
  h.event('touchend', 0, 0); h.render(); assert.equal(h.zoom, 1.73); assert.deepEqual(h.saved, [['one', 1.73]]); assert.equal(h.motions[0].settleCount, 1);
  h.event('touchstart', 100); h.event('touchmove', 10000); h.event('touchend', 0, 0); h.render(); assert.equal(h.zoom, 4);
});

test('focused cancellation with remaining touches and page changes discard the unfinished gesture', () => {
  const h = harness(); h.event('touchstart', 100); h.event('touchmove', 180); h.event('touchcancel', 180, 2); h.render();
  assert.equal(h.zoom, 1); assert.deepEqual(h.saved, []); assert.equal(h.motions[0].settleCount, 1);
  h.event('touchstart', 100); h.event('touchmove', 180); h.changePage(); assert.equal(h.motions[1].cancelled, true);
  h.event('touchend', 0, 0); h.render(); assert.equal(h.zoom, 1); assert.deepEqual(h.saved, []);
});

test('reading mode retains pinch zoom and resets outward pinches without returning to the grid',()=>{
 const h=harness(true,{stayFocused:true});h.event('touchstart',100);h.event('touchmove',170);h.event('touchend',0,0);h.render();assert.equal(h.zoom,1.7);
 h.event('touchstart',170);h.event('touchmove',40);h.event('touchend',0,0);h.render();assert.equal(h.zoom,1);assert.equal(h.exits,0);
});

test('mobile pinch-to-exit waits for release; ordinary WEB scrolling remains native', () => {
  const h = harness(); h.event('touchstart', 100); h.event('touchmove', 70); assert.equal(h.exits, 0);
  h.event('touchend', 0, 0); assert.equal(h.exits, 1);
  const web = harness(false); web.event('touchstart', 100); web.event('touchmove', 160); web.render(); assert.equal(web.zoom, 1.6);
  web.wheel({ deltaY: 40, preventDefault() { assert.fail('Plain wheel must stay native'); } });
});

test('small modified wheel zoom-in steps accumulate instead of snapping back to fitted size', () => {
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
    const h = harness(false);
    let prevented = 0, stopped = 0;
    for (let step = 0; step < 12; step++) {
      const previous = h.zoom;
      h.wheel({ deltaY: -0.5, deltaMode: 0, clientX: 195, clientY: 300, ...modifier,
        preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
      h.render();
      assert.ok(h.zoom > previous, `Zoom-in step ${step + 1} must grow from ${previous}`);
    }
    assert.ok(h.zoom > 1.012, 'Small trackpad deltas must eventually pass the fit snap range');
    assert.equal(h.saved.length, 12);
    assert.equal(prevented, 12); assert.equal(stopped, 12); assert.equal(h.exits, 0);
  }
});

test('a document surface mounted after processing attaches zoom entry when ready and cleans it up', () => {
  const h = harness(true, { active: false, entryReady: false, mounted: false });
  assert.equal(h.entryAttachments.length, 0);
  h.setEntryState({ mounted: true });
  assert.equal(h.entryAttachments.length, 0, 'A mounted surface must still wait for its page content');
  h.setEntryState({ entryReady: true });
  assert.equal(h.entryAttachments.length, 1, 'Processing completion must attach without a focus or memory-key change');
  h.entryAttachments[0].onEnter(2);
  assert.deepEqual(h.entryRequests, [[2, undefined]]);
  h.render();
  assert.equal(h.entryAttachments.length, 1, 'Routine renders must preserve the current gesture listeners');
  h.setEntryState({ entryReady: false });
  assert.equal(h.entryAttachments[0].cleanupCount, 1);
  h.setEntryState({ entryReady: true });
  assert.equal(h.entryAttachments.length, 2);
  h.setEntryState({ active: true });
  assert.equal(h.entryAttachments[1].cleanupCount, 1, 'Focused-page zoom takes over the surface');
  h.setEntryState({ active: false });
  assert.equal(h.entryAttachments.length, 3);
  h.unmount();
  assert.equal(h.entryAttachments[2].cleanupCount, 1);

  const focused = harness(true, { active: true, entryReady: false, mounted: false });
  assert.equal(focused.events.size, 0);
  focused.setEntryState({ mounted: true });
  assert.equal(focused.events.size, 0);
  focused.setEntryState({ entryReady: true });
  assert.ok(focused.events.has('wheel'), 'An already-focused deep link must attach zoom when rendered pages arrive');
  assert.ok(focused.events.has('touchmove'));
  assert.equal(focused.entryAttachments.length, 0, 'Focused content uses its existing zoom rather than overview entry');
  focused.setEntryState({ entryReady: false });
  assert.equal(focused.events.size, 0);
  focused.setEntryState({ entryReady: true });
  assert.ok(focused.events.has('wheel'));
  focused.unmount();
  assert.equal(focused.events.size, 0);
});

test('a mobile overview pinch retains the overview and its magnification until a page is tapped twice', () => {
  const h = harness(true, { active: false });
  h.event('touchstart', 100);
  h.event('touchmove', 175);
  h.event('touchend', 0, 1);
  h.render();
  assert.equal(h.zoom, 1.75);
  assert.deepEqual(h.saved, [['one', 1.75]]);
  assert.equal(h.motions[0].settleCount, 1);
  assert.deepEqual(h.entryRequests, []);
  h.entryAttachments[0].onEnter(2);
  assert.deepEqual(h.entryRequests, [[2, undefined]]);
  assert.equal(h.exits, 0);
});

test('MOBILE ordered parts retain double-tap and focused pinch entry without installing boxless inline zoom', () => {
  const h = harness(true, { active: false, inlineOverviewZoom: false });
  assert.deepEqual(h.entryAttachments.map(attachment => attachment.kind), ['taps', 'focus']);
  assert.equal(h.events.size, 0, 'Only entry owns gestures until the focused viewer has a real box');
  h.entryAttachments[1].onEnter(2, 1.7);
  assert.deepEqual(h.entryRequests, [[2, 1.7]]);
  h.setEntryState({ active: true });
  assert.ok(h.entryAttachments.every(attachment => attachment.cleanupCount === 1));
  assert.ok(h.events.has('touchmove'));
  h.unmount();
  assert.equal(h.events.size, 0);

  const web = harness(false, { active: false, inlineOverviewZoom: false });
  assert.deepEqual(web.entryAttachments.map(attachment => attachment.kind), ['focus'], 'WEB keeps its original entry path');
  web.unmount();
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} opened pages always enter fitted and reset the next page before its first paint`, () => {
  const h = harness(mobile, { openedPage: true, stayFocused: true, overviewGesturesDisabled: true,
    initialMemory: { one: { zoom: 3 }, two: { zoom: 4 } } });
  assert.equal(h.zoom, 1, 'Saved magnification must not enlarge a newly opened page');
  h.pointer('dblclick'); h.render(); assert.equal(h.zoom, 2.5);
  h.surface.scrollLeft = 80; h.surface.scrollTop = 120;
  h.changePage(); assert.equal(h.zoom, 1, 'The next page must never commit its predecessor\'s zoom');
  assert.equal(h.surface.scrollLeft, 0); assert.equal(h.surface.scrollTop, 0);
  h.pointer('dblclick'); h.render(); assert.equal(h.zoom, 2.5);
  h.setEntryState({ active: false }); h.setEntryState({ active: true });
  assert.equal(h.zoom, 1, 'Closing/reopening the same page also fits before paint'); h.unmount();
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} opened-page double-click toggles actual page artwork between fit and magnification`, () => {
  const h = harness(mobile, { openedPage: true, stayFocused: true, overviewGesturesDisabled: true });
  const first = h.pointer('dblclick', { clientX: 100, clientY: 200 }); h.render();
  assert.equal(first.prevented, true); assert.equal(first.stopped, true); assert.equal(h.zoom, 2.5);
  h.pointer('dblclick', { target: new h.Element(false) }); h.render(); assert.equal(h.zoom, 2.5, 'Page controls/background are not artwork zoom targets');
  h.pointer('dblclick'); h.render(); assert.equal(h.zoom, 1); assert.equal(h.exits, 0);
  h.setEntryCooldown(true); h.pointer('dblclick'); h.render(); assert.equal(h.zoom, 1, 'The opening double-click cannot immediately zoom its new page');
  h.unmount(); assert.equal(h.events.size, 0);
});

test('native touch double-tap toggles once and ignores its synthesized double-click', () => {
  const h = harness(true, { openedPage: true, stayFocused: true, overviewGesturesDisabled: true });
  h.pointer('pointerup', { pointerType: 'touch' }); h.advance(100); h.pointer('pointerup', { pointerType: 'touch' }); h.render();
  assert.equal(h.zoom, 2.5); h.pointer('dblclick'); h.render(); assert.equal(h.zoom, 2.5);
  h.advance(600); h.pointer('dblclick'); h.render(); assert.equal(h.zoom, 1); assert.equal(h.exits, 0); h.unmount();
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} modified-wheel and pinch zoom-out fit an opened page without dismissing its dialog`, () => {
  const h = harness(mobile, { openedPage: true, stayFocused: true, overviewGesturesDisabled: true });
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
    h.wheel({ deltaY: -120, deltaMode: 0, clientX: 180, clientY: 250, ...modifier, preventDefault() {}, stopPropagation() {} }); h.render(); assert.ok(h.zoom > 1);
    for (let step = 0; step < 14; step++) { h.wheel({ deltaY: 120, deltaMode: 0, ...modifier, preventDefault() {}, stopPropagation() {} }); h.render(); }
    assert.equal(h.zoom, 1); assert.equal(h.exits, 0);
  }
  h.event('touchstart', 100); h.event('touchmove', 170); h.event('touchend', 0, 0); h.render(); assert.equal(h.zoom, 1.7);
  h.event('touchstart', 170); h.event('touchmove', 20); h.event('touchend', 0, 0); h.render(); assert.equal(h.zoom, 1);
  h.event('touchstart', 100); h.event('touchmove', 20); h.event('touchend', 0, 0); h.render();
  assert.equal(h.zoom, 1); assert.equal(h.exits, 0);
  h.wheel({ deltaY: 120, preventDefault() { assert.fail('Plain wheel stays native'); } }); assert.equal(h.exits, 0); h.unmount();
});

test('magnified opened pages pan by captured mouse drag and release cleanly on cancel/up', () => {
  const h = harness(false, { openedPage: true, stayFocused: true });
  assert.equal(h.pointer('pointerdown').prevented, undefined); assert.deepEqual(h.captures, []);
  h.pointer('dblclick'); h.render(); h.surface.scrollLeft = 60; h.surface.scrollTop = 100;
  const down = h.pointer('pointerdown', { clientX: 200, clientY: 200 }); assert.equal(down.prevented, true); assert.deepEqual(h.captures, [1]);
  h.pointer('pointermove', { clientX: 150, clientY: 120, pointerId: 2 }); assert.equal(h.surface.scrollLeft, 60);
  const move = h.pointer('pointermove', { clientX: 150, clientY: 120 });
  assert.equal(h.surface.scrollLeft, 110); assert.equal(h.surface.scrollTop, 180); assert.equal(move.prevented, true);
  h.pointer('pointercancel'); h.pointer('pointermove', { clientX: 50, clientY: 50 }); assert.equal(h.surface.scrollLeft, 110);
  h.pointer('pointerdown', { pointerType: 'touch' }); assert.deepEqual(h.captures, [1], 'Touch panning remains native');
  h.pointer('pointerdown', { button: 1 }); assert.deepEqual(h.captures, [1]);
  h.pointer('pointerdown'); h.pointer('pointerup'); h.pointer('pointermove', { clientX: 40 }); assert.equal(h.surface.scrollLeft, 110);
  assert.equal(h.pointer('dragstart').prevented, true, 'Artwork cannot start browser image dragging'); h.unmount();
});

test('opened-page zoom leaves document Escape to the frame/child modal stack and legacy readers keep their existing listener', () => {
  const privatePage = harness(false, { openedPage: true, stayFocused: true });
  assert.equal(privatePage.documentEvents.has('keydown'), false); privatePage.pointer('dblclick'); privatePage.render();
  assert.equal(privatePage.zoom, 2.5); assert.equal(privatePage.exits, 0); privatePage.unmount();
  const legacy = harness(false); assert.equal(typeof legacy.documentEvents.get('keydown'), 'function');
  legacy.documentEvents.get('keydown')({ key: 'Escape' }); assert.equal(legacy.exits, 1); legacy.unmount(); assert.equal(legacy.documentEvents.size, 0);
});
