import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import React from 'react';
import * as icons from 'lucide-react';
import { sourceModule } from './helpers/source-module.mjs';

const routes = sourceModule('src/app/routes.ts', { '../components/navigation': { navigationDestinations: [] } });
const { ProjectPanelButton } = sourceModule('src/components/media/DesktopProjectPageBar.tsx', {
  react: React, 'lucide-react': icons,
  './ProjectPagesPerRowControl': { ProjectPagesPerRowControl: 'density-control' },
  '../ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' }, './desktop-project-workspace.css': {},
  '../../presentation/usePresentation': { usePresentation: () => 'web' },
});


// Exercise App's real context and persisted preference expressions without
// mounting unrelated services. Sidebar and MOBILE dock below remain real source.
const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const appFile = ts.createSourceFile('App.tsx', appSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const appNodes = [];
const visitApp = node => { appNodes.push(node); ts.forEachChild(node, visitApp); };
visitApp(appFile);
const appVariable = name => {
  const node = appNodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(appFile) === name);
  assert.ok(node, `App retains ${name}`);
  return node;
};
const sidebarElement = appNodes.find(node => ts.isJsxSelfClosingElement(node) && node.tagName.getText(appFile) === 'Sidebar');
assert.ok(sidebarElement);
const contextAttribute = sidebarElement.attributes.properties.find(node => ts.isJsxAttribute(node) && node.name.getText(appFile) === 'hasProfileContext');
assert.ok(contextAttribute?.initializer && ts.isJsxExpression(contextAttribute.initializer), 'The actual App owns explicit profile-context eligibility');
const compileAppSeam = (source, globals = {}) => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { exports, ...globals });
  return exports;
};
const { profileContext } = compileAppSeam(`export function profileContext(route, options = {}) {
  const auth = { viewerProfileId: 'owner' };
  const isProfileEditorRoute = route.kind === 'profileEditor';
  const viewedProfile = options.profile === undefined ? { id: route.profileId ?? 'owner' } : options.profile;
  const viewedProfileQuery = { status: options.status ?? 'ready' };
  const isOwnerProfileRefreshing = options.ownerRefreshing ?? false;
  const isWebReaderLoading = options.retainedReader ?? false;
  const isPrivateProfileAccessResolving = options.accessPending ?? false;
  const canReadViewedProfile = options.readable ?? true;
  const routeStateView = options.routeError ? { type: 'route-error' } : null;
  const routeProfileId = ${appVariable('routeProfileId').initializer.getText(appFile)};
  const isProfileRouteReady = ${appVariable('isProfileRouteReady').initializer.getText(appFile)};
  return ${contextAttribute.initializer.expression.getText(appFile)};
}`);
const SIDEBAR_PREFERENCE_KEY = 'portalink.mainSidebarCollapsed';
function persistedPreference(storage) {
  const slots = [], writes = [];
  let cursor = 0, effects = [];
  const useState = initial => {
    const index = cursor++;
    if (!(index in slots)) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
    return [slots[index].value, value => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; }];
  };
  const useEffect = (callback, deps) => {
    const index = cursor++, prior = slots[index];
    if (!prior || deps.some((value, i) => !Object.is(value, prior.deps[i]))) {
      slots[index] = { deps }; effects.push(callback);
    }
  };
  const functions = ['readMainSidebarCollapsed', 'writeMainSidebarCollapsed'].map(name => {
    const node = appNodes.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.ok(node); return node.getText(appFile);
  }).join('\n');
  const state = appNodes.find(node => ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name)
    && node.name.elements.some(item => ts.isBindingElement(item) && item.name.getText(appFile) === 'isSidebarCollapsed'));
  const effect = appNodes.find(node => ts.isCallExpression(node) && node.expression.getText(appFile) === 'useEffect'
    && node.arguments[0]?.getText(appFile).includes('writeMainSidebarCollapsed(isSidebarCollapsed)'));
  assert.ok(state && effect);
  const window = { localStorage: { getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => { storage.set(key, value); writes.push([key, value]); } } };
  const { readPreference } = compileAppSeam(`
    const MAIN_SIDEBAR_COLLAPSED_KEY = ${appVariable('MAIN_SIDEBAR_COLLAPSED_KEY').initializer.getText(appFile)};
    ${functions}
    export function readPreference() { const ${state.getText(appFile)}; ${effect.getText(appFile)};
      return { collapsed: isSidebarCollapsed, change: setIsSidebarCollapsed }; }
  `, { window, useState, useEffect });
  return { writes, render() { cursor = 0; effects = []; const value = readPreference(); effects.forEach(callback => callback()); return value; } };
}

