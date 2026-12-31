import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import ts from 'typescript';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';

function entryFixture() {
  let now = 1000;
  const documentEvents = new Map(), surfaceEvents = new Map(), opened = [];
  const listenerTarget = events => ({ addEventListener: (name, handler) => events.set(name, handler), removeEventListener: name => events.delete(name) });
  const owner = listenerTarget(documentEvents);
  const pages = [1, 2, 3].map(number => ({ dataset: { projectPageNumber: String(number) } }));
  const surface = { ...listenerTarget(surfaceEvents), ownerDocument: owner, contains: page => pages.includes(page) };
  const target = (page = 2, control = false) => ({ closest: selector => selector === '[data-project-page-number]' ? pages[page - 1] : control ? {} : null });
  const api = sourceModule('src/components/media/inAppPageEntry.ts', {}, { performance: { now: () => now } });
  const cleanup = api.installInAppPageEntry(surface, page => opened.push(page));
  const event = patch => ({ target: target(), pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100,
    defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...patch });
  const dispatch = (name, patch = {}) => { const value = event(patch); (surfaceEvents.get(name) ?? documentEvents.get(name))?.(value); return value; };
  return { opened, owner, target, dispatch, cleanup, documentEvents, surfaceEvents,
    advance: amount => { now += amount; }, coolingDown: () => api.inAppPageEntryCoolingDown(owner),
    tap(patch = {}) { dispatch('pointerdown', patch); dispatch('pointerup', patch); return dispatch('click', patch); } };
}

test('one stationary mouse click or touch click opens its canonical page once and guards the trailing double click', () => {
  for (const pointerType of ['mouse', 'touch']) {
    const h = entryFixture(), event = h.tap({ pointerType });
    assert.deepEqual(h.opened, [2]); assert.equal(event.defaultPrevented, true); assert.equal(event.stopped, true);
    assert.equal(h.coolingDown(), true);
    h.advance(100); h.tap({ pointerType }); assert.deepEqual(h.opened, [2]);
    h.advance(501); assert.equal(h.coolingDown(), false);
    h.tap({ pointerType, target: h.target(3) }); assert.deepEqual(h.opened, [2, 3]);
    h.cleanup(); assert.equal(h.documentEvents.size, 0); assert.equal(h.surfaceEvents.size, 0);
  }
});

test('moving, scrolling, cancelling, pinching, controls and modified clicks cannot open a page', () => {
  for (const interrupt of [
    h => h.dispatch('pointermove', { clientX: 109 }),
    h => h.dispatch('scroll'),
    h => h.dispatch('pointercancel'),
    h => { h.dispatch('pointerdown', { pointerId: 2, isPrimary: false }); h.dispatch('pointerup', { pointerId: 2 }); },
    h => h.dispatch('touchstart', { touches: [{}, {}] }),
    h => h.dispatch('touchmove', { touches: [{}, {}] }),
  ]) {
    const h = entryFixture(); h.dispatch('pointerdown'); interrupt(h); h.dispatch('pointerup'); h.dispatch('click');
    assert.deepEqual(h.opened, []); h.cleanup();
  }
  for (const details of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { button: 2 }]) {
    const h = entryFixture(); h.tap(details); assert.deepEqual(h.opened, []); h.cleanup();
  }
  const h = entryFixture(); h.tap({ target: h.target(2, true) }); assert.deepEqual(h.opened, []);
  h.dispatch('pointerdown'); h.dispatch('pointerup', { target: h.target(3) }); h.dispatch('click', { target: h.target(3) });
  assert.deepEqual(h.opened, []); h.cleanup();
});

