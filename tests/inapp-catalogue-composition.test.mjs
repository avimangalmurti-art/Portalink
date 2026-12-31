import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const placeholder = new Proxy({}, { get: (_, key) => key });
const { contextActions } = sourceModule('src/presentation/mobile/contextActions.ts', { 'lucide-react': placeholder });
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const one = (tree, type) => nodes(tree).find(node => node.type === type);
const { CatalogueProjectGrid } = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
  react: { ...React, useEffect() {}, useRef: current => ({ current }), useState: initial => [initial, () => {}] },
  'react-dom': { flushSync: run => run() },
  './JustifiedImageWall': { JustifiedImageWall: 'fixed-wall' },
  '../../presentation/usePresentation': { usePresentation: () => 'web' },
  '../../utils/pinchGesture': sourceModule('src/utils/pinchGesture.ts'),
  './catalogueGridGesture': { createCatalogueGridGesture() { assert.fail('Composition fixtures do not activate desktop gestures.'); } },
  './ProjectPageBrowsingContext': { captureCatalogueDensityAnchor: () => null, restoreCatalogueDensityAnchor: () => () => {} },
});

// The real page makes its capability/gating decisions; children and services
// are inert. DOM geometry and the common component's gestures have separate QA.
function fixture(options = {}) {
  const state = { presentation: 'web', role: 'owner', active: true, view: 'portfolio', search: new URLSearchParams(), ...options };
  const slots = [], calls = [], densityCalls = [], zoomCalls = [], scrollCalls = [];
  let cursor = 0;
  const react = { ...React,
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useId: () => 'profile-menu', useMemo: create => create(), useCallback: callback => callback, useEffect() {},
  };
  const profile = { id: 'creator', name: 'Creator Name', location: 'City', avatar: '/saved-avatar.webp', projectGridColumns: 5,
    categories: [{ id: 'portal', label: 'Art', iconName: 'globe' }], stats: [], isPrivate: false, links: [], socialLinks: {},
    projects: [{ id: 'project-a', title: 'First work', cover: '/work-a.webp', categoryId: 'portal' }, { id: 'project-b', title: 'Second work', cover: '/work-b.webp', categoryId: 'portal' }] };
  const density = { columns: 5, setColumns: value => { density.columns = value; calls.push(['save-density', value]); }, saveError: null, retry: () => calls.push(['retry-density']) };
  const projectOrder = { order: profile.projects.map(p => p.id), reset: () => calls.push(['reset-order']), dismissError() {}, isSaving: false,
    move: (...args) => calls.push(['move', ...args]), moveByOffset: (...args) => calls.push(['move-offset', ...args]), commit: async () => true };
  let currentActions;
  const imports = new Proxy({}, { has: () => true, get: (_, name) => {
    if (name === 'react') return react;
    if (name === 'react-dom') return { flushSync: callback => callback() };
    if (name === 'react-router-dom') return { useSearchParams: () => [state.search, update => { state.search = update(state.search); }], useLocation: () => ({ state: null }), useNavigate: () => (...args) => calls.push(['navigate', ...args]) };
    if (name === 'lucide-react') return placeholder;
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/publicOrigin')) return { PUBLIC_ORIGIN: 'https://portalinknetworks.com' };
    if (name.endsWith('/routes')) return { buildPath: (kind, values = {}) => kind === 'sharedProfile' ? `/share/${values.profileId}` : `/p/${values.profileId ?? ''}` };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => state.presentation };
    if (name.endsWith('/MobileBackNavigation')) return { ScreenBack: 'ScreenBack', useMobileScreenActive: () => state.active };
    if (name.endsWith('/viewer')) return { canAuthor: role => role === 'owner', needsAccount: role => role === 'guest' };
    if (name.endsWith('/AuthContext')) return { useAuth: () => ({ user: { id: 'account' }, viewerProfileId: state.role === 'owner' ? profile.id : 'other', isAuthenticated: state.role !== 'guest' }) };
    if (name.endsWith('/ServicesContext')) return { useServices: () => ({ profiles: {} }) };
    if (name.endsWith('/useJourneySelection')) return { useJourneySelection: () => ({ view: state.view, select: view => { state.view = view; } }) };
    if (name.endsWith('/useProfileConnections')) return { useProfileConnections: () => ({ counts: {}, items: [], loading: false, error: null, nextOffset: null }) };
    if (name.endsWith('/useFollowRequests')) return { useFollowRequests: () => ({ count: 0, requests: [] }) };
    if (name.endsWith('/useProfileModeration')) return { useProfileModeration: () => ({ dialog: null, blocked: false, canBlock: false, canReport: false }) };
    if (name.endsWith('/useProjectManagement')) return { useProjectManagement: () => ({ editor: { projectId: null } }) };
    if (name.endsWith('/useProfileProjectOrder')) return { useProfileProjectOrder: () => projectOrder };
    if (name.endsWith('/useProjectGridDensity')) return { useProjectGridDensity: (...args) => { densityCalls.push(args); return density; } };
    if (name.endsWith('/useCatalogueHeaderScroll')) return { useCatalogueHeaderScroll: options => { scrollCalls.push(options); return { prepareViewChange:() => calls.push(['prepare-view']), onScrollToTop:() => calls.push(['scroll-top']) }; } };
    if (name.endsWith('/useCatalogueZoom')) return { useCatalogueZoom: options => { zoomCalls.push(options); return { columns: options.columns, choose: options.onCommit }; } };
    if (name.endsWith('/profileLinks')) return { resolveProfileLinks: () => [{ action: 'bio', label: 'Bio', href: '' }, { action: 'collaboration', label: 'Audio', href: '' }] };
    if (name.endsWith('/projectPresentation')) return { getProjectAspectRatio: () => 1 };
    if (name.endsWith('/useMenuFocus')) return { useMenuFocus: () => ({ onTriggerKeyDown() {} }) };
    if (name.endsWith('/useDialogViewport')) return { useDialogViewport: () => react.useRef(null) };
    if (name.endsWith('/useMobilePortalPopupSize')) return { useMobilePortalPopupSize() {} };
    if (name.endsWith('/useReorderOutsideTap')) return { useReorderOutsideTap() {} };
    if (name.endsWith('/MobileContextActions')) return { MobileContextButton: 'MobileContextButton', useMobileScreenActions: model => { currentActions = model; }, useMobileContextPress: () => ({}) };
    if (name.endsWith('/contextActions')) return { contextActions };
    if (name.endsWith('/lazyWithMobileRecovery')) return { lazyWithMobileRecovery: () => 'LazyDialog' };
    if (name.endsWith('/DeferredSurfaceOwner')) return { DeferredSurfaceOwnerContext: React.createContext({}) };
    return placeholder;
  } });
  const { UserProfilePage } = sourceModule('src/components/UserProfilePage.tsx', imports, { window: { location: { origin: 'https://portalinknetworks.com' } } });
  return { state, profile, calls, density, densityCalls, zoomCalls, scrollCalls, projectOrder,
    action(id) { return [...currentActions.primary, ...currentActions.groups.flat()].find(action => action.id === id); },
    render(extra = {}) { cursor = 0; return UserProfilePage({ profile, viewerRole: state.role, isSharedView: state.shared,
      mobileContent: state.mobileContent, mobilePortalsView: React.createElement('portals'), onBack: () => calls.push(['back']),
      onOpenProject: (...args) => calls.push(['open-project', ...args]), onEditProfile: () => calls.push(['edit-profile']), onPublishProject: () => calls.push(['publish-project']),
      onMessage: () => calls.push(['message']), follow: { isFollowing: false, isRequested: false, isResolving: false, isPending: false, resolveError: null, onToggle: () => calls.push(['follow']) }, ...extra }); },
  };
}