// Execute the actual Sidebar, its local tile components, and the actual MOBILE
// dock. State and unrelated UI boundaries cannot reach accounts or a backend.
function harness({ collapsed = false, authenticated = true, presentation = 'web', theme = 'light', pathname = '/p/owner', stateful = false, auth: authOverrides = {} } = {}) {
  const calls = [], dockCalls = [], modalCalls = [];
  const state = []; let stateCursor = 0;
  const react = { ...React, useEffect() {}, useMemo: factory => factory(), useCallback: callback => callback,
    useRef: initial => ({ current: initial }),
    useState(initial) {
      if (!stateful) return [typeof initial === 'function' ? initial() : initial, () => {}];
      const index = stateCursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
  };
  const router = { Link: ({ to, ...props }) => React.createElement('a', { ...props, href: to }), useLocation: () => ({ pathname }) };
  const ui = { InterfaceIcon: 'interface-icon' };
  const { MobileNavigation } = sourceModule('src/presentation/mobile/MobileNavigation.tsx', {
    react, 'react-router-dom': router, 'lucide-react': icons, '../../app/routes': routes,
    '../../components/ui/InterfaceIcon': ui,
    '../../components/PortalRingIcon': { PortalRingIcon: 'portal-ring-icon' },
    './useMobileDockScroll': { useMobileDockScroll: (...args) => dockCalls.push(args) },
    './MobileContextActions': { useMobileActions: () => null },
  });
  const { Sidebar } = sourceModule('src/components/Sidebar.tsx', {
    '../contexts/AuthContext': { useAuth: () => ({ phase: 'authenticated', isInitializing: false, isAuthenticated: authenticated, viewerProfileId: authenticated ? 'owner' : null, ...authOverrides }) },
    react, 'react-router-dom': router, 'lucide-react': icons,
    '../features/profile/portalHierarchy': sourceModule('src/features/profile/portalHierarchy.ts'),
    'framer-motion': { Reorder: { Group: 'reorder-group', Item: 'reorder-item' }, useDragControls: () => ({ start() {} }), useReducedMotion: () => true },
    './ui/SavedChangeNotice': { SavedChangeNotice: 'saved-notice' },
    '../presentation/mobile/MobileNavigation': { MobileNavigation },
    '../presentation/usePresentation': { usePresentation: () => presentation },
    '../hooks/useCompactNavigation': { useCompactNavigation: (value, change) => ({ collapsed: value, toggle: () => change(!value), closeCompact() {} }) },
    '../hooks/useModalFocus': { useModalFocus: (open, ref, close, preventScroll) => modalCalls.push({ open, ref, close, preventScroll }) },
    '../app/routes': routes,
    './profile/categoryIcons': { getCategoryIcon: () => 'category-icon' },
    './profile/PreviewCreatorName': { CatalogueRowName: 'catalogue-row-name' },
    './profile/CreatorAvatar': { CreatorAvatar: 'creator-avatar' },
    './PortalRingIcon': { PortalRingIcon: 'portal-ring-icon' },
    './profile/NewCategoryDialog': { NewCategoryDialog: 'new-category-dialog' },
    './profile/CategoryOptionsMenu': { CategoryOptionsMenu: 'category-options-menu' },
    './ui/InterfaceIcon': ui,
    './media/DesktopProjectPageBar': { ProjectPanelButton },
    './ui/ResizablePanelHandle': { ResizablePanelHandle: 'resize-handle', useResizablePanelWidth: () => ({ width: 330, updateWidth() {}, commitWidth() {}, resetWidth() {} }) },
    '../utils/panelLayoutDefaults': { panelLayoutDefaults: { navigation: 330 } },
    './sidebar-layout.css': {},
  });
  const props = {
    isHomeActive: false, isSearchActive: false, isPortalinkActive: false, isMessagesActive: false,
    isInsightsActive: false, isActivityActive: false, isSavedActive: false, isStudioActive: false, isPortalSearchActive: false, isProfileActive: false,
    hasProfileContext: true, accentColor: '#007aff', isAuthenticated: authenticated, isAuthActionPending: false,
    onSearchOpen: () => calls.push('search'), onControlCenterOpen: () => calls.push('settings'),
    onUploadProject: () => calls.push('upload'),
    onSignIn: () => calls.push('signIn'), onSignOut: async () => false, onPortalinkOpen: () => calls.push('world'),
    addCategoryRequest: null, liveShow: null, onLeaveShow() {},
    management: { arrangement: { categoryOrder: [], hiddenCategoryIds: [] }, categoryIcons: {}, pending: null },
    onChangeCategoryIcon() {}, isCollapsed: collapsed, onCollapsedChange: value => { props.isCollapsed = value; calls.push(['collapsed', value]); },
    onNavigate: destination => calls.push(['navigate', destination]), onProfileOpen: () => calls.push('profile'), profileHref: '/p/owner',
    onMessagesOpen: (...args) => calls.push(['messages', ...args]), theme, onThemeChange: value => calls.push(['theme', value]),
    viewedProfile: null, activeCategoryId: null, onCategorySelect() {}, isOwnerMode: false,
  };
  return { calls, dockCalls, modalCalls, render: overrides => { stateCursor = 0; return Sidebar({ ...props, ...overrides }); } };
}

function nodes(tree) {
  if (!React.isValidElement(tree)) return [];
  if (typeof tree.type === 'function') return nodes(tree.type(tree.props));
  return [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)];
}
const controls = tree => nodes(tree).filter(node => node.type === 'a' || node.type === 'button');
const label = node => node.props['aria-label'];
const main = tree => nodes(tree).find(node => node.type === 'nav' && label(node) === 'Main destinations');
const footer = tree => nodes(tree).find(node => node.props.className?.split(' ').includes('sidebar-account-footer'));
const group = (tree, name) => nodes(main(tree)).find(node => node.props.role === 'group' && label(node) === name);
const named = (tree, name) => controls(tree).find(node => label(node) === name);

