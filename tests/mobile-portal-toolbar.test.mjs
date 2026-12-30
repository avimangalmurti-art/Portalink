import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

function compile(path, require) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require });
  return exports;
}
const Camera = () => null, InterfaceIcon = () => null;
let presentation = 'mobile';
const { MobilePortalProjectToolbar } = compile('../src/components/profile/MobilePortalProjectToolbar.tsx', name => {
  if (name === 'react') return React;
  if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon };
  if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
  if (name.endsWith('/MobileBackNavigation')) return { useMobileScreenActive: () => true };
  if (name.endsWith('/PreviewCreatorName')) return { PreviewCreatorName: 'scrolling-title' };
  if (name.endsWith('/PortalLinkCopyButton')) return { PortalLinkCopyButton: 'copy-portal-link' };
  if (name.endsWith('/categoryIcons')) return { getCategoryIcon: icon => { assert.equal(icon, 'camera'); return Camera; } };
  return new Proxy({}, { get: () => () => null });
});
function nodes(node) { return React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : []; }
const control = (tree, name) => nodes(tree).find(node => node.props['aria-label'] === name);
function harness() {
  const calls = [];
  const props = { category: { label: 'Photography', iconName: 'camera' }, layout: 'list', sort: 'recent', onBack: () => calls.push(['back']),
    onLayout: value => calls.push(['layout', value]),
    onSort: value => calls.push(['sort', value]) };
  return { props, calls, render: () => MobilePortalProjectToolbar(props) };
}

test('MOBILE portal header uses its real icon/name, one Back action, and an optional authorized Add action', () => {
  const h = harness();
  let tree = h.render();
  const heading = nodes(tree).find(node => node.type === 'h2');
  const title = nodes(heading).find(node => node.type === 'scrolling-title');
  assert.equal(heading.props.title, 'Photography');
  assert.equal(title.props.name, 'Photography');
  assert.equal(title.props.centered, true);
  assert.equal(title.props.active, true);
  assert.ok(nodes(heading).find(node => node.type === InterfaceIcon && node.props.icon === Camera));
  assert.equal(control(tree, 'Add a new project to Photography'), undefined);
  control(tree, 'Back to portals').props.onClick();
  assert.deepEqual(h.calls, [['back']]);
  h.props.onCreate = () => h.calls.push(['create']); tree = h.render();
  control(tree, 'Add a new project to Photography').props.onClick();
  assert.deepEqual(h.calls.at(-1), ['create']);
  assert.equal(nodes(tree).filter(node => node.props['aria-label'] === 'Back to portals').length, 1);
});

test('mobile omits search while list/grid and sorting retain their controlled actions', () => {
  const h = harness(); let tree = h.render();
  assert.equal(nodes(tree).find(node => node.props.type === 'search'), undefined);
  control(tree, 'Show project grid').props.onClick();
  const sort = control(tree, 'Sort projects');
  assert.deepEqual(nodes(sort).filter(node => node.type === 'option').map(node => node.props.value), ['recent', 'title', 'saved']);
  sort.props.onChange({ target: { value: 'saved' } });
  assert.deepEqual(h.calls, [['layout', 'grid'], ['sort', 'saved']]);
  Object.assign(h.props, { layout: 'grid', sort: 'saved' }); tree = h.render();
  assert.equal(control(tree, 'Sort projects').props.value, 'saved');
  assert.equal(control(tree, 'Show project list').props['aria-pressed'], true);
  control(tree, 'Show project list').props.onClick();
  assert.deepEqual(h.calls.at(-1), ['layout', 'list']);
});

test('portal popup keeps browsing controls without a duplicate page-density slider', () => {
  const h = harness();
  for (const owner of [false, true]) {
    h.props.onCreate = owner ? () => h.calls.push(['create']) : undefined;
    const tree = h.render();
    assert.equal(control(tree, 'Pages per row'), undefined);
    assert.equal(nodes(tree).some(node => node.props.type === 'range'), false);
    assert.ok(control(tree, 'Sort projects'));
    assert.ok(control(tree, 'Show project grid'));
  }
});

