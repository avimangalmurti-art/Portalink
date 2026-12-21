import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

function harness(overrides = {}) {
  const states = [], refs = [], selected = [], doubleTaps = [];
  let stateIndex = 0, refIndex = 0, gestureOptions, scrubOptions, scrubSession, tree, layoutEffects = [];
  const scrub = { scrubbing: false, isScrubbing: () => scrub.scrubbing,
    handlers: { onPointerDown() {}, onClickCapture() {}, onDragStart() {} } };
  const observers = [];
  class Element {
    constructor(control = false, focusVisible = true) { this.control = control; this.focusVisible = focusVisible; }
    closest() { return this.control ? this : null; }
    matches() { return this.focusVisible; }
  }
  const document = { activeElement: null };
  class MutationObserver {
    constructor(run) { this.run = run; observers.push(this); }
    observe(node, options) { this.node = node; this.options = options; }
    disconnect() {}
  }
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/MobileFocusedPageViewer.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, Element, HTMLElement: Element, MutationObserver, document,
    window: { matchMedia: () => ({ matches: false }) }, require(name) {
    if (name === 'react') return { ...React,
      useState(initial) {
        const index = stateIndex++;
        if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
        return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
      },
      useRef: current => refs[refIndex++] ??= { current },
      useId: () => 'page-jump', useCallback: callback => callback, useEffect() {}, useLayoutEffect: callback => layoutEffects.push(callback),
    };
    if (name === './useMobilePageGestures') return { useMobilePageGestures: options => {
      gestureOptions = options;
      return { offset: -60, dragging: true, settling: false, handlers: {} };
    } };
    if (name === './MobilePageThumbnails') return { PageThumbnail: 'PageThumbnail' };
    if (name === './useMobileThumbnailScrub') return { useMobileThumbnailScrub: (_ref, options, session) => {
      scrubOptions = options; scrubSession = session; return scrub;
    } };
    if (name === '../ui/InterfaceIcon') return { InterfaceIcon: 'InterfaceIcon' };
    if (name === 'lucide-react') return { XIcon: 'XIcon' };
    assert.equal(name, './mobile-focused-page-viewer.css'); return {};
  } });
  const active = React.createElement('ol', { 'data-active-test': '' });
  const actions = React.createElement('aside', { 'data-actions-test': '' });
  const props = { current: 2, total: 4, zoom: 1, previewSources: ['1.jpg', '2.jpg', '3.jpg', '4.jpg'],
    onSelect: page => selected.push(page), onExit() {}, onDoubleTap: (x, y) => doubleTaps.push([x, y]), children: active, actions, ...overrides };
  const render = changes => {
    Object.assign(props, changes);
    stateIndex = 0; refIndex = 0; layoutEffects = [];
    tree = exports.MobileFocusedPageViewer(props);
    return tree;
  };
  const all = (predicate, root = tree) => {
    if (root == null || typeof root !== 'object') return [];
    const children = React.Children.toArray(root.props?.children);
    return [...(predicate(root) ? [root] : []), ...children.flatMap(child => all(predicate, child))];
  };
  const find = predicate => { const nodes = all(predicate); assert.ok(nodes.length, 'Expected viewer element'); return nodes[0]; };
  render();
  return { render, all, find, selected, doubleTaps, props, active, actions, Element, document, observers, scrub,
    runLayoutEffects: () => layoutEffects.forEach(run => run()),
    get tree() { return tree; }, get gestures() { return gestureOptions; }, get scrubOptions() { return scrubOptions; },
    get scrubSession() { return scrubSession; } };
}

