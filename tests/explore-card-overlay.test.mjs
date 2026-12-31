import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import React from 'react';
import ts from 'typescript';

const read = name => readFileSync(new URL(`../src/components/home/${name}`, import.meta.url), 'utf8');
function load(name, require = () => ({}), globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read(name), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText, { exports, require, Intl, ...globals });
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

test('opting out of Save omits engagement reads, controls, counts and stale error feedback', () => {
  const h = overlayHarness(42);
  saveButton(h.render()).props.onClick({ preventDefault() {}, stopPropagation() {} });
  h.reject(); h.failResolve();
  const callsBefore = h.calls.length;
  const tree = h.render({ showSave: false });
  assert.equal(saveButton(tree), undefined);
  assert.equal(nodes(tree).some(node => node.type === 'button' || node.props.role === 'status'), false);
  assert.equal(nodes(tree).some(node => node.props.className === 'explore-card-save-count'), false);
  assert.equal(tree.props['data-explore-save-failed'], undefined);
  assert.deepEqual(h.calls.slice(callsBefore), [['ensure', null]]);
  assert.ok(nodes(tree).some(node => node.props.className === 'explore-card-preview'), 'Description presentation remains available.');
  const guest = overlayHarness(); guest.guestWithPendingRead();
  const guestTree = guest.render({ showSave: false });
  assert.equal(saveButton(guestTree), undefined);
  assert.equal(nodes(guestTree).some(node => node.props.role === 'status'), false);
  assert.deepEqual(guest.calls, [['ensure', null]], 'No hidden account gate or retry is activated.');
});

function measurementHarness() {
  let current;
  const instances = [], observers = [], readyCallbacks = [], fontListeners = new Set();
  const subscriptions = { ready: 0, added: 0, removed: 0 };
  const engagementCalls = [];
  const engagement = { canEngage: true, isEngaged: () => false, count: () => 0, isPending: () => false, isResolving: false };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = { ...React,
    useRef(initial) { const index = current.cursor++; return current.slots[index] ??= { current: initial }; },
    useState(initial) {
      const instance = current, index = instance.cursor++;
      instance.slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [instance.slots[index].value, update => {
        const before = instance.slots[index].value;
        const next = typeof update === 'function' ? update(before) : update;
        if (!Object.is(before, next)) { instance.slots[index].value = next; instance.dirty = true; }
      }];
    },
    useLayoutEffect(callback, deps) {
      const instance = current, index = instance.cursor++, before = instance.slots[index];
      if (same(before?.deps, deps)) return;
      const slot = instance.slots[index] = { deps };
      instance.effects.push(() => { before?.cleanup?.(); slot.cleanup = callback(); });
    },
  };
  const { ExploreCardOverlay } = load('ExploreCardOverlay.tsx', name => {
    if (name === 'react') return react;
    if (name.endsWith('/useProjectEngagement')) return { useProjectEngagement: id => { engagementCalls.push(id); return engagement; } };
    if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon: 'icon' };
    if (name === 'lucide-react') return { BookmarkIcon: 'bookmark' };
    if (name === './exploreCardPreview') return { exploreCardPreviewSource, fitExploreCardPreview };
    return {};
  }, {
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; this.observed = []; observers.push(this); }
      observe(node) { this.observed.push(node); }
      disconnect() { this.closed = true; }
    },
    document: { fonts: {
      ready: { then(callback) { subscriptions.ready++; readyCallbacks.push(callback); } },
      addEventListener(kind, callback) { assert.equal(kind, 'loadingdone'); subscriptions.added++; fontListeners.add(callback); },
      removeEventListener(kind, callback) { assert.equal(kind, 'loadingdone'); subscriptions.removed++; fontListeners.delete(callback); },
    } },
  });
  return {
    instances, observers, readyCallbacks, fontListeners, subscriptions, engagementCalls,
    mount(props = {}) {
      const reads = { rectangles: 0, textWrites: 0, height: 0, width: 0, styleWrites: 0 };
      let candidate = '', measureWidth = 0;
      const instance = { cursor: 0, slots: [], effects: [], dirty: false, props: {
        project: { id: `project-${instances.length}`, title: 'Title', summary: 'A long description of a growing collection of artwork and printed studies.' },
        ...props,
      }, reads, rowWidth: 280, attachedRefs: new Set(), get textWidth() { return measureWidth; } };
      const row = { closest: () => null, getBoundingClientRect() { reads.rectangles++; return { width: instance.rowWidth }; } };
      const button = { getBoundingClientRect() { reads.rectangles++; return { width: 34 }; } };
      const measure = {
        style: { set width(value) { reads.styleWrites++; measureWidth = parseFloat(value); } },
        set textContent(value) { reads.textWrites++; candidate = value; },
        get scrollHeight() { reads.height++; return Math.ceil(candidate.length * 7 / Math.max(1, measureWidth)) * 18; },
        get scrollWidth() { reads.width++; return Math.min(candidate.length * 7, measureWidth); },
      };
      instance.row = row; instance.button = button;
      instance.render = (next = {}) => {
        instance.props = { ...instance.props, ...next };
        for (let attempt = 0; attempt < 12; attempt++) {
          current = instance; instance.cursor = 0; instance.dirty = false;
          instance.tree = ExploreCardOverlay(instance.props);
          const attachedRefs = new Set();
          for (const node of nodes(instance.tree)) {
            const ref = Object.getOwnPropertyDescriptor(node, 'ref')?.value
              ?? Object.getOwnPropertyDescriptor(node.props, 'ref')?.value;
            if (!ref) continue;
            attachedRefs.add(ref);
            ref.current = node.props['data-explore-save'] !== undefined ? button
              : node.props.className === 'explore-card-overlay-row' ? row : measure;
          }
          for (const ref of instance.attachedRefs) if (!attachedRefs.has(ref)) ref.current = null;
          instance.attachedRefs = attachedRefs;
          instance.effects.splice(0).forEach(run => run());
          if (!instance.dirty) return instance.tree;
        }
        assert.fail('Description measurement did not settle');
      };
      instance.dispose = () => instance.slots.forEach(slot => slot?.cleanup?.());
      instances.push(instance); instance.render(); return instance;
    },
  };
}

