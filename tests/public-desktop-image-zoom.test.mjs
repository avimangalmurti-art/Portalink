import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const marked = (tree, name) => nodes(tree).find(node => Object.hasOwn(node.props, name));
const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

function zoomFixture({ preserve, releaseChrome = true } = {}) {
  const slots = [], layouts = [], effects = [], events = new Map(), documentEvents = new Map(), captures = [];
  let cursor = 0, dirty = false, zoom = 1, exits = 0, key = 'image-one', left = 0, top = 0, additions = 0, removals = 0;
  const state = { preserve };
  class Element { closest() { return this; } }
  const document = { addEventListener: (name, fn) => documentEvents.set(name, fn), removeEventListener: name => documentEvents.delete(name) };
  const surface = { isConnected: true, ownerDocument: document, clientWidth: 700, clientHeight: 600, scrollWidth: 700, scrollHeight: 600, boundTop: 63,
    getBoundingClientRect() { return { left: 58, top: this.boundTop }; }, querySelector() { return this; },
    addEventListener(name, fn) { additions++; events.set(name, fn); }, removeEventListener(name, fn) { if (events.get(name) === fn) { removals++; events.delete(name); } },
    setPointerCapture: id => captures.push(id),
  };
  Object.defineProperties(surface, {
    scrollLeft: { get: () => left, set: value => { left = Math.max(0, Math.min(surface.scrollWidth - surface.clientWidth, value)); } },
    scrollTop: { get: () => top, set: value => { top = Math.max(0, Math.min(surface.scrollHeight - surface.clientHeight, value)); } },
  });
  const schedule = queue => (run, deps) => {
    const index = cursor++, previous = slots[index]; if (same(previous?.deps, deps)) return;
    const slot = slots[index] = { deps, cleanup: previous?.cleanup }; queue.push(() => { slot.cleanup?.(); slot.cleanup = run(); });
  };
  const react = {
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, next => { if (!Object.is(slots[index].value, next)) { slots[index].value = next; dirty = true; } }]; },
    useCallback(fn, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { fn, deps }; return slots[index].fn; },
    useLayoutEffect: schedule(layouts), useEffect: schedule(effects),
  };
  const api = sourceModule('src/components/media/useSinglePageZoom.ts', {
    react, '../../presentation/usePresentation': { usePresentation: () => 'web' },
    './viewerMemory': { readViewerMemory: () => ({}), updateViewerMemory() {} },
    './inAppPageEntry': { inAppPageEntryCoolingDown: () => false },
    './pageZoomEntry': { installPageZoomEntry() { assert.fail('Opened image must not reinstall overview entry'); }, installOverviewPageTaps() { assert.fail('Opened image is not an overview'); } },
    './contentPinchMotion': { touchMidpoint: touches => ({ x: touches[0].clientX, y: touches[0].clientY }), beginContentPinch: () => ({ update() {}, cancel() {}, settle() {} }) },
  }, { Element, document, performance: { now: () => 1000 }, WheelEvent: { DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 } });
  const ref = { current: surface };
  const render = () => {
    for (let pass = 0; pass < 12; pass++) {
      cursor = 0; dirty = false; const preserveNow = state.preserve;
      zoom = api.useSinglePageZoom({ surfaceRef: ref, active: true, openedPage: true, stayFocused: true, overviewGesturesDisabled: true,
        memoryKey: key, onExit: () => exits++, preserveClientPoint: preserveNow === undefined ? undefined : candidate => { assert.equal(candidate, surface); return preserveNow; } });
      surface.clientHeight = releaseChrome && zoom > 1.01 ? 727 : 600; surface.boundTop = releaseChrome && zoom > 1.01 ? 0 : 63;
      surface.scrollWidth = 700 * zoom; surface.scrollHeight = surface.clientHeight * zoom;
      surface.scrollLeft = surface.scrollLeft; surface.scrollTop = surface.scrollTop;
      layouts.splice(0).forEach(run => run()); if (!dirty) break;
    }
    effects.splice(0).forEach(run => run()); return zoom;
  };
  render();
  const pointer = (name, patch = {}) => {
    const event = { target: new Element(), pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0, clientX: 180, clientY: 250,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...patch };
    events.get(name)?.(event); return event;
  };
  return { state, surface, events, documentEvents, captures, render, pointer,
    get zoom() { return zoom; }, get exits() { return exits; }, get additions() { return additions; }, get removals() { return removals; },
    changePage() { key = 'image-two'; render(); }, cleanup() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('public image zoom preserves the client focal point as header/footer space becomes part of the stage, then fits without closing', () => {
  const h = zoomFixture({ preserve: true }), point = { x: 180, y: 250 };
  const fractions = { x: (point.x - 58) / h.surface.scrollWidth, y: (point.y - 63) / h.surface.scrollHeight };
  h.pointer('dblclick'); h.render();
  assert.equal(h.zoom, 2.5); assert.equal(h.surface.boundTop, 0); assert.equal(h.surface.clientHeight, 727);
  assert.ok(Math.abs((h.surface.scrollLeft + point.x - 58) / h.surface.scrollWidth - fractions.x) < 1e-10);
  assert.ok(Math.abs((h.surface.scrollTop + point.y) / h.surface.scrollHeight - fractions.y) < 1e-10);
  h.pointer('dblclick'); h.render();
  assert.equal(h.zoom, 1); assert.equal(h.surface.boundTop, 63); assert.equal(h.surface.clientHeight, 600);
  assert.equal(h.surface.scrollTop, 0); assert.equal(h.surface.scrollLeft, 0); assert.equal(h.exits, 0);
  h.pointer('wheel', { ctrlKey: true, deltaY: -120, deltaMode: 0 }); h.render();
  assert.ok(h.zoom > 1.01); assert.equal(h.surface.boundTop, 0);
  assert.ok(Math.abs((h.surface.scrollTop + point.y) / h.surface.scrollHeight - fractions.y) < 1e-10);
  h.pointer('wheel', { ctrlKey: true, deltaY: 5000, deltaMode: 0 }); h.render();
  assert.equal(h.zoom, 1); assert.equal(h.surface.boundTop, 63); assert.equal(h.exits, 0);
  h.pointer('dblclick'); h.render(); h.changePage();
  assert.equal(h.zoom, 1); assert.equal(h.surface.boundTop, 63); assert.equal(h.exits, 0); h.cleanup();
});

test('default and false focal policies retain their prior local-coordinate behavior while the latest predicate avoids listener churn', () => {
  for (const preserve of [undefined, false]) {
    const h = zoomFixture({ preserve }), localY = 250 - 63;
    h.pointer('dblclick'); h.render();
    assert.ok(Math.abs(h.surface.scrollTop - (localY * h.surface.scrollHeight / 600 - localY)) < 1e-10); h.cleanup();
  }
  const h = zoomFixture({ preserve: true }), additions = h.additions, removals = h.removals;
  h.state.preserve = false; h.render(); h.render();
  assert.equal(h.additions, additions); assert.equal(h.removals, removals);
  h.pointer('dblclick'); h.render();
  assert.ok(Math.abs(h.surface.scrollTop - (187 * h.surface.scrollHeight / 600 - 187)) < 1e-10, 'The installed handler reads the latest false predicate');
  h.cleanup();
});

test('zoomed image panning remains captured and cancellation stops it; fit and Escape stay owned by the opened frame', () => {
  const h = zoomFixture({ preserve: true }); h.pointer('dblclick'); h.render();
  const left = h.surface.scrollLeft, top = h.surface.scrollTop;
  h.pointer('pointerdown'); h.pointer('pointermove', { clientX: 140, clientY: 200 });
  assert.deepEqual(h.captures, [1]); assert.equal(h.surface.scrollLeft, left + 40); assert.equal(h.surface.scrollTop, top + 50);
  h.pointer('pointercancel'); h.pointer('pointermove', { clientX: 80, clientY: 150 });
  assert.equal(h.surface.scrollLeft, left + 40); assert.equal(h.surface.scrollTop, top + 50);
  assert.equal(h.documentEvents.has('keydown'), false, 'The opened frame keeps Escape rather than the image zoom hook');
  h.pointer('dblclick'); h.render(); assert.equal(h.zoom, 1); assert.equal(h.exits, 0); h.cleanup();
  assert.equal(h.events.size, 0);
});

function frameFixture({ presentation = 'web', publicShell = true, imageZoomed = false } = {}) {
  const slots = [], layouts = [], effects = [], focus = [], calls = []; let cursor = 0, tree;
  const document = { activeElement: null };
  class Element { closest() { return null; } }
  const footer = { contains: node => node?.footerOwned === true }, stage = { scrollTop: 91, scrollLeft: 32 };
  const close = { focus(options) { document.activeElement = close; close.options = options; } };
  const dialog = { closest: query => publicShell && query === '.codex-shell[data-public-portfolio]' ? {} : null,
    querySelector: query => query === '[data-in-app-opened-page-actions]' ? footer : query === '.in-app-opened-page-close' ? close : null,
    contains: () => true };
  const viewport = { current: null }, surfaceRef = { current: null };
  const effect = queue => (run, deps) => { const index = cursor++, previous = slots[index]; if (same(previous?.deps, deps)) return;
    const slot = slots[index] = { deps, cleanup: previous?.cleanup }; queue.push(() => { slot.cleanup?.(); slot.cleanup = run(); }); };
  const react = { ...React, useId: () => 'image-title', useRef: initial => slots[cursor++] ??= { current: initial }, useLayoutEffect: effect(layouts), useEffect: effect(effects) };
  const { InAppOpenedPageFrame } = sourceModule('src/components/media/InAppOpenedPageFrame.tsx', {
    react, 'lucide-react': { ChevronLeftIcon: 'previous', ChevronRightIcon: 'next', XIcon: 'close' },
    '../../hooks/useDialogViewport': { useDialogViewport: () => viewport }, '../../hooks/useModalFocus': { useModalFocus: (...args) => focus.push(args) },
    '../../presentation/usePresentation': { usePresentation: () => presentation }, '../../presentation/mobile/MobileBackNavigation': { useMobileScreenActive: () => true },
    '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, '../ui/ModalPortal': { ModalPortal: 'portal' },
    './in-app-opened-page-frame.css': {}, '../../features/media-interactions/opened-page-actions.css': {},
  }, { document, Element, HTMLElement: Element, getComputedStyle: () => ({ objectFit: 'fill' }) });
  const props = { projectTitle: 'Complete original image title', current: 2, total: 3, imageZoomed, surfaceRef,
    actions: React.createElement('actions'), children: React.createElement('artwork'), onClose: () => calls.push('close') };
  const render = patch => {
    Object.assign(props, patch); cursor = 0; tree = InAppOpenedPageFrame(props);
    marked(tree, 'data-in-app-opened-page').ref.current = dialog; marked(tree, 'data-in-app-opened-page-stage').ref(stage);
    layouts.splice(0).forEach(run => run()); effects.splice(0).forEach(run => run()); return tree;
  };
  render(); return { props, document, footer, stage, close, surfaceRef, focus, calls, render, get tree() { return tree; }, cleanup() { slots.forEach(slot => slot?.cleanup?.()); } };
}

test('public WEB zoom moves footer focus to the existing visible Close without replacing the labelled frame or stage', () => {
  const h = frameFixture(); const header = marked(h.tree, 'data-in-app-opened-page-header');
  const title = nodes(header).find(node => node.type === 'h2');
  h.document.activeElement = { footerOwned: true }; h.render({ imageZoomed: true });
  assert.equal(h.document.activeElement, h.close); assert.equal(h.close.options.preventScroll, true);
  const dialog = marked(h.tree, 'data-in-app-opened-page');
  assert.equal(dialog.props['data-in-app-opened-image-zoomed'], true); assert.equal(dialog.props['aria-labelledby'], title.props.id);
  assert.equal(nodes(h.tree).filter(node => node.props.role === 'dialog').length, 1);
  assert.equal(h.surfaceRef.current, h.stage); assert.equal(h.stage.scrollTop, 91); assert.equal(h.stage.scrollLeft, 32);
  assert.equal(nodes(h.tree).filter(node => node.props['aria-label'] === 'Close page').length, 1);
  h.render({ imageZoomed: false }); assert.equal(marked(h.tree, 'data-in-app-opened-page').props['data-in-app-opened-image-zoomed'], undefined);
  h.focus.at(-1)[2](); assert.deepEqual(h.calls, ['close']); h.cleanup();
});

test('main, fallback and MOBILE frames do not move footer focus for the image marker, and a default PDF frame has no marker', () => {
  for (const options of [{ publicShell: false }, { presentation: 'mobile' }, { presentation: 'mobile', publicShell: false }]) {
    const h = frameFixture(options), original = { footerOwned: true }; h.document.activeElement = original; h.render({ imageZoomed: true });
    assert.equal(h.document.activeElement, original); h.cleanup();
  }
  const pdf = frameFixture(); assert.equal(marked(pdf.tree, 'data-in-app-opened-page').props['data-in-app-opened-image-zoomed'], undefined); pdf.cleanup();
});

function matches(element, selector) {
  const parts = [[]], relations = [];
  for (const node of selector.nodes) {
    if (node.type === 'combinator') { relations.push(node.value.trim() || ' '); parts.push([]); } else parts.at(-1).push(node);
  }
  const compound = (candidate, list) => list.every(node => {
    if (node.type === 'id') return candidate.attrs.id === node.value;
    if (node.type === 'class') return candidate.classes.has(node.value);
    if (node.type === 'attribute') return Object.hasOwn(candidate.attrs, node.attribute) && (!node.operator || candidate.attrs[node.attribute] === node.value);
    if (node.type === 'pseudo' && [':is', ':where', ':not'].includes(node.value)) {
      const any = node.nodes.some(value => matches(candidate, value)); return node.value === ':not' ? !any : any;
    }
    assert.fail(`Unsupported scoped selector node ${node.type}:${node.value}`);
  });
  const at = (candidate, index) => {
    if (!candidate || !compound(candidate, parts[index])) return false; if (index === 0) return true;
    if (relations[index - 1] === '>') return at(candidate.parent, index - 1);
    assert.equal(relations[index - 1], ' ');
    for (let parent = candidate.parent; parent; parent = parent.parent) if (at(parent, index - 1)) return true;
    return false;
  };
  return at(element, parts.length - 1);
}

function chromeStyles({ publicShell = true, presentation = 'web', layerPresentation = presentation, zoomed = true } = {}) {
  const node = (parent, attrs = {}, classes = '') => ({ parent, attrs, classes: new Set(classes.split(' ').filter(Boolean)) });
  const root = node(null, { id: 'root' }), shell = node(root, { 'data-presentation': presentation, ...(publicShell ? { 'data-public-portfolio': '' } : {}) }, 'codex-shell');
  const layer = node(shell, { 'data-in-app-opened-page-layer': '', 'data-presentation': layerPresentation });
  const dialog = node(layer, zoomed ? { 'data-in-app-opened-image-zoomed': '' } : {}), main = node(dialog);
  const header = node(main, { 'data-in-app-opened-page-header': '' }), title = node(header, {}, 'in-app-opened-page-title'), counter = node(header, {}, 'in-app-opened-page-counter');
  const targets = { header, title, counter, footer: node(main, { 'data-in-app-opened-page-actions': '' }),
    stage: node(node(main), { 'data-in-app-opened-page-stage': '' }), close: node(header, {}, 'in-app-opened-page-close') };
  const styles = Object.fromEntries(Object.keys(targets).map(key => [key, {}])); let ruleCount = 0;
  postcss.parse(readFileSync(new URL('../src/presentation/web/web.css', import.meta.url), 'utf8')).walkRules(rule => {
    if (!rule.selector.includes('data-in-app-opened-image-zoomed')) return; ruleCount++;
    const selectors = selectorParser().astSync(rule.selector).nodes;
    for (const [key, target] of Object.entries(targets)) if (selectors.some(selector => matches(target, selector))) {
      rule.walkDecls(declaration => { styles[key][declaration.prop] = declaration.value; });
    }
  });
  assert.ok(ruleCount > 0); return styles;
}

test('actual WEB chrome rules release both bars and vertical padding only in a zoomed public WEB image layer', () => {
  const styles = chromeStyles(); assert.equal(styles.header.display, 'contents');
  for (const name of ['title', 'counter', 'footer']) assert.equal(styles[name].display, 'none');
  assert.equal(styles.stage['padding-block'], '0'); assert.equal(styles.close.position, 'absolute');
  assert.equal(styles.close.background, 'var(--surface-raised)'); assert.notEqual(styles.close.display, 'none');
  const baseClose = {};
  postcss.parse(readFileSync(new URL('../src/components/media/in-app-opened-page-frame.css', import.meta.url), 'utf8')).walkRules(rule => {
    if (rule.selector === '.in-app-opened-page-close') rule.walkDecls(declaration => { baseClose[declaration.prop] = declaration.value; });
  });
  assert.equal(styles.close.width ?? baseClose.width, '36px'); assert.equal(styles.close.height ?? baseClose.height, '36px');
  for (const scope of [{ publicShell: false }, { presentation: 'mobile' }, { publicShell: false, presentation: 'mobile' }, { layerPresentation: 'mobile' }, { zoomed: false }]) {
    assert.ok(Object.values(chromeStyles(scope)).every(style => Object.keys(style).length === 0), JSON.stringify(scope));
  }
});

test('the actual image caller reports magnification while focal preservation requires opened title, WEB and the public shell; PDF callers retain defaults', () => {
  const read = name => ts.createSourceFile(name, readFileSync(new URL(`../src/components/media/${name}.tsx`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const file = read('ImageAttachment'); let predicate, imageZoomed;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useSinglePageZoom') {
      predicate = node.arguments[0].properties.find(property => property.name?.getText(file) === 'preserveClientPoint')?.initializer;
    }
    if (ts.isJsxAttribute(node) && node.name.getText(file) === 'imageZoomed') imageZoomed = node.initializer.expression;
    ts.forEachChild(node, visit);
  }
  visit(file); assert.ok(predicate); assert.ok(imageZoomed);
  for (const openedPageTitle of [undefined, 'Complete image title']) for (const presentation of ['web', 'mobile']) for (const publicShell of [false, true]) {
    const context = { openedPageTitle, presentation };
    vm.runInNewContext(ts.transpileModule(`result = (${predicate.getText(file)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
    assert.equal(context.result({ closest: query => publicShell && query === '.codex-shell[data-public-portfolio]' ? {} : null }), openedPageTitle !== undefined && presentation === 'web' && publicShell);
  }
  for (const zoom of [1, 1.005, 1.01, 1.011, 2.5]) {
    assert.equal(vm.runInNewContext(imageZoomed.getText(file), { zoom }), zoom > 1.01);
  }
  for (const name of ['DocumentAttachment', 'PdfImageDocument']) {
    const pdf = read(name); let reportsImageZoom = false;
    function find(node) { if (ts.isJsxAttribute(node) && node.name.getText(pdf) === 'imageZoomed') reportsImageZoom = true; ts.forEachChild(node, find); }
    find(pdf); assert.equal(reportsImageZoom, false, `${name} must keep the default frame chrome`);
  }
});