test('authenticated WEB destinations share one categorized left rail in expanded and collapsed navigation', () => {
  for (const collapsed of [false, true]) {
    const tree = harness({ collapsed }).render(), nav = main(tree), items = controls(nav);
    assert.equal(nodes(tree).filter(node => node.type === 'nav').length, 1);
    assert.match(nav.props.className, /\bsidebar-tools-rail\b/);
    assert.equal(footer(tree), undefined);
    const categories = nodes(nav).filter(node => node.props.role === 'group');
    assert.deepEqual(categories.map(label), ['Explore', 'Work', 'Connect', 'Preferences']);
    assert.deepEqual(categories.map(category => controls(category).map(label)), [
      ['Open Home', 'Open Portal search', 'Open Globe search', 'Search accounts'],
      ['Open Saved', 'Open Insights', 'Open Studio', 'Upload project'],
      ['Open Activity', 'Open messages', 'Open your profile'],
      ['Open settings', 'Switch to dark appearance'],
    ]);
    for (const category of categories) assert.match(category.props.className, /\bsidebar-rail-category\b/);
    assert.match(group(tree, 'Preferences').props.className, /\bsidebar-rail-preferences\b/);
    for (const item of items) {
      assert.match(item.props.className, /\bsidebar-rail-slot\b/);
      assert.equal(controls(tree).filter(other => label(other) === label(item)).length, 1);
    }
    for (const [name, href, title] of [['Open Insights', '/insights', 'Insights'], ['Open Portal search', '/portal-search', 'Portal search'], ['Open Saved', '/saved', 'Saved'], ['Open your profile', '/p/owner', 'Open your profile']]) {
      const item = named(nav, name);
      assert.equal(item.type, 'a'); assert.equal(item.props.href, href); assert.equal(item.props.title, title);
      assert.equal(item.props.onClick, undefined, 'Router links retain native activation and modified-click behavior');
    }
    const portalIcon = nodes(named(nav, 'Open Portal search')).find(node => node.type === 'interface-icon');
    assert.equal(portalIcon.props.icon, icons.SatelliteDishIcon);
    const globeIcon = nodes(named(nav, 'Open Globe search')).find(node => node.type === 'interface-icon');
    assert.equal(typeof globeIcon.props.icon, 'function');
    const globe = globeIcon.props.icon();
    assert.equal(globe.props['data-desktop-splash-target'], '');
    assert.equal(globe.props['aria-hidden'], 'true');
    assert.equal(items.some(node => node.props.disabled), false, 'Both former inactive slots now hold usable links');
    assert.ok(items.every(node => node.props['aria-current'] === undefined));
  }
});

test('personal links retain their own active flags and canonical routes in both WEB rail sizes', () => {
  for (const collapsed of [false, true]) for (const [flag, selected, path] of [
    ['isInsightsActive', 'Open Insights', '/insights'], ['isPortalSearchActive', 'Open Portal search', '/portal-search'],
    ['isPortalinkActive', 'Open Globe search', undefined],
  ]) {
    const tree = harness({ collapsed }).render({ [flag]: true });
    const selectedItems = controls(main(tree)).filter(node => node.props['aria-current'] === 'page');
    assert.deepEqual(selectedItems.map(label), [selected]);
    assert.equal(selectedItems[0].props.href, path);
    assert.match(selectedItems[0].props.className, /surface-selected|font-semibold/,
      'Each link retains its selected presentation');
    assert.ok(controls(group(tree, 'Preferences')).every(node => node.props['aria-current'] === undefined), 'Preferences never inherit unrelated route selection');
  }
});

test('authenticated WEB tools retain their native links and preferences in both rail sizes', () => {
  for (const collapsed of [false, true]) for (const theme of ['light', 'dark']) {
    const h = harness({ collapsed, theme }), tree = h.render(), preferences = controls(group(tree, 'Preferences'));
    assert.deepEqual(preferences.map(label), ['Open settings', `Switch to ${theme === 'light' ? 'dark' : 'light'} appearance`]);
    for (const [name, href, title, icon] of [['Open Studio', '/studio', 'Studio', icons.PanelsTopLeftIcon], ['Open Activity', '/notifications', 'Activity', icons.BellIcon]]) {
      const destination = named(main(tree), name);
      assert.equal(destination.type, 'a'); assert.equal(destination.props.disabled, undefined);
      assert.equal(destination.props.href, href); assert.equal(destination.props.title, title);
      assert.equal(destination.props.onClick, undefined, 'Router links keep native activation and modified-click behavior');
      assert.equal(destination.props['aria-current'], undefined);
      assert.match(destination.props.className, /sidebar-rail-slot/);
      assert.ok(nodes(destination).some(node => node.type === 'interface-icon' && node.props.icon === icon));
      assert.equal(controls(tree).filter(other => label(other) === name).length, 1);
    }
    preferences[0].props.onClick(); preferences[1].props.onClick();
    assert.deepEqual(h.calls, ['settings', ['theme', theme === 'light' ? 'dark' : 'light']]);
  }
});

test('Upload project opens the same flow once from every authenticated WEB rail or profile-panel state', () => {
  for (const collapsed of [false, true]) for (const hasProfileContext of [false, true]) for (const isOwnerMode of [false, true]) {
    const h = harness({ collapsed });
    const tree = h.render({ hasProfileContext, isOwnerMode });
    const uploads = controls(group(tree, 'Work')).filter(node => label(node) === 'Upload project');
    assert.equal(uploads.length, 1);
    const [upload] = uploads;
    assert.equal(upload.type, 'button'); assert.equal(upload.props.title, 'Upload project');
    assert.ok(nodes(upload).some(node => node.type === 'interface-icon' && node.props.icon === icons.PlusIcon));
    upload.props.onClick(); assert.deepEqual(h.calls, ['upload']);
    assert.equal(named(harness({ collapsed, authenticated: false }).render({ hasProfileContext, isOwnerMode }), 'Upload project'), undefined);
  }
});

