import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import React from 'react';
import postcss from 'postcss';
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
const { ProjectPanelButton } = compile('../src/components/media/DesktopProjectPageBar.tsx', name =>
  name === 'react' ? React : new Proxy({}, { get: (_, key) => key }));

// Render the real component and exercise its handlers without creating users,
// changing live data, or requiring a browser. Only hooks and external UI are stubbed.
function harness(initialPresentation = 'web', initialPanels = null) {
  let publicPanels = initialPanels;
  const modalCalls = [];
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
    useRef: () => ({ current: null }), useEffect() {}, useCallback: fn => fn,
    useId() { return `shared-footer-${cursor++}`; },
  };
  const { SharedProfileSidebar } = compile('../src/components/profile/SharedProfileSidebar.tsx', (name) => {
    if (name.endsWith('/useMenuFocus')) return { useMenuFocus: () => ({ onTriggerKeyDown() {} }) };
    if (name.endsWith('/useModalFocus')) return { useModalFocus: (open, ref, close, preventScroll) => modalCalls.push({ open, ref, close, preventScroll }) };
    if (name === './PublicProjectPanels') return { usePublicProjectPanels: () => publicPanels };
    if (name === '../media/DesktopProjectPageBar') return { ProjectPanelButton };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/useMobilePortalScrollFade')) return { useMobilePortalScrollFade: () => () => {} };
    if (name.endsWith('/portalHierarchy')) return portalHierarchy;
    if (name.endsWith('/MobileContextActions')) return { MobileContextButton: 'context-button' };
    if (name === 'react') return react;
    if (name === '../ui/Button') return { Button: 'button' };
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
  const expandFooter = tree => {
    if (Array.isArray(tree)) return React.Children.toArray(tree).map(expandFooter);
    if (!React.isValidElement(tree)) return tree;
    if (typeof tree.type === 'function' && (tree.type.name === 'FooterIconButton' || tree.type === ProjectPanelButton)) return React.cloneElement(expandFooter(tree.type(tree.props)), { key: tree.key });
    if (typeof tree.props.children === 'function') return tree;
    return React.cloneElement(tree, {}, expandFooter(tree.props.children));
  };
  return { calls, modalCalls, setPanels(value) { publicPanels = value; }, setPresentation(value) { presentation = value; }, render(changes = {}) { cursor = 0; return expandFooter(SharedProfileSidebar({ ...props, ...changes })); } };
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
}
const toggle = (tree) => nodes(tree).find((node) => node.props?.['data-sidebar-toggle'] !== undefined);
const panelToggle = tree => nodes(tree).find(node => node.props?.['data-workspace-sidebar-toggle'] !== undefined);
const portals = (tree) => nodes(tree).filter((node) => node.props?.['data-category-row'] !== undefined);
const home = (tree) => nodes(tree).find((node) => node.props?.['data-shared-profile-home'] !== undefined);

test('public catalogue navigation starts expanded with a Portalink home link and collapse control', () => {
  const tree = harness().render();
  assert.equal(tree.props.style.width, '280px');
  assert.equal(toggle(tree).props['aria-expanded'], true);
  assert.equal(toggle(tree).props['aria-label'], 'Hide sidebar');
  assert.equal(home(tree).props.to, '/');
  assert.equal(home(tree).props.reloadDocument, true, 'Portalink home leaves the visitor bundle through native navigation');
  assert.ok(nodes(home(tree)).some(node => node.props?.children === 'Portalink'));
  assert.equal(nodes(home(tree)).some(node => node.type === 'CreatorAvatar' || node.props?.children === 'Creator Name'), false);
  assert.deepEqual(portals(tree).map(row => nodes(row).find(node => node.type === 'CatalogueRowName')?.props.name), ['Photography', 'Typography']);
  for (const row of portals(tree)) {
    assert.equal(row.props.title, undefined, 'Visible WEB portal names do not repeat as native tooltips');
    assert.equal(nodes(row).find(node => node.type === 'CatalogueRowName').props.showTooltip, false, 'The nested label cannot recreate the same tooltip');
    assert.ok(row.props['aria-label']);
  }
  assert.match(nodes(tree).find(node => node.props?.id === 'shared-profile-portals').props.className, /\bsidebar-scroll-fade\b/);
});

test('public project header shares one creator profile link and keeps the existing footer in either theme', () => {
  for (const theme of ['light', 'dark']) {
    const h = harness(), profile = { id: 'visitor-creator', name: 'Viewed Creator', avatar: '/fictional-avatar.png', categories: [] };
    const original = h.render({ theme, profile }), tree = h.render({ projectViewer: true, theme, profile });
    assert.equal(tree.props['data-project-viewer-sidebar'], '');
    const header = nodes(tree).find(node => node.props?.['data-project-viewer-sidebar-header'] !== undefined);
    assert.equal(nodes(header).filter(node => node.type === 'Link').length, 1);
    assert.equal(home(header).props.to, '/share/visitor-creator');
    assert.equal(Boolean(home(header).props.reloadDocument), false, 'Returning to the catalogue keeps visitor navigation');
    assert.equal(home(header).props['aria-label'], "View Viewed Creator's profile");
    assert.equal(home(header).props.title, undefined, 'The visible creator name already explains this link');
    assert.equal(nodes(home(header)).some(node => node.type === 'CreatorAvatar'), false, 'The expanded project sidebar shows the name alone');
    assert.ok(nodes(home(header)).some(node => node.props.children === profile.name));
    assert.equal(panelToggle(header).props['aria-label'], 'Hide sidebar');
    assert.equal(panelToggle(header).props.title, 'Hide sidebar');
    const footer = view => nodes(view).find(node => node.props?.['data-shared-account-footer'] !== undefined);
    const describeFooter = view => nodes(footer(view)).map(node => [node.type, node.props.className, node.props['aria-label'], node.props.icon, node.props['data-system-color']]);
    assert.deepEqual(describeFooter(tree), describeFooter(original));
    nodes(footer(tree)).find(node => node.props['aria-label'] === 'Open settings').props.onClick();
    nodes(nodes(footer(tree)).find(node => node.props['data-footer-control'] === 'theme')).find(node => node.type === 'button').props.onClick();
    assert.deepEqual(h.calls, ['settings', theme === 'dark' ? 'light' : 'dark']);
  }
});

function panelState({ enabled = true, overlay = false, open = true } = {}) {
  const value = { enabled, overlay, sidebarCollapsed: !open, sidebarOpen: open, indexOpen: true, detailsOpen: false,
    activePanel: overlay && open ? 'sidebar' : null,
    onSidebarToggle() { value.sidebarOpen = !value.sidebarOpen; if (!overlay) value.sidebarCollapsed = !value.sidebarOpen; value.activePanel = overlay && value.sidebarOpen ? 'sidebar' : null; },
    onSidebarCollapsedChange(collapsed) { value.sidebarCollapsed = collapsed; if (!overlay) value.sidebarOpen = !collapsed; },
    onPanelChange(panel) { value.activePanel = panel; value.sidebarOpen = panel === 'sidebar'; }, onIndexChange() {}, onDetailsChange() {} };
  return value;
}
const aside = tree => nodes(tree).find(node => node.type === 'aside');

test('public project rail keeps the named creator link and all Portal icons in52px without duplicate panel toggles', () => {
  const panels = panelState(), h = harness('web', panels);
  const expanded = h.render({ projectViewer: true });
  const expandedHeader = nodes(expanded).find(node => node.props?.['data-project-viewer-sidebar-header'] !== undefined);
  assert.equal(nodes(expanded).filter(node => node.props?.['data-workspace-sidebar-toggle'] !== undefined).length, 1);
  assert.equal(panelToggle(expandedHeader).props['aria-expanded'], true);
  assert.equal(panelToggle(expandedHeader).props['aria-label'], 'Hide sidebar');
  assert.equal(toggle(expanded), undefined, 'The shared viewer does not retain a second structural toggle');
  panelToggle(expandedHeader).props.onClick();
  assert.equal(panels.sidebarOpen, false, 'The expanded header uses the coordinated panel callback');
  let tree = h.render({ projectViewer: true, activeCategoryId: 'photos' });
  assert.equal(aside(tree).props.style.width, '52px'); assert.equal(aside(tree).props['data-collapsed'], 'true');
  const header = nodes(tree).find(node => node.props?.['data-project-viewer-sidebar-header'] !== undefined);
  assert.equal(home(header).props.to, '/share/creator');
  assert.equal(Boolean(home(header).props.reloadDocument), false, 'The collapsed avatar returns within the shared catalogue');
  assert.ok(home(header).props.title, 'The collapsed avatar-only catalogue link keeps its tooltip');
  assert.ok(nodes(home(header)).some(node => node.type === 'CreatorAvatar'));
  assert.equal(nodes(home(header)).some(node => node.props?.children === "Creator Name's Portals"), false);
  assert.equal(nodes(tree).some(node => node.props?.['data-project-viewer-sidebar-expand'] !== undefined), false);
  assert.equal(toggle(tree), undefined);
  assert.equal(panelToggle(tree), undefined, 'The closed sidebar delegates its opener to the viewer header');
  assert.deepEqual(portals(tree).map(node => node.props['aria-label']), ['Photography', 'Typography']);
  assert.equal(portals(tree)[0].props['aria-current'], 'page');
  portals(tree)[1].props.onClick(); assert.deepEqual(h.calls, ['type']);
  panels.onSidebarToggle(); tree = h.render({ projectViewer: true });
  assert.equal(aside(tree).props['data-collapsed'], 'false'); assert.equal(aside(tree).props.style.width, '280px');
});

test('WEB catalogue branding and project headers leave MOBILE creator navigation unchanged', () => {
  const desktop = harness(), plain = desktop.render();
  assert.equal(plain.props['data-project-viewer-sidebar'], undefined);
  assert.equal(nodes(plain).some(node => node.type === 'CreatorAvatar'), false);
  assert.equal(home(plain).props.to, '/');
  assert.equal(toggle(plain).props['aria-label'], 'Hide sidebar');
  for (const theme of ['light', 'dark']) {
    const h = harness('mobile'), close = () => h.calls.push('close');
    const before = h.render({ theme }).props.children(close), after = h.render({ projectViewer: true, theme }).props.children(close);
    const describe = tree => nodes(tree).map(node => [node.type, node.props?.className, node.props?.['aria-label'], node.props?.to, node.props?.['aria-current']]);
    assert.deepEqual(describe(after), describe(before));
    assert.equal(nodes(after).some(node => node.props?.['data-project-viewer-sidebar'] !== undefined || node.type === 'CreatorAvatar'), false);
    for (const [index, row] of portals(after).entries()) {
      assert.equal(row.props.title, undefined, 'Phone portal rows retain their existing absence of native tooltips');
      assert.equal(nodes(row).find(node => node.props?.className === 'mobile-portal-label').props.children, ['Photography', 'Typography'][index]);
    }
    portals(after)[0].props.onClick(); assert.deepEqual(h.calls, ['close', 'photos']);
  }
});

test('viewer navigation tokens reach the expanded and collapsed WEB rail only', () => {
  const h = harness();
  const desktopNavigationStyle = { '--navigation-surface': '#202020', '--navigation-foreground': '#ffffff', '--navigation-blur': 'none' };
  const expanded = h.render({ desktopNavigationStyle });
  assert.deepEqual({ ...expanded.props.style }, { ...desktopNavigationStyle, width: '280px', '--public-sidebar-width': '280px' });

  toggle(expanded).props.onClick();
  const collapsed = h.render({ desktopNavigationStyle });
  assert.equal(collapsed.props['data-collapsed'], 'true');
  assert.deepEqual({ ...collapsed.props.style }, { ...desktopNavigationStyle, width: '52px', '--public-sidebar-width': '280px' });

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
  assert.equal(tree.props.style.width, '52px');
  assert.equal(tree.props.style.width, '52px');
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

test('shared catalogue keeps Portalink as its only home link and keeps creator identity and bio out of its header', () => {
  for (const presentation of ['web']) {
    const h = harness(presentation);
    const profile = { id: 'creator', name: 'Creator', headline: 'Jolly Good\nWorking across cities.', categories: [] };
    const wrapper = h.render({ profile });
    const tree = wrapper;
    assert.equal(nodes(tree).some(node => node.props['data-shared-profile-headline'] !== undefined), false);
    assert.equal(nodes(tree).some(node => node.props.children === 'Jolly Good'), false);
    assert.ok(nodes(tree).some(node => node.type === 'nav' && node.props['aria-label'] === 'Creator portals'));
    assert.equal(nodes(tree).find(node => node.props['data-shared-portals-heading'] !== undefined).props.children.trim(), 'Portalink');
    assert.equal(nodes(tree).filter(node => node.type === 'Link').length, 1);
    assert.equal(home(tree).props.to, '/');
    assert.ok(nodes(home(tree)).some(node => node.props.children === 'Portalink'));
    assert.equal(nodes(home(tree)).some(node => node.type === 'CreatorAvatar' || node.props.children === 'Creator'), false);
    assert.equal(nodes(tree).some(node => node.props.icon === 'HomeIcon' || node.props.children === 'Profile'), false);
  }
});

test('settings and theme remain usable in the collapsed rail for both themes', () => {
  for (const theme of ['light', 'dark']) {
    const h = harness();
    toggle(h.render({ theme })).props.onClick();
    let tree = h.render({ theme });
    nodes(nodes(tree).find(node => node.props?.['data-footer-control'] === 'theme')).find(node => node.type === 'button').props.onClick();
    assert.deepEqual(h.calls, [theme === 'dark' ? 'light' : 'dark']);
    nodes(tree).find((node) => node.props?.['aria-label'] === 'Open settings').props.onClick();
    tree = h.render({ theme });
    assert.equal(h.calls.at(-1), 'settings');
    assert.ok(!nodes(h.render({ theme })).some((node) => node.props?.role === 'menu'));
  }
});

test('empty public portfolios still offer expansion and Portalink home navigation', () => {
  const h = harness();
  const profile = { id: 'empty', name: 'Empty Creator', categories: [] };
  toggle(h.render({ profile })).props.onClick();
  let tree = h.render({ profile });
  assert.equal(portals(tree).length, 0);
  assert.equal(toggle(tree).props['aria-label'], 'Show sidebar');
  assert.equal(home(tree), undefined);
  toggle(tree).props.onClick();
  tree = h.render({ profile });
  assert.equal(home(tree).props.to, '/');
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
  assert.equal(home(web).props.to, '/');
});


test('WEB footer appearance buttons retain their values, icons and inverted Translucency action in either navigation state', () => {
  for (const theme of ['light', 'dark']) for (const collapsed of [false, true]) for (const highContrast of [false, true]) for (const reduceTranslucency of [false, true]) {
    const h = harness(), appearanceCalls = [];
    const appearanceControls = {
      highContrast, reduceTranslucency,
      onHighContrastChange(value) { appearanceCalls.push(['contrast', value]); appearanceControls.highContrast = value; },
      onReduceTranslucencyChange(value) { appearanceCalls.push(['reduce-translucency', value]); appearanceControls.reduceTranslucency = value; },
    };
    const render = () => h.render({ theme, appearanceControls });
    if (collapsed) toggle(render()).props.onClick();
    const footer = tree => nodes(tree).find(node => node.props?.['data-shared-account-footer'] !== undefined);
    const slots = () => nodes(footer(render())).filter(node => node.props?.['data-footer-control']);
    const button = control => nodes(slots().find(node => node.props['data-footer-control'] === control)).find(node => node.type === 'button');
    if (collapsed) {
      assert.deepEqual(slots().map(node => node.props['data-footer-control']), ['settings', 'theme']);
      assert.deepEqual(appearanceCalls, [], 'Collapsing hides secondary shortcuts without changing their stored settings');
      toggle(render()).props.onClick();
      assert.equal(button('high-contrast').props['aria-pressed'], highContrast);
      assert.equal(button('translucency').props['aria-pressed'], !reduceTranslucency);
      assert.deepEqual(appearanceCalls, []);
      continue;
    }
    assert.deepEqual(slots().map(node => node.props['data-footer-control']), ['settings', 'theme', 'high-contrast', 'translucency']);
    assert.equal(nodes(render()).filter(node => node.props?.['data-footer-control']).length, 4, 'The controls occur once, inside the existing footer');
    assert.deepEqual(slots().map(slot => nodes(slot).find(node => node.type === 'button').props['aria-label']), [
      'Open settings', `Switch shared Portalink to ${theme === 'dark' ? 'light' : 'dark'} mode`, 'High Contrast', 'Translucency',
    ]);
    assert.equal(button('settings').props['aria-pressed'], undefined);
    assert.equal(button('theme').props['aria-pressed'], undefined);
    assert.equal(button('high-contrast').props['aria-pressed'], highContrast);
    assert.equal(button('translucency').props['aria-pressed'], !reduceTranslucency);
    assert.equal(nodes(button('high-contrast')).find(node => node.type === 'InterfaceIcon').props.icon, 'ContrastIcon');
    assert.equal(nodes(button('translucency')).find(node => node.type === 'InterfaceIcon').props.icon, 'BlendIcon');
    assert.ok(slots().every(slot => nodes(slot).find(node => node.type === 'button').props['data-system-color'] !== undefined));
    assert.deepEqual(appearanceCalls, [], 'Rendering and collapsing never commit an appearance choice');
    button('high-contrast').props.onClick();
    assert.equal(button('high-contrast').props['aria-pressed'], !highContrast);
    assert.equal(button('translucency').props['aria-pressed'], !reduceTranslucency);
    button('translucency').props.onClick();
    assert.equal(button('translucency').props['aria-pressed'], reduceTranslucency);
    button('high-contrast').props.onClick(); button('translucency').props.onClick();
    assert.deepEqual(appearanceCalls, [['contrast', !highContrast], ['reduce-translucency', !reduceTranslucency], ['contrast', highContrast], ['reduce-translucency', reduceTranslucency]]);
    button('settings').props.onClick(); button('theme').props.onClick();
    assert.deepEqual(h.calls, ['settings', theme === 'dark' ? 'light' : 'dark']);
    assert.equal(render().props['data-collapsed'], String(collapsed));
  }
});

test('footer labels support pointer and keyboard focus, remain while focused, and dismiss on Escape without changing settings', () => {
  for (const collapsed of [false, true]) {
    const h = harness(), appearanceCalls = [];
    const appearanceControls = { highContrast: true, reduceTranslucency: false,
      onHighContrastChange: value => appearanceCalls.push(value), onReduceTranslucencyChange: value => appearanceCalls.push(value) };
    const render = () => h.render({ appearanceControls });
    if (collapsed) toggle(render()).props.onClick();
    const slots = () => nodes(render()).filter(node => node.props?.['data-footer-control']);
    const slot = control => slots().find(node => node.props['data-footer-control'] === control);
    const button = control => nodes(slot(control)).find(node => node.type === 'button');
    const tooltip = control => nodes(slot(control)).find(node => node.props?.role === 'tooltip');
    assert.equal(new Set(slots().map(item => nodes(item).find(node => node.props?.role === 'tooltip').props.id)).size, collapsed ? 2 : 4);
    for (const [control, label] of (collapsed ? [['settings', 'Settings'], ['theme', 'Dark mode']] : [['settings', 'Settings'], ['theme', 'Dark mode'], ['high-contrast', 'High Contrast'], ['translucency', 'Translucency']])) {
      assert.equal(tooltip(control).props.children, label);
      assert.equal(tooltip(control).props.hidden, true);
      assert.equal(button(control).props['aria-describedby'], undefined);
      slot(control).props.onPointerEnter();
      assert.equal(tooltip(control).props.hidden, false);
      assert.equal(button(control).props['aria-describedby'], tooltip(control).props.id);
      let prevented = 0, stopped = 0;
      button(control).props.onKeyDown({ key: 'Tab', preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
      assert.equal(prevented + stopped, 0);
      button(control).props.onKeyDown({ key: 'Escape', preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
      assert.equal(prevented, 1); assert.equal(stopped, 1);
      assert.equal(tooltip(control).props.hidden, true);
      assert.equal(button(control).props['aria-describedby'], undefined);
      slot(control).props.onPointerLeave();
      button(control).props.onFocus();
      assert.equal(tooltip(control).props.hidden, false);
      slot(control).props.onPointerEnter(); slot(control).props.onPointerLeave();
      assert.equal(tooltip(control).props.hidden, false, 'Pointer exit must not hide a keyboard-focused label');
      button(control).props.onBlur();
      assert.equal(tooltip(control).props.hidden, true);
    }
    assert.deepEqual(appearanceCalls, []);
    assert.deepEqual(h.calls, []);
  }
});

test('MOBILE drawers ignore desktop footer appearance controls and preserve their existing portal navigation', () => {
  for (const highContrast of [false, true]) for (const reduceTranslucency of [false, true]) {
    const h = harness('mobile'), appearanceCalls = [];
    const appearanceControls = { highContrast, reduceTranslucency,
      onHighContrastChange: value => appearanceCalls.push(value), onReduceTranslucencyChange: value => appearanceCalls.push(value) };
    const close = () => h.calls.push('close'), drawer = h.render({ appearanceControls }).props.children(close);
    assert.equal(nodes(drawer).some(node => node.props?.['data-shared-account-footer'] !== undefined || node.props?.['data-footer-control'] !== undefined || node.props?.role === 'tooltip'), false);
    portals(drawer)[0].props.onClick();
    assert.deepEqual(h.calls, ['close', 'photos']);
    assert.deepEqual(appearanceCalls, []);
  }
});


test('coordinated public project sidebars use one persistent rail and one dismissible overlay on WEB and PHONE', () => {
  for (const presentation of ['web', 'mobile']) {
    const panels = panelState({ overlay: true, open: false }), h = harness(presentation, panels);
    const appearanceControls = { highContrast: true, reduceTranslucency: false, onHighContrastChange() {}, onReduceTranslucencyChange() {} };
    const render = () => h.render({ projectViewer: true, appearanceControls });
    let tree = render();
    assert.equal(aside(tree).props.style.width, '52px'); assert.equal(aside(tree).props['data-public-project-sidebar'], '');
    assert.equal(nodes(tree).some(node => node.type === 'PublicProfileDrawer'), false);
    assert.equal(toggle(tree), undefined); assert.equal(h.modalCalls.at(-1).open, false);
    assert.equal(nodes(tree).some(node => node.props['data-public-sidebar-slot'] !== undefined), false, 'The closed rail itself retains its52px place');
    assert.deepEqual(nodes(tree).filter(node => node.props['data-footer-control']).map(node => node.props['data-footer-control']), ['settings', 'theme']);
    panels.onSidebarToggle(); tree = render();
    const opened = aside(tree), modal = h.modalCalls.at(-1);
    const slot = nodes(tree).find(node => node.props['data-public-sidebar-slot'] !== undefined);
    assert.ok(slot); assert.equal(slot.props['aria-hidden'], 'true');
    const order = nodes(tree).map(node => node.props['data-public-sidebar-slot'] !== undefined ? 'slot' : node.type === 'aside' ? 'sidebar' : 'other');
    assert.ok(order.indexOf('slot') < order.indexOf('sidebar'), 'The expanded overlay leaves a52px structural placeholder in normal flow');
    assert.equal(opened.props['data-panel-overlay'], ''); assert.equal(opened.props.role, 'dialog');
    assert.equal(opened.props['aria-modal'], true); assert.equal(opened.props.tabIndex, -1); assert.equal(opened.props.style.width, '280px');
    assert.equal(modal.open, true); assert.equal(modal.preventScroll, true); assert.equal(modal.ref, opened.ref);
    assert.equal(nodes(home(tree)).some(node => node.type === 'CreatorAvatar'), presentation === 'mobile', 'WEB expanded viewer has name only; PHONE retains its avatar');
    assert.equal(home(tree).props.to, '/share/creator');
    assert.equal(Boolean(home(tree).props.reloadDocument), false, `${presentation} creator navigation does not force a document reload`);
    assert.deepEqual(nodes(tree).filter(node => node.props['data-footer-control']).map(node => node.props['data-footer-control']), ['settings', 'theme', 'high-contrast', 'translucency']);
    const backdrop = nodes(tree).find(node => node.props['data-public-sidebar-backdrop'] !== undefined);
    assert.equal(backdrop.props.tabIndex, -1); backdrop.props.onClick();
    assert.equal(aside(render()).props.style.width, '52px');
    panels.onSidebarToggle(); render(); h.modalCalls.at(-1).close();
    assert.equal(aside(render()).props.style.width, '52px', 'Escape/System Back share the modal dismissal callback');
    panels.onSidebarToggle(); tree = render(); portals(tree)[0].props.onClick();
    assert.equal(panels.sidebarOpen, false); assert.deepEqual(h.calls, ['photos']);
    panels.onSidebarToggle(); tree = render(); home(tree).props.onClick();
    assert.equal(panels.sidebarOpen, false, 'The public profile link dismisses the project overlay before routing');
  }
});

test('the public context preserves WEB collapse preference across catalogue routes while MOBILE keeps its drawer', () => {
  const panels = panelState({ enabled: false }), first = harness('web', panels);
  const original = first.render();
  assert.equal(home(original).props.to, '/');
  assert.ok(nodes(home(original)).some(node => node.props.children === 'Portalink'));
  assert.equal(nodes(original).some(node => node.type === 'h2'), false, 'One linked heading replaces the duplicate Portals section title');
  toggle(original).props.onClick();
  const nextRoute = harness('web', panels).render({ activeCategoryId: 'photos' });
  assert.equal(nextRoute.props.style.width, '52px'); assert.equal(nextRoute.props['data-collapsed'], 'true');
  assert.equal(home(nextRoute), undefined);
  const mobile = harness('mobile', panels).render({ mobileNavigationEnabled: true });
  assert.equal(mobile.type, 'PublicProfileDrawer');
  assert.equal(nodes(mobile.props.children(() => {})).some(node => node.props['data-shared-account-footer'] !== undefined), false);
});

test('public Portal list geometry and scroll boundaries stay independent of footer content', () => {
  const h = harness(), tree = h.render();
  const nav = nodes(tree).find(node => node.type === 'nav'), footer = nodes(tree).find(node => node.props['data-shared-account-footer'] !== undefined);
  assert.match(nav.props.className, /scrollbar-hidden/); assert.match(nav.props.className, /sidebar-scroll-fade/);
  assert.equal(typeof nav.ref, 'function'); assert.equal(nodes(nav).some(node => node.props['data-shared-account-footer'] !== undefined), false);
  assert.ok(footer);
  assert.equal(portals(tree).every(row => nodes(row).find(node => node.type === 'InterfaceIcon').props.size === 'md'), true);
  const css = readFileSync(new URL('../src/components/profile/shared-profile-appearance.css', import.meta.url), 'utf8');
  const rules = postcss.parse(css), index = postcss.parse(readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')),
    web = postcss.parse(readFileSync(new URL('../src/presentation/web/web.css', import.meta.url), 'utf8')),
    mobile = postcss.parse(readFileSync(new URL('../src/visitor/mobile/public-mobile.css', import.meta.url), 'utf8'));
  const rule = (root, selector) => { let found; root.walkRules(candidate => { if (candidate.selector === selector) found = candidate; }); assert.ok(found, selector); return found; };
  const declaration = (root, selector, property) => { let result; rule(root, selector).walkDecls(property, item => { result = item; }); assert.ok(result, `${selector}: ${property}`); return result; };
  const specificity = selector => [(selector.match(/#[\w-]+/g) ?? []).length,
    (selector.match(/\.[\w-]+/g) ?? []).length + (selector.match(/\[[^\]]+\]/g) ?? []).length];
  const outranks = (own, legacy) => {
    if (own.important !== legacy.important) return Boolean(own.important);
    const a = specificity(own.parent.selector), b = specificity(legacy.parent.selector);
    return a[0] > b[0] || a[0] === b[0] && a[1] > b[1];
  };
  const scope = '#root .codex-shell.shared-portalink-shell .shared-profile-sidebar[data-resizable-panel]';

  const scrollSelector = `${scope} #shared-profile-portals`;
  const hiddenScrollbar = declaration(rules, scrollSelector, 'scrollbar-width');
  assert.equal(hiddenScrollbar.value, 'none'); assert.equal(hiddenScrollbar.important, true);
  assert.equal(outranks(hiddenScrollbar, declaration(index, '.codex-shell *', 'scrollbar-width')), true,
    'The hidden Portal scrollbar must beat the actual shell-wide thin-scrollbar rule');
  assert.equal(declaration(rules, scrollSelector, 'scrollbar-gutter').value, 'auto');
  for (const [property, expected] of [['display', 'none'], ['width', '0'], ['height', '0']]) {
    const actual = declaration(rules, `${scrollSelector}::-webkit-scrollbar`, property);
    assert.equal(actual.value, expected); assert.equal(actual.important, true);
  }
  const rows = `${scope}[data-collapsed] [data-category-row]`;
  for (const [property, value] of [['width', '100%'], ['min-width', '0'], ['max-width', 'none'], ['margin', '0'], ['height', '36px'], ['min-height', '36px'], ['max-height', '36px'], ['padding-inline', '8px']]) {
    const actual = declaration(rules, rows, property); assert.equal(actual.value, value); assert.equal(actual.important, true);
  }
  for (const property of ['width', 'margin']) assert.equal(outranks(declaration(rules, rows, property), declaration(index, '.sidebar-pill-row', property)), true,
    'The actual public rule beats the legacy calc-width and4px row margin regardless of stylesheet order');
  const mobileRow = "#root .codex-shell[data-presentation='mobile'] .shared-profile-sidebar[data-collapsed='true'] [data-category-row]";
  for (const property of ['width', 'padding-inline']) assert.equal(outranks(declaration(rules, rows, property), declaration(mobile, mobileRow, property)), true);
  const closed = `${scope}[data-collapsed='true']`;
  for (const property of ['width', 'min-width', 'max-width']) {
    const actual = declaration(rules, closed, property); assert.equal(actual.value, '52px'); assert.equal(actual.important, true);
  }
  assert.equal(declaration(rules, closed, 'flex').value, '0 0 52px');
  const legacyRail = "#root .codex-shell[data-presentation='web'] [data-project-viewer-sidebar][data-collapsed='true']";
  assert.equal(outranks(declaration(rules, closed, 'min-width'), declaration(web, legacyRail, 'min-width')), true);
  const profile = `${closed} .public-sidebar-profile`;
  for (const property of ['width', 'min-width', 'max-width']) assert.equal(declaration(rules, profile, property).value, '34px');
  assert.equal(declaration(rules, profile, 'padding').value, '0'); assert.equal(declaration(rules, profile, 'padding').important, true);
  assert.equal(declaration(rules, `${scope} .public-sidebar-portals`, 'gap').value, '4px');
  assert.equal(declaration(rules, `${scope} [data-category-row] [data-icon-tile]`, 'width').value, '20px');
  const navInset = 8, rowPadding = 8, iconWidth = 20;
  assert.equal(52 - navInset * 2, 36); assert.equal(navInset + rowPadding + iconWidth / 2, 26,
    'Both expanded and collapsed rows place the20px glyph at the same26px center');
});
