import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

function entryFixture(doubleClickToOpen = true, installInitially = true) {
  let now = 1000, cleanup;
  const documentEvents = new Map(), surfaceEvents = new Map(), opened = [];
  const targetEvents = events => ({
    addEventListener(name, callback) { assert.equal(events.has(name), false, `Duplicate ${name} listener`); events.set(name, callback); },
    removeEventListener(name, callback) { if (events.get(name) === callback) events.delete(name); },
  });
  const owner = targetEvents(documentEvents), pages = [1, 2, 3].map(number => ({ dataset: { projectPageNumber: String(number) } }));
  const surface = { ...targetEvents(surfaceEvents), ownerDocument: owner, contains: page => pages.includes(page) };
  const target = (page = 2, control = false) => ({ closest: query => query === '[data-project-page-number]' ? pages[page - 1] : control ? {} : null });
  const api = sourceModule('src/components/media/inAppPageEntry.ts', {}, { performance: { now: () => now } });
  const install = () => { cleanup = doubleClickToOpen === 'default'
    ? api.installInAppPageEntry(surface, page => opened.push(page))
    : api.installInAppPageEntry(surface, page => opened.push(page), doubleClickToOpen); };
  if (installInitially) install();
  const dispatch = (name, patch = {}) => {
    const event = { target: target(), pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, detail: 1, clientX: 100, clientY: 100,
      defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...patch };
    (surfaceEvents.get(name) ?? documentEvents.get(name))?.(event); return event;
  };
  return { opened, documentEvents, surfaceEvents, target, dispatch, install, api, surface,
    cleanup: () => cleanup(), advance: amount => { now += amount; }, coolingDown: () => api.inAppPageEntryCoolingDown(owner),
    tap(patch = {}) { dispatch('pointerdown', patch); dispatch('pointerup', patch);
      return dispatch('click', { ...patch, pointerType: undefined }); }, // MouseEvent click can omit the preceding pointer type.
  };
}

test('public desktop mouse entry waits for the second native click, opens once and leaves the first click available to grid anchoring', () => {
  const h = entryFixture(), first = h.tap({ detail: 1 });
  assert.deepEqual(h.opened, []); assert.equal(h.coolingDown(), false); assert.equal(first.defaultPrevented, false);
  h.advance(1500); // The browser's native click count owns timing, including a slower OS double-click setting.
  const second = h.tap({ detail: 2 });
  assert.deepEqual(h.opened, [2]); assert.equal(second.defaultPrevented, true); assert.equal(second.stopped, true); assert.equal(h.coolingDown(), true);
  h.dispatch('dblclick', { detail: 2 }); h.tap({ detail: 3 });
  assert.deepEqual(h.opened, [2], 'The trailing native double-click or third click cannot reopen the page');
  h.advance(501); h.tap({ detail: 1, target: h.target(3) }); h.tap({ detail: 2, target: h.target(3) });
  assert.deepEqual(h.opened, [2, 3]); h.cleanup();
});

test('native double-click counts do not combine clicks from different image pages', () => {
  const h = entryFixture(); h.tap({ detail: 1, target: h.target(1) }); h.tap({ detail: 2, target: h.target(3) });
  assert.deepEqual(h.opened, []);
  h.tap({ detail: 1, target: h.target(3) }); h.tap({ detail: 2, target: h.target(3) });
  assert.deepEqual(h.opened, [3]); h.cleanup();
});

test('scroll, zoom gestures, dragging, cancellation and multitouch clear the armed desktop image', () => {
  for (const interrupt of [
    h => h.dispatch('scroll'), h => h.dispatch('wheel', { ctrlKey: true, deltaY: -40 }), h => h.dispatch('gesturestart'),
    h => h.dispatch('touchstart', { touches: [{}, {}] }), h => h.dispatch('touchmove', { touches: [{}, {}] }),
    h => { h.dispatch('pointerdown'); h.dispatch('pointermove', { clientX: 109 }); h.dispatch('pointerup', { clientX: 109 }); },
    h => { h.dispatch('pointerdown'); h.dispatch('pointercancel'); },
    h => { h.dispatch('pointerdown'); h.dispatch('pointerdown', { pointerId: 2, isPrimary: false }); h.dispatch('pointerup', { pointerId: 2 }); h.dispatch('pointerup'); },
  ]) {
    const h = entryFixture(); h.tap({ detail: 1 }); const gesture = interrupt(h);
    if (gesture) { assert.equal(gesture.defaultPrevented, false); assert.equal(gesture.stopped, undefined, 'Zoom and scroll events remain available to their existing handlers'); }
    h.tap({ detail: 2 });
    assert.deepEqual(h.opened, []); assert.equal(h.coolingDown(), false); h.cleanup();
  }
});