const profile = (id = 'owner') => ({ id, name: id === 'owner' ? 'Owner' : 'Other creator', categories: [{ id: 'portal-a', label: 'Portal A', projects: [] }] });
const globalPages = [
  ['Explore', 'home', { isHomeActive: true }], ['Messages', 'messages', { isMessagesActive: true }],
  ['Studio', 'studio', { isStudioActive: true }], ['Portal search', 'portalSearch', { isPortalSearchActive: true }],
  ['Globe search', 'portalink', { isPortalinkActive: true }], ['Account search', 'search', { isSearchActive: true }],
  ['Saved', 'saved', { isSavedActive: true }], ['Insights', 'insights', { isInsightsActive: true }],
  ['Activity', 'notifications', { isActivityActive: true }], ['Settings', 'controlCenter', {}],
  ['Location', 'portalink', { isPortalinkActive: true }], ['Portals workspace', 'portals', {}],
];

test('WEB project sidebar links its portals heading to the viewed creator and retains every destination', () => {
  for (const creatorId of ['owner', 'other']) for (const theme of ['light', 'dark']) {
    const h = harness({ theme }), creator = { ...profile(creatorId), avatar: '/fictional-avatar.png' };
    const context = { viewedProfile: creator, activeCategoryId: 'portal-a', isOwnerMode: creatorId === 'owner' };
    const original = h.render(context), tree = h.render({ ...context, projectViewer: true });
    const header = nodes(tree).find(node => node.props['data-project-viewer-sidebar-header'] !== undefined);
    const identity = controls(header).filter(node => node.props['data-project-viewer-profile'] !== undefined);
    assert.equal(identity.length, 1, 'The portals heading is a single native profile link');
    assert.equal(identity[0].type, 'a'); assert.equal(identity[0].props.href, `/p/${creatorId}`);
    assert.equal(identity[0].props.onClick, undefined, 'Modified-click profile navigation remains native');
    assert.equal(label(identity[0]), creatorId === 'owner' ? 'View my profile' : `View ${creator.name}'s profile`);
    assert.equal(identity[0].props.children, creatorId === 'owner' ? 'My Portals' : `${creator.name}'s Portals`);
    assert.equal(nodes(header).some(node => node.type === 'creator-avatar'), false);
    assert.equal(nodes(tree).some(node => node.props['data-sidebar-toggle'] !== undefined), false,
      'The viewer sidebar uses its coordinated panel button rather than another structural toggle');
    assert.equal(nodes(tree).filter(node => node.props['data-workspace-sidebar-toggle'] !== undefined).length, 1);
    assert.equal(named(header, 'Hide sidebar').props['aria-expanded'], true, 'The expanded sidebar owns its collapse button');
    assert.equal(nodes(tree).find(node => node.type === 'aside').props['data-project-viewer-sidebar'], '');
    for (const name of ['Explore', 'Work', 'Connect', 'Preferences']) {
      const describe = groupTree => controls(groupTree).map(node => [node.type, label(node), node.props.href, node.props.className, node.props['aria-current']]);
      assert.deepEqual(describe(group(tree, name)), describe(group(original, name)), `${name} retains every control and its presentation`);
    }
    assert.equal(named(main(tree), 'Open your profile').props.href, '/p/owner', 'The existing personal destination still opens the viewer account');
    const preferences = controls(group(tree, 'Preferences'));
    preferences[0].props.onClick(); preferences[1].props.onClick();
    assert.deepEqual(h.calls, ['settings', ['theme', theme === 'light' ? 'dark' : 'light']]);
  }
});

test('closed WEB project sidebar retains only the52px destination rail without identity or expand rows', () => {
  const h = harness(), context = { projectViewer: true, viewedProfile: profile('other'), activeCategoryId: 'portal-a' };
  const open = h.render(context), tree = h.render({ ...context, isCollapsed: true });
  const aside = nodes(tree).find(node => node.type === 'aside');
  assert.equal(aside.props.style.width, '52px'); assert.equal(aside.props['data-collapsed'], 'true');
  assert.equal(nodes(tree).find(node => node.props['data-project-viewer-sidebar-header'] !== undefined), undefined);
  assert.equal(nodes(tree).some(node => node.props['data-desktop-portals-pane'] !== undefined || node.type === 'creator-avatar'), false);
  assert.equal(nodes(tree).find(node => node.props['data-project-viewer-sidebar-expand'] !== undefined), undefined);
  assert.equal(nodes(tree).some(node => node.props['data-sidebar-toggle'] !== undefined), false);
  assert.equal(nodes(tree).some(node => node.props['data-workspace-sidebar-toggle'] !== undefined), false, 'The viewer header owns the closed-sidebar opener');
  assert.deepEqual(controls(main(tree)).map(label), controls(main(open)).map(label));
  assert.deepEqual(h.calls, [], 'Rendering a closed panel never writes the saved choice');
});

test('the expanded WEB project sidebar collapse callback preserves My Portals and the existing rail when reopened', () => {
  for (const theme of ['light', 'dark']) {
    const h = harness({ theme }), context = { projectViewer: true, viewedProfile: profile('owner'), isOwnerMode: true };
    let tree = h.render(context);
    const header = nodes(tree).find(node => node.props['data-project-viewer-sidebar-header'] !== undefined);
    assert.equal(nodes(header).find(node => node.props['data-project-viewer-profile'] !== undefined).props.children, 'My Portals');
    const destinations = controls(main(tree)).map(node => [label(node), node.props.href]);
    named(header, 'Hide sidebar').props.onClick();
    tree = h.render(context);
    assert.equal(nodes(tree).find(node => node.type === 'aside').props['data-collapsed'], 'true');
    assert.equal(named(tree, 'Hide sidebar'), undefined);
    assert.deepEqual(controls(main(tree)).map(node => [label(node), node.props.href]), destinations);
    assert.deepEqual(h.calls, [['collapsed', true]]);
    tree = h.render({ ...context, isCollapsed: false });
    const reopened = nodes(tree).find(node => node.props['data-project-viewer-sidebar-header'] !== undefined);
    assert.equal(nodes(reopened).find(node => node.props['data-project-viewer-profile'] !== undefined).props.children, 'My Portals');
    assert.equal(nodes(tree).filter(node => node.props['data-workspace-sidebar-toggle'] !== undefined).length, 1);
    assert.deepEqual(controls(main(tree)).map(node => [label(node), node.props.href]), destinations);
  }
});