test('sixty deferred catalogue descriptions mount without geometry reads, text fitting or font observers', () => {
  const h = measurementHarness();
  for (let i = 0; i < 60; i++) {
    const card = h.mount({ measureText: false, showCount: false });
    assert.equal(saveButton(card.tree).props['aria-label'], 'Save project');
    assert.deepEqual(card.reads, { rectangles: 0, textWrites: 0, height: 0, width: 0, styleWrites: 0 });
  }
  assert.equal(h.engagementCalls.length, 60, 'Deferring hidden copy does not replace canonical engagement');
  assert.equal(h.observers.length, 0);
  assert.deepEqual(h.subscriptions, { ready: 0, added: 0, removed: 0 });
  h.instances.forEach(card => card.dispose());
});

test('activating deferred copy fits its first preview and disabling cleans up pending font and resize work', () => {
  const h = measurementHarness(), card = h.mount({ measureText: false });
  card.render({ measureText: true });
  assert.equal(card.reads.rectangles, 2);
  assert.ok(card.reads.height > 0 && card.reads.width > 0);
  const preview = nodes(card.tree).find(node => node.props.className === 'explore-card-preview');
  assert.match(text(preview), /^A long description/);
  assert.ok(text(preview).endsWith('...'), 'The activated copy uses the real whole-word fitter');
  assert.equal(h.observers.length, 1);
  assert.equal(h.observers[0].observed.length, 2);
  assert.equal(h.fontListeners.size, 1);
  card.rowWidth = 400;
  h.observers[0].callback([]); card.render();
  assert.equal(card.reads.rectangles, 4, 'Active copy still responds to a real width change');
  const observer = h.observers[0], ready = h.readyCallbacks[0], font = [...h.fontListeners][0];
  card.render({ measureText: false });
  assert.equal(observer.closed, true);
  assert.equal(h.fontListeners.size, 0);
  assert.equal(h.subscriptions.removed, 1);
  const settled = { ...card.reads };
  observer.callback([]); ready(); font();
  assert.deepEqual(card.reads, settled, 'Disposed callbacks cannot force hidden layout');
  card.render({ measureText: true });
  const activeObserver = h.observers[1], activeReady = h.readyCallbacks[1];
  card.dispose();
  assert.equal(activeObserver.closed, true);
  assert.equal(h.fontListeners.size, 0);
  const unmounted = { ...card.reads };
  activeObserver.callback([]); activeReady();
  assert.deepEqual(card.reads, unmounted);
});

