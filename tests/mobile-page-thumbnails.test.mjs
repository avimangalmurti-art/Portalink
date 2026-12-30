import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
const rows = tree => React.Children.toArray(tree.props.children).filter(node => node.type === 'button');

function load({ list = null, layoutEffects = [] } = {}) {
  const scrolling = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/projectPageScroll.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports: scrolling, getComputedStyle: element => ({ overflowY: element.overflow ?? 'visible' }) });
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/MobilePageThumbnails.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require: name => {
    if (name === './projectPageScroll') return scrolling;
    assert.equal(name, 'react'); return { ...React, useRef: initial => ({ current: initial === null ? list : initial }), useLayoutEffect: callback => { if (list) layoutEffects.push(callback); } };
  }, getComputedStyle: element => ({ overflowY: element.overflow ?? 'visible' }) });
  return exports.MobilePageThumbnails;
}

test('thumbnail navigation scrolls the nested renderer without scrolling the app or expanding content', () => {
  const jumps = [];
  const scroller = { overflow: 'auto', scrollHeight: 4000, clientHeight: 700, scrollTop: 250,
    getBoundingClientRect: () => ({ top: 10 }), scrollTo: value => jumps.push(value) };
  const wrapper = { parentElement: scroller };
  const page = { parentElement: wrapper, getBoundingClientRect: () => ({ top: 830 }) };
  const surface = { querySelector: selector => selector === '[data-project-page-number="3"]' ? page : null,
    querySelectorAll: () => [], contains: node => node === scroller || node === wrapper };
  const tree = load()({ id: 'pages', current: 1, total: 3, surfaceRef: { current: surface }, previewSources: ['one', 'two', 'three'], pdfDocument: null });
  const third = rows(tree)[2];
  assert.equal(third.props['aria-label'], 'Go to page 3');
  assert.equal(third.props.children[0].props.source, 'three');
  third.props.onClick();
  assert.equal(jumps.length, 1); assert.equal(jumps[0].top, 1070); assert.equal(jumps[0].behavior, 'instant');
  rows(tree)[0].props.onClick(); assert.equal(jumps.length, 1, 'a removed page is safe');
});

test('ordered thumbnails use their attachment-local sources and jump to the correct repeated page number', () => {
  const jumps = [];
  const scroller = { overflow: 'auto', scrollHeight: 4000, clientHeight: 700, scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0 }), scrollTo: value => jumps.push(value) };
  const part = (id, pageCount, top) => ({ dataset: { projectReadingPart: id },
    querySelector(selector) {
      if (selector.includes('data-project-page-total')) return { dataset: { projectPageTotal: `${pageCount}` } };
      return selector === '[data-project-page-number="2"]' ? { parentElement: scroller, getBoundingClientRect: () => ({ top }) } : null;
    } });
  const surface = { querySelectorAll: () => [part('cover', 1, 30), part('first-pdf', 2, 600), part('second-pdf', 2, 1200)],
    contains: node => node === scroller };
  const first = { numPages: 2 }, second = { numPages: 2 };
  const tree = load()({ id: 'pages', current: 4, total: 5, surfaceRef: { current: surface }, previewSources: [], pdfDocument: null,
    readingParts: [{ attachmentId: 'cover', firstPage: 1, count: 1 }, { attachmentId: 'first-pdf', firstPage: 2, count: 2 },
      { attachmentId: 'second-pdf', firstPage: 4, count: 2 }],
    readingPartPreviews: { cover: { sources: ['cover.png'] }, 'first-pdf': { sources: [null, 'rendered.png'], document: first },
      'second-pdf': { sources: [], document: second } } });
  const [cover, firstPage, renderedPage, secondPage, last] = rows(tree);
  assert.equal(cover.props.children[0].props.source, 'cover.png');
  assert.equal(firstPage.props.children[0].props.documentPage, 1);
  assert.equal(firstPage.props.children[0].props.pdfDocument, first);
  assert.equal(renderedPage.props.children[0].props.source, 'rendered.png');
  assert.equal(secondPage.props['aria-current'], 'page');
  assert.equal(secondPage.props.children[0].props.documentPage, 1);
  assert.equal(last.props.children[0].props.documentPage, 2);
  assert.equal(last.props.children[0].props.pdfDocument, second);
  last.props.onClick();
  assert.equal(jumps.length, 1);
  assert.equal(jumps[0].top, 1200);
});