test('narrow WEB sidebar overlays the pages and dismisses through backdrop, Escape or portal selection', () => {
  const h = harness(), dismissals = [], selected = [];
  const context = { projectViewer: true, viewedProfile: profile('other'), activeCategoryId: 'portal-a',
    viewerOverlay: true, viewerPanelOpen: true, onViewerPanelDismiss: () => dismissals.push('dismiss'),
    onCategorySelect: id => selected.push(id) };
  const tree = h.render(context), pane = nodes(tree).find(node => node.props['data-desktop-portals-pane'] !== undefined);
  assert.equal(nodes(tree).find(node => node.type === 'aside').props.style.width, '52px');
  assert.equal(pane.props.role, 'dialog'); assert.equal(pane.props['aria-modal'], true);
  assert.equal(h.modalCalls.at(-1).open, true); assert.equal(h.modalCalls.at(-1).preventScroll, true);
  controls(tree).find(node => node.props.className === 'desktop-portals-backdrop').props.onClick();
  h.modalCalls.at(-1).close();
  nodes(pane).find(node => node.props['data-category-row'] !== undefined).props.onClick();
  assert.deepEqual(dismissals, ['dismiss', 'dismiss', 'dismiss']);
  assert.deepEqual(selected, ['portal-a']);
  assert.equal(named(main(tree), 'Open your profile').props.href, '/p/owner');
  const closed = h.render({ ...context, viewerPanelOpen: false });
  assert.equal(nodes(closed).some(node => node.props['data-desktop-portals-pane'] !== undefined), false);
  assert.equal(h.modalCalls.at(-1).open, false);
  assert.deepEqual(h.calls, [], 'Transient overlays never change the saved wide-screen preference');
});

test('project header opt-in preserves non-viewer WEB geometry and the MOBILE dock', () => {
  for (const collapsed of [false, true]) {
    const nonViewer = harness({ collapsed }).render({ viewedProfile: profile('other') });
    const aside = nodes(nonViewer).find(node => node.type === 'aside');
    assert.equal(aside.props['data-project-viewer-sidebar'], undefined);
    assert.equal(aside.props.style.width, collapsed ? '52px' : '330px');
    const mobile = harness({ presentation: 'mobile', collapsed });
    const before = mobile.render({ viewedProfile: profile('other') });
    const after = mobile.render({ projectViewer: true, viewedProfile: profile('other') });
    const describe = tree => controls(tree).map(node => [node.type, label(node), node.props.href, node.props.className, node.props['aria-current']]);
    assert.deepEqual(describe(after), describe(before));
    assert.equal(named(after, 'Profile').props.href, '/p/owner');
    assert.equal(nodes(after).some(node => node.props['data-project-viewer-sidebar'] !== undefined || node.type === 'creator-avatar'), false);
  }
});

test('WEB sidebar renders one linked portals heading and preserves Add portal in either header mode', () => {
  for (const [creator, owner, heading] of [
    [profile('owner'), true, 'My Portals'], [profile('other'), false, "Other creator's Portals"],
    [{ ...profile('other'), name: 'James' }, false, "James' Portals"],
  ]) {
    const h = harness(), context = { viewedProfile: creator, isOwnerMode: owner };
    const tree = h.render(context), header = nodes(tree).find(node => node.props.className?.split(' ').includes('global-control-header'));
    const headings = nodes(tree).filter(node => node.props.className?.split(' ').includes('desktop-portals-heading'));
    assert.equal(headings.length, 1); assert.equal(headings[0].props.children, heading);
    assert.equal(controls(header).find(node => node.props.className?.split(' ').includes('desktop-portals-heading')).props.href, `/p/${creator.id}`);
    assert.equal(nodes(tree).some(node => node.props.children === 'Portalink Networks'), false);
    assert.equal(Boolean(named(header, 'Add portal')), owner);
    assert.equal(controls(tree).filter(node => label(node) === 'Add portal').length, owner ? 1 : 0);
    const viewer = h.render({ ...context, projectViewer: true });
    const viewerHeader = nodes(viewer).find(node => node.props['data-project-viewer-sidebar-header'] !== undefined);
    assert.equal(nodes(viewerHeader).some(node => node.type === 'h2'), false);
    assert.equal(controls(viewerHeader).find(node => node.props['data-project-viewer-profile'] !== undefined).props.href, `/p/${creator.id}`);
    assert.deepEqual(nodes(viewer).filter(node => node.props.className?.split(' ').includes('desktop-portals-heading')).map(node => node.props.children), [heading]);
    assert.equal(Boolean(named(viewerHeader, 'Add portal')), owner);
    assert.equal(controls(viewer).filter(node => label(node) === 'Add portal').length, owner ? 1 : 0);
  }
});

test('the moved owner Add portal control opens and dismisses the existing dialog in both desktop header layouts', () => {
  for (const projectViewer of [false, true]) {
    const h = harness({ stateful: true }), context = { projectViewer, viewedProfile: profile('owner'), isOwnerMode: true };
    named(h.render(context), 'Add portal').props.onClick();
    const dialog = nodes(h.render(context)).find(node => node.type === 'new-category-dialog');
    assert.ok(dialog); assert.equal(dialog.props.itemName, 'portal');
    dialog.props.onCancel();
    assert.equal(nodes(h.render(context)).some(node => node.type === 'new-category-dialog'), false);
    assert.deepEqual(h.calls, [], 'Opening and cancelling the existing dialog does not navigate or persist data');
  }
});

