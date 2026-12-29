import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : React.isValidElement(node)
  ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const find = (tree, type) => nodes(tree).find(node => node.type === type || node.type?.name === type);
const pageLayout = sourceModule('src/features/projects/pageLayout.ts');
const image = (id, order) => ({ id, kind: 'image', order, status: 'ready', sourceUrl: `/${id}.jpg`, displayName: id });
const documentAttachment = (count = 3) => ({ id: 'pdf', kind: 'document', status: 'ready', sourceUrl: '/report.pdf', displayName: 'Report',
  metadata: { pageCount: count, renderedPages: Array.from({ length: count }, (_, index) => ({
    attachmentId: 'pdf', index, withinDocumentIndex: index + 1, storagePath: `pdf/page-${index + 1}.jpg`, sourceUrl: `/pdf-${index + 1}.jpg`, width: 600, height: 900,
  })) } });

function compile(path, require, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(`../src/components/media/${path}.tsx`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require, URLSearchParams, ...globals });
  return exports;
}

/** Exercise the actual renderer effects; raster/image loading and DOM geometry remain browser checks. */
function fixture(kind, { mobile = false, readyPdf = true, audience, renderActions, ...initial } = {}) {
  const slots = [], effects = [], memory = new Map(), writes = [], handled = [], errors = [], timers = new Map(), zoomOptions = [];
  let cursor = 0, dirty = true, tree, timer = 0, loadedPdf;
  const pdfPromise = new Promise(resolve => { loadedPdf = resolve; });
  const pdf = { numPages: 3, getPage: async number => ({ pageNumber: number }) };
  if (readyPdf) loadedPdf(pdf);
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const effect = (run, deps) => {
    const index = cursor++, previous = slots[index];
    if (!same(previous?.deps, deps)) {
      const slot = { deps }; slots[index] = slot;
      effects.push(() => { previous?.cleanup?.(); slot.cleanup = run(); });
    }
  };
  const openedContext = {};
  const react = { ...React, useContext: context => context === openedContext ? { audience } : null,
    useRef(initialValue) { return slots[cursor++] ??= { current: initialValue }; },
    useState(initialValue) { const index = cursor++; if (!(index in slots)) slots[index] = { value: typeof initialValue === 'function' ? initialValue() : initialValue };
      return [slots[index].value, update => { const value = typeof update === 'function' ? update(slots[index].value) : update;
        if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }]; },
    useCallback(callback, deps) { const index = cursor++, previous = slots[index];
      if (!same(previous?.deps, deps)) slots[index] = { deps, value: callback }; return slots[index].value; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const window = { location: { search: '' }, document: { activeElement: null },
    setTimeout(callback, delay) { timers.set(++timer, { callback, delay }); return timer; }, clearTimeout(id) { timers.delete(id); },
  };
  const exports = compile(kind, name => {
    if (name === 'react') return react;
    if (name === './viewerMemory') return { readViewerMemory: key => memory.get(key) ?? {},
      updateViewerMemory: (key, patch) => { writes.push({ key, patch }); memory.set(key, { ...memory.get(key), ...patch }); } };
    if (name === './useSinglePageZoom') return { useSinglePageZoom: options => { zoomOptions.push(options); return 1; } };
    if (name === './useFocusedPageSwipe') return { useFocusedPageSwipe: () => ({ isMobile: mobile, swipeStyle: {}, swipeHandlers: {} }) };
    if (name === './MobileFocusedPageSequence') return { useMobileFocusedPageSequence: options => options };
    if (name === './InAppOpenedPageContext') return { InAppOpenedPageContext: openedContext,
      useInAppOpenedPage: (_title, attachmentId, page, onExit) => ({ close: onExit, target: undefined,
        renderActions: renderActions ? (current, total) => renderActions({ projectId: 'project', attachmentId, pageIndex: page - 1 }, current, total) : undefined }) };
    if (name === './useMobileMediaRecovery') return { useMobileMediaRecovery: () => () => {} };
    if (name === './useDocumentReadingScroll') return { useDocumentReadingScroll() {} };
    if (name === './useDesktopPagePacking') return { useDesktopPagePacking() {} };
    if (name === './inAppPageEntry') return { installInAppPageEntry: () => () => {}, restoreInAppPageFocus() {} };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => mobile ? 'mobile' : 'web' };
    if (name.endsWith('/pageLayout')) return pageLayout;
    if (name.endsWith('/rum')) return { rumViewToken: () => null, markRumPdf() {} };
    if (name === './PdfPage') return { loadPdfJs: async () => ({ getDocument: () => ({ promise: pdfPromise, destroy: async () => {} }) }), pdfSourceOptions: url => ({ url }) };
    if (name === './pageRenderQueue') return { createPageRenderQueue: () => () => Promise.resolve(), queuePageRender: () => Promise.resolve() };
    return new Proxy({}, { get: (_, key) => key === '__esModule' ? false : String(key) });
  }, { window, document: window.document, performance: { now: () => 1000 } });
  let props = { projectId: 'project', inAppPageGrid: true, showMediaInteractions: false, columns: 2,
    pages: [image('a', 0), image('b', 1), image('c', 2)], attachment: documentAttachment(),
    source: '/report.pdf', attachmentId: 'pdf', label: 'Report', memoryKey: 'workspace:pdf',
    onError: () => errors.push('error'), onReaderRequestHandled: sequence => handled.push(sequence), ...initial };
  const render = patch => {
    if (patch) props = { ...props, ...patch };
    for (let count = 0; count < 30; count++) {
      cursor = 0; dirty = false; tree = exports[kind](props);
      while (effects.length) effects.shift()();
      if (!dirty) return tree;
    }
    assert.fail(`${kind} did not settle`);
  };
  const flush = async () => {
    for (let count = 0; count < 12; count++) { await Promise.resolve(); if (dirty) render(); }
    return tree;
  };
  return { render, flush, handled, writes, memory, errors, zoomOptions, get tree() { return tree; },
    resolvePdf(count = 3) { pdf.numPages = count; loadedPdf(pdf); },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('AttachmentRenderer forwards the targeted request and acknowledgment through image and lazy document boundaries', async () => {
  const components = {}, loaded = [], request = { page: 3, sequence: 27 }, handled = () => {};
  const react = { ...React, lazy: load => Object.assign(() => null, { load }) };
  const { AttachmentRenderer } = compile('AttachmentRenderer', name => {
    if (name === 'react') return react;
    if (name.endsWith('.css')) return {};
    const component = name.split('/').at(-1);
    components[component] ??= component;
    if (component === 'DocumentAttachment') loaded.push(component);
    return new Proxy({ [component]: components[component] }, { get: (target, key) => target[key] ?? String(key) });
  });
  for (const attachment of [image('a', 0), documentAttachment()]) {
    const tree = AttachmentRenderer({ projectId: 'project', projectTitle: 'Project', attachment, inAppPageGrid: true, openedPageTitle: 'Project',
      readerPageRequest: request, onReaderRequestHandled: handled, onClose() {} });
    const target = nodes(tree).find(node => node.props.readerPageRequest === request);
    assert.ok(target); assert.equal(target.props.onReaderRequestHandled, handled); assert.equal(target.props.inAppPageGrid, true);
    assert.equal(target.props.openedPageTitle, 'Project');
    if (attachment.kind === 'document') assert.equal((await target.type.load()).default, 'DocumentAttachment');
    else assert.equal(target.type, 'ImageAttachment');
  }
  assert.deepEqual(loaded, ['DocumentAttachment']);
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} image requests open the exact current image once, preserve exit, and ignore missing indices`, () => {
  const h = fixture('ImageAttachment', { mobile });
  let tree = h.render({ readerPageRequest: { page: 2, sequence: 1 } });
  assert.equal(find(tree, 'ImagePage').props.attachment.id, 'b'); assert.equal(find(tree, 'ImagePage').props.isFocused, true);
  assert.deepEqual(h.handled, [1]); assert.equal(h.writes.at(-1).patch.focusedPageId, 'b');
  h.render({ readerPageRequest: null }); tree = h.render({ readerPageRequest: { page: 3, sequence: 2 } });
  assert.equal(find(tree, 'ImagePage').props.attachment.id, 'c'); assert.deepEqual(h.handled, [1, 2]);
  tree = h.render({ readerPageRequest: { page: 100, sequence: 3 } });
  assert.equal(find(tree, 'ImagePage').props.attachment.id, 'c'); assert.deepEqual(h.handled, [1, 2]);
  tree = h.render({ readerPageRequest: null });
  find(tree, mobile ? 'MobileFocusedPageViewer' : 'FocusedPageExitControl').props.onExit(); tree = h.render();
  assert.equal(nodes(tree).filter(node => node.type?.name === 'ImagePage').length, 3);
  assert.equal(find(tree, 'ImagePage').props.isFocused, undefined); h.dispose();
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} rendered PDF requests focus the correct one-based page and retain normal exit`, () => {
  const h = fixture('DocumentAttachment', { mobile });
  let tree = h.render({ readerPageRequest: { page: 3, sequence: 9 } });
  const rendered = nodes(tree).filter(node => node.type?.name === 'RecoverableDocumentImage');
  assert.equal(rendered.length, 1); assert.equal(rendered[0].props.source, '/pdf-3.jpg');
  assert.deepEqual(h.handled, [9]); assert.equal(h.writes.at(-1).patch.focusedPageNumber, 2);
  tree = h.render({ readerPageRequest: null });
  find(tree, mobile ? 'MobileFocusedPageViewer' : 'FocusedPageExitControl').props.onExit(); tree = h.render();
  assert.equal(nodes(tree).filter(node => node.props['data-project-page-number']).length, 3); h.dispose();
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} original PDF retains a pending request until its catalog resolves, then opens that exact page`, async () => {
  const h = fixture('PdfImageDocument', { readyPdf: false, mobile });
  h.render({ readerPageRequest: { page: 3, sequence: 11 } }); await h.flush();
  assert.deepEqual(h.handled, []); assert.equal(find(h.tree, 'FocusedPageCounter'), undefined);
  h.resolvePdf(3); await h.flush();
  assert.deepEqual(h.handled, [11]);
  assert.equal(find(h.tree, mobile ? 'MobileFocusedPageViewer' : 'FocusedPageCounter').props.current, 3);
  const page = find(h.tree, 'PdfImagePage'); assert.equal(page.props.pageNumber, 3); assert.equal(page.props.isFocused, true);
  assert.equal(h.writes.at(-1).patch.focusedPageNumber, 3);
  let tree = h.render({ readerPageRequest: null }); find(tree, mobile ? 'MobileFocusedPageViewer' : 'FocusedPageExitControl').props.onExit(); tree = h.render();
  assert.equal(nodes(tree).filter(node => node.type?.name === 'PdfImagePage').length, 3);
  assert.deepEqual(h.errors, []); h.dispose();
});

test('DocumentAttachment forwards unresolved requests to its live-PDF fallback without premature acknowledgment', () => {
  const request = { page: 2, sequence: 31 }, h = fixture('DocumentAttachment');
  const tree = h.render({ attachment: { ...documentAttachment(), metadata: {} }, readerPageRequest: request });
  const live = find(tree, 'PdfImageDocument'); assert.equal(live.props.readerPageRequest, request); assert.equal(live.props.inAppPageGrid, true);
  assert.deepEqual(h.handled, []); live.props.onReaderRequestHandled(31); assert.deepEqual(h.handled, [31]); h.dispose();
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} explicit single-page readers consume valid comment requests without the grid or reading-mode flags`, async () => {
  for (const kind of ['ImageAttachment', 'DocumentAttachment', 'PdfImageDocument']) {
    const h = fixture(kind, { mobile, inAppPageGrid: false, readingMode: false });
    h.render({ readerPageRequest: { page: 3, sequence: 4 } }); await h.flush();
    assert.deepEqual(h.handled, [4], kind);
    assert.equal(find(h.tree, mobile ? 'MobileFocusedPageViewer' : 'FocusedPageCounter').props.current, 3, kind);
    if (kind === 'ImageAttachment') {
      assert.equal(find(h.tree, 'ImagePage').props.attachment.id, 'c');
      assert.equal(find(h.tree, 'ImagePage').props.isFocused, true);
    } else if (kind === 'DocumentAttachment') {
      const pages = nodes(h.tree).filter(node => node.type?.name === 'RecoverableDocumentImage');
      assert.equal(pages.length, 1); assert.equal(pages[0].props.source, '/pdf-3.jpg');
    } else {
      const pages = nodes(h.tree).filter(node => node.type?.name === 'PdfImagePage');
      assert.equal(pages.length, 1); assert.equal(pages[0].props.pageNumber, 3); assert.equal(pages[0].props.isFocused, true);
    }
    h.render(); await h.flush(); assert.deepEqual(h.handled, [4], 'An unchanged request is not replayed');
    assert.deepEqual(h.errors, []); h.dispose();
  }
});

test('legacy non-reading renderers remain in their existing overview when no private request is supplied', async () => {
  for (const kind of ['ImageAttachment', 'DocumentAttachment', 'PdfImageDocument']) {
    const h = fixture(kind, { inAppPageGrid: false, readingMode: false }); h.render(); await h.flush();
    assert.deepEqual(h.handled, [], kind); assert.equal(find(h.tree, 'FocusedPageCounter'), undefined, kind);
    assert.equal(h.writes.some(write => write.patch.focusedPageNumber !== undefined || write.patch.focusedPageId !== undefined), false, kind);
    h.dispose();
  }
});

test('a stale out-of-range rendered PDF reference never opens a different final page', () => {
  const h = fixture('DocumentAttachment'); const tree = h.render({ readerPageRequest: { page: 99, sequence: 20 } });
  assert.equal(nodes(tree).filter(node => node.type?.name === 'RecoverableDocumentImage').length, 3);
  assert.equal(h.writes.some(write => write.patch.focusedPageNumber !== undefined), false); h.dispose();
});

test('a catalog resolving below a pending comment page never substitutes the PDF final page', async () => {
  const h = fixture('PdfImageDocument', { readyPdf: false }); h.render({ readerPageRequest: { page: 99, sequence: 21 } });
  await h.flush(); h.resolvePdf(3); await h.flush();
  assert.equal(find(h.tree, 'FocusedPageCounter'), undefined);
  assert.equal(nodes(h.tree).filter(node => node.type?.name === 'PdfImagePage').length, 3);
  assert.equal(h.writes.some(write => write.patch.focusedPageNumber !== undefined), false); h.dispose();
});

test('private renderers reject malformed page requests while established reading-mode clamping stays available', async () => {
  for (const inAppPageGrid of [false, true]) for (const kind of ['ImageAttachment', 'DocumentAttachment', 'PdfImageDocument']) {
    const h = fixture(kind, { inAppPageGrid, readingMode: false }); h.render(); await h.flush();
    for (const [index, page] of [0, -1, 1.5, NaN, Infinity, 4, 99].entries()) {
      h.render({ readerPageRequest: { page, sequence: index + 1 } }); await h.flush();
    }
    assert.deepEqual(h.handled, [], kind);
    assert.equal(h.writes.some(write => write.patch.focusedPageNumber !== undefined || write.patch.focusedPageId !== undefined), false, kind);
    h.dispose();
  }
  for (const kind of ['DocumentAttachment', 'PdfImageDocument']) {
    const h = fixture(kind, { inAppPageGrid: false, readingMode: true });
    h.render({ readerPageRequest: { page: 99, sequence: 7 } }); await h.flush();
    assert.deepEqual(h.handled, [7], kind);
    assert.equal(h.writes.at(-1).patch.focusedPageNumber, 3, 'Live reading memory stays one-based');
    if (kind === 'DocumentAttachment') assert.equal(h.writes.find(write => write.key.endsWith(':rendered')).patch.focusedPageNumber, 2);
    h.dispose();
  }
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} private image/rendered/live-PDF readers use one shared frame, fitted zoom contract and existing page-action controller`, async () => {
  for (const kind of ['ImageAttachment', 'DocumentAttachment', 'PdfImageDocument']) {
    const h = fixture(kind, { mobile, openedPageTitle: 'Whole project title', showMediaInteractions: true });
    h.render({ readerPageRequest: { page: 3, sequence: 50 } }); await h.flush();
    let frame = find(h.tree, 'InAppOpenedPageFrame'); assert.ok(frame, kind);
    assert.equal(frame.props.projectTitle, 'Whole project title'); assert.equal(frame.props.current, 3); assert.equal(frame.props.total, 3);
    assert.ok(frame.props.surfaceRef); assert.ok(frame.props.surfaceProps);
    assert.equal(h.zoomOptions.at(-1).openedPage, true); assert.equal(h.zoomOptions.at(-1).stayFocused, true);
    const actions = frame.props.actions; assert.equal(actions.type, 'MediaInteractionBar'); assert.equal(actions.props.openedPage, true);
    assert.equal(actions.props.target.projectId, 'project'); assert.equal(actions.props.target.pageIndex, 2);
    assert.equal(actions.props.target.attachmentId, kind === 'ImageAttachment' ? 'c' : 'pdf');
    assert.equal(frame.props.onNext, undefined); frame.props.onPrevious(); h.render(); await h.flush();
    frame = find(h.tree, 'InAppOpenedPageFrame'); assert.equal(frame.props.current, 2);
    assert.equal(frame.props.actions.props.target.pageIndex, 1);
    frame.props.onClose(); h.render(); await h.flush(); assert.equal(find(h.tree, 'InAppOpenedPageFrame'), undefined);
    assert.deepEqual(h.errors, []); h.dispose();
  }
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} public image/rendered/live-PDF pages use the same frame with their supplied Share-only action slot`, async () => {
  for (const kind of ['ImageAttachment', 'DocumentAttachment', 'PdfImageDocument']) {
    const calls = [], renderActions = (target, current, total) => { calls.push({ target, current, total }); return React.createElement('public-page-actions', { target, pageNumber: current }); };
    const h = fixture(kind, { mobile, audience: 'public', renderActions, openedPageTitle: 'Whole public project', showMediaInteractions: false });
    h.render({ readerPageRequest: { page: 3, sequence: 80 } }); await h.flush();
    let frame = find(h.tree, 'InAppOpenedPageFrame'); assert.ok(frame, kind);
    assert.equal(frame.props.projectTitle, 'Whole public project'); assert.equal(frame.props.current, 3); assert.equal(frame.props.total, 3);
    assert.equal(frame.props.actions.type, 'public-page-actions'); assert.equal(frame.props.actions.props.pageNumber, 3);
    assert.equal(calls.at(-1).target.attachmentId, kind === 'ImageAttachment' ? 'c' : 'pdf');
    assert.equal(calls.at(-1).target.pageIndex, 2); assert.equal(calls.at(-1).current, 3); assert.equal(calls.at(-1).total, 3);
    assert.equal(nodes(h.tree).some(node => node.type === 'MediaInteractionBar'), false);
    assert.equal(frame.props.commentsPanel, undefined);
    assert.equal(h.zoomOptions.at(-1).openedPage, true); assert.equal(h.zoomOptions.at(-1).stayFocused, true);
    frame.props.onPrevious(); h.render(); await h.flush(); frame = find(h.tree, 'InAppOpenedPageFrame');
    assert.equal(frame.props.current, 2); assert.equal(frame.props.actions.props.pageNumber, 2); assert.equal(calls.at(-1).target.pageIndex, 1);
    frame.props.onClose(); h.render(); await h.flush(); assert.equal(find(h.tree, 'InAppOpenedPageFrame'), undefined);
    assert.deepEqual(h.errors, []); h.dispose();
  }
});
