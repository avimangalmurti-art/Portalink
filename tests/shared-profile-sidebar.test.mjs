import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

function compile(path, require) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } }).outputText, { exports, require });
  return exports;
}
const routes = compile('../src/app/routes.ts', () => ({ navigationDestinations: [] }));
const layoutDefaults = compile('../src/utils/panelLayoutDefaults.ts', () => ({}));
const portalHierarchy = compile('../src/features/profile/portalHierarchy.ts', () => ({}));

// Render the real component and exercise its handlers without creating users,
// changing live data, or requiring a browser. Only hooks and external UI are stubbed.
function harness(initialPresentation = 'web') {
  const state = [];
  let cursor = 0, presentation = initialPresentation;
  let width;
  const calls = [];
  const react = { ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
    useRef: () => ({ current: null }), useEffect() {},
  };
  const { SharedProfileSidebar } = compile('../src/components/profile/SharedProfileSidebar.tsx', (name) => {
    if (name.endsWith('/useMenuFocus')) return { useMenuFocus: () => ({ onTriggerKeyDown() {} }) };
    if (name.endsWith('/useModalFocus')) return { useModalFocus() {} };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/useMobilePortalScrollFade')) return { useMobilePortalScrollFade: () => () => {} };
    if (name.endsWith('/portalHierarchy')) return portalHierarchy;
    if (name.endsWith('/MobileContextActions')) return { MobileContextButton: 'context-button' };
    if (name === 'react') return react;
    if (name === '../../app/routes') return routes;
    if (name === '../../utils/panelLayoutDefaults') return layoutDefaults;
    if (name.endsWith('/useCompactNavigation')) return { useCompactNavigation: (collapsed, change) => ({ collapsed, toggle: () => change(!collapsed), closeCompact() {} }) };
    if (name === './categoryIcons') return { getCategoryIcon: (name) => `portal-icon-${name}` };
    if (name === '../ui/ResizablePanelHandle') return {
      ResizablePanelHandle: 'resize-handle',
      useResizablePanelWidth: ({ defaultWidth }) => {
        width ??= defaultWidth;
        return { width, updateWidth(value) { width = value; }, commitWidth() {}, resetWidth() { width = defaultWidth; } };
      },
    };
    return new Proxy({}, { get: (_, key) => key });
  });
  const props = {
    profile: { id: 'creator', name: 'Creator Name', categories: [
      { id: 'photos', label: 'Photography', iconName: 'camera' },
      { id: 'type', label: 'Typography', iconName: 'type' },
    ] },
    activeCategoryId: null, theme: 'light', onThemeChange: (theme) => calls.push(theme),
    onOpenCategory: (id) => calls.push(id), onSettingsOpen: () => calls.push('settings'),
  };
  return { calls, setPresentation(value) { presentation = value; }, render(changes = {}) { cursor = 0; return SharedProfileSidebar({ ...props, ...changes }); } };
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
}
const toggle = (tree) => nodes(tree).find((node) => node.props?.['data-sidebar-toggle'] !== undefined);
const portals = (tree) => nodes(tree).filter((node) => node.props?.['data-category-row'] !== undefined);
const home = (tree) => nodes(tree).find((node) => node.props?.['data-shared-profile-home'] !== undefined);

test('public navigation starts expanded at the compact standard width with the creator name and collapse control', () => {
  const tree = harness().render();
  assert.equal(tree.props.style.width, '280px');
  assert.equal(toggle(tree).props['aria-expanded'], true);
  assert.equal(toggle(tree).props['aria-label'], 'Collapse navigation');
  assert.equal(home(tree).props.to, '/share/creator');
  assert.ok(nodes(home(tree)).some((node) => node.props?.children === 'Creator Name'));
  assert.deepEqual(portals(tree).map(row => nodes(row).find(node => node.type === 'CatalogueRowName')?.props.name), ['Photography', 'Typography']);
  assert.doesNotMatch(nodes(tree).find(node => node.props?.id === 'shared-profile-portals').props.className, /\bsidebar-scroll-fade\b/);
});

test('viewer navigation tokens reach the expanded and collapsed WEB rail only', () => {
  const h = harness();
  const desktopNavigationStyle = { '--navigation-surface': '#202020', '--navigation-foreground': '#ffffff', '--navigation-blur': 'none' };
  const expanded = h.render({ desktopNavigationStyle });
  assert.deepEqual({ ...expanded.props.style }, { ...desktopNavigationStyle, width: '280px' });

  toggle(expanded).props.onClick();
  const collapsed = h.render({ desktopNavigationStyle });
  assert.equal(collapsed.props['data-collapsed'], 'true');
  assert.deepEqual({ ...collapsed.props.style }, desktopNavigationStyle);

  h.setPresentation('mobile');
  const drawer = h.render({ desktopNavigationStyle });
  assert.equal(drawer.props.desktopNavigationStyle, undefined);
  assert.equal(nodes(drawer.props.children(() => undefined)).some(node => node.props?.style?.['--navigation-surface'] !== undefined), false);
});