test('all WEB global pages hide cached profile portals, structural controls and resizing without changing the saved preference', () => {
  for (const collapsed of [false, true]) for (const creatorId of ['owner', 'other']) for (const [page, , flags] of globalPages) {
    const h = harness({ collapsed });
    const creator = profile(creatorId), context = { hasProfileContext: false, viewedProfile: creator, isOwnerMode: creatorId === 'owner', ...flags };
    let tree = h.render(context);
    const aside = nodes(tree).find(node => node.type === 'aside');
    assert.equal(aside.props.style.width, '52px', page);
    assert.equal(main(tree).props['data-global-navigation'], '');
    assert.equal(main(tree).props['data-explore-navigation'], undefined);
    assert.equal(nodes(tree).some(node => node.props.className?.split(' ').includes('global-control-header')), false);
    assert.equal(nodes(tree).some(node => node.props['aria-label'] === 'Navigation and work' || node.type === 'resize-handle'), false);
    assert.equal(nodes(tree).some(node => node.props['aria-label'] === `${creator.name} profile navigation`), false);
    assert.equal(named(tree, 'Show sidebar'), undefined); assert.equal(named(tree, 'Hide sidebar'), undefined);
    assert.equal(named(tree, 'Add portal'), undefined);
    if (page === 'Explore') assert.equal(named(tree, 'Open Home').props['aria-current'], 'page');
    assert.equal(named(tree, 'Open your profile').props.href, '/p/owner');
    assert.equal(named(tree, 'Open Saved').props.href, '/saved'); assert.equal(named(tree, 'Open Studio').props.href, '/studio');
    assert.equal(named(tree, 'Upload project').type, 'button');
    assert.deepEqual(h.calls, [], `${page} must not persist a collapse preference`);
    named(tree, 'Upload project').props.onClick(); assert.deepEqual(h.calls, ['upload']);
    tree = h.render({ ...context, liveShow: 'Fictional live session' });
    assert.ok(named(tree, 'Leave live session: Fictional live session'));
    assert.equal(named(tree, 'Show sidebar'), undefined);
  }
});

test('WEB profile, portal, project, people and collaboration contexts retain the explicit open or closed profile panel', () => {
  for (const collapsed of [false, true]) for (const creatorId of ['owner', 'other']) for (const kind of ['profile', 'category', 'project', 'activity', 'collaboration']) {
    const h = harness({ collapsed }), creator = profile(creatorId);
    const tree = h.render({ hasProfileContext: true, viewedProfile: creator, isOwnerMode: creatorId === 'owner',
      isProfileActive: creatorId === 'owner' && kind === 'profile', activeCategoryId: ['category', 'project'].includes(kind) ? 'portal-a' : null });
    assert.equal(main(tree).props['data-global-navigation'], undefined);
    assert.equal(Boolean(named(tree, 'Show sidebar')), collapsed);
    assert.equal(Boolean(named(tree, 'Hide sidebar')), !collapsed);
    assert.equal(nodes(tree).some(node => node.props['aria-label'] === 'Navigation and work'), !collapsed);
    assert.equal(nodes(tree).some(node => node.props['aria-label'] === `${creator.name} profile navigation`), !collapsed);
    assert.equal(nodes(tree).some(node => node.type === 'resize-handle'), !collapsed);
    assert.equal(Boolean(named(tree, 'Add portal')), !collapsed && creatorId === 'owner');
    assert.equal(nodes(tree).find(node => node.type === 'aside').props.style?.width, collapsed ? '52px' : '330px');
    assert.equal(controls(tree).filter(node => label(node) === 'Upload project').length, 1);
    assert.deepEqual(h.calls, [], `${kind} restores the saved preference without a route-driven write`);
  }
});

test('MOBILE Explore keeps its existing navigation dock for either saved desktop preference', () => {
  for (const collapsed of [false, true]) {
    const h = harness({ collapsed, presentation: 'mobile', pathname: '/' });
    const tree = h.render({ isHomeActive: true });
    assert.deepEqual(controls(tree).map(label), ['Explore', 'Messages', 'Portal search', 'Studio', 'Profile']);
    assert.equal(named(tree, 'Explore').props['aria-current'], 'page');
    assert.equal(main(tree), undefined);
    assert.equal(nodes(tree).some(node => node.type === 'aside' || node.props['data-global-navigation'] !== undefined || node.props['data-explore-navigation'] !== undefined), false);
    assert.deepEqual(h.calls, []);
  }
});

test('signed-out WEB keeps unavailable slots in their categories without exposing personal destination links', () => {
  for (const collapsed of [false, true]) {
    const h = harness({ collapsed, authenticated: false }), tree = h.render({ isInsightsActive: true, isActivityActive: true, isStudioActive: true, isPortalSearchActive: true });
    assert.deepEqual(controls(group(tree, 'Explore')).map(label), ['Open Home', 'Studio unavailable', 'Open Globe search', 'Search accounts']);
    assert.deepEqual(controls(group(tree, 'Work')).map(label), ['Open Saved', 'Portals unavailable']);
    assert.deepEqual(controls(group(tree, 'Connect')).map(label), ['Open messages', 'Open your profile']);
    for (const name of ['Portals unavailable', 'Studio unavailable']) {
      assert.equal(named(tree, name).props.disabled, true);
      assert.equal(named(tree, name).props.onClick, undefined);
      assert.equal(named(tree, name).props['aria-current'], undefined);
    }
    assert.equal(named(tree, 'Open Insights'), undefined); assert.equal(named(tree, 'Open Activity'), undefined);
    assert.equal(named(tree, 'Open Studio'), undefined); assert.equal(named(tree, 'Open Portal search'), undefined);
    assert.equal(named(tree, 'Upload project'), undefined);
    assert.deepEqual(controls(group(tree, 'Preferences')).map(label), ['Open settings', 'Switch to dark appearance']);
    assert.equal(controls(tree).filter(node => label(node) === 'Portals unavailable').length, 1);
    assert.equal(controls(tree).filter(node => label(node) === 'Studio unavailable').length, 1);
  }
});