test('assistive click activation opens the focused page without requiring pointer events', () => {
  const h = entryFixture(); h.dispatch('click', { detail: 0, target: h.target(1) });
  assert.deepEqual(h.opened, [1]); h.cleanup();
});

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
function rendererFixture(name, mobile = false) {
  const slots = [], zoom = [], packing = [], reading = [], writes = [];
  let cursor = 0;
  const react = { ...React, useContext: () => null, useEffect() {}, useLayoutEffect() {}, useCallback: callback => callback,
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }]; } };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(`../src/components/media/${name}.tsx`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require(dependency) {
    if (dependency === 'react') return react;
    if (dependency.endsWith('/useSinglePageZoom')) return { useSinglePageZoom: options => { zoom.push(options); return 1; } };
    if (dependency.endsWith('/useFocusedPageSwipe')) return { useFocusedPageSwipe: () => ({ isMobile: mobile, swipeHandlers: {}, swipeStyle: {} }) };
    if (dependency.endsWith('/InAppOpenedPageContext')) return { useInAppOpenedPage: (_title, _attachment, _page, onExit) => ({ close: onExit, target: undefined }) };
    if (dependency.endsWith('/usePresentation')) return { usePresentation: () => mobile ? 'mobile' : 'web' };
    if (dependency.endsWith('/MobileFocusedPageSequence')) return { useMobileFocusedPageSequence: options => options };
    if (dependency.endsWith('/useDocumentReadingScroll')) return { useDocumentReadingScroll: (...args) => reading.push(args) };
    if (dependency.endsWith('/useDesktopPagePacking')) return { useDesktopPagePacking: (...args) => packing.push(args) };
    if (dependency.endsWith('/viewerMemory')) return { readViewerMemory: () => ({}), updateViewerMemory: (...args) => writes.push(args) };
    if (dependency.endsWith('/pageLayout')) return { MAX_PAGES_PER_ROW: 9, MOBILE_MAX_PAGES_PER_ROW: 13, normalizePagesPerRow: value => value, normalizeMobilePagesPerRow: value => value };
    if (dependency.endsWith('/MediaInteractionBar')) return { MediaInteractionBar: 'page-actions' };
    if (dependency.endsWith('/useMobileMediaRecovery')) return { useMobileMediaRecovery: () => () => {} };
    return new Proxy({}, { get: (_, key) => typeof key === 'string' ? `stub-${key}` : undefined });
  } });
  const images = [1, 2, 3, 4, 5].map(number => ({ id: `image-${number}`, kind: 'image', sourceUrl: `${number}.jpg`, displayName: `${number}`, metadata: { widthPixels: 600, heightPixels: number % 2 ? 900 : 400 } }));
  const attachment = { id: 'pdf', displayName: 'Document', sourceUrl: 'source.pdf', metadata: { renderedPages: images.map((_, index) => ({ withinDocumentIndex: index + 1, storagePath: `${index + 1}`, sourceUrl: `${index + 1}.png`, width: 600, height: 900 })) } };
  return { zoom, packing, reading, writes, render(overrides = {}) { cursor = 0; return exports[name]({ projectId: 'project', pages: images, attachment, columns: 3, verticalReading: true, ...overrides }); } };
}

test('in-app image overview has flat canonical DOM order and leaves public column grouping intact', () => {
  for (const mobile of [false, true]) {
    const h = rendererFixture('ImageAttachment', mobile);
    const overview = h.render({ inAppPageGrid: true }), list = nodes(overview).find(node => node.props['data-in-app-page-list'] === '');
    const pages = React.Children.toArray(list.props.children);
    assert.deepEqual(pages.map(page => page.props.attachment.id), ['image-1', 'image-2', 'image-3', 'image-4', 'image-5']);
    assert.deepEqual(pages.map(page => page.props.pageNumber), [1, 2, 3, 4, 5]);
    assert.ok(pages.every(page => page.props.inAppPageGrid && page.props.showMediaInteractions === false));
    assert.equal(h.zoom.at(-1).overviewGesturesDisabled, true); assert.equal(h.reading.at(-1)[0], false);
    const publicTree = h.render();
    assert.equal(nodes(publicTree).some(node => node.props['data-in-app-page-list'] === ''), false);
    assert.equal(h.zoom.at(-1).overviewGesturesDisabled, false);
    assert.deepEqual(nodes(publicTree).filter(node => node.props.attachment).map(node => node.props.pageNumber), [1, 4, 2, 5, 3]);
  }
});