test('controls, modified buttons and prevented events cannot open an opted-in image', () => {
  for (const details of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { button: 2 }, { defaultPrevented: true }]) {
    const h = entryFixture(); h.tap({ ...details, detail: 1 }); h.tap({ ...details, detail: 2 });
    assert.deepEqual(h.opened, []); assert.equal(h.coolingDown(), false); h.cleanup();
  }
  const h = entryFixture(); h.tap({ target: h.target(2, true), detail: 1 }); h.tap({ target: h.target(2, true), detail: 2 });
  assert.deepEqual(h.opened, []); h.cleanup();
});

test('assistive activation, touch and pen remain single actions while ordinary helper callers retain mouse clicks', () => {
  for (const pointerType of ['touch', 'pen']) {
    const h = entryFixture(); h.tap({ pointerType }); assert.deepEqual(h.opened, [2]); h.cleanup();
  }
  const assistive = entryFixture(); assistive.dispatch('click', { detail: 0, target: assistive.target(1) });
  assert.deepEqual(assistive.opened, [1]); assistive.cleanup();
  for (const doubleClickToOpen of [false, 'default']) {
    const h = entryFixture(doubleClickToOpen); h.tap(); assert.deepEqual(h.opened, [2]); h.cleanup();
  }
});

test('cleanup removes opt-in gesture listeners and reinstall cannot inherit an armed click', () => {
  const h = entryFixture(); h.tap({ detail: 1 });
  assert.ok(h.documentEvents.has('wheel')); assert.ok(h.documentEvents.has('gesturestart'));
  h.cleanup(); assert.equal(h.documentEvents.size, 0); assert.equal(h.surfaceEvents.size, 0);
  h.install(); h.tap({ detail: 2 }); assert.deepEqual(h.opened, []);
  h.tap({ detail: 1 }); h.tap({ detail: 2 }); assert.deepEqual(h.opened, [2]); h.cleanup();
  const ordinary = entryFixture(false);
  assert.equal(ordinary.documentEvents.has('wheel'), false); assert.equal(ordinary.documentEvents.has('gesturestart'), false); ordinary.cleanup();
});

function imageFixture({ presentation = 'web', publicShell = true, realEntry = false } = {}) {
  const effects = [], entries = [], zoom = [], writes = [], slots = []; let cursor = 0, entryCleanups = 0;
  const contact = realEntry ? entryFixture(true, false) : null;
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const react = { ...React, useLayoutEffect() {},
    useEffect(run, deps) { const index = cursor++, previous = slots[index]; if (equal(previous?.deps, deps)) return;
      const slot = slots[index] = { deps, cleanup: previous?.cleanup }; effects.push(() => { slot.cleanup?.(); slot.cleanup = run(); }); },
    useCallback(callback, deps) { const index = cursor++; if (!equal(slots[index]?.deps, deps)) slots[index] = { deps, callback }; return slots[index].callback; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, next => { slots[index].value = typeof next === 'function' ? next(slots[index].value) : next; }]; } };
  const dependencies = { react,
    './inAppPageEntry': { installInAppPageEntry: (...args) => { entries.push(args); const cleanup = contact?.api.installInAppPageEntry(...args);
      return () => { entryCleanups++; cleanup?.(); }; }, restoreInAppPageFocus() {} },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    './useSinglePageZoom': { useSinglePageZoom: options => { zoom.push(options); return 1; } },
    './useFocusedPageSwipe': { useFocusedPageSwipe: () => ({ isMobile: presentation === 'mobile', swipeStyle: {}, swipeHandlers: {} }) },
    './InAppOpenedPageContext': { useInAppOpenedPage: (_title, _attachment, _page, close) => ({ close, target: undefined }) },
    './MobileFocusedPageSequence': { useMobileFocusedPageSequence: options => options },
    './viewerMemory': { readViewerMemory: () => ({}), updateViewerMemory: (...args) => writes.push(args) },
    './useMobileMediaRecovery': { useMobileMediaRecovery: () => () => {} }, './useDocumentReadingScroll': { useDocumentReadingScroll() {} },
  };
  const imports = new Proxy(dependencies, { has: () => true, get: (target, key) => key in target ? target[key] : new Proxy({}, { get: (_target, name) => `stub-${String(name)}` }) });
  const api = sourceModule('src/components/media/ImageAttachment.tsx', imports, { performance: { now: () => 1000 } });
  const pages = [1, 2, 3].map(number => ({ id: `image-${number}`, kind: 'image', displayName: `Image ${number}`, sourceUrl: `/${number}.jpg`, metadata: { widthPixels: 600, heightPixels: 400 } }));
  const surface = contact?.surface ?? {};
  surface.closest = query => publicShell && query === '.codex-shell[data-public-portfolio]' ? { publicShell: true } : null;
  return { entries, zoom, writes, pages, contact,
    render(extra = {}) { cursor = 0; const tree = api.ImageAttachment({ projectId: 'project', pages, inAppPageGrid: true, openedPageTitle: 'Project', memoryScope: 'shared', ...extra });
      tree.ref.current = surface; effects.splice(0).forEach(run => run()); return tree; },
    page(onToggleFocus) { cursor = 0; return api.ImagePage({ projectId: 'project', attachment: pages[1], pageNumber: 2, pageCount: 3, priorityCount: 3, inAppPageGrid: true, onToggleFocus }); },
    cleanup() { slots.forEach(slot => { slot.cleanup?.(); slot.cleanup = undefined; }); }, get entryCleanups() { return entryCleanups; },
  };
}

