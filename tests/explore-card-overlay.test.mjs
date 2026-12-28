import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import React from 'react';
import ts from 'typescript';

const read = name => readFileSync(new URL(`../src/components/home/${name}`, import.meta.url), 'utf8');
function load(name, require = () => ({})) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read(name), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText, { exports, require, Intl });
  return exports;
}
const { exploreCardPreviewSource, fitExploreCardPreview } = load('exploreCardPreview.ts');
const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => React.isValidElement(node) ? React.Children.toArray(node.props.children).map(text).join('') : String(node ?? '');

test('preview normalizes whitespace and omits empty or title-equivalent descriptions', () => {
  assert.equal(fitExploreCardPreview('  A growing\n\ncollection\t of artwork. ', 'Collection', () => true), 'A growing collection of artwork.');
  for (const value of ['', ' \n ', '  COLLECTION\n ', 'Collection...', 'Collection.']) {
    assert.equal(fitExploreCardPreview(value, 'Collection', () => true), '');
  }
});

test('author summary wins while old or cleared projects retain description fallback', () => {
  const project = { title: 'Title', summary: 'The bounded start of the full description...' };
  assert.equal(exploreCardPreviewSource({ ...project, cardSummary: ' A short introduction. ' }), 'A short introduction.');
  for (const cardSummary of [undefined, '', '  ']) assert.equal(exploreCardPreviewSource({ ...project, cardSummary }), project.summary);
  assert.equal(fitExploreCardPreview(exploreCardPreviewSource({ ...project, cardSummary: 'Title' }), project.title, () => true), '');
});

test('a long description uses its first whole words and literal three-dot suffix within the measured fit', () => {
  const source = Array.from({ length: 500 }, (_, index) => `word${index}`).join(' ');
  const result = fitExploreCardPreview(source, 'Title', candidate => candidate.length <= 42);
  assert.equal(result, 'word0 word1 word2 word3 word4 word5...');
  assert.ok(result.length <= 42);
  assert.equal(fitExploreCardPreview('unbreakablylongword rest', 'Title', candidate => candidate.length <= 8), '');
});

test('a bounded transport excerpt keeps its continuation marker without adding extra dots', () => {
  assert.equal(fitExploreCardPreview('A growing collection...', 'Title', candidate => candidate.length <= 80), 'A growing collection...');
  assert.equal(fitExploreCardPreview('A growing collection...', 'Title', candidate => candidate.length <= 14), 'A growing...');
  assert.equal(fitExploreCardPreview('Short note.', 'Title', candidate => candidate.length <= 80), 'Short note.');
});

function overlayHarness(initialCount = 0) {
  let cursor = 0;
  const state = [];
  let saved = false;
  let total = initialCount;
  let pending = false;
  let failure = null;
  const calls = [];
  const engagement = {
    canEngage: true,
    isEngaged: () => saved,
    count: () => total,
    isPending: () => pending,
    isResolving: false,
    resolveError: null,
    get failure() { return failure; },
    retryResolve() { calls.push('retry-resolve'); },
    toggle(kind) { if (!this.canEngage) { calls.push('sign-in'); return; } calls.push(kind); saved = !saved; total = total === null ? null : total + (saved ? 1 : -1); pending = true; },
  };
  const react = { ...React, useLayoutEffect() {}, useRef: () => ({ current: null }), useState(initial) {
    const slot = cursor++;
    if (!(slot in state)) state[slot] = initial;
    return [state[slot], value => { state[slot] = typeof value === 'function' ? value(state[slot]) : value; }];
  } };
  const { ExploreCardOverlay } = load('ExploreCardOverlay.tsx', name => {
    if (name === 'react') return react;
    if (name.endsWith('/useProjectEngagement')) return { useProjectEngagement: id => { calls.push(['ensure', id]); return engagement; } };
    if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon: 'icon' };
    if (name === 'lucide-react') return { BookmarkIcon: 'bookmark' };
    if (name === './exploreCardPreview') return { exploreCardPreviewSource, fitExploreCardPreview };
    return {};
  });
  const project = { id: 'project', title: 'Title', summary: 'A description' };
  return {
    calls,
    render(props) { cursor = 0; return ExploreCardOverlay({ project, ...props }); },
    finish() { pending = false; },
    reject() { pending = false; saved = false; total = initialCount; failure = { kind: 'save', message: 'Network failed' }; },
    failResolve() { engagement.resolveError = 'Network failed'; },
    guestWithPendingRead() { engagement.canEngage = false; engagement.isResolving = true; engagement.resolveError = 'Network failed'; },
  };
}
const saveButton = tree => nodes(tree).find(node => node.props['data-explore-save'] !== undefined);