test('in-app rendered PDF pages reserve their aspect ratio, omit overview actions and preserve focused actions', () => {
  for (const mobile of [false, true]) {
    const h = rendererFixture('DocumentAttachment', mobile);
    let tree = h.render({ inAppPageGrid: true });
    const list = nodes(tree).find(node => node.props['data-in-app-page-list'] === '');
    const pages = nodes(list).filter(node => node.props['data-project-page-number']);
    assert.deepEqual(pages.map(page => page.props['data-project-page-number']), [1, 2, 3, 4, 5]);
    assert.ok(pages.every(page => page.props.style.aspectRatio === '600 / 900' && page.props.onDoubleClick === undefined && page.props.onPointerUp === undefined));
    assert.equal(nodes(tree).some(node => node.type === 'page-actions'), false);
    assert.equal(h.packing.at(-1)[1], false); assert.equal(h.reading.at(-1)[0], false);
    assert.equal(h.zoom.at(-1).overviewGesturesDisabled, true);
    pages[2].props.onKeyDown({ key: 'Enter', target: pages[2], currentTarget: pages[2], preventDefault() {} });
    tree = h.render({ inAppPageGrid: true });
    assert.equal(nodes(tree).filter(node => node.props['data-project-page-number']).length, 1);
    const actions = mobile ? nodes(tree).find(node => node.props.actions)?.props.actions : nodes(tree).find(node => node.type === 'page-actions');
    assert.equal(actions.props.placement, 'focused'); assert.equal(actions.props.target.pageIndex, 2);
    const publicFixture = rendererFixture('DocumentAttachment', mobile), publicTree = publicFixture.render();
    const publicPage = nodes(publicTree).find(node => node.props['data-project-page-number']);
    assert.equal(publicPage.props['data-in-app-page-cell'], undefined); assert.equal(typeof publicPage.props.onDoubleClick, 'function');
    assert.equal(publicFixture.zoom.at(-1).overviewGesturesDisabled, false);
  }
});

test('private image and stored-PDF entry use the shared opened frame and one canonical page-action slot on WEB and phone', () => {
  for (const mobile of [false, true]) for (const kind of ['ImageAttachment', 'DocumentAttachment']) for (const showTextTooltips of [undefined, false]) {
    const h = rendererFixture(kind, mobile), props = { inAppPageGrid: true, openedPageTitle: 'Original project title', showTextTooltips };
    const overview = h.render(props);
    if (kind === 'ImageAttachment') nodes(overview).find(node => node.props.attachment?.id === 'image-3').props.onToggleFocus('image-3');
    else {
      const page = nodes(overview).find(node => node.props['data-project-page-number'] === 3);
      page.props.onKeyDown({ key: 'Enter', target: page, currentTarget: page, preventDefault() {} });
    }
    const tree = h.render(props), frame = nodes(tree).find(node => node.type === 'stub-InAppOpenedPageFrame');
    assert.ok(frame); assert.equal(frame.props.projectTitle, 'Original project title');
    assert.equal(frame.props.showTextTooltips, showTextTooltips !== false);
    assert.equal(frame.props.current, 3); assert.equal(frame.props.total, 5);
    assert.equal(typeof frame.props.onPrevious, 'function'); assert.equal(typeof frame.props.onNext, 'function');
    assert.equal(frame.props.actions.type, 'page-actions'); assert.equal(frame.props.actions.props.openedPage, true);
    assert.equal(frame.props.actions.props.target.attachmentId, kind === 'ImageAttachment' ? 'image-3' : 'pdf');
    assert.equal(frame.props.actions.props.target.pageIndex, 2);
    assert.equal(nodes(frame.props.children).some(node => node.type === 'page-actions'), false, 'Artwork does not add another toolbar');
    if (kind === 'DocumentAttachment') {
      const original = nodes(tree).find(node => node.type === 'stub-OpenedOriginalPdfPage');
      assert.equal(original.props.source, 'source.pdf'); assert.equal(original.props.page, 3);
      assert.equal(nodes(original.props.fallback).filter(node => node.props['data-project-page-number']).length, 1);
    }
    assert.equal(h.zoom.at(-1).stayFocused, true); assert.equal(h.zoom.at(-1).openedPage, true);
    frame.props.onClose();
    assert.equal(nodes(h.render(props)).some(node => node.type === 'stub-InAppOpenedPageFrame'), false);
    assert.ok(nodes(h.render(props)).find(node => node.props['data-in-app-page-list'] === ''));
  }
});