test('the WEB swap preserves collapse and existing Home, world, search, messages and profile behavior', () => {
  const h = harness(), props = { profileHref: undefined, viewedProfile: profile('owner') };
  let tree = h.render(props);
  named(tree, 'Hide sidebar').props.onClick(); tree = h.render(props);
  assert.ok(main(tree));
  assert.equal(named(main(tree), 'Show sidebar'), undefined, 'The structural toggle stays outside the destination rail');
  named(tree, 'Show sidebar').props.onClick(); tree = h.render(props);
  assert.ok(main(tree));
  assert.equal(named(main(tree), 'Hide sidebar'), undefined);
  for (const target of ['Open Home', 'Open Globe search', 'Search accounts', 'Open messages', 'Open your profile']) named(tree, target).props.onClick();
  assert.deepEqual(h.calls, [['collapsed', true], ['collapsed', false], ['navigate', 'Today'], 'world', 'search', ['messages'], 'profile']);
});

test('MOBILE renders its actual five-destination dock without WEB personal links or footer controls', () => {
  for (const authenticated of [true, false]) for (const collapsed of [true, false]) for (const hasProfileContext of [true, false]) {
    const h = harness({ presentation: 'mobile', authenticated, collapsed });
    const tree = h.render({ hasProfileContext, isInsightsActive: true, isActivityActive: true, isStudioActive: true, isPortalSearchActive: true, isProfileActive: true });
    const items = controls(tree);
    assert.deepEqual(items.map(label), ['Explore', 'Messages', 'Portal search', 'Studio', 'Profile']);
    assert.equal(items[0].props.href, '/'); assert.equal(items[2].props.href, '/portal-search'); assert.equal(items[3].props.href, '/studio'); assert.equal(items[4].props.href, '/p/owner');
    assert.equal(items[4].props['aria-current'], 'page');
    assert.equal(items[2].type, 'a'); assert.equal(items[2].props.title, 'Portal search');
    assert.equal(items[2].props.onClick, undefined);
    const icon = nodes(items[2]).find(node => node.type === 'interface-icon');
    assert.equal(icon.props.icon, 'portal-ring-icon'); assert.equal(icon.props.weight, 'medium');
    assert.equal(footer(tree), undefined); assert.equal(main(tree), undefined);
    assert.equal(nodes(tree).some(node => node.props.className?.split(' ').includes('sidebar-tools-rail')), false);
    assert.equal(nodes(tree).some(node => node.type === 'aside'), false);
    items[1].props.onClick();
    assert.deepEqual(h.calls, [['messages', undefined, true]], 'The dock retains its existing fromDock context');
    const profileControl = named(h.render({ profileHref: undefined }), 'Profile'); profileControl.props.onClick();
    assert.equal(h.calls.at(-1), 'profile');
    assert.equal(h.dockCalls.at(-1)[0], true);
  }
});

test('MOBILE portal-search location selects only its center link and keeps native navigation', () => {
  for (const collapsed of [true, false]) {
    const h = harness({ presentation: 'mobile', collapsed, pathname: '/portal-search' });
    const tree = h.render({ isPortalSearchActive: true, isProfileActive: false });
    const items = controls(tree);
    assert.deepEqual(items.filter(node => node.props['aria-current'] === 'page').map(label), ['Portal search']);
    assert.equal(named(tree, 'Profile').props.href, '/p/owner');
    assert.equal(named(tree, 'Portal search').props.href, '/portal-search');
    assert.equal(named(tree, 'Portal search').props.onClick, undefined);
    assert.equal(named(tree, 'Explore').props['aria-current'], undefined);
    assert.deepEqual(h.calls, [], 'Portal search must not fall back to a profile action');
    assert.equal(footer(tree), undefined);
  }
});

test('Portal search works without a profile href while WEB destinations remain unchanged', () => {
  const mobile = harness({ presentation: 'mobile' });
  const tree = mobile.render({ profileHref: undefined });
  assert.equal(named(tree, 'Portal search').props['aria-current'], undefined);
  assert.equal(named(tree, 'Portal search').props.href, '/portal-search');
  assert.equal(named(tree, 'Portal search').props.onClick, undefined);
  assert.equal(named(tree, 'Profile').type, 'button');
  assert.deepEqual(mobile.calls, []);
  for (const collapsed of [true, false]) {
    const web = harness({ presentation: 'web', collapsed });
    const webTree = web.render();
    assert.equal(named(main(webTree), 'Open Portal search').props.href, '/portal-search');
    assert.equal(named(main(webTree), 'Open your profile').props.href, '/p/owner');
    assert.equal(named(main(webTree), 'Open Portal search').props.onClick, undefined);
    assert.deepEqual(web.calls, []);
  }
});


