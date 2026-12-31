import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import ts from 'typescript';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const pageLayout = sourceModule('src/features/projects/pageLayout.ts');

/** Actual renderer effects; child media and backend APIs are not mounted. */
function fixture(kind, { privatePage = true, mobile = false } = {}) {
  const slots = [], layout = [], passive = [], acknowledgements = [], reports = [], memory = new Map();
  let cursor = 0, dirty = true, tree, isMobile = mobile;
  const host = { scrollTop: 0, scrollLeft: 0, contains: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    focus() {}, addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => ({ width: 1200, height: 700 }) };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const schedule = (queue, run, deps) => {
    const i = cursor++, old = slots[i];
    if (!same(old?.deps, deps)) { slots[i] = { deps }; queue.push(() => { old?.cleanup?.(); slots[i].cleanup = run(); }); }
  };
  const react = { ...React,
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) {
      const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, update => { const next = typeof update === 'function' ? update(slots[i].value) : update;
        if (!Object.is(next, slots[i].value)) { slots[i].value = next; dirty = true; } }];
    },
    useMemo(factory, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: factory() }; return slots[i].value; },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useLayoutEffect: (run, deps) => schedule(layout, run, deps), useEffect: (run, deps) => schedule(passive, run, deps),
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(`../src/components/media/${kind}.tsx`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, URLSearchParams, document: { activeElement: null },
    window: { location: { search: '' }, setTimeout: () => 1, clearTimeout() {}, addEventListener() {}, removeEventListener() {} },
    require(name) {
      if (name === 'react') return react;
      if (name.endsWith('/pageLayout')) return pageLayout;
      if (name.endsWith('/usePresentation')) return { usePresentation: () => isMobile ? 'mobile' : 'web' };
      if (name.endsWith('/useSinglePageZoom')) return { useSinglePageZoom: () => 1 };
      if (name.endsWith('/useFocusedPageSwipe')) return { useFocusedPageSwipe: () => ({ isMobile, swipeHandlers: {}, swipeStyle: {} }) };
      if (name.endsWith('/MobileFocusedPageSequence')) return { useMobileFocusedPageSequence: options => options };
      if (name.endsWith('/InAppOpenedPageContext')) return { useInAppOpenedPage: (_title, _attachment, _page, onExit) => ({ close: onExit, target: undefined }) };
      if (name.endsWith('/inAppPageEntry')) return { installInAppPageEntry: () => () => {}, restoreInAppPageFocus() {} };
      if (name.endsWith('/useDocumentReadingScroll')) return { useDocumentReadingScroll() {} };
      if (name.endsWith('/useDesktopPagePacking')) return { useDesktopPagePacking() {} };
      if (name.endsWith('/useMobileMediaRecovery')) return { useMobileMediaRecovery: () => () => {} };
      if (name.endsWith('/viewerMemory')) return { readViewerMemory: key => memory.get(key) ?? {},
        updateViewerMemory(key, patch) { memory.set(key, { ...memory.get(key), ...patch }); } };
      if (name.endsWith('/rum')) return { rumViewToken: () => null, markRumPdf() {} };
      return new Proxy({}, { get: (_, key) => key === '__esModule' ? false : `stub-${String(key)}` });
    },
  });
  const pages = [1, 2, 3].map(number => ({ id: `image-${number}`, kind: 'image', sourceUrl: `/image-${number}.png`,
    displayName: `Image ${number}`, metadata: { widthPixels: 600, heightPixels: 900 } }));
  let props = { projectId: 'project', pages, attachment: { id: 'document', sourceUrl: '/original.pdf', displayName: 'Document',
    metadata: { pageCount: 3, renderedPages: pages.map((image, index) => ({ withinDocumentIndex: index + 1,
      sourceUrl: image.sourceUrl, storagePath: `${index + 1}`, width: 600, height: 900 })) } },
    openedPageTitle: privatePage ? 'Project title' : undefined, inAppPageGrid: privatePage, verticalReading: false,
    onReaderRequestHandled: sequence => acknowledgements.push(sequence), onFocusModeChange: value => reports.push(value) };
  const render = (changes = {}) => {
    props = { ...props, ...changes }; dirty = true;
    for (let pass = 0; pass < 30; pass++) {
      if (!dirty) return tree;
      dirty = false; cursor = 0; tree = exports[kind](props);
      for (const node of nodes(tree)) {
        if (node.ref && typeof node.ref === 'object') node.ref.current = host;
        if (node.props.surfaceRef && typeof node.props.surfaceRef === 'object') node.props.surfaceRef.current = host;
      }
      layout.splice(0).forEach(run => run()); passive.splice(0).forEach(run => run());
    }
    assert.fail('Renderer effects must settle');
  };
  return { render, acknowledgements, reports, pages,
    frame: () => nodes(tree).find(node => node.type === 'stub-InAppOpenedPageFrame'),
    focused: () => nodes(tree).find(node => node.props.isFocused === true || node.props['data-focused-page-scroll'] === ''),
    setMobile(value) { isMobile = value; return render(); },
    open(page) { render({ readerPageRequest: { page, sequence: 1 } }); return render({ readerPageRequest: null }); },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

for (const kind of ['ImageAttachment', 'DocumentAttachment']) test(`private ${kind} keeps its opened page when reading layout and presentation change, then resets on project scope change`, () => {
  const h = fixture(kind); h.render(); h.open(3);
  assert.equal(h.frame().props.current, 3); assert.deepEqual(h.acknowledgements, [1]);
  h.render({ verticalReading: true }); assert.equal(h.frame().props.current, 3);
  h.setMobile(true); assert.equal(h.frame().props.current, 3);
  h.render({ verticalReading: false }); assert.equal(h.frame().props.current, 3);
  h.setMobile(false); assert.equal(h.frame().props.current, 3);
  assert.equal(h.reports.at(-1), true); assert.deepEqual(h.acknowledgements, [1], 'A retained request cannot replay and hide a focus reset');
  h.render({ projectId: 'different-project' }); assert.equal(h.frame(), undefined); assert.equal(h.reports.at(-1), false);
  h.dispose();
});

for (const kind of ['ImageAttachment', 'DocumentAttachment']) test(`legacy ${kind} retains its existing vertical-reading focus reset`, () => {
  const h = fixture(kind, { privatePage: false }); h.render(); h.open(3); assert.ok(h.focused());
  h.render({ verticalReading: true }); assert.equal(h.focused(), undefined);
  assert.equal(h.reports.at(-1), false); h.dispose();
});