test('filmstrip binds live scrubbing to the same global selection and skips centering until the finger is released', () => {
  const session = {};
  const h = harness({ thumbnailScrubSession: session });
  const strip = () => h.find(node => node.props.className === 'mobile-focused-page-filmstrip');
  assert.equal(h.scrubSession, session);
  assert.equal(h.scrubOptions.current, 2); assert.equal(h.scrubOptions.total, 4);
  assert.equal(h.scrubOptions.onSelect, h.props.onSelect);
  assert.equal(strip().props.onPointerDown, h.scrub.handlers.onPointerDown);
  assert.equal(strip().props.onClickCapture, h.scrub.handlers.onClickCapture);
  assert.deepEqual(Array.from(strip().props.children, node => node.props['data-focused-thumbnail-page']), [1, 2, 3, 4]);
  const scrolls = [];
  strip().ref.current = { clientWidth: 420, querySelector: () => ({ offsetLeft: 288, offsetWidth: 44 }), scrollTo: value => scrolls.push(value) };
  h.runLayoutEffects();
  assert.equal(scrolls.length, 1); assert.equal(scrolls[0].behavior, 'instant');
  h.scrub.scrubbing = true; h.render({ current: 3 }); h.runLayoutEffects();
  assert.equal(strip().props['data-scrubbing'], 'true'); assert.equal(scrolls.length, 1, 'The strip does not move away from the held finger');
  h.scrub.scrubbing = false; h.render(); h.runLayoutEffects();
  assert.equal(scrolls.length, 2); assert.equal(scrolls[1].behavior, 'smooth');
});

test('filmstrip keeps global page order and mixed-attachment previews use their own document page', () => {
  const first = { numPages: 2 }, second = { numPages: 10 };
  const h = harness({ previewPages: [
    { source: 'cover.jpg', documentPage: 1 }, { documentPage: 2, pdfDocument: first },
    { documentPage: 1, pdfDocument: second }, { source: 'rendered.jpg', documentPage: 9, pdfDocument: second },
  ] });
  const strip = h.find(node => node.props.className === 'mobile-focused-page-filmstrip');
  assert.equal(h.find(node => node.props.className === 'mobile-focused-page-close').props['data-ui-shape'], 'icon');
  assert.equal(h.find(node => node.props.className === 'mobile-focused-page-count').props['data-ui-shape'], 'capsule');
  const buttons = strip.props.children;
  assert.equal(buttons.length, 4);
  assert.equal(buttons[1].props['aria-current'], 'page');
  assert.equal(buttons[1].props.children[0].props.pdfDocument, first);
  assert.equal(buttons[1].props.children[0].props.documentPage, 2);
  assert.equal(buttons[2].props.children[0].props.pdfDocument, second);
  assert.equal(buttons[2].props.children[0].props.documentPage, 1);
  assert.equal(buttons[3].props.children[0].props.source, 'rendered.jpg');
  buttons[2].props.onClick(); buttons[1].props.onClick();
  assert.deepEqual(h.selected, [3]);
  const neighbours = h.all(node => node.props.className?.startsWith('mobile-focused-page-neighbour '));
  assert.equal(neighbours.length, 2);
  assert.equal(neighbours[0].props.children.props.source, 'cover.jpg');
  assert.equal(neighbours[1].props.children.props.pdfDocument, second);
  assert.equal(neighbours[1].props.children.props.documentPage, 1);
  assert.ok(neighbours.every(node => node.props['aria-hidden'] === 'true'));
  assert.equal(h.all(node => node.props['data-project-page-number'] !== undefined || node.props['data-reach-attachment'] !== undefined).length, 0);
});

test('page jump rejects invalid input, accepts an in-range integer and returns focus to its trigger', () => {
  const h = harness();
  let focusReturns = 0, inputFocus = 0;
  const counter = () => h.find(node => node.props.className === 'mobile-focused-page-count');
  counter().ref.current = { focus: () => focusReturns++ };
  counter().props.onClick(); h.render();
  for (const value of ['0', '5', '2.5', '1e2', 'abc', '']) {
    h.find(node => node.type === 'input').props.onChange({ target: { value } }); h.render();
    const input = h.find(node => node.type === 'input'); input.ref.current = { focus: () => inputFocus++ };
    h.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); h.render();
    assert.equal(h.find(node => node.type === 'input').props['aria-invalid'], true);
    assert.equal(h.find(node => node.props.role === 'alert').props.children, 'Enter a page number from 1 to 4.');
    assert.deepEqual(h.selected, []);
  }
  h.find(node => node.type === 'input').props.onChange({ target: { value: ' 3 ' } }); h.render();
  h.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); h.render();
  assert.deepEqual(h.selected, [3]);
  assert.equal(h.all(node => node.type === 'form').length, 0);
  assert.equal(focusReturns, 1); assert.equal(inputFocus, 6);
});