test('default Explore previews still fit immediately without an explicit activation prop', () => {
  const h = measurementHarness(), card = h.mount();
  assert.equal(card.reads.rectangles, 2);
  assert.ok(card.reads.height > 0);
  assert.equal(h.observers.length, 1);
  card.dispose();
});

test('Save-free descriptions use the entire row and observe no missing button', () => {
  const h = measurementHarness(), card = h.mount({ showSave: false, minimumTextWidth: 250 });
  assert.equal(saveButton(card.tree), undefined);
  assert.equal(card.textWidth, card.rowWidth, 'No button width or action gap is reserved.');
  assert.equal(card.reads.rectangles, 1);
  assert.equal(text(nodes(card.tree).find(node => node.props.className === 'explore-card-preview')), card.props.project.summary);
  assert.equal(h.observers.length, 1);
  assert.deepEqual(h.observers[0].observed, [card.row]);
  assert.ok(h.engagementCalls.length > 0 && h.engagementCalls.every(id => id === null));
  card.dispose(); assert.equal(h.observers[0].closed, true); assert.equal(h.fontListeners.size, 0);
  const deferred = measurementHarness(), hidden = deferred.mount({ showSave: false, measureText: false });
  assert.deepEqual(hidden.reads, { rectangles: 0, textWrites: 0, height: 0, width: 0, styleWrites: 0 });
  assert.equal(deferred.observers.length, 0);
  assert.ok(deferred.engagementCalls.every(id => id === null));
  hidden.dispose();
});

test('toggling Save refits descriptions and cleans up superseded button, font and resize work', () => {
  const h = measurementHarness(), card = h.mount();
  assert.equal(card.textWidth, 234);
  const first = h.observers[0], firstReady = h.readyCallbacks[0], firstFont = [...h.fontListeners][0];
  card.render({ showSave: false });
  assert.equal(first.closed, true);
  assert.equal(card.textWidth, 280);
  assert.equal(saveButton(card.tree), undefined);
  const withoutSave = h.observers[1], withoutReady = h.readyCallbacks[1], withoutFont = [...h.fontListeners][0];
  assert.deepEqual(withoutSave.observed, [card.row]);
  const disabled = { ...card.reads };
  first.callback([]); firstReady(); firstFont();
  assert.deepEqual(card.reads, disabled, 'Callbacks from the removed Save layout cannot read geometry.');
  card.rowWidth = 320; withoutSave.callback([]); card.render();
  assert.equal(card.textWidth, 320);
  card.render({ showSave: true });
  assert.equal(withoutSave.closed, true);
  assert.equal(card.textWidth, 274);
  assert.ok(saveButton(card.tree));
  assert.deepEqual(h.observers[2].observed, [card.row, card.button]);
  const enabled = { ...card.reads };
  withoutSave.callback([]); withoutReady(); withoutFont();
  assert.deepEqual(card.reads, enabled);
  assert.equal(h.fontListeners.size, 1);
  const finalObserver = h.observers[2], finalReady = h.readyCallbacks[2];
  card.dispose();
  assert.equal(finalObserver.closed, true); assert.equal(h.fontListeners.size, 0);
  const unmounted = { ...card.reads };
  finalObserver.callback([]); finalReady();
  assert.deepEqual(card.reads, unmounted);
});

test('deferred descriptions preserve pending Save, guest sign-in and failed-resolution retry', () => {
  const props = { measureText: false, showCount: false };
  const h = overlayHarness();
  saveButton(h.render(props)).props.onClick({ preventDefault() {}, stopPropagation() {} });
  let button = saveButton(h.render(props));
  assert.equal(button.props['aria-pressed'], true);
  assert.equal(button.props['aria-disabled'], true);
  button.props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(h.calls.filter(call => call === 'save').length, 1);
  h.reject();
  assert.equal(saveButton(h.render(props)).props['aria-pressed'], false);
  assert.match(text(nodes(h.render(props)).find(node => node.props.role === 'status')), /Couldn’t update saved project/);

  const guest = overlayHarness(); guest.guestWithPendingRead();
  button = saveButton(guest.render(props));
  assert.equal(button.props['aria-disabled'], undefined);
  button.props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.ok(guest.calls.includes('sign-in'));
  assert.equal(guest.calls.includes('save'), false);

  const retry = overlayHarness(); retry.failResolve();
  saveButton(retry.render(props)).props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.ok(retry.calls.includes('retry-resolve'));
  assert.equal(retry.calls.includes('save'), false);
});
