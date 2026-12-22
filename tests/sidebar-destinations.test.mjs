import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import * as icons from 'lucide-react';
import { sourceModule } from './helpers/source-module.mjs';

const routes = sourceModule('src/app/routes.ts', { '../components/navigation': { navigationDestinations: [] } });

// Execute the actual Sidebar, its local tile components, and the actual MOBILE
// dock. State and unrelated UI boundaries cannot reach accounts or a backend.
function harness({ collapsed = false, authenticated = true, presentation = 'web', theme = 'light', pathname = '/p/owner' } = {}) {
  const calls = [], dockCalls = [];
  const react = { ...React, useEffect() {}, useMemo: factory => factory(), useCallback: callback => callback,
    useRef: initial => ({ current: initial }),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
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
    react, 'react-router-dom': router, 'lucide-react': icons,
    '../features/profile/portalHierarchy': sourceModule('src/features/profile/portalHierarchy.ts'),
    'framer-motion': { Reorder: { Group: 'reorder-group', Item: 'reorder-item' }, useDragControls: () => ({ start() {} }), useReducedMotion: () => true },
    './ui/SavedChangeNotice': { SavedChangeNotice: 'saved-notice' },
    '../presentation/mobile/MobileNavigation': { MobileNavigation },
    '../presentation/usePresentation': { usePresentation: () => presentation },
    '../hooks/useCompactNavigation': { useCompactNavigation: (value, change) => ({ collapsed: value, toggle: () => change(!value), closeCompact() {} }) },
    '../app/routes': routes,
    './profile/categoryIcons': { getCategoryIcon: () => 'category-icon' },
    './profile/PreviewCreatorName': { CatalogueRowName: 'catalogue-row-name' },
    './PortalRingIcon': { PortalRingIcon: 'portal-ring-icon' },
    './profile/NewCategoryDialog': { NewCategoryDialog: 'new-category-dialog' },
    './profile/CategoryOptionsMenu': { CategoryOptionsMenu: 'category-options-menu' },
    './ui/InterfaceIcon': ui,
    './ui/ResizablePanelHandle': { ResizablePanelHandle: 'resize-handle', useResizablePanelWidth: () => ({ width: 330, updateWidth() {}, commitWidth() {}, resetWidth() {} }) },
    '../utils/panelLayoutDefaults': { panelLayoutDefaults: { navigation: 330 } },
  });
  const props = {
    isHomeActive: false, isSearchActive: false, isPortalinkActive: false, isMessagesActive: false,
    isInsightsActive: false, isActivityActive: false, isSavedActive: false, isStudioActive: false, isPortalSearchActive: false, isProfileActive: false,
    accentColor: '#007aff', isAuthenticated: authenticated, isAuthActionPending: false,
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
  return { calls, dockCalls, render: overrides => Sidebar({ ...props, ...overrides }) };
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
      ['Open Saved', 'Open Insights', 'Open Studio', ...(collapsed ? [] : ['Upload project'])],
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

test('Upload project opens the upload flow once from the expanded WEB rail', () => {
  const h = harness();
  const upload = named(group(h.render(), 'Work'), 'Upload project');
  assert.equal(upload.type, 'button');
  assert.equal(upload.props.title, 'Upload project');
  assert.ok(nodes(upload).some(node => node.type === 'interface-icon' && node.props.icon === icons.PlusIcon));
  upload.props.onClick();
  assert.deepEqual(h.calls, ['upload']);
  assert.equal(named(h.render({ isCollapsed: true }), 'Upload project'), undefined);
});

test('WEB Explore hides profile context while retaining destinations and upload without changing the saved sidebar preference', () => {
  const profile = { id: 'owner', name: 'Owner', categories: [{ id: 'portal-a', label: 'Portal A', projects: [] }] };
  for (const collapsed of [false, true]) {
    const h = harness({ collapsed });
    const context = { viewedProfile: profile, isOwnerMode: true };
    let tree = h.render({ ...context, isHomeActive: true });
    const aside = nodes(tree).find(node => node.type === 'aside');
    assert.match(aside.props.className, /w-\[48px\]/);
    assert.equal(aside.props.style, undefined);
    assert.equal(main(tree).props['data-explore-navigation'], '');
    assert.equal(nodes(tree).some(node => node.props['aria-label'] === 'Navigation and work' || node.type === 'resize-handle'), false);
    assert.equal(named(tree, 'Expand sidebar'), undefined);
    assert.equal(named(tree, 'Collapse sidebar'), undefined);
    assert.equal(named(tree, 'Add portal'), undefined);
    assert.equal(named(tree, 'Open Home').props['aria-current'], 'page');
    assert.equal(named(tree, 'Open your profile').props.href, '/p/owner');
    assert.equal(named(tree, 'Open Saved').props.href, '/saved');
    assert.equal(named(tree, 'Open Studio').props.href, '/studio');
    assert.equal(named(tree, 'Upload project').type, 'button');
    assert.deepEqual(h.calls, [], 'Opening Explore does not persist a collapse preference');
    named(tree, 'Upload project').props.onClick();
    assert.deepEqual(h.calls, ['upload']);

    tree = h.render({ ...context, isHomeActive: false, isProfileActive: true });
    assert.equal(main(tree).props['data-explore-navigation'], undefined);
    assert.equal(Boolean(named(tree, 'Expand sidebar')), collapsed);
    assert.equal(Boolean(named(tree, 'Collapse sidebar')), !collapsed);
    assert.equal(nodes(tree).some(node => node.props['aria-label'] === 'Navigation and work'), !collapsed);
    assert.equal(nodes(tree).some(node => node.type === 'resize-handle'), !collapsed);
    assert.deepEqual(h.calls, ['upload'], 'Leaving Explore restores the existing preference without writing it');

    tree = h.render({ ...context, isHomeActive: true, liveShow: 'Fictional live session' });
    assert.ok(named(tree, 'Leave live session: Fictional live session'));
    assert.equal(named(tree, 'Expand sidebar'), undefined);
  }
});

test('MOBILE Explore keeps its existing navigation dock for either saved desktop preference', () => {
  for (const collapsed of [false, true]) {
    const h = harness({ collapsed, presentation: 'mobile', pathname: '/' });
    const tree = h.render({ isHomeActive: true });
    assert.deepEqual(controls(tree).map(label), ['Explore', 'Messages', 'Portal search', 'Studio', 'Profile']);
    assert.equal(named(tree, 'Explore').props['aria-current'], 'page');
    assert.equal(main(tree), undefined);
    assert.equal(nodes(tree).some(node => node.type === 'aside' || node.props['data-explore-navigation'] !== undefined), false);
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
  const h = harness(), props = { profileHref: undefined };
  let tree = h.render(props);
  named(tree, 'Collapse sidebar').props.onClick(); tree = h.render(props);
  assert.ok(main(tree));
  assert.equal(named(main(tree), 'Expand sidebar'), undefined, 'The structural toggle stays outside the destination rail');
  named(tree, 'Expand sidebar').props.onClick(); tree = h.render(props);
  assert.ok(main(tree));
  assert.equal(named(main(tree), 'Collapse sidebar'), undefined);
  for (const target of ['Open Home', 'Open Globe search', 'Search accounts', 'Open messages', 'Open your profile']) named(tree, target).props.onClick();
  assert.deepEqual(h.calls, [['collapsed', true], ['collapsed', false], ['navigate', 'Today'], 'world', 'search', ['messages'], 'profile']);
});

test('MOBILE renders its actual five-destination dock without WEB personal links or footer controls', () => {
  for (const authenticated of [true, false]) for (const collapsed of [true, false]) {
    const h = harness({ presentation: 'mobile', authenticated, collapsed });
    const tree = h.render({ isInsightsActive: true, isActivityActive: true, isStudioActive: true, isPortalSearchActive: true, isProfileActive: true });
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