test('Save is the only action, stops project navigation, reflects canonical optimism, and reports rollback', () => {
  const h = overlayHarness();
  let tree = h.render();
  let button = saveButton(tree);
  assert.equal(nodes(tree).filter(node => node.type === 'button').length, 1);
  assert.equal(button.props['aria-label'], 'Save project');
  assert.equal(button.props['aria-pressed'], false);
  assert.equal(nodes(button).find(node => node.type === 'icon').props.fill, 'none');
  assert.equal(nodes(tree).some(node => node.props.className === 'explore-card-save-count'), false);
  let prevented = 0, stopped = 0;
  button.props.onClick({ preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
  assert.equal(prevented, 1);
  assert.equal(stopped, 1);
  tree = h.render();
  button = saveButton(tree);
  assert.equal(button.props['aria-label'], 'Remove from saved');
  assert.equal(button.props['aria-pressed'], true);
  assert.equal(button.props['aria-disabled'], true);
  assert.equal(button.props.disabled, undefined, 'Keep keyboard focus while the canonical optimistic save is pending');
  button.props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(h.calls.filter(call => call === 'save').length, 1, 'A second pending activation cannot issue another mutation');
  assert.equal(nodes(button).find(node => node.type === 'icon').props.fill, 'currentColor');
  assert.equal(text(nodes(tree).find(node => node.props.className === 'explore-card-save-count')), '1');
  h.reject();
  tree = h.render();
  assert.equal(saveButton(tree).props['aria-pressed'], false);
  assert.equal(saveButton(tree).props['aria-disabled'], undefined);
  assert.equal(text(nodes(tree).find(node => node.props.role === 'status')), 'Couldn’t update saved project. Try again.');
});

test('only positive known totals display, and inactive previews do not resolve a project', () => {
  for (const total of [0, null]) {
    const tree = overlayHarness(total).render();
    assert.equal(nodes(tree).some(node => node.props.className === 'explore-card-save-count'), false);
  }
  const h = overlayHarness(4);
  const tree = h.render({ active: false });
  assert.equal(text(nodes(tree).find(node => node.props.className === 'explore-card-save-count')), '4');
  assert.deepEqual(h.calls, [['ensure', null]]);
});

test('catalogue reuse hides known Save totals without changing the canonical saved state or action', () => {
  const h = overlayHarness(42);
  let tree = h.render({ showCount: false });
  assert.equal(nodes(tree).some(node => node.props.className === 'explore-card-save-count'), false);
  saveButton(tree).props.onClick({ preventDefault() {}, stopPropagation() {} });
  tree = h.render({ showCount: false });
  assert.equal(saveButton(tree).props['aria-pressed'], true);
  assert.equal(nodes(tree).some(node => node.props.className === 'explore-card-save-count'), false);
  assert.equal(h.calls.filter(call => call === 'save').length, 1);
});

test('a guest Save opens canonical sign-in even while the public engagement read is unresolved', () => {
  const h = overlayHarness(0);
  h.guestWithPendingRead();
  const tree = h.render({ showCount: false });
  const button = saveButton(tree);
  assert.equal(button.props['aria-disabled'], undefined);
  assert.equal(nodes(tree).some(node => node.props.role === 'status'), false);
  button.props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.ok(h.calls.includes('sign-in'));
  assert.equal(h.calls.includes('save'), false);
  assert.equal(h.calls.includes('retry-resolve'), false);
  assert.equal(saveButton(h.render({ showCount: false })).props['aria-pressed'], false);
});

test('failed state resolution offers retry through the same button without issuing a blind save', () => {
  const h = overlayHarness();
  h.failResolve();
  const tree = h.render();
  const button = saveButton(tree);
  assert.equal(button.props['aria-disabled'], undefined);
  assert.equal(text(nodes(tree).find(node => node.props.role === 'status')), 'Save unavailable. Try again.');
  button.props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.ok(h.calls.includes('retry-resolve'));
  assert.equal(h.calls.includes('save'), false);
});
