import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const PdfImagePage = () => null;

/** Actual async loader and fallback ownership, without network or PDF raster work. */
function fixture({ delayedImport = false, ...initial } = {}) {
  const slots = [], effects = [], observers = [], tasks = [], imports = [], ranges = [], timers = new Map();
  const engine = deferred(); let cursor = 0, dirty = true, mounted = true, tree, nextTimer = 0;
  const artwork = { dataset: { projectPageNumber: '3', projectPageReady: 'false' } };
  const host = { querySelector(selector) { assert.equal(selector, '[data-project-page-number]'); return artwork; } };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (run, deps) => {
    const i = cursor++, old = slots[i];
    if (!same(old?.deps, deps)) { slots[i] = { deps }; effects.push(() => { old?.cleanup?.(); slots[i].cleanup = run(); }); }
  };
  const react = { ...React,
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) {
      const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, update => {
        if (!mounted) return;
        const next = typeof update === 'function' ? update(slots[i].value) : update;
        if (!Object.is(next, slots[i].value)) { slots[i].value = next; dirty = true; }
      }];
    }, useEffect: effect, useLayoutEffect: effect,
  };
  const pdfjs = { getDocument(options) {
    const request = deferred(), task = { ...request, options, destroys: 0, async destroy() { this.destroys++; } };
    tasks.push(task); return task;
  } };
  class Observer {
    constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this); }
    observe(target, options) { assert.equal(target, host); this.options = options; }
    disconnect() { this.disconnected = true; }
  }
  const { OpenedOriginalPdfPage } = sourceModule('src/components/media/OpenedOriginalPdfPage.tsx', {
    react, './PdfImageDocument': { PdfImagePage },
    './PdfPage': { loadPdfJs(recover) { imports.push(recover); return delayedImport ? engine.promise : Promise.resolve(pdfjs); }, pdfSourceOptions: source => ({ url: source }) },
    './pdfRangeTransport': { pdfRangeOptions(js, source, onFailure) { assert.equal(js, pdfjs); ranges.push({ source, onFailure }); return { range: source }; } },
  }, { MutationObserver: Observer, window: {
    setTimeout(callback, delay) { timers.set(++nextTimer, { callback, delay }); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
  } });
  const fallback = React.createElement('img', { src: '/fictional-bitmap.png', alt: 'Saved page preview' });
  let props = { projectId: 'project', attachmentId: 'document', source: '/original.pdf', page: 3,
    label: 'Fictional document', zoom: 1, fallback, ...initial };
  async function flush() {
    for (let pass = 0; pass < 25; pass++) {
      if (dirty && mounted) {
        dirty = false; cursor = 0; tree = OpenedOriginalPdfPage(props);
        for (const node of nodes(tree)) if (node.ref) node.ref.current = host;
        while (effects.length) effects.shift()();
      }
      await Promise.resolve();
    }
  }
  return { tasks, imports, ranges, timers, observers, fallback, flush,
    get tree() { return tree; }, page: () => nodes(tree).find(node => node.type === PdfImagePage),
    fallbackNode: () => nodes(tree).find(node => node.props['data-opened-original-fallback'] !== undefined),
    async render(next) { props = { ...props, ...next }; dirty = true; await flush(); },
    async paint(page, ready, failed = false) { Object.assign(artwork.dataset, { projectPageNumber: String(page), projectPageReady: String(ready), readerMediaState: failed ? 'error' : ready ? '' : 'pending' });
      observers.filter(observer => !observer.disconnected).forEach(observer => observer.callback()); await flush(); },
    resolve(index, count = 5) {
      const requests = [], document = { numPages: count, requests,
        getPage(number) { requests.push(number); return Promise.resolve({ pageNumber: number }); } };
      tasks[index].resolve(document); return document;
    },
    resolveImport() { engine.resolve(pdfjs); },
    dispose() { mounted = false; slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('stored preview remains visible until the exact original page is painted, then uses the shared sharp focused renderer', async () => {
  const f = fixture(); await f.flush();
  assert.equal(f.fallbackNode().props.children, f.fallback); assert.equal(f.page(), undefined);
  assert.deepEqual(f.imports, [true]); assert.equal(f.tasks[0].options.url, '/original.pdf');
  const document = f.resolve(0); await f.flush();
  assert.equal(f.page().props.document, document); assert.equal(f.page().props.pageNumber, 3);
  assert.equal(f.page().props.openedPage, true); assert.equal(f.page().props.isFocused, true);
  assert.equal(f.page().props.showMediaInteractions, false, 'The parent frame retains one canonical action pill');
  assert.equal(f.fallbackNode().props.children, f.fallback);
  await f.paint(2, true); assert.ok(f.fallbackNode(), 'A neighbouring canvas cannot expose the wrong page');
  await f.paint(3, true); assert.equal(f.fallbackNode(), undefined); assert.equal(f.tree.props['data-original-ready'], true);
  await f.paint(3, false); assert.equal(f.fallbackNode(), undefined, 'A sharper repaint keeps the completed original canvas');
  await f.paint(3, false, true); assert.ok(f.fallbackNode(), 'An actual original render failure retains a usable bitmap');
  f.dispose(); assert.equal(f.tasks[0].destroys, 1); assert.equal(f.observers.every(observer => observer.disconnected), true);
});

test('page and zoom changes reuse one original and only prefetch bounded immediate neighbours', async () => {
  const f = fixture(); await f.flush(); const document = f.resolve(0); await f.flush();
  assert.deepEqual(document.requests, [2, 4]);
  await f.render({ zoom: 3 }); assert.equal(f.tasks.length, 1); assert.equal(f.page().props.zoom, 3);
  assert.deepEqual(document.requests, [2, 4], 'Zoom does not load a second PDF or repeat neighbour prefetch');
  await f.render({ page: 1 }); assert.deepEqual(document.requests, [2, 4, 2]); assert.equal(f.page().props.pageNumber, 1);
  await f.render({ page: 5 }); assert.deepEqual(document.requests, [2, 4, 2, 4]);
  await f.render({ page: 6 }); assert.equal(f.page(), undefined); assert.ok(f.fallbackNode(), 'An invalid page is never clamped to another page');
  assert.equal(f.tasks.length, 1); f.dispose();
});

test('source/project replacement destroys its loader and suppresses late original documents', async () => {
  const f = fixture(); await f.flush();
  await f.render({ projectId: 'different-project' });
  assert.equal(f.tasks[0].destroys, 1); assert.equal(f.tasks.length, 2);
  f.resolve(0); await f.flush(); assert.equal(f.page(), undefined);
  assert.equal(f.tasks[0].destroys, 1, 'The PDF loading task owns document and transport disposal, including late results');
  const current = f.resolve(1); await f.flush(); assert.equal(f.page().props.document, current);
  await f.render({ source: '/replacement.pdf' }); assert.equal(f.tasks[1].destroys, 1); assert.equal(f.page(), undefined);
  assert.equal(f.tasks[2].options.url, '/replacement.pdf'); f.dispose(); assert.equal(f.tasks[2].destroys, 1);
});

test('missing, failed and timed-out originals retain the bitmap without leaking their loading tasks', async () => {
  const absent = fixture({ source: null }); await absent.flush(); assert.equal(absent.tasks.length, 0); assert.ok(absent.fallbackNode()); absent.dispose();
  const rejected = fixture(); await rejected.flush(); rejected.tasks[0].reject(new Error('Offline')); await rejected.flush();
  assert.ok(rejected.fallbackNode()); assert.equal(rejected.page(), undefined); assert.equal(rejected.tasks[0].destroys, 1);
  rejected.dispose(); assert.equal(rejected.tasks[0].destroys, 1);
  const timeout = fixture(); await timeout.flush();
  assert.equal([...timeout.timers.values()][0].delay, 30_000); [...timeout.timers.values()][0].callback(); await timeout.flush();
  assert.equal(timeout.tasks[0].destroys, 1); assert.ok(timeout.fallbackNode()); timeout.dispose();
});

test('range-backed originals use the existing range adapter and fall back when their transport fails', async () => {
  const range = { length: 8192, read: async () => new Uint8Array() };
  const f = fixture({ source: null, openPdfRanges: async () => range }); await f.flush();
  assert.equal(f.tasks[0].options.range, range); assert.equal(f.ranges[0].source, range);
  f.resolve(0); await f.flush(); assert.ok(f.page());
  f.ranges[0].onFailure(new Error('Interrupted ranges')); await f.flush();
  assert.equal(f.page(), undefined); assert.ok(f.fallbackNode()); assert.equal(f.tasks[0].destroys, 1); f.dispose();
});

test('unmount while the engine or range source is opening never starts a detached loader', async () => {
  const engine = fixture({ delayedImport: true }); await engine.flush(); engine.dispose(); engine.resolveImport(); await engine.flush();
  assert.equal(engine.tasks.length, 0);
  const pendingRange = deferred(), ranges = fixture({ openPdfRanges: () => pendingRange.promise }); await ranges.flush();
  ranges.dispose(); pendingRange.resolve({ length: 128, read: async () => new Uint8Array() }); await ranges.flush();
  assert.equal(ranges.tasks.length, 0);
});