test('public project navigation opts into local browsing controls without owner actions', () => {
  const h = harness(); h.props.sharedReadOnly = true;
  let tree = h.render();
  assert.equal(control(tree, 'Sort projects'), undefined, 'Unrelated read-only callers retain their default.');
  h.props.browsingControls = true;
  tree = h.render();
  assert.equal(nodes(tree).find(node => node.type === 'scrolling-title').props.name, 'Photography');
  control(tree, 'Back to profile').props.onClick();
  assert.deepEqual(h.calls, [['back']]);
  for (const name of ['Back to portals', 'Pages per row', 'Add a new project to Photography']) assert.equal(control(tree, name), undefined);
  control(tree, 'Show project grid').props.onClick();
  control(tree, 'Sort projects').props.onChange({ target: { value: 'title' } });
  assert.deepEqual(h.calls, [['back'], ['layout', 'grid'], ['sort', 'title']]);
  assert.equal(nodes(tree).some(node => node.props.className === 'mobile-portal-index-preferences'), true);
  h.props.browsingControls = false;
  presentation = 'web';
  try {
    const desktop = h.render();
    assert.equal(nodes(desktop).find(node => node.type === 'h2').props.children, 'Photography');
    assert.equal(control(desktop, 'Sort projects'), undefined);
    Object.assign(h.props, { animateTitleOnWeb: true, browsingControls: true });
    const desktopPopup = h.render();
    const title = nodes(desktopPopup).find(node => node.type === 'scrolling-title');
    assert.equal(title.props.name, 'Photography');
    assert.equal(title.props.animateOnWeb, true);
    assert.equal(title.props.centered, true);
    assert.equal(title.props.fadeInset, 12);
    assert.ok(control(desktopPopup, 'Sort projects'));
  }
  finally { presentation = 'mobile'; }
});

test('a Timeline portal popup announces its own return destination while retaining the same Back action', () => {
  const h = harness();
  Object.assign(h.props, { sharedReadOnly: true, backLabel: 'Back to Timeline' });
  const tree = h.render();
  assert.equal(control(tree, 'Back to profile'), undefined);
  control(tree, 'Back to Timeline').props.onClick();
  assert.deepEqual(h.calls, [['back']]);
});

test('shared WEB portal heading can omit its native tooltip without changing the Back, sorting or icon controls', () => {
  const h = harness(); Object.assign(h.props, { sharedReadOnly: true, showTextTooltips: false, browsingControls: true });
  presentation = 'web';
  try {
    const tree = h.render(), heading = nodes(tree).find(node => node.type === 'h2');
    assert.equal(heading.props.title, undefined); assert.equal(heading.props.children, 'Photography');
    control(tree, 'Back to profile').props.onClick(); control(tree, 'Show project grid').props.onClick();
    control(tree, 'Sort projects').props.onChange({ target: { value: 'saved' } });
    assert.deepEqual(h.calls, [['back'], ['layout', 'grid'], ['sort', 'saved']]);
    h.props.showTextTooltips = undefined;
    assert.equal(nodes(h.render()).find(node => node.type === 'h2').props.title, 'Photography', 'Ordinary WEB callers keep their title');
  } finally { presentation = 'mobile'; }
  h.props.showTextTooltips = false;
  assert.equal(nodes(h.render()).find(node => node.type === 'h2').props.title, 'Photography', 'MOBILE presentation is preserved');
});

test('the owner’s copy action appears between sort and layout for a shareable Portal', () => {
  const h = harness();
  h.props.category.id = 'photos';
  assert.equal(nodes(h.render()).some(node => node.type === 'copy-portal-link'), false);
  h.props.publicProfileId = 'creator';
  const items = nodes(h.render());
  const copyAt = items.findIndex(node => node.type === 'copy-portal-link');
  assert.ok(copyAt > items.indexOf(items.find(node => node.props['aria-label'] === 'Sort projects')));
  assert.ok(copyAt < items.indexOf(items.find(node => node.props['aria-label'] === 'Show project grid')));
  assert.deepEqual(items[copyAt].props, { profileId: 'creator', categoryId: 'photos' });
});

test('Copy Portal only shows mobile text for confirmation or retry', () => {
  const LinkIcon = () => null;
  const CheckIcon = () => null;
  let result = null;
  const { PortalLinkCopyButton } = compile('../src/components/profile/PortalLinkCopyButton.tsx', name => {
    if (name === 'react') return { ...React, useState: initial => [initial === null ? result : initial, () => {}], useEffect: () => {} };
    if (name === 'lucide-react') return { CheckIcon, LinkIcon };
    if (name.endsWith('/Button')) return { Button: 'copy-button' };
    return {};
  });
  const button = compact => nodes(PortalLinkCopyButton({ profileId: 'creator', categoryId: 'photos', compact }))
    .find(node => node.type === 'copy-button').props;
  assert.deepEqual(React.Children.toArray(button(false).children), []);
  assert.equal(button(false).icon, LinkIcon);
  assert.equal(button(false)['aria-label'], 'Copy Portal');
  result = 'copied';
  assert.equal(button(false).children, 'Copied');
  assert.equal(button(false).icon, CheckIcon);
  assert.equal(button(false).style['--ui-control-text'], 'var(--status-success)');
  assert.deepEqual(React.Children.toArray(button(true).children), []);
  result = 'error';
  assert.equal(button(false).children, 'Try again');
  assert.deepEqual(React.Children.toArray(button(true).children), []);
});
