import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import postcss from 'postcss';

test('owner and visitor MOBILE portal Close controls sit above the toolbar hit layer without changing other popups', () => {
  const popup = postcss.parse(readFileSync(new URL('../src/components/profile/mobile-profile-popup.css', import.meta.url), 'utf8'));
  const material = postcss.parse(readFileSync(new URL('../src/presentation/header-material.css', import.meta.url), 'utf8'));
  let baseClose, projectClose, header;
  popup.walkRules(rule => {
    if (rule.selector === "#root .codex-shell[data-presentation='mobile'] .mobile-profile-popup-close") baseClose = rule;
    if (rule.selector.includes('[data-project-index-panel][data-mobile-profile-popup]') && rule.selector.endsWith('> .mobile-profile-popup-close')) projectClose = rule;
  });
  material.walkRules(rule => {
    if (rule.selector === '#root .codex-shell[data-presentation] [data-mobile-header-underlap]') header = rule;
  });
  assert.ok(baseClose); assert.ok(header); assert.ok(projectClose, 'Project chooser Close needs its own override above the shared header hit box');
  assert.equal(projectClose.parent.type, 'atrule'); assert.equal(projectClose.parent.name, 'layer');
  assert.equal(projectClose.parent.params, 'portalink-mobile-profile-popup');
  assert.equal(projectClose.parent, baseClose.parent, 'The override must participate in the same popup cascade layer');
  assert.match(projectClose.selector, /^#root \.codex-shell\[data-presentation='mobile'\] :is\(/);
  assert.ok(projectClose.selector.includes('.portal-project-popup-layer > [data-mobile-profile-popup]'), 'Visitor/shared project choosers use the same raised Close control');
  assert.doesNotMatch(projectClose.selector, /profile-audio-dialog|data-public-portfolio|data-theme|data-appearance/, 'The geometry applies equally to both themes without changing music or WEB');
  const property = (rule, name) => rule.nodes.filter(node => node.type === 'decl' && node.prop === name).at(-1)?.value;
  const baseZ = Number(property(baseClose, 'z-index')), toolbarZ = Number(property(header, 'z-index')), closeZ = Number(property(projectClose, 'z-index'));
  assert.equal(property(baseClose, 'position'), 'absolute'); assert.equal(property(header, 'isolation'), 'isolate');
  assert.ok(Number.isFinite(baseZ) && Number.isFinite(toolbarZ) && Number.isFinite(closeZ));
  assert.ok(baseZ < toolbarZ, 'The old generic Close layer alone would be occluded by the toolbar');
  assert.ok(closeZ > toolbarZ, 'The actual project Close hit area must stay above the full header box, including its empty corner');
  assert.ok(projectClose.parent.nodes.indexOf(projectClose) > projectClose.parent.nodes.indexOf(baseClose));
});

test('owner and visitor popup X buttons remain direct popup children and invoke their existing dismissal callbacks', () => {
  for (const [path, callback, parentMarker] of [
    ['ProfileCategoryPage.tsx', 'onBack', 'data-project-index-panel'],
    ['PortalProjectPopup.tsx', 'onClose', 'data-mobile-profile-popup'],
  ]) {
    const source = ts.createSourceFile(path, readFileSync(new URL(`../src/components/profile/${path}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let close;
    const attribute = (node, name) => node.openingElement.attributes.properties.find(property => ts.isJsxAttribute(property) && property.name.getText(source) === name);
    const visit = node => {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'button' && attribute(node, 'className')?.initializer?.text === 'mobile-profile-popup-close') close = node;
      ts.forEachChild(node, visit);
    };
    visit(source); assert.ok(close, `${path} retains its visible Close portal button`);
    assert.equal(attribute(close, 'aria-label')?.initializer?.text, 'Close portal');
    assert.equal(attribute(close, 'onClick')?.initializer?.expression?.getText(source), callback);
    let parent = close.parent;
    while (parent && !ts.isJsxElement(parent)) parent = parent.parent;
    assert.ok(parent && attribute(parent, parentMarker), 'The Close button must match the direct-child stacking selector');
    assert.ok(attribute(parent, 'data-mobile-profile-popup'));
    const calls = [], handlers = { onBack: () => calls.push('onBack'), onClose: () => calls.push('onClose') };
    const script = ts.transpileModule(`const button = ${close.getText(source)}; button.props.onClick();`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText;
    vm.runInNewContext(script, { React: { createElement: (type, props) => ({ type, props }) }, InterfaceIcon: 'icon', XIcon: 'x', ...handlers });
    assert.deepEqual(calls, [callback]);
  }
});

test('portal selection changes the canonical route without marking a new mobile screen', () => {
  const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const parsed = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let selection;
  const visit = node => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'selectProfileCategory') selection = node.getText(parsed);
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  for (const shared of [false, true]) {
    const calls = [];
    const context = { viewedProfileId: 'creator', isSharedRoute: shared,
      nav: { category: (...args) => calls.push(['category', ...args]), sharedCategory: (...args) => calls.push(['share', ...args]) },
      markMobileForwardNavigation() { assert.fail('Portal selection must stay in the existing mobile workspace'); } };
    vm.runInNewContext(ts.transpileModule(`${selection}\nselectProfileCategory('portal');`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
    assert.deepEqual(calls, [[shared ? 'share' : 'category', 'creator', 'portal']]);
    context.viewedProfileId = null;
    vm.runInNewContext("selectProfileCategory('another');", context);
    assert.equal(calls.length, 1);
  }
});

test('popup retains drill-down size without anchoring below the header and cleans observers', () => {
  let effect, resized, mounted, height = 510, headerHeight = 180, headerBottom = 180, disconnected = false, mountDisconnected = false;
  const values = new Map(), positions = new Map(), observed = [];
  const events = () => {
    const listeners = new Map();
    return { listeners, addEventListener: (type, listener) => listeners.set(type, listener), removeEventListener: type => listeners.delete(type) };
  };
  const window = { ...events(), visualViewport: events() };
  const header = { getBoundingClientRect: () => ({ height: headerHeight, bottom: headerBottom }) };
  const profile = { current: { querySelector: () => header, style: { setProperty: (name, value) => values.set(name, value) } } };
  const chooser = { getBoundingClientRect: () => ({ height }) };
  const overlay = { current: { querySelector: () => chooser, style: { setProperty: (name, value) => positions.set(name, value) } } };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/presentation/mobile/useMobilePortalPopupSize.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, window, require: () => ({ useLayoutEffect: fn => { effect = fn; } }),
    ResizeObserver: class { constructor(fn) { resized = fn; } observe(target) { observed.push(target); } disconnect() { disconnected = true; } },
    MutationObserver: class { constructor(fn) { mounted = fn; } observe() {} disconnect() { mountDisconnected = true; } } });
  exports.useMobilePortalPopupSize(profile, overlay, true);
  const cleanup = effect();
  assert.equal(values.get('--mobile-portal-popup-height'), '510px');
  assert.equal(positions.get('--mobile-portal-popup-top'), undefined);
  assert.deepEqual(observed, [chooser]);
  headerBottom = 300; resized();
  assert.equal(positions.get('--mobile-portal-popup-top'), undefined);
  headerBottom = 210; window.listeners.get('scroll')();
  assert.equal(positions.get('--mobile-portal-popup-top'), undefined);
  headerBottom = 190; window.listeners.get('resize')();
  assert.equal(positions.get('--mobile-portal-popup-top'), undefined);
  for (const event of ['resize', 'scroll']) {
    headerBottom -= 10; window.visualViewport.listeners.get(event)();
    assert.equal(positions.get('--mobile-portal-popup-top'), undefined);
  }
  height = 0; headerHeight = 0; headerBottom = 0; resized();
  assert.equal(values.get('--mobile-portal-popup-height'), '510px');
  assert.equal(positions.get('--mobile-portal-popup-top'), undefined);
  height = 320; resized();
  assert.equal(values.get('--mobile-portal-popup-height'), '320px');
  cleanup();
  assert.equal(disconnected, true);
  assert.equal(mountDisconnected, true);
  assert.equal(window.listeners.size, 0);
  assert.equal(window.visualViewport.listeners.size, 0);
  let loaded = false;
  const delayedOverlay = { current: { querySelector: () => loaded ? chooser : null } };
  exports.useMobilePortalPopupSize(profile, delayedOverlay, true);
  const closeDelayed = effect();
  assert.equal(values.get('--mobile-portal-popup-height'), '320px', 'A pending chooser retains the last visible size');
  loaded = true; height = 460; mounted();
  assert.equal(values.get('--mobile-portal-popup-height'), '460px', 'The first lazy chooser is measured after it mounts');
  assert.equal(observed.at(-1), chooser);
  loaded = false; mounted();
  assert.equal(values.get('--mobile-portal-popup-height'), '460px', 'Removing the chooser preserves drill-down size');
  closeDelayed();
  assert.equal(window.listeners.size, 0);
  exports.useMobilePortalPopupSize(profile, overlay, false);
  effect();
  assert.equal(values.get('--mobile-portal-popup-height'), '460px');
  const otherProfile = { current: { style: { setProperty() { assert.fail('No chooser in the new profile'); } } } };
  exports.useMobilePortalPopupSize(otherProfile, { current: null }, true);
  assert.equal(effect(), undefined);
});