test('the stored document boundary forwards tooltip defaults and opt-out to its original-PDF renderer', () => {
  for (const showTextTooltips of [undefined, false]) {
    const h = rendererFixture('DocumentAttachment');
    const tree = h.render({ attachment: { id: 'pdf', sourceUrl: '/original.pdf', displayName: 'Original document' },
      openedPageTitle: 'Original project title', showTextTooltips });
    const renderer = nodes(tree).find(node => node.type === 'stub-PdfImageDocument');
    assert.equal(renderer.props.showTextTooltips, showTextTooltips !== false);
    assert.equal(renderer.props.openedPageTitle, 'Original project title');
    assert.equal(renderer.props.source, '/original.pdf');
  }
});

test('PDF overview laziness observes the public PHONE stage while private PHONE and legacy readers retain their roots', () => {
  const source = readFileSync(new URL('../src/components/media/PdfImageDocument.tsx', import.meta.url), 'utf8');
  const file = ts.createSourceFile('pdf.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let callback, publicGrid, observerProp;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'observeOverviewPage') callback = node.initializer.arguments[0].getText(file);
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'mobilePublicGrid') publicGrid = node.initializer.getText(file);
    if (ts.isJsxAttribute(node) && node.name.getText(file) === 'observeOverviewPage') observerProp = node.initializer.expression.getText(file);
    ts.forEachChild(node, visit);
  };
  visit(file); assert.ok(callback); assert.ok(publicGrid); assert.ok(observerProp);
  for (const inAppPageGrid of [false, true]) for (const mobilePresentation of [false, true]) for (const manageReadingScroll of [false, true]) for (const openedPageTitle of [undefined, 'Opened page']) for (const publicAudience of [false, true]) {
    const stage = {}, legacy = {}, shared = {}, roots = [], values = [];
    const mobilePublicGrid = vm.runInNewContext(publicGrid, { inAppPageGrid, mobilePresentation, openedPageTitle, publicAudience });
    assert.equal(mobilePublicGrid, inAppPageGrid && mobilePresentation && (publicAudience || openedPageTitle === undefined));
    const observe = vm.runInNewContext(ts.transpileModule(`const observe = ${callback}; observe;`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText, { inAppPageGrid, mobilePresentation, mobilePublicGrid, manageReadingScroll, scrollRootRef: { current: legacy },
      overviewPages: { current: new Map() }, overviewObserver: { current: null },
      IntersectionObserver: class { constructor(deliver, options) { this.deliver = deliver; roots.push(options.root); } observe(host) { this.deliver([{ target: host, isIntersecting: true }]); } unobserve() {} disconnect() {} },
    });
    const release = observe({ closest: selector => selector === '[data-in-app-page-grid]' ? stage : shared }, near => values.push(near));
    assert.deepEqual(roots, [inAppPageGrid ? mobilePresentation && !mobilePublicGrid ? null : stage : manageReadingScroll ? legacy : shared]);
    assert.deepEqual(values, [true]); release();
    for (const focusedPageNumber of [null, 3]) {
      const passedObserver = vm.runInNewContext(observerProp, { isMobile: mobilePresentation, mobilePublicGrid, focusedPageNumber, observeOverviewPage: observe });
      assert.equal(passedObserver, (!mobilePresentation || mobilePublicGrid) && focusedPageNumber === null ? observe : undefined);
    }
  }
});

test('the media-kind boundary passes the explicit grid opt-in to images and documents, defaulting to false', () => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/AttachmentRenderer.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require: dependency => dependency === 'react' ? React : new Proxy({}, { get: (_, key) => `stub-${String(key)}` }) });
  for (const kind of ['image', 'document']) for (const optIn of [undefined, false, true]) {
    const tree = exports.AttachmentRenderer({ projectId: 'project', projectTitle: 'Work', attachment: { id: 'file', kind, sourceUrl: '/file', displayName: 'File' },
      ...(optIn === undefined ? {} : { inAppPageGrid: optIn }), onClose() {} });
    const renderer = nodes(tree).find(node => 'inAppPageGrid' in node.props);
    assert.ok(renderer); assert.equal(renderer.props.inAppPageGrid, optIn === true);
  }
});