test('an artwork tap toggles chrome while page changes preserve it and explicit keyboard input reveals it', () => {
  const h = harness();
  const artwork = { matches: selector => selector === 'img, canvas' };
  const background = { matches: () => false };
  h.find(node => node.props.className === 'mobile-focused-page-active').ref.current = { contains: target => target === artwork || target === background };
  assert.equal(h.gestures.isTapTarget(artwork), true);
  assert.equal(h.gestures.isTapTarget(background), false);
  assert.equal(h.gestures.isTapTarget({ matches: () => true }), false, 'A thumbnail is outside the active artwork');
  h.gestures.onSingleTap(); h.render();
  assert.equal(h.tree.props['data-controls-hidden'], 'true');
  assert.equal(h.find(node => node.props.className === 'mobile-focused-page-active').props.children, h.active);
  assert.equal(h.find(node => node.props.className === 'mobile-focused-page-actions').props.children, h.actions);
  h.gestures.onDoubleTap(150, 240);
  assert.deepEqual(h.doubleTaps, [[150, 240]]);
  assert.equal(h.tree.props.onFocusCapture, undefined, 'Programmatic page focus cannot change visibility');
  h.render({ current: 3 });
  assert.equal(h.tree.props['data-controls-hidden'], 'true');
  h.tree.props.onKeyDownCapture(); h.render({ zoom: 2 });
  assert.equal(h.tree.props['data-controls-hidden'], 'false');
  const stage = h.find(node => node.props.className === 'mobile-focused-page-stage');
  assert.equal(stage.props.style.touchAction, 'pan-x pan-y');
  assert.equal(stage.props.style['--focused-page-touch-action'], 'pan-x pan-y');
});

test('controlled chrome remains hidden across file shells and a touch focus does not consume its reveal tap', () => {
  const changes = [];
  const h = harness({ controlsVisible: false, onControlsVisibleChange: visible => changes.push(visible) });
  assert.equal(h.tree.props['data-controls-hidden'], 'true');
  assert.equal(h.tree.props.onFocusCapture, undefined);
  assert.deepEqual(changes, []);
  h.gestures.onSingleTap();
  assert.deepEqual(changes, [true]);
  h.render({ controlsVisible: true });
  assert.equal(h.tree.props['data-controls-hidden'], 'false');
  h.gestures.onSingleTap();
  assert.deepEqual(changes, [true, false]);
  h.render({ controlsVisible: false });
  h.scrub.scrubbing = true; h.render({ current: 3 });
  assert.equal(h.tree.props['data-controls-hidden'], 'true');
  assert.deepEqual(changes, [true, false], 'Scrubbing and page focus never reveal or hide chrome');
});

