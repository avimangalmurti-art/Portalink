import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const pageLayout = sourceModule('src/features/projects/pageLayout.ts', {});
const pageScroll = sourceModule('src/components/media/projectPageScroll.ts', {});
const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const control = (tree, label) => nodes(tree).find(node => node.props['aria-label'] === label);
const MobileProjectPageDensityControl = () => null;
const densityControl = tree => nodes(tree).find(node => node.type === MobileProjectPageDensityControl);

const rect = (top, bottom, left = 0, right = 390) => ({ top, bottom, left, right });
const page = (number, total, bounds) => ({ dataset: { projectPageNumber: `${number}`, projectPageTotal: `${total}` },
  bounds, getBoundingClientRect() { return this.bounds; }, closest() { return this.readingPart ?? null; } });
const part = (id, count, pages = []) => ({ dataset: { projectReadingPart: id, projectReadingCount: count }, pages,
  querySelector() { return this.pages[0]; }, querySelectorAll() { return this.pages; } });

function mount(pages = [], { delayedRef = false, readingEnd = false, parts = [], desktop = false, controlledEffects = false, initialProps = {} } = {}) {
  const states = [], refs = [], documentEvents = new Map();
  const effectSlots = [], pendingEffects = [];
  let dirty = false;
  let effectIndex = 0, stateIndex = 0, refIndex = 0, effect, visibilityEffect, visibilityCleanup, frame, onMutation, onResize, cleanedMutations = false, cleanedResize = false;
  const events = new Map(), windowEvents = new Map(), observed = new Set();
  class Scroller {
    scrollTop = 300;
    clientHeight = 800;
    scrollHeight = 1600;
  }
  const surface = { pages, parts, dataset: {}, attributes: new Set(), hasAttribute(name) { return this.attributes.has(name); }, bounds: rect(0, 800), querySelectorAll(selector) { return selector.includes('data-project-reading-part') ? this.parts : this.pages; },
    closest: () => readingEnd ? {} : null, querySelector: () => null, contains: element => element instanceof Scroller,
    getBoundingClientRect() { return this.bounds; }, addEventListener(name, fn, opts) { events.set(name, { fn, opts }); },
    removeEventListener(name) { events.delete(name); } };
  const surfaceRef = { current: delayedRef ? null : surface };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/MobileProjectPageCounter.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, {
    exports, require(name) {
      if (name === 'react') return { ...React,
        useState: initial => { const index = stateIndex++; if (!(index in states)) states[index] = initial;
          return [states[index], next => { const value = typeof next === 'function' ? next(states[index]) : next;
            if (!Object.is(value, states[index])) { states[index] = value; dirty = true; } }]; },
        useRef: initial => { const index = refIndex++; return refs[index] ??= { current: initial }; },
        useId: () => 'page-previews', useEffect: (fn, deps) => {
          const index = effectIndex++;
          if (!controlledEffects) { if (index === 0) visibilityEffect = fn; return; }
          const previous = effectSlots[index];
          if (!previous || deps.length !== previous.deps.length || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
            effectSlots[index] = { deps };
            pendingEffects.push(() => { previous?.cleanup?.(); effectSlots[index].cleanup = fn(); });
          }
        }, useLayoutEffect: fn => { effect = fn; } };
      if (name.endsWith('/MobileContextActions')) return { useMobileScreenActions() {} };
      if (name.endsWith('/contextActions')) return { contextActions: () => ({}) };
      if (name.endsWith('/pageLayout')) return pageLayout;
      if (name === './MobilePageThumbnails') return { MobilePageThumbnails: () => null };
      if (name === './MobileProjectPageDensityControl') return { MobileProjectPageDensityControl };
      if (name === './projectPageScroll') return pageScroll;
      throw new Error(name);
    },
    MutationObserver: class { constructor(fn) { onMutation = fn; } observe() {} disconnect() { cleanedMutations = true; } },
    ResizeObserver: class { constructor(fn) { onResize = fn; } observe(node) { observed.add(node); } unobserve(node) { observed.delete(node); } disconnect() { cleanedResize = true; } },
    requestAnimationFrame: fn => { frame = fn; return 1; }, cancelAnimationFrame: () => { frame = null; },
    window: { innerWidth: 390, innerHeight: 800, scrollY: readingEnd ? 800 : 0, addEventListener: (name, fn) => windowEvents.set(name, fn), removeEventListener: name => windowEvents.delete(name) },
    Node: Object, Element: Scroller,
    document: { documentElement: { scrollHeight: 1600 }, addEventListener: (name, fn) => documentEvents.set(name, fn), removeEventListener: name => documentEvents.delete(name) },
  });
  const render = (scope = 'project:images', props = {}) => {
    for (let pass = 0; pass < 12; pass++) {
      stateIndex = 0; refIndex = 0; effectIndex = 0; dirty = false;
      const Counter = desktop ? exports.DesktopProjectPageCounter : exports.MobileProjectPageCounter;
      const tree = Counter({ surfaceRef, scope, ...initialProps, ...props });
      pendingEffects.splice(0).forEach(run => run());
      if (!controlledEffects || !dirty) return tree;
    }
    assert.fail('Counter effects must settle');
  };
  assert.equal(render(), null);
  const cleanup = effect();
  const flush = () => { const callback = frame; frame = null; callback?.(); };
  return { surface, surfaceRef, render, flush, get position() { return states[0]?.position ?? null; }, events, observed,
    cleanup() { cleanup(); if (controlledEffects) effectSlots.forEach(slot => slot?.cleanup?.()); }, refs, documentEvents,
    visibility() { visibilityCleanup?.(); visibilityCleanup = visibilityEffect(); },
    mutate() { onMutation(); flush(); }, resize() { onResize(); flush(); }, scroll(target) { events.get('scroll')?.fn({ target }); flush(); }, Scroller,
    get clean() { return cleanedMutations && cleanedResize && !frame && !events.size && !windowEvents.size; } };
}