test('only the actual public WEB image overview opts in, including shared-memory main fallback protection', () => {
  for (const presentation of ['web', 'mobile']) for (const publicShell of [false, true]) {
    const h = imageFixture({ presentation, publicShell }); h.render();
    assert.equal(h.entries.length, 1); assert.equal(h.entries[0][2] === true, presentation === 'web' && publicShell);
    assert.equal(h.zoom.at(-1).overviewGesturesDisabled, true); assert.equal(typeof h.zoom.at(-1).onEnter, 'function');
    h.entries[0][1](2);
    assert.equal(h.writes.at(-1)[1].focusedPageId, 'image-2', 'The canonical image identity still opens through its existing focus action');
    h.cleanup(); assert.equal(h.entryCleanups, 1);
  }
  const ordinary = imageFixture(); ordinary.render({ inAppPageGrid: false }); assert.equal(ordinary.entries.length, 0); ordinary.cleanup();
});

test('image overview Enter and Space remain single keyboard actions with the existing accessible button and complete page name', () => {
  for (const key of ['Enter', ' ']) {
    const h = imageFixture(), opened = [], page = h.page(id => opened.push(id)); let prevented = 0;
    assert.equal(page.props.role, 'button'); assert.equal(page.props.tabIndex, 0); assert.equal(page.props['aria-pressed'], false);
    assert.match(page.props['aria-label'], /Page 2 of 3/);
    page.props.onKeyDown({ key, target: page, currentTarget: page, preventDefault() { prevented++; } });
    assert.deepEqual(opened, ['image-2']); assert.equal(prevented, 1);
    page.props.onKeyDown({ key, target: {}, currentTarget: page, preventDefault() { assert.fail('Nested controls retain their key action'); } });
    assert.deepEqual(opened, ['image-2']);
    assert.equal(page.props.onDoubleClick, undefined, 'Overview entry remains delegated rather than adding a second tile handler');
  }
});

test('public WEB metadata rerenders retain the actual listener and its armed first image click', () => {
  const h = imageFixture({ realEntry: true }); h.render(); h.contact.tap({ detail: 1 });
  const updated = h.pages.map(page => ({ ...page, metadata: { ...page.metadata, heightPixels: 900 } }));
  h.render({ pages: updated, columns: 5 });
  assert.equal(h.entries.length, 1); assert.equal(h.entryCleanups, 0);
  assert.deepEqual(h.writes, [], 'A metadata/layout update and first click cannot open or mutate the viewer');
  h.contact.tap({ detail: 2 });
  assert.equal(h.writes.length, 1); assert.equal(h.writes[0][1].focusedPageId, 'image-2');
  h.cleanup(); assert.equal(h.entryCleanups, 1);
  assert.equal(h.contact.documentEvents.size, 0); assert.equal(h.contact.surfaceEvents.size, 0);
});

test('public WEB image reorder replaces the listener, clears the prior click and resolves the latest canonical image', () => {
  const h = imageFixture({ realEntry: true }); h.render(); h.contact.tap({ detail: 1 });
  h.render({ pages: [h.pages[1], h.pages[0], h.pages[2]] });
  assert.equal(h.entries.length, 2); assert.equal(h.entryCleanups, 1);
  h.contact.tap({ detail: 2 }); assert.deepEqual(h.writes, [], 'The prior image order cannot supply the first click');
  h.contact.tap({ detail: 1 }); h.contact.tap({ detail: 2 });
  assert.equal(h.writes.at(-1)[1].focusedPageId, 'image-1');
  h.cleanup(); assert.equal(h.entryCleanups, 2);
});

test('main WEB and shared MOBILE preserve their original pages-array listener lifecycle', () => {
  for (const options of [{ presentation: 'web', publicShell: false }, { presentation: 'mobile', publicShell: true }]) {
    const h = imageFixture(options); h.render(); h.render({ pages: h.pages.map(page => ({ ...page })) });
    assert.equal(h.entries.length, 2); assert.equal(h.entryCleanups, 1);
    assert.ok(h.entries.every(entry => entry[2] !== true)); h.cleanup(); assert.equal(h.entryCleanups, 2);
  }
});