test('WEB tools use only their own active flags in either sidebar size', () => {
  for (const collapsed of [false, true]) for (const [flag, selected, href] of [
    ['isStudioActive', 'Open Studio', '/studio'], ['isActivityActive', 'Open Activity', '/notifications'],
  ]) {
    const tree = harness({ collapsed }).render({ [flag]: true });
    const selectedItems = controls(main(tree)).filter(node => node.props['aria-current'] === 'page');
    assert.deepEqual(selectedItems.map(label), [selected]);
    assert.equal(selectedItems[0].props.href, href);
    assert.match(selectedItems[0].props.className, /surface-selected|font-semibold/);
    assert.ok(controls(group(tree, 'Explore')).every(node => node.props['aria-current'] === undefined), 'Workspace routes cannot select an exploration destination');
    assert.equal(controls(tree).filter(node => label(node) === selected).length, 1);
  }
});


test('App grants sidebar context only to a readable ready profile route, including retained readers and actionable missing projects', () => {
  for (const creatorId of ['owner', 'other']) {
    const cached = profile(creatorId);
    for (const [, kind] of globalPages) {
      assert.equal(profileContext({ kind }, { profile: cached }), false, `${kind} cannot inherit a cached creator`);
    }
    for (const kind of ['profile', 'category', 'project', 'activity', 'collaboration']) {
      const route = { kind, profileId: creatorId };
      assert.equal(profileContext(route, { profile: cached }), true, `${kind} retains creator navigation`);
      assert.equal(profileContext(route, { profile: cached, readable: false }), false, `${kind} cannot expose denied context`);
      assert.equal(profileContext(route, { profile: cached, accessPending: true }), false, `${kind} waits for private access resolution`);
      assert.equal(profileContext(route, { profile: null }), false);
      assert.equal(profileContext(route, { profile: cached, status: 'loading' }), false);
    }
    assert.equal(profileContext({ kind: 'profile', profileId: creatorId }, { profile: cached, status: 'loading', ownerRefreshing: true }), true);
    assert.equal(profileContext({ kind: 'project', profileId: creatorId }, { profile: cached, status: 'loading', retainedReader: true }), true);
    assert.equal(profileContext({ kind: 'project', profileId: creatorId, projectId: 'missing' }, { profile: cached, routeError: true }), true,
      'A readable creator keeps navigation when an individual project is missing');
  }
});

test('actual saved sidebar choice survives profile to Messages to Studio and back, and reloads without route-driven writes', () => {
  for (const initiallyCollapsed of [false, true]) for (const creatorId of ['owner', 'other']) {
    const storage = new Map([[SIDEBAR_PREFERENCE_KEY, String(initiallyCollapsed)]]);
    let preference = persistedPreference(storage);
    const h = harness(), changes = [], creator = profile(creatorId);
    const render = kind => {
      const choice = preference.render();
      return h.render({ hasProfileContext: profileContext({ kind, profileId: creatorId }, { profile: creator }), viewedProfile: creator,
        isOwnerMode: creatorId === 'owner', isCollapsed: choice.collapsed,
        onCollapsedChange: value => { changes.push(value); choice.change(value); } });
    };
    const assertPanel = (tree, collapsed) => {
      assert.equal(Boolean(named(tree, 'Show sidebar')), collapsed);
      assert.equal(Boolean(named(tree, 'Hide sidebar')), !collapsed);
      assert.equal(nodes(tree).some(node => node.props['aria-label'] === `${creator.name} profile navigation`), !collapsed);
    };
    assertPanel(render('profile'), initiallyCollapsed);
    assert.equal(preference.writes.length, 1, 'The existing mount effect records its initial choice once');
    for (const kind of ['messages', 'studio']) {
      const tree = render(kind);
      assert.equal(main(tree).props['data-global-navigation'], '');
      assert.equal(named(tree, 'Show sidebar'), undefined); assert.equal(named(tree, 'Hide sidebar'), undefined);
    }
    let tree = render('profile');
    assertPanel(tree, initiallyCollapsed);
    assert.deepEqual(changes, []); assert.equal(preference.writes.length, 1);
    named(tree, initiallyCollapsed ? 'Show sidebar' : 'Hide sidebar').props.onClick();
    tree = render('profile'); assertPanel(tree, !initiallyCollapsed);
    assert.deepEqual(changes, [!initiallyCollapsed]);
    assert.equal(storage.get(SIDEBAR_PREFERENCE_KEY), String(!initiallyCollapsed));
    assert.equal(preference.writes.length, 2, 'Only the explicit toggle adds a preference write');
    for (const kind of ['messages', 'studio', 'profile']) tree = render(kind);
    assertPanel(tree, !initiallyCollapsed); assert.equal(preference.writes.length, 2);
    preference = persistedPreference(storage);
    assertPanel(render('profile'), !initiallyCollapsed);
    assert.equal(preference.writes.length, 1, 'Reload reads the last deliberate choice before its first panel render');
    assert.deepEqual(changes, [!initiallyCollapsed]);
  }
});


test('Sidebar owner actions wait for the confirmed matching account while keeping My Portals identity', () => {
  for (const state of [
    { phase: 'initializing', isInitializing: true },
    { phase: 'signing-out' },
    { isAuthenticated: false },
    { viewerProfileId: null },
    { viewerProfileId: 'another-owner' },
  ]) {
    const h = harness({ auth: state }), tree = h.render({ viewedProfile: profile('owner'), isOwnerMode: true, projectViewer: true });
    assert.equal(named(tree, 'Add portal'), undefined);
    assert.equal(nodes(tree).some(node => node.type === 'reorder-group'), false);
    const heading = nodes(tree).find(node => node.props.className?.split(' ').includes('desktop-portals-heading'));
    assert.equal(heading.props.children, 'My Portals');
  }
  const ready = harness().render({ viewedProfile: profile('owner'), isOwnerMode: true });
  assert.ok(named(ready, 'Add portal')); assert.ok(nodes(ready).some(node => node.type === 'reorder-group'));
});