test('ordered sections wait for PDF totals and report global and attachment-local positions', () => {
  const cover = part('cover', '1', [page(1, 1, rect(0, 600))]);
  const report = part('report', undefined);
  const appendix = part('appendix', '1', [page(1, 1, rect(1900, 2100))]);
  const h = mount([], { parts: [cover, report, appendix] }); h.flush();
  assert.equal(h.render(), null, 'an unresolved PDF must not produce a false total');
  report.pages = [page(1, 3, rect(620, 1200)), page(2, 3, rect(1200, 1750))]; h.mutate();
  assert.equal(h.position.current, 1);
  assert.equal(h.position.total, 5);
  assert.equal(h.position.attachmentId, 'cover');
  cover.pages[0].bounds = rect(-1200, -600);
  report.pages[0].bounds = rect(-580, 0);
  report.pages[1].bounds = rect(0, 550);
  h.scroll();
  assert.deepEqual(JSON.parse(JSON.stringify(h.position)), { scope: 'project:images', current: 3, total: 5,
    ready: true, attachmentId: 'report', attachmentPage: 2, attachmentTotal: 3 });
  const props = { readingMode: true, onSelectPage: number => selected.push(number) };
  const selected = [];
  const counter = control(h.render(undefined, props), 'Page 3 of 5. Show page previews');
  counter.props.onClick();
  const tree = h.render(undefined, props);
  const thumbnails = nodes(tree).find(node => node.props.total === 5 && node.props.current === 3);
  assert.deepEqual(JSON.parse(JSON.stringify(thumbnails.props.readingParts)), [
    { attachmentId: 'cover', firstPage: 1, count: 1 }, { attachmentId: 'report', firstPage: 2, count: 3 },
    { attachmentId: 'appendix', firstPage: 5, count: 1 },
  ]);
  assert.equal(control(tree, 'Previous page'), undefined); assert.equal(control(tree, 'Next page'), undefined);
  thumbnails.props.onSelectPage(4);
  assert.deepEqual(selected, [4]);
  report.pages[1].bounds = rect(-550, 0);
  appendix.pages[0].bounds = rect(10, 210); h.scroll();
  assert.equal(h.position.current, 5);
  assert.equal(h.position.attachmentPage, 1);
  h.cleanup();
});

test('shows the actual most-visible page while a nested renderer scrolls', () => {
  const one = page(1, 3, rect(0, 600)), two = page(2, 3, rect(602, 1202)), three = page(3, 3, rect(1204, 1804));
  const h = mount([one, two, three]); h.flush();
  assert.equal(h.render().props.children.find(child=>child?.props?.['data-mobile-project-page-count'] !== undefined).props['aria-label'], 'Page 1 of 3. Show page previews');
  assert.equal(typeof h.render().props.children.find(child=>child?.props?.['data-mobile-project-page-count'] !== undefined).props.onClick, 'function');
  assert.equal(h.events.get('scroll').opts.capture, true);
  one.bounds = rect(-600, 0); two.bounds = rect(2, 602); three.bounds = rect(604, 1204); h.scroll();
  assert.equal(h.render().props.children.find(child=>child?.props?.['data-mobile-project-page-count'] !== undefined).props['aria-label'], 'Page 2 of 3. Show page previews');
  h.cleanup(); assert.equal(h.clean, true);
});