test('in-app WEB shares a header and five-column default with local zoom and no owner density writer', () => {
  const h = fixture(); h.profile.projectGridColumns = 13; h.density.columns = 13;
  const tree = h.render(), header = one(tree, 'CatalogueProfileHeader'), grid = one(tree, 'CatalogueProjectGrid');
  assert.ok(header); assert.ok(grid);
  assert.equal(header.props.profile.name, h.profile.name); assert.equal(header.props.profile.avatar, h.profile.avatar);
  assert.equal(header.props.links.props.profileAudio.editable, true);
  assert.equal(header.props.zoom, undefined); assert.equal(grid.props.zoom, undefined);
  assert.equal(h.zoomCalls.length, 0);
  const wall = one(CatalogueProjectGrid(grid.props), 'fixed-wall');
  assert.equal(wall.props.columns, 5);
  assert.equal(wall.props.fitColumns(13, 1284), 13, 'The desktop wall can fit the full local viewer range');
  assert.equal(wall.props.allowZoom, false); assert.equal(wall.props.allowLayoutControls, false);
  const densityCall = h.densityCalls.at(-1);
  assert.equal(densityCall[0], h.profile); assert.equal(densityCall[1], false); assert.equal(densityCall[2], 'profile');
  assert.equal(densityCall.length, 3);
  assert.equal(one(tree, 'DesktopProfileHeader'), undefined);
  assert.equal(one(tree, 'DensitySeparator'), undefined);
  assert.equal(one(tree, 'PlatformGrid'), undefined);
  assert.equal(h.calls.length, 0, 'Rendering does not write the density or profile');
  assert.equal(grid.props.items[0].content.props.children.props.cataloguePreview, true);
  assert.equal(grid.props.items[0].content.props.children.props.showEngagementMetrics, false);
  grid.props.items[0].content.props.children.props.onOpen();
  assert.deepEqual(h.calls.at(-1), ['open-project', 'project-a', 'portal']);
});

test('owner Profile options keeps the existing menu model, references and editing actions', async () => {
  const h = fixture(), header = one(h.render(), 'CatalogueProfileHeader');
  assert.equal(header.props.actions.props['aria-label'], 'Profile options');
  assert.equal(header.props.actions.props['aria-haspopup'], 'menu');
  assert.ok(header.props.actions.ref);
  header.props.actions.props.onClick();
  const menu = one(h.render(), 'ProfileActionsMenu'); assert.ok(menu);
  assert.equal(menu.props.triggerRef, header.props.actions.ref);
  const edit = [...menu.props.model.primary, ...menu.props.model.groups.flat()].find(action => action.id === 'editProfile');
  await menu.props.onAction(edit);
  assert.deepEqual(h.calls.at(-1), ['edit-profile']);
});