test('collapse keeps all creator portal icons named, clickable and selected without visible labels', () => {
  const h = harness();
  toggle(h.render()).props.onClick();
  let tree = h.render({ activeCategoryId: 'photos' });
  assert.equal(tree.props['data-collapsed'], 'true');
  assert.equal(tree.props.style, undefined);
  assert.match(tree.props.className, /w-\[48px\] sm:w-\[52px\]/);
  assert.equal(toggle(tree).props['aria-expanded'], false);
  const rows = portals(tree);
  for (const [index, label, icon] of [[0, 'Photography', 'camera'], [1, 'Typography', 'type']]) {
    assert.equal(rows[index].props['aria-label'], label);
    assert.equal(rows[index].props.title, label);
    assert.ok(nodes(rows[index]).some((node) => node.props?.icon === `portal-icon-${icon}`));
    assert.ok(!nodes(rows[index]).some((node) => node.type === 'CatalogueRowName'));
    rows[index].props.onClick();
  }
  assert.deepEqual(h.calls, ['photos', 'type']);
  assert.equal(rows[0].props['aria-current'], 'page');
  tree = h.render({ activeCategoryId: 'type' });
  assert.equal(tree.props['data-collapsed'], 'true');
  assert.equal(portals(tree)[1].props['aria-current'], 'page');
  assert.equal(home(tree), undefined, 'Expand navigation to use the creator name; no redundant home icon');
  assert.ok(nodes(tree).some((node) => node.type === 'nav' && /overflow-y-auto/.test(node.props.className)));
});

test('public navigation can collapse and expand without offering layout resize handles', () => {
  const h = harness();
  let tree = h.render();
  assert.ok(!nodes(tree).some((node) => node.type === 'resize-handle'));
  toggle(tree).props.onClick();
  tree = h.render();
  assert.ok(!nodes(tree).some((node) => node.type === 'resize-handle'));
  toggle(tree).props.onClick();
  tree = h.render();
  assert.equal(tree.props.style.width, '280px');
  assert.ok(!nodes(tree).some((node) => node.type === 'resize-handle'));
  assert.deepEqual(h.calls, []);
});

test('shared navigation keeps the creator name as its only home link and keeps bio out of the sidebar', () => {
  for (const presentation of ['web']) {
    const h = harness(presentation);
    const profile = { id: 'creator', name: 'Creator', headline: 'Jolly Good\nWorking across cities.', categories: [] };
    const wrapper = h.render({ profile });
    const tree = wrapper;
    assert.equal(nodes(tree).some(node => node.props['data-shared-profile-headline'] !== undefined), false);
    assert.equal(nodes(tree).some(node => node.props.children === 'Jolly Good'), false);
    assert.ok(nodes(tree).some(node => node.type === 'nav' && node.props['aria-label'] === 'Creator portals'));
    assert.equal(nodes(tree).find(node => node.props['data-shared-portals-heading'] !== undefined).props.children.trim(), 'Portals');
    assert.equal(nodes(tree).filter(node => node.type === 'Link').length, 1);
    assert.equal(home(tree).props.to, '/share/creator');
    assert.ok(nodes(home(tree)).some(node => node.props.children === 'Creator'));
    assert.equal(nodes(tree).some(node => node.props.icon === 'HomeIcon' || node.props.children === 'Profile'), false);
  }
});

test('settings and theme remain usable in the collapsed rail for both themes', () => {
  for (const theme of ['light', 'dark']) {
    const h = harness();
    toggle(h.render({ theme })).props.onClick();
    let tree = h.render({ theme });
    nodes(tree).find((node) => node.props?.['data-system-color'] !== undefined).props.onClick();
    assert.deepEqual(h.calls, [theme === 'dark' ? 'light' : 'dark']);
    nodes(tree).find((node) => node.props?.['aria-label'] === 'Open settings').props.onClick();
    tree = h.render({ theme });
    assert.equal(h.calls.at(-1), 'settings');
    assert.ok(!nodes(h.render({ theme })).some((node) => node.props?.role === 'menu'));
  }
});

test('empty public portfolios still offer expansion and return-to-profile', () => {
  const h = harness();
  const profile = { id: 'empty', name: 'Empty Creator', categories: [] };
  toggle(h.render({ profile })).props.onClick();
  let tree = h.render({ profile });
  assert.equal(portals(tree).length, 0);
  assert.equal(toggle(tree).props['aria-label'], 'Expand navigation');
  assert.equal(home(tree), undefined);
  toggle(tree).props.onClick();
  tree = h.render({ profile });
  assert.equal(home(tree).props.to, '/share/empty');
});