test('desktop reports the page in its header and reaches a short final page at scroll end', () => {
  const first = page(1, 3, rect(0, 600)), second = page(2, 3, rect(602, 1202)), third = page(3, 3, rect(1204, 1450));
  const h = mount([first, second, third], { desktop: true });
  h.flush();
  const assertCount = (current, total = 3) => {
    const counter = h.render();
    assert.equal(counter.props['data-desktop-project-page-count'], '');
    assert.deepEqual(nodes(counter).slice(1).map(node => node.props.children.join('')), [`${current} / ${total}`, `Page ${current} of ${total}`]);
  };
  assertCount(1);
  const scroller = new h.Scroller();
  first.bounds = rect(-600, 0); second.bounds = rect(0, 600); third.bounds = rect(602, 800);
  h.scroll(scroller); assertCount(2);
  scroller.scrollTop = 800;
  h.scroll(scroller); assertCount(3);
  assert.equal(h.render('other-project'), null);
  h.surface.pages = [page(1, 1, rect(0, 600))];
  h.mutate(); assertCount(1, 1);
  h.cleanup(); assert.equal(h.clean, true);
});

test('desktop canonical totals keep the page counter present until actual pages are measured', () => {
  const h = mount([], { desktop: true, delayedRef: true });
  const count = (scope, total) => nodes(h.render(scope, { fallbackTotal: total })).slice(1)
    .map(node => React.Children.toArray(node.props.children).join(''));
  assert.deepEqual(count(undefined, 9), ['1 / 9', 'Page 1 of 9']);
  for (const invalid of [null, undefined, 0, -1, 2.5, Infinity, NaN]) assert.equal(h.render(undefined, { fallbackTotal: invalid }), null);
  h.surfaceRef.current = h.surface;
  h.surface.pages = [page(3, 5, rect(0, 600))]; h.flush();
  assert.deepEqual(count(undefined, 9), ['3 / 5', 'Page 3 of 5'], 'Rendered pages replace the provisional metadata count');
  assert.deepEqual(count('new-project', 7), ['1 / 7', 'Page 1 of 7'], 'An old visible page cannot leak its position into a new project');
  h.cleanup(); assert.equal(h.clean, true);
});

test('public inline PHONE counter reaches the short last page at local stage end while private PHONE retains window reading', () => {
  for (const inHeader of [false, true]) {
    const h = mount([page(2, 3, rect(0, 600)), page(3, 3, rect(602, 800))], { initialProps: { inHeader } });
    h.flush(); assert.equal(h.position.current, 2);
    const scroller = new h.Scroller(); scroller.scrollTop = 800;
    h.scroll(scroller);
    const current = inHeader ? 3 : 2;
    assert.equal(h.position.current, current, 'Only the explicit public inline counter uses the nested stage end');
    assert.ok(control(h.render(), `Page ${current} of 3. Show page previews`));
    assert.equal(h.render().props['data-page-counter-inline'], inHeader ? '' : undefined);
    scroller.scrollTop = 300; h.scroll(scroller); assert.equal(h.position.current, 2, 'Leaving the end restores visible-area selection');
    h.cleanup(); assert.equal(h.clean, true);
  }
});

test('desktop equivalent columns choose the earliest page despite subpixel width differences', () => {
  const wider = page(2, 3, rect(0, 600, 195, 390));
  const narrower = page(1, 3, rect(0, 600, 0, 194.98));
  const h = mount([wider, narrower], { desktop: true });
  h.flush();
  assert.equal(h.position.current, 1);
  h.cleanup();
});

