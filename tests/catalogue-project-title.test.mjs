import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const titleFit = sourceModule('src/components/profile/catalogueTitleFit.ts');
const { fitCatalogueProjectTitle } = titleFit;
const { CatalogueProjectTitle } = sourceModule('src/components/profile/CatalogueProjectTitle.tsx', {
  react: { ...React, useRef: () => ({ current: null }), useLayoutEffect() {}, useState: initial => [initial, () => {}] },
  './catalogueTitleFit': titleFit,
});

test('catalogue titles keep their whole words while fitting a single line and respond to wider space', () => {
  const title = 'Plant Cell Microscope Photography';
  assert.equal(fitCatalogueProjectTitle(title, value => value.length <= 25), 'Plant Cell Microscope...');
  assert.equal(fitCatalogueProjectTitle(title, value => value.length <= 40), title);
  assert.equal(fitCatalogueProjectTitle('Unbreakabletitle', value => value.length <= 8), '...');
  assert.equal(fitCatalogueProjectTitle('One two three', value => value.length <= 8), 'One...');
  assert.equal(fitCatalogueProjectTitle('A   title\nwith spaces', () => true), 'A title with spaces');
});

test('a visually shortened catalogue heading retains the original accessible title and tooltip', () => {
  const title = 'A project title that will not fit on a portrait card';
  const tree = CatalogueProjectTitle({ title });
  assert.equal(tree.type, 'h3');
  assert.equal(tree.props.title, title);
  assert.equal(tree.props['aria-label'], title);
  assert.equal(React.Children.toArray(tree.props.children).every(child => child.props['aria-hidden'] === 'true'), true);
});

test('a catalogue heading can omit its native tooltip while retaining the full accessible title', () => {
  const title = 'A project title that will not fit on a portrait card';
  const tree = CatalogueProjectTitle({ title, showTooltip: false });
  assert.equal(tree.props.title, undefined);
  assert.equal(tree.props['aria-label'], title);
  assert.equal(React.Children.toArray(tree.props.children)[0].props.children, title);
  assert.equal(CatalogueProjectTitle({ title, showTooltip: true }).props.title, title);
});

test('row-label tooltip opt-out preserves the visible name and default WEB/MOBILE behavior', () => {
  let presentation = 'web';
  const { CatalogueRowName } = sourceModule('src/components/profile/PreviewCreatorName.tsx', {
    react: { ...React, useRef: initial => ({ current: initial }), useLayoutEffect() {}, useState: initial => [initial, () => {}] },
    'framer-motion': { useReducedMotion: () => false },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    '../../presentation/motion/motion': { motionMs: () => 0, motionEase: () => 'linear', reducedMotion: () => false },
  });
  const name = 'A long visible portal or project label';
  for (presentation of ['web', 'mobile']) {
    const ordinary = CatalogueRowName({ name });
    assert.equal(ordinary.props.title, name);
    assert.equal(ordinary.props.children, name);
    const textOnly = CatalogueRowName({ name, showTooltip: false });
    assert.equal(textOnly.props.title, undefined);
    assert.equal(textOnly.props.children, name);
    assert.equal(textOnly.props.className, ordinary.props.className);
  }
});

test('desktop pinch preview skips title fitting reads and resumes once after the marker clears', () => {
  let preview = false, width = 130, reads = 0, visible, resize, mutations, cleanup, nextFrame = 0;
  const frames = new Map(), fonts = new Map();
  const host = { hasAttribute: () => preview };
  const heading = { closest: () => host, get clientWidth() { reads++; return width; } };
  const measure = { textContent: '', getBoundingClientRect() { reads++; return { width: this.textContent.length * 7 }; } };
  const refs = [{ current: heading }, { current: measure }]; let cursor = 0;
  class Resize { constructor(callback) { resize = callback; } observe() {} disconnect() { resize = null; } }
  class Mutations { constructor(callback) { mutations = callback; } observe(target, options) { assert.equal(target, host); assert.deepEqual(Array.from(options.attributeFilter), ['data-catalogue-zoom-preview']); } disconnect() { mutations = null; } }
  const { CatalogueProjectTitle: Title } = sourceModule('src/components/profile/CatalogueProjectTitle.tsx', {
    react: { ...React, useRef: () => refs[cursor++], useLayoutEffect: effect => { cleanup = effect(); },
      useState(initial) { visible = initial; return [visible, update => { visible = update(visible); }]; } },
    './catalogueTitleFit': titleFit,
  }, { ResizeObserver: Resize, MutationObserver: Mutations, getComputedStyle: () => ({ paddingInlineEnd: '0' }),
    document: { fonts: { ready: { then() {} }, addEventListener: (name, callback) => fonts.set(name, callback), removeEventListener: name => fonts.delete(name) } },
    window: { requestAnimationFrame(callback) { const id = ++nextFrame; frames.set(id, callback); return id; }, cancelAnimationFrame: id => frames.delete(id) } });
  Title({ title: 'Plant Cell Microscope Photography' }); const baselineReads = reads;
  assert.ok(baselineReads > 0);
  preview = true; width = 70;
  for (let packet = 0; packet < 30; packet++) { resize(); mutations(); fonts.get('loadingdone')(); }
  assert.equal(reads, baselineReads); assert.equal(frames.size, 0);
  preview = false; mutations(); resize(); mutations(); assert.equal(frames.size, 1);
  const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback());
  assert.ok(reads > baselineReads); assert.equal(visible.text, 'Plant...');
  resize(); assert.equal(frames.size, 1); cleanup();
  assert.equal(frames.size, 0); assert.equal(resize, null); assert.equal(mutations, null); assert.equal(fonts.size, 0);
});