test('all PDF previews reuse the viewer document and preserve page order and current-page semantics', () => {
  const pdfDocument = { numPages: 20 };
  const tree = load()({ id: 'pages', current: 12, total: 20, surfaceRef: { current: null }, previewSources: [], pdfDocument });
  assert.equal(rows(tree).length, 20);
  assert.equal(rows(tree)[11].props['aria-current'], 'page');
  rows(tree).forEach((node, index) => {
    assert.equal(node.props.children[0].props.pdfDocument, pdfDocument);
    assert.equal(node.props.children[0].props.number, index + 1);
    node.props.onClick(); // A document disappearing during navigation is harmless.
  });
});

test('optional leading content stays inside the original previews before unchanged page targets', () => {
  const selected = [], beforeContent = React.createElement('density-control', { value: 13 });
  const pdfDocument = { numPages: 3 }, onSelectPage = value => selected.push(value);
  const tree = load()({ id: 'same-page-previews', current: 2, total: 3, surfaceRef: { current: null },
    previewSources: ['one.png', null, 'three.png'], pdfDocument, beforeContent, onSelectPage });
  assert.equal(tree.type, 'nav'); assert.equal(tree.props.id, 'same-page-previews');
  assert.equal(tree.props['aria-label'], 'Project pages');
  assert.equal(React.Children.toArray(tree.props.children)[0].type, 'density-control');
  assert.equal(React.Children.toArray(tree.props.children)[0].props.value, 13);
  const buttons = rows(tree); assert.equal(buttons.length, 3);
  assert.deepEqual(buttons.map(node => node.props['aria-label']), ['Go to page 1', 'Go to page 2', 'Go to page 3']);
  assert.equal(buttons[1].props['aria-current'], 'page'); assert.equal(buttons[1].props.children[0].props.pdfDocument, pdfDocument);
  buttons[2].props.onClick(); assert.deepEqual(selected, [3]);
});

test('initial preview positioning keeps the first density control visible and places later pages below its reserved height', () => {
  for (const current of [1, 4]) {
    const layoutEffects = [], focuses = [], selected = [], gap = 12, headerHeight = 64, rowDistance = current === 1 ? 0 : 400;
    const list = { scrollTop: 0, getBoundingClientRect: () => ({ top: 80 }),
      firstElementChild: { getBoundingClientRect: () => ({ top: 80, height: headerHeight }) },
      querySelector(selector) { assert.equal(selector, '[aria-current="page"]'); return page; } };
    const page = { getBoundingClientRect: () => ({ top: 80 + headerHeight + gap + rowDistance - list.scrollTop }),
      focus: options => focuses.push(options.preventScroll) };
    const tree = load({ list, layoutEffects })({ id: 'pages', current, total: 4, surfaceRef: { current: null }, previewSources: [],
      pdfDocument: null, beforeContent: React.createElement('density-control'), onSelectPage: value => selected.push(value) });
    assert.equal(layoutEffects.length, 1); layoutEffects[0]();
    assert.equal(list.scrollTop, rowDistance, 'Page 1 must keep scrollTop zero; later pages reserve the same leading control height.');
    assert.equal(page.getBoundingClientRect().top, 80 + headerHeight + gap);
    assert.deepEqual(focuses, [true]); assert.equal(rows(tree).length, 4);
    rows(tree)[current - 1].props.onClick(); assert.deepEqual(selected, [current]);
  }
});

test('preview positioning without leading content retains the established twelve-pixel offset', () => {
  const layoutEffects = [], list = { scrollTop: 40, getBoundingClientRect: () => ({ top: 80 }),
    firstElementChild: { getBoundingClientRect: () => { assert.fail('Default readers reserve no new header height.'); } },
    querySelector: () => ({ getBoundingClientRect: () => ({ top: 480 }), focus: options => assert.equal(options.preventScroll, true) }) };
  load({ list, layoutEffects })({ id: 'pages', current: 4, total: 4, surfaceRef: { current: null }, previewSources: [], pdfDocument: null });
  layoutEffects[0](); assert.equal(list.scrollTop, 40 + 480 - 80 - 12);
});