test('continuous reading progress follows the visible page forwards and backwards with one semantic value', () => {
  const one = page(1, 3, rect(0, 600)), two = page(2, 3, rect(602, 1202)), three = page(3, 3, rect(1204, 1804));
  const h = mount([one, two, three]); h.flush();
  const assertProgress = current => {
    const tree = h.render(undefined, { readingMode: true });
    const progress = control(tree, 'Reading progress');
    assert.equal(progress.type, 'progress');
    assert.equal(progress.props.max, 3);
    assert.equal(progress.props.value, current);
    assert.equal(progress.props['aria-valuetext'], `Page ${current} of 3`);
    assert.equal(React.Children.count(progress.props.children), 0, 'Native progress has no competing segmented page indicators');
    assert.equal(nodes(tree).filter(node => node.props.role === 'progressbar' || node.type === 'progress').length, 1);
    assert.ok(control(tree, `Page ${current} of 3. Show page previews`), 'page counter and progress describe the same visible page');
    assert.equal(control(tree, 'Previous page'), undefined); assert.equal(control(tree, 'Next page'), undefined);
  };
  assertProgress(1);
  one.bounds = rect(-600, 0); two.bounds = rect(2, 602); three.bounds = rect(604, 1204); h.scroll();
  assertProgress(2);
  one.bounds = rect(0, 600); two.bounds = rect(602, 1202); three.bounds = rect(1204, 1804); h.scroll();
  assertProgress(1);
  assert.equal(h.render('another-project', { readingMode: true }), null, 'progress cannot leak into the next document before its page is measured');
  h.cleanup(); assert.equal(h.clean, true);
});

test('image and document reading share native progress while inactive reading headers show none', () => {
  const h = mount([page(2, 3, rect(0, 600))]); h.flush();
  for (const props of [{ readingMode: true }, { readingMode: false, showProgress: true }]) {
    const tree = h.render(undefined, props);
    const progress = control(tree, 'Reading progress');
    assert.equal(progress.type, 'progress');
    assert.equal(progress.props.value, 2);
    assert.equal(progress.props.max, 3);
    assert.equal(progress.props['aria-valuetext'], 'Page 2 of 3');
    assert.equal(nodes(tree).some(node => node.props.role === 'progressbar'), false);
    assert.equal(control(tree, 'Previous page'), undefined); assert.equal(control(tree, 'Next page'), undefined);
  }
  assert.equal(control(h.render(), 'Reading progress'), undefined);
  h.surface.pages = [page(1, 1, rect(0, 600))]; h.mutate();
  const progress = control(h.render(undefined, { readingMode: true }), 'Reading progress');
  assert.equal(progress.type, 'progress'); assert.equal(progress.props.max, 1); assert.equal(progress.props.value, 1);
  assert.equal(progress.props['aria-valuetext'], 'Page 1 of 1');
  h.cleanup();
});

test('the shorter final page becomes current when vertical reading reaches the end', () => {
  const h = mount([page(2, 3, rect(-30, 500)), page(3, 3, rect(502, 750))], { readingEnd: true });
  h.flush();
  assert.equal(h.position.current, 3);
  h.surface.querySelector = () => ({}); h.scroll();
  assert.equal(h.position.current, 2, 'Focused zoom continues using visible page geometry');
  h.cleanup();
});

test('waits for real page metadata and handles a delayed parent ref and asynchronous PDF catalog', () => {
  const h = mount([], { delayedRef: true });
  h.surfaceRef.current = h.surface; h.flush();
  assert.equal(h.render(), null, 'no guessed total while the document is loading');
  h.surface.pages = [page(1, 12, rect(0, 600)), page(2, 12, rect(602, 1202))]; h.mutate();
  assert.equal(h.render().props.children.find(child=>child?.props?.['data-mobile-project-page-count'] !== undefined).props['aria-label'], 'Page 1 of 12. Show page previews');
  assert.equal(h.render('another-project:document'), null, 'old count cannot leak across project/media changes');
  h.surface.pages = []; h.mutate();
  assert.equal(h.render(), null);
  assert.equal(h.observed.size, 1, 'removed page wrappers are no longer observed');
  h.cleanup(); assert.equal(h.clean, true);
});

test('clips to the viewer and viewport and breaks multi-column ties by page number', () => {
  const h = mount([page(3, 6, rect(0, 400, 195, 390)), page(1, 6, rect(0, 400, 0, 195)), page(2, 6, rect(-900, 0))]);
  h.surface.bounds = rect(100, 700); h.flush();
  assert.equal(h.render().props.children.find(child=>child?.props?.['data-mobile-project-page-count'] !== undefined).props['aria-label'], 'Page 1 of 6. Show page previews');
  h.surface.pages[0].bounds = rect(100, 650, 195, 390); h.resize();
  assert.equal(h.render().props.children.find(child=>child?.props?.['data-mobile-project-page-count'] !== undefined).props['aria-label'], 'Page 3 of 6. Show page previews');
  h.cleanup();
});

test('ignores invalid metadata and hidden pages without a fake 1 of 1 fallback', () => {
  const h = mount([page(0, 4, rect(0, 600)), page(5, 4, rect(0, 600)), page(1.5, 4, rect(0, 600)), page(1, 4, rect(0, 0))]);
  h.flush(); assert.equal(h.render(), null); h.cleanup(); assert.equal(h.clean, true);
});