test('the in-app WEB header reads the canonical saved banner for owners and visitors', () => {
  for (const role of ['owner', 'visitor', 'guest']) {
    const h = fixture({ role });
    assert.equal(one(h.render(), 'CatalogueProfileHeader').props.bannerSrc, undefined);
    h.profile.bannerUrl = '/saved-banner.webp';
    assert.equal(one(h.render(), 'CatalogueProfileHeader').props.bannerSrc, '/saved-banner.webp');
    h.profile.bannerUrl = '/replacement-banner.webp';
    h.profile.bannerPosition = { x: 0.25, y: 0.7, zoom: 1.8 };
    assert.equal(one(h.render(), 'CatalogueProfileHeader').props.bannerSrc, '/replacement-banner.webp');
    assert.equal(one(h.render(), 'CatalogueProfileHeader').props.bannerPosition, h.profile.bannerPosition);
    h.profile.bannerUrl = null;
    assert.equal(one(h.render(), 'CatalogueProfileHeader').props.bannerSrc, undefined);
  }
});

test('WEB reorder retains existing moves without restoring removed catalogue zoom gestures', () => {
  const h = fixture(); h.render();
  h.action('reorder').run();
  const tree = h.render(), grid = one(tree, 'CatalogueProjectGrid');
  assert.equal(grid.props.zoom, undefined); assert.equal(h.zoomCalls.length, 0);
  assert.equal(grid.props.reorderMode.enabled, true);
  assert.equal(grid.props.reorderMode.onMove, h.projectOrder.move);
  assert.equal(grid.props.reorderMode.onMoveByOffset, h.projectOrder.moveByOffset);
  assert.equal(one(tree, 'CatalogueProfileHeader').props.zoom, undefined);
});

test('visitor Back, follow, save and read-only audio remain outside owner actions', () => {
  const h = fixture({ role: 'visitor' }), tree = h.render(), header = one(tree, 'CatalogueProfileHeader');
  assert.equal(header.props.leadingActions.props['aria-label'], 'Back to previous screen');
  header.props.leadingActions.props.onClick(); assert.deepEqual(h.calls.at(-1), ['back']);
  const actions = nodes(header.props.actions);
  const follow = actions.find(node => node.props['data-profile-follow'] !== undefined);
  follow.props.onClick(); assert.deepEqual(h.calls.at(-1), ['follow']);
  assert.ok(actions.find(node => node.type === 'CreatorSaveButton'));
  assert.equal(header.props.links.props.profileAudio.editable, false);
  assert.equal(actions.some(node => node.props['aria-label'] === 'Profile options'), false);
  assert.equal(h.densityCalls.at(-1)[1], false);
});

test('WEB Timeline and inactive readers keep their navigation and ownership without a zoom slot', () => {
  const h = fixture(); const header = one(h.render(), 'CatalogueProfileHeader');
  header.props.navigation.props.onChange('journey');
  assert.equal(one(h.render(), 'CatalogueProfileHeader').props.navigation.props.view, 'journey');
  assert.equal(one(h.render(), 'CatalogueProfileHeader').props.zoom, undefined);
  h.state.view = 'portfolio'; h.state.active = false;
  assert.equal(one(h.render(), 'CatalogueProfileHeader').props.active, false);
  assert.equal(h.zoomCalls.length, 0);
});

test('WEB-only redesign preserves MOBILE and legacy/nested reader composition and density paths', () => {
  for (const options of [{ presentation: 'mobile' }, { shared: true }, { mobileContent: React.createElement('reader') }]) {
    const h = fixture(options), tree = h.render();
    assert.equal(one(tree, 'CatalogueProfileHeader'), undefined);
    assert.equal(one(tree, 'CatalogueProjectGrid'), undefined);
    assert.equal(h.densityCalls.at(-1).length, 3);
    assert.equal(h.zoomCalls.length, 0);
  }
});

test('shared scroll controller is active only for the live WEB profile and receives its single header ref', () => {
  for (const options of [{}, {role:'visitor'}, {active:false}, {presentation:'mobile'}, {shared:true}, {mobileContent:React.createElement('reader')}]) {
    const h = fixture(options), tree = h.render();
    const controller = h.scrollCalls.at(-1), header = one(tree, 'CatalogueProfileHeader');
    const enabled = options.active !== false && options.presentation !== 'mobile' && !options.shared && !options.mobileContent;
    assert.equal(controller.enabled, enabled);
    if (enabled) {
      assert.equal(header.props.scrollRef, controller.headerRef);
      header.props.onScrollToTop(); assert.deepEqual(h.calls.at(-1), ['scroll-top']);
      header.props.navigation.props.onChange('journey');
      assert.ok(h.calls.some(call => call[0] === 'prepare-view'));
    }
  }
});