test('keyboard pager respects boundaries and controls, and jump dialog traps focus and Escape', () => {
  const h = harness();
  const stage = h.find(node => node.props.className === 'mobile-focused-page-stage');
  const key = (value, control = false) => stage.props.onKeyDown({ key: value, target: new h.Element(control), preventDefault() {}, stopPropagation() {} });
  key('ArrowLeft'); key('ArrowRight'); key('Home'); key('End'); key('ArrowRight', true);
  assert.deepEqual(h.selected, [1, 3, 1, 4]);
  h.render({ current: 1 });
  h.find(node => node.props.className === 'mobile-focused-page-stage').props.onKeyDown({ key: 'ArrowLeft', target: new h.Element(), preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(h.selected, [1, 3, 1, 4]);
  h.find(node => node.props.className === 'mobile-focused-page-count').props.onClick(); h.render();
  const focus = [], first = { focus: () => focus.push('first') }, last = { focus: () => focus.push('last') };
  h.find(node => node.type === 'form').ref.current = { querySelectorAll: () => [first, last] };
  h.document.activeElement = last;
  h.tree.props.onKeyDown({ key: 'Tab', preventDefault() {} });
  h.document.activeElement = first;
  h.tree.props.onKeyDown({ key: 'Tab', shiftKey: true, preventDefault() {} });
  assert.deepEqual(focus, ['first', 'last']);
  let prevented = false, stopped = false;
  h.tree.props.onKeyDown({ key: 'Escape', preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } }); h.render();
  assert.equal(prevented, true); assert.equal(stopped, true);
  assert.equal(h.all(node => node.type === 'form').length, 0);
});

test('a warmed neighbour is promoted by stable page key while only active readiness controls the fallback', () => {
  const pdf = { numPages: 4 };
  const h = harness({ pdfDocument: pdf, previewSources: [] });
  const next = h.find(node => node.props.className?.endsWith('mobile-focused-page-neighbour--next'));
  assert.equal(next.props.children.props.number, 3);
  let state = 'pending';
  const activeHost = { querySelector: selector => {
    if (selector === '[data-reader-media-state="error"]') return state === 'error' ? {} : null;
    return state === 'pending' ? {} : null;
  } };
  h.find(node => node.props.className === 'mobile-focused-page-active').ref.current = activeHost;
  h.runLayoutEffects(); h.render();
  assert.equal(h.observers[0].node, activeHost);
  assert.deepEqual(Array.from(h.observers[0].options.attributeFilter), ['data-project-page-ready', 'data-focused-page-loading', 'data-reader-media-state']);
  assert.equal(h.tree.props['data-active-read-state'], 'pending');
  const actions = () => h.find(node => node.props.className === 'mobile-focused-page-actions');
  const actionsHost = { inert: false };
  actions().ref(actionsHost);
  assert.equal(actions().props.children, h.actions, 'Loading keeps the current action row mounted');
  assert.equal(actions().props['aria-disabled'], true);
  assert.equal(actionsHost.inert, true);
  assert.equal(h.tree.props['data-controls-hidden'], 'false');
  h.render({ current: 3 });
  const currentPreview = h.find(node => node.props.className?.startsWith('mobile-focused-page-loading-preview'));
  assert.equal(currentPreview.key, next.key, 'React retains the already painted neighbouring preview');
  assert.equal(currentPreview.props.children.key, next.props.children.key);
  assert.equal(currentPreview.props.children.props.pdfDocument, pdf);
  state = 'ready'; h.observers[0].run(); h.render();
  assert.equal(h.tree.props['data-active-read-state'], 'ready');
  actions().ref(actionsHost);
  assert.equal(actions().props['aria-disabled'], undefined);
  assert.equal(actionsHost.inert, false);
  state = 'error'; h.observers[0].run(); h.render();
  assert.equal(h.tree.props['data-active-read-state'], 'error', 'The active retry UI remains uncovered');
  actions().ref(actionsHost);
  assert.equal(actions().props.children, h.actions, 'Retry keeps the action row visible');
  assert.equal(actionsHost.inert, true);
  assert.equal(h.tree.props['data-controls-hidden'], 'false');
});

test('cached thumbnail readiness survives passive effects and identity changes reset before paint', () => {
  const states = [], refs = [], exports = {};
  let stateIndex = 0, refIndex = 0, layout = [], effects = [];
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/MobilePageThumbnails.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require(name) {
    if (name === './projectPageScroll') return {};
    assert.equal(name, 'react');
    return { ...React,
      useState(initial) {
        const index = stateIndex++;
        if (!(index in states)) states[index] = initial;
        return [states[index], value => { states[index] = value; }];
      },
      useRef: current => refs[refIndex++] ??= { current },
      useLayoutEffect: callback => layout.push(callback), useEffect: callback => effects.push(callback),
    };
  } });
  const props = { number: 1, source: 'cached.jpg', pdfDocument: null, eager: true };
  const render = changes => {
    Object.assign(props, changes); stateIndex = 0; refIndex = 0; layout = []; effects = [];
    return exports.PageThumbnail(props);
  };
  let tree = render();
  let image = { complete: true, naturalWidth: 1200 };
  tree.ref.current = { querySelector: () => image };
  // This is the browser order that originally left loaded images hidden.
  tree.props.children[0].props.onLoad();
  layout.forEach(run => run()); effects.forEach(run => run());
  tree = render();
  assert.equal(tree.props['data-preview-state'], 'ready');
  image = { complete: false, naturalWidth: 0 };
  render({ source: 'next.jpg' }); layout.forEach(run => run());
  tree = render();
  assert.equal(tree.props['data-preview-state'], 'loading');
  tree.props.children[0].props.onLoad();
  tree = render();
  assert.equal(tree.props['data-preview-state'], 'ready');
  image = { complete: true, naturalWidth: 0 };
  render({ source: 'failed.jpg' }); layout.forEach(run => run());
  tree = render();
  assert.equal(tree.props['data-preview-state'], 'failed');
});