test('tapping toggles page previews; outside click and Escape dismiss; project changes cannot carry the open panel', () => {
  const h = mount([page(1, 3, rect(0, 600))]); h.flush();
  const button = () => h.render().props.children.find(child=>child?.props?.['data-mobile-project-page-count'] !== undefined);
  button().props.onClick();
  assert.equal(button().props['aria-expanded'], true);
  assert.equal(h.render().props.children.find(child=>child?.props?.total).props.total, 3);
  const inside = {}; let restoredFocus = false;
  h.refs[0].current = { contains: target => target === inside };
  h.refs[1].current = { focus: () => { restoredFocus = true; } };
  h.visibility();
  h.documentEvents.get('click')({ target: inside });
  assert.equal(button().props['aria-expanded'], true);
  h.documentEvents.get('click')({ target: {} });
  assert.equal(button().props['aria-expanded'], false);
  button().props.onClick(); h.render(); h.visibility();
  h.documentEvents.get('keydown')({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(button().props['aria-expanded'], false); assert.equal(restoredFocus, true);
  button().props.onClick(); assert.equal(h.render('other-project'), null);
  button().props.onClick(); h.render(); h.visibility();
  assert.equal(h.documentEvents.size, 0);
  h.cleanup();
});

test('the optional inline header keeps the same measured counter, preview target and canonical page-selection props', () => {
  const h = mount([page(3, 12, rect(0, 600))]); h.flush();
  assert.equal(h.render().props['data-page-counter-inline'], undefined, 'Private and default callers keep their established wrapper.');
  const previewSources = ['/one.png', null, '/three.png'], pdfDocument = { id: 'same-original-pdf' };
  const readingPartPreviews = { pdf: { sources: previewSources, document: pdfDocument } }, selected = [];
  const onSelectPage = number => selected.push(number);
  const props = { inHeader: true, showProgress: false, previewSources, pdfDocument, readingPartPreviews, onSelectPage };
  let tree = h.render(undefined, props);
  assert.equal(tree.props['data-page-counter-inline'], '');
  const trigger = control(tree, 'Page 3 of 12. Show page previews');
  assert.equal(trigger.props.hidden, false); assert.equal(trigger.props.type, 'button');
  assert.equal(trigger.props.children.props.children, '3 / 12');
  trigger.props.onClick(); tree = h.render(undefined, props);
  const openTrigger = control(tree, 'Page 3 of 12. Hide page previews');
  const previews = nodes(tree).find(node => node.props.total === 12 && node.props.current === 3);
  assert.ok(previews); assert.equal(openTrigger.props['aria-expanded'], true);
  assert.equal(openTrigger.props['aria-controls'], previews.props.id);
  assert.equal(previews.props.surfaceRef, h.surfaceRef); assert.equal(previews.props.previewSources, previewSources);
  assert.equal(previews.props.pdfDocument, pdfDocument); assert.equal(previews.props.readingPartPreviews, readingPartPreviews);
  assert.equal(previews.props.onSelectPage, onSelectPage); previews.props.onSelectPage(9); assert.deepEqual(selected, [9]);
  assert.equal(control(h.render(undefined, { ...props, showControl: false }), 'Page 3 of 12. Show page previews').props.hidden, true,
    'Inline positioning never overrides the existing showControl policy.');
  h.cleanup();
});

test('a changed close request dismisses inline previews while the same request preserves the picker and reader position', () => {
  const h = mount([page(3, 12, rect(0, 600))], { controlledEffects: true }); h.flush();
  let props = { inHeader: true, closeRequest: 'none' }, tree = h.render(undefined, props);
  const position = h.position;
  for (const request of ['sidebar', 'index', 'details']) {
    control(tree, 'Page 3 of 12. Show page previews').props.onClick(); tree = h.render(undefined, props);
    assert.equal(control(tree, 'Page 3 of 12. Hide page previews').props['aria-expanded'], true);
    tree = h.render(undefined, { ...props });
    assert.equal(control(tree, 'Page 3 of 12. Hide page previews').props['aria-expanded'], true,
      'A fresh props object carrying the same request cannot close an active picker.');
    assert.equal(h.documentEvents.size, 2);
    props = { ...props, closeRequest: request }; tree = h.render(undefined, props);
    assert.equal(control(tree, 'Page 3 of 12. Show page previews').props['aria-expanded'], false);
    assert.equal(nodes(tree).some(node => node.props.total === 12), false);
    assert.equal(h.documentEvents.size, 0, 'Dismissal releases the outside/Escape listeners.');
    assert.equal(h.position, position, 'Closing previews does not change the current page or measured document.');
  }
  h.cleanup(); assert.equal(h.clean, true);
});

test('public inline density reuses the existing mobile callbacks in the preview slot, including thirteen pages per row', () => {
  const h = mount([page(2, 20, rect(0, 600))]); h.flush();
  const calls = [], density = { value: 13, saving: false, onPreview: value => calls.push(['preview', value]),
    onChange: value => calls.push(['change', value]), onCommit: value => calls.push(['commit', value]) };
  const props = { inHeader: true, densityInPreviews: true, density };
  let tree = h.render(undefined, props);
  assert.equal(densityControl(tree), undefined, 'Closed header contains the page counter without an outside slider.');
  control(tree, 'Page 2 of 20. Show page previews').props.onClick(); tree = h.render(undefined, props);
  const previews = nodes(tree).find(node => node.props.total === 20), slider = previews.props.beforeContent;
  assert.equal(slider.type, MobileProjectPageDensityControl); assert.equal(slider.props.value, 13);
  for (const name of ['onPreview', 'onChange', 'onCommit']) assert.equal(slider.props[name], density[name]);
  slider.props.onPreview(12); slider.props.onChange(13); slider.props.onCommit(13);
  assert.deepEqual(calls, [['preview', 12], ['change', 13], ['commit', 13]]);
  control(tree, 'Page 2 of 20. Hide page previews').props.onClick();
  const legacy = h.render(undefined, { density });
  assert.equal(densityControl(legacy).props.value, 13, 'Default/private callers keep the existing external mobile control.');
  const single = mount([page(1, 1, rect(0, 600))]); single.flush();
  control(single.render(undefined, props), 'Page 1 of 1. Show page previews').props.onClick();
  assert.equal(nodes(single.render(undefined, props)).find(node => node.props.total === 1).props.beforeContent, false,
    'Single-page readers never gain a density control.');
  h.cleanup(); single.cleanup();
});

test('image, rendered-document and live-PDF renderers expose their actual page sequence without changing focus handlers', () => {
  const image = readFileSync(new URL('../src/components/media/ImageAttachment.tsx', import.meta.url), 'utf8');
  const document = readFileSync(new URL('../src/components/media/DocumentAttachment.tsx', import.meta.url), 'utf8');
  const pdf = readFileSync(new URL('../src/components/media/PdfImageDocument.tsx', import.meta.url), 'utf8');
  assert.match(image, /data-project-page-number=\{pageNumber\} data-project-page-total=\{pageCount\}/);
  assert.match(document, /data-project-page-number=\{index \+ 1\}[^\n]+data-project-page-total=\{renderedPages.length\}/);
  assert.match(pdf, /data-project-page-number=\{pageNumber\}[\s\S]*?data-project-page-total=\{document.numPages\}/);
  for (const source of [image, document, pdf]) assert.match(source, /onDoubleClick=/);
});

test('reader navigation survives pending paint while page actions get an explicit not-ready position',()=>{
 const one=page(2,3,rect(0,600));one.dataset.projectPageReady='false';const h=mount([one]);h.flush();
 assert.equal(h.position.current,2);assert.equal(h.position.ready,false);assert.ok(h.render());
 one.dataset.projectPageReady='true';h.mutate();assert.equal(h.position.ready,true);assert.equal(h.position.current,2);
 one.dataset.projectPageNumber='3';one.dataset.projectPageReady='false';h.mutate();assert.equal(h.position.current,3);assert.equal(h.position.ready,false);h.cleanup();
});

test('reader counter delegates live density callbacks and retains page controls', () => {
  const h = mount([page(2, 12, rect(0, 600))]); h.flush();
  const calls = [];
  const density = { value: 1, saving: false, onPreview: value => calls.push(['preview', value]), onChange: value => calls.push(['change', value]), onCommit: value => calls.push(['commit', value]) };
  const props = { density, readingMode: true, onSelectPage: value => calls.push(['page', value]) };
  let tree = h.render(undefined, props);
  assert.equal(tree.props['data-page-density-enabled'], true);
  const densityView = densityControl(tree);
  assert.ok(densityView, 'The counter uses the separately tested native density control');
  const expectedKey = React.Children.toArray([React.createElement(MobileProjectPageDensityControl, { key: 'project:images' })])[0].key;
  assert.equal(densityView.key, expectedKey, 'Changing reader scope remounts the departing gesture');
  for (const prop of ['value', 'saving', 'onPreview', 'onChange', 'onCommit']) assert.equal(densityView.props[prop], density[prop]);
  assert.deepEqual(calls, [], 'Rendering the control cannot preview or persist density');
  densityView.props.onPreview(3);
  assert.deepEqual(calls, [['preview', 3]], 'Live preview reaches the viewer without committing');
  densityView.props.onChange(3); densityView.props.onCommit(3);
  assert.deepEqual(calls, [['preview', 3], ['change', 3], ['commit', 3]]);
  density.value = 3; density.saving = true;
  tree = h.render(undefined, props);
  assert.equal(densityControl(tree).props.saving, true);
  assert.equal(densityControl(tree).props.value, 3);
  density.value = 6;
  tree = h.render(undefined, props);
  assert.equal(densityControl(tree).props.value, 6, 'A later parent density change is passed through without an old local draft');
  density.value = 3;
  const counter = nodes(tree).find(node => 'data-mobile-project-page-count' in node.props);
  assert.equal(counter.props['aria-label'], 'Page 2 of 12. Show page previews');
  assert.equal(counter.props['data-ui-shape'], 'capsule');
  assert.deepEqual(nodes(counter).map(node => node.type), ['button', 'span'], 'The page picker contains its page text only');
  assert.equal(counter.props.children.props.children, '2 / 12');
  assert.equal(control(tree, 'Previous page'), undefined); assert.equal(control(tree, 'Next page'), undefined);
  counter.props.onClick(); tree = h.render(undefined, props);
  const thumbnails = nodes(tree).find(node => node.props.total === 12 && node.props.current === 2);
  assert.ok(thumbnails, 'density does not replace page previews');
  thumbnails.props.onSelectPage(9);
  assert.deepEqual(calls.at(-1), ['page', 9], 'Removing step arrows preserves direct page selection');
  h.cleanup();
});

test('local mobile density wiring supports thirteen without an authored-layout save callback', () => {
  const h = mount([page(1, 26, rect(0, 600))]); h.flush();
  const changes = [], props = { density: { value: 1, saving: false, onChange: value => changes.push(value) } };
  let tree = h.render(undefined, props);
  const slider = densityControl(tree);
  assert.equal(slider.props.onPreview, undefined);
  assert.equal(slider.props.onCommit, undefined);
  assert.doesNotThrow(() => slider.props.onChange(13));
  assert.deepEqual(changes, [13]);
  props.density.value = 13;
  tree = h.render(undefined, props);
  assert.equal(densityControl(tree).props.value, 13);
  assert.ok(control(tree, 'Page 1 of 26. Show page previews'), 'the selected density retains page navigation');
  h.cleanup();
});

test('reader density is absent when unavailable, during focused view, and for one real page', () => {
  const h = mount([page(1, 3, rect(0, 600))]); h.flush();
  const density = { value: 1, saving: false, onChange() { assert.fail('Hidden control cannot change density'); }, onCommit() { assert.fail('Hidden control cannot save'); } };
  for (const props of [{}, { density, showControl: false }]) {
    const tree = h.render(undefined, props);
    assert.equal(densityControl(tree), undefined);
    assert.equal(control(tree, 'Pages per row'), undefined);
    assert.equal(tree.props['data-page-density-enabled'], undefined);
  }
  h.surface.pages = [page(1, 1, rect(0, 600))]; h.mutate();
  const tree = h.render(undefined, { density, readingMode: true });
  assert.equal(densityControl(tree), undefined);
  assert.equal(control(tree, 'Pages per row'), undefined);
  assert.equal(control(tree, 'Previous page'), undefined);
  assert.equal(control(tree, 'Next page'), undefined);
  assert.ok(control(tree, 'Page 1 of 1. Show page previews'));
  assert.equal(h.render('other-project', { density }), null);
  h.cleanup();
});


test('image reading progress updates without adding document next/previous controls', () => {
  const one = page(1, 2, rect(0, 700)), two = page(2, 2, rect(702, 1402));
  const h = mount([one, two]); h.flush();
  const props = { readingMode: false, showProgress: true };
  for (const current of [1, 2, 1]) {
    one.bounds = current === 1 ? rect(0, 700) : rect(-700, 0);
    two.bounds = current === 1 ? rect(702, 1402) : rect(2, 702);
    h.scroll();
    const tree = h.render(undefined, props), progress = control(tree, 'Reading progress');
    assert.equal(progress.type, 'progress'); assert.equal(progress.props.value, current); assert.equal(progress.props.max, 2);
    assert.equal(progress.props['aria-valuetext'], `Page ${current} of 2`);
    assert.equal(control(tree, 'Previous page'), undefined); assert.equal(control(tree, 'Next page'), undefined);
    assert.equal(tree.props['data-document-reader-header'], true);
    assert.ok(control(tree, `Page ${current} of 2. Show page previews`));
  }
  h.cleanup();
});

test('in-app reflow pins the exact visible page while ordinary and public counters keep geometry order', () => {
  for (const desktop of [false, true]) {
    const first = page(1, 3, rect(0, 500, 0, 195));
    const second = page(2, 3, rect(0, 500, 195, 390));
    first.dataset.reachAttachment = 'first-artwork'; second.dataset.reachAttachment = 'second-artwork';
    const h = mount([first, second], { desktop }); h.flush();
    assert.equal(h.position.current, 1, 'The ordinary equivalent-area tie selects the first page');
    Object.assign(h.surface.dataset, { inAppAnchorPage: '2', inAppAnchorAttachment: 'second-artwork', inAppAnchorPart: '' });
    h.mutate(); assert.equal(h.position.current, 1, 'Anchor attributes alone cannot alter the public reader');
    h.surface.attributes.add('data-in-app-page-grid'); h.mutate();
    assert.equal(h.position.current, 2, 'The retained visible page wins a neighboring-page tie during reflow');
    second.bounds = rect(900, 1400, 195, 390); h.resize();
    assert.equal(h.position.current, 1, 'A pinned page outside the visible surface cannot hold the counter');
    second.bounds = rect(0, 500, 195, 390); h.resize(); assert.equal(h.position.current, 2);
    delete h.surface.dataset.inAppAnchorPage; h.scroll();
    assert.equal(h.position.current, 1, 'Clearing the retained identity restores normal reading measurement');
    h.cleanup();
  }
});

test('in-app counter pin includes attachment and reading-part identity for repeated local PDF page numbers', () => {
  const a = page(2, 3, rect(0, 600, 0, 195)), b = page(2, 3, rect(0, 590, 195, 390));
  const first = part('first-document', '3', [a]), second = part('second-document', '3', [b]);
  a.readingPart = first; b.readingPart = second;
  a.dataset.reachAttachment = 'first-document'; b.dataset.reachAttachment = 'second-document';
  const h = mount([], { desktop: true, parts: [first, second] }); h.flush();
  assert.equal(h.position.current, 2);
  h.surface.attributes.add('data-in-app-page-grid');
  Object.assign(h.surface.dataset, { inAppAnchorPage: '2', inAppAnchorAttachment: 'second-document', inAppAnchorPart: 'second-document' });
  h.mutate();
  assert.deepEqual(JSON.parse(JSON.stringify(h.position)), { scope: 'project:images', current: 5, total: 6, ready: true,
    attachmentId: 'second-document', attachmentPage: 2, attachmentTotal: 3 });
  h.surface.dataset.inAppAnchorPart = 'first-document'; h.mutate();
  assert.equal(h.position.current, 2, 'A different reading part cannot match merely because its page number repeats');
  h.surface.dataset.inAppAnchorPart = 'second-document'; h.surface.dataset.inAppAnchorAttachment = 'missing'; h.mutate();
  assert.equal(h.position.current, 2, 'Attachment identity must match as well');
  h.cleanup();
});

test('in-app WEB counter clips page coverage behind its persistent header, including a retained page pin', () => {
  const hidden = page(1, 2, rect(0, 60, 0, 390)), visible = page(2, 2, rect(64, 164, 0, 100));
  hidden.dataset.reachAttachment = 'covered'; visible.dataset.reachAttachment = 'visible';
  const h = mount([hidden, visible], { desktop: true });
  const header = { getBoundingClientRect: () => ({ bottom: 64 }) };
  h.surface.closest = selector => selector === '[data-project-work-column]' ? { querySelector: () => header } : null;
  h.surface.attributes.add('data-in-app-page-grid');
  Object.assign(h.surface.dataset, { inAppAnchorPage: '1', inAppAnchorAttachment: 'covered', inAppAnchorPart: '' });
  h.flush();
  assert.equal(h.position.current, 2, 'A page covered by the header has no visible area and cannot hold a pin');
  h.surface.attributes.delete('data-in-app-page-grid'); h.mutate();
  assert.equal(h.position.current, 1, 'Public measurement keeps its existing geometry boundary');
  h.cleanup();
});