test('MOBILE restores the creator drawer and preserves WEB collapse preference', () => {
  const h = harness(); toggle(h.render()).props.onClick();
  assert.equal(h.render().props['data-collapsed'], 'true');
  h.setPresentation('mobile');
  const tree = h.render({ activeCategoryId: 'photos' });
  assert.equal(tree.type, 'PublicProfileDrawer');
  let closed = 0;
  const drawer = tree.props.children(() => closed++);
  assert.equal(home(drawer), undefined);
  assert.equal(portals(drawer).length, 2);
  const scroller = nodes(drawer).find(node => node.type === 'nav');
  assert.match(scroller.props.className, /\bsidebar-scroll-fade\b/);
  assert.equal(typeof scroller.ref, 'function');
  portals(drawer)[0].props.onClick();
  assert.equal(closed, 1);
  assert.deepEqual(h.calls, ['photos']);
  assert.equal(nodes(drawer).some(node => node.type === 'context-button'), false);
  h.setPresentation('web'); const web = h.render();
  assert.equal(web.type, 'aside'); assert.equal(web.props['data-collapsed'], 'true');
});
test('MOBILE public portals switch list/cards without owner tools or Settings/theme shortcuts',()=>{
 const h=harness('mobile');const close=()=>h.calls.push('close');
 let view=h.render().props.children(close);
 assert.equal(view.props['data-portals-layout'],'list');
 assert.ok(!nodes(view).some(n=>['Add portal','Rename','Delete'].includes(n.props?.['aria-label'])));
 nodes(view).find(n=>n.props?.['aria-label']==='Show portals as cards').props.onClick();
 view=h.render().props.children(close);
 assert.equal(view.props['data-portals-layout'],'grid');
 assert.equal(portals(view).length,2);
 assert.equal(nodes(view).some(n=>n.props?.['aria-label']==='Open settings'||n.props?.['data-system-color']!==undefined),false);
 nodes(view).find(n=>n.props?.['aria-label']==='Show portals as list').props.onClick();
 assert.equal(h.render().props.children(close).props['data-portals-layout'],'list');
});

test('MOBILE shared Portals keeps its full heading and layout control with existing dismissal/navigation in both themes', () => {
  for (const theme of ['light', 'dark']) {
    const h = harness('mobile');
    const tree = h.render({ theme });
    assert.equal(tree.type, 'PublicProfileDrawer', 'The existing drawer continues to own the pinned Close control.');
    const close = () => h.calls.push('close');
    const drawer = tree.props.children(close);
    const header = nodes(drawer).find(node => node.type === 'header');
    assert.equal(nodes(header).find(node => node.type === 'h1').props.children, 'Portals');
    const actions = nodes(header).filter(node => node.type === 'button');
    assert.deepEqual(actions.map(node => node.props['aria-label']), ['Go back', 'Show portals as cards']);
    assert.ok(actions.every(node => node.props.children.type === 'InterfaceIcon'));
    assert.equal(nodes(drawer).some(node => node.props?.['data-system-color'] !== undefined || node.props?.['aria-label'] === 'Open settings'), false);
    assert.ok(!nodes(drawer).some(node => node.type === 'footer'));
    actions[1].props.onClick();
    assert.equal(h.render({ theme }).props.children(close).props['data-portals-layout'], 'grid');
    assert.deepEqual(h.calls, [], 'The layout control neither opens Settings nor changes the active theme.');
    actions[0].props.onClick();
    portals(drawer)[1].props.onClick();
    assert.deepEqual(h.calls, ['close', 'close', 'type']);
  }
});

test('MOBILE forwards portal Back requests to the existing drawer while retaining its grid preference', () => {
  const h = harness('mobile'), close = () => h.calls.push('close'), request = { scope: 'creator:guest' };
  let tree = h.render({ mobileNavigationRequest: request });
  assert.equal(tree.type, 'PublicProfileDrawer');
  assert.equal(tree.props.openRequest, request);
  let view = tree.props.children(close);
  nodes(view).find(node => node.props['aria-label'] === 'Show portals as cards').props.onClick();
  portals(h.render().props.children(close))[0].props.onClick();
  assert.deepEqual(h.calls, ['close', 'photos']);
  tree = h.render({ mobileNavigationRequest: { scope: 'creator:guest' } });
  view = tree.props.children(close);
  assert.equal(view.props['data-portals-layout'], 'grid', 'Returning from a portal uses the same chooser state.');
  assert.equal(portals(view).length, 2);
  h.setPresentation('web');
  const web = h.render({ mobileNavigationRequest: request });
  assert.equal(web.type, 'aside');
  assert.equal(nodes(web).some(node => node.type === 'PublicProfileDrawer'), false);
  assert.equal(home(web).props.to, '/share/creator');
});
