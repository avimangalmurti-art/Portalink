import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const icons = new Proxy({}, { get: (_, key) => key });
const contextActions = sourceModule('src/presentation/mobile/contextActions.ts', { 'lucide-react': icons });
const viewer = sourceModule('src/types/viewer.ts');
const journeyHelpers = sourceModule('src/features/journey/journey.ts');
const { JourneyToggle } = sourceModule('src/features/journey/JourneyToggle.tsx', { react: React, './journey.css': {} });
const { CatalogueProfileHeader } = sourceModule('src/components/profile/CatalogueProfileHeader.tsx', {
  react: { ...React, useCallback: callback => callback, useLayoutEffect() {}, useRef: current => ({ current }), useState: value => [value, () => {}] },
  'lucide-react': icons, './ProfileAvatar': { ProfileAvatar: 'ProfileAvatar' },
  './DesktopProfileHeader': { DesktopProfileHeader: 'DesktopProfileHeader' },
  './catalogue-profile-header.css': {}, '../../utils/imageCrop': sourceModule('src/utils/imageCrop.ts'),
});
function CatalogueProfileLinks(props) { return React.createElement('PlatformGrid', props); }
const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node) ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const plainNodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(plainNodes)] : [];
const hasClass = (node, name) => node.props.className?.split(' ').includes(name);

// Execute the real page, identity/stats and context-action registration. Child
// widgets, profile reads and the route/DOM host are inert boundaries; no account
// or backend is touched. Effects unrelated to these rendering contracts are
// covered by their existing lifecycle suites rather than simulated here.
function fixture(options = {}) {
  let cursor = 0, params = new URLSearchParams(options.search), presentation = options.presentation ?? 'mobile';
  let screenActive = options.screenActive ?? true;
  const slots = [], calls = [], registrations = new Map(), densityCalls = [], moderationOptions = [], pageModels = [];
  const context = { register: (id, value) => registrations.set(id, value), refresh() {}, open: () => calls.push('options'), opened: false, button: { current: null } };
  const react = { ...React,
    useState(initial) { const index = cursor++; const slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next; }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useId() { const index = cursor++; return (slots[index] ??= { value: `visitor-header-${index}` }).value; },
    useMemo: create => create(), useCallback: callback => callback, useEffect() {}, useLayoutEffect: effect => effect(), useContext: () => context,
  };
  const auth = { user: { id: 'viewer-account' }, viewerProfileId: 'viewer', isAuthenticated: options.viewerRole !== 'guest' };
  const serviceBoundary = { profiles: {}, messaging: {} };
  const moderation = { blocked: false, loadingBlock: false, loadError: null, pending: null, dialog: null, reason: '', error: null, success: null,
    openBlock: () => calls.push('block'), openReport: () => calls.push('report'), close: () => calls.push('close-moderation'), setReason: value => calls.push({ reason: value }),
    retryBlockState: () => calls.push('retry-block'), confirmBlock: async () => true, submitReport: async () => true, ...options.moderation };
  const router = { useLocation: () => ({ pathname: '/p/creator', search: params.toString() ? `?${params}` : '', state: null }), useNavigate: () => (target, settings) => calls.push({ target, settings }), useSearchParams: () => [params, (update, settings) => { params = typeof update === 'function' ? update(params) : update; calls.push({ search: params.toString(), settings }); }] };
  const mobileBack = { ScreenBack: 'ScreenBack', useMobileScreenActive: () => screenActive };
  const actions = sourceModule('src/presentation/mobile/MobileContextActions.tsx', {
    react, 'react-dom': { flushSync: callback => callback() }, 'react-router-dom': router, 'lucide-react': icons,
    './contextFocus': { focusMobileContextButton: () => null }, '../../contexts/AuthContext': { useAuth: () => auth },
    '../usePresentation': { usePresentation: () => presentation }, './MobileBackNavigation': mobileBack,
    '../../components/ui/InterfaceIcon': { InterfaceIcon: 'InterfaceIcon' }, '../../components/messages/MobileActionSheet': { MobileActionSheet: 'MobileActionSheet' },
    './contextActions': contextActions,
  }, { window: {}, setTimeout, clearTimeout });
  const journey = { view: options.journeyView ?? 'portfolio', select(view) { journey.view = view; } };
  const profile = { id: 'creator', name: 'Marco Lopez', location: 'Bakersfield, California, US', avatar: '/marco.webp', headline: 'Creator bio', projects: [], categories: [], links: [], socialLinks: {}, showJourney: options.showJourney ?? true, isPrivate: options.isPrivate ?? false };
  const density = { columns: 3, setColumns: value => densityCalls.push(value), previewColumns() {} };
  const management = { editor: { projectId: null, mode: null }, deletion: { projectId: null } };
  const imports = {};
  const source = ts.createSourceFile('UserProfilePage.tsx', readFileSync(new URL('../src/components/UserProfilePage.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const entry of source.statements.filter(ts.isImportDeclaration)) {
    const names = entry.importClause?.namedBindings;
    imports[entry.moduleSpecifier.text] = !entry.importClause ? {} : Object.fromEntries(ts.isNamedImports(names) ? names.elements.filter(name => !name.isTypeOnly).map(name => [name.name.text, name.name.text]) : []);
  }
  Object.assign(imports, {
    react, 'react-dom': { flushSync: callback => callback() }, 'react-router-dom': router, 'lucide-react': icons,
    '../features/citations/publicOrigin': { PUBLIC_ORIGIN: 'https://portalinknetworks.com' },
    '../presentation/usePresentation': { usePresentation: () => presentation }, '../presentation/mobile/MobileBackNavigation': mobileBack,
    '../presentation/mobile/MobileContextActions': actions, '../presentation/mobile/contextActions': { ...contextActions, contextActions(...args) { const model = contextActions.contextActions(...args); pageModels.push(model); return model; } },
    '../contexts/AuthContext': { useAuth: () => auth }, '../contexts/ServicesContext': { useServices: () => serviceBoundary },
    '../features/profile/useProfileModeration': { useProfileModeration(input) { moderationOptions.push(input); return { ...moderation, canBlock: input.enabled && (options.moderation?.canBlock ?? true), canReport: input.enabled && (options.moderation?.canReport ?? true) }; } },
    '../types/viewer': viewer, '../features/journey/journey': journeyHelpers,
    '../features/journey/useJourneySelection': { useJourneySelection: () => journey },
    '../features/profile/useProfileVisibility': { useProfileVisibility: () => ({ isPrivate: profile.isPrivate }) },
    '../features/follows/useFollowRequests': { useFollowRequests: () => ({ count: 0, requests: [] }) },
    '../features/follows/useProfileConnections': { useProfileConnections: () => ({ items: [], counts: options.connectionCounts ?? { followers: 1, following: 1 }, loading: false, error: null, nextOffset: null }) },
    './profile/useCatalogueHeaderScroll': { useCatalogueHeaderScroll: () => ({ prepareViewChange() {}, onScrollToTop() {} }) },
    '../features/profile/useProjectGridDensity': { useProjectGridDensity: () => density },
    './profile/CatalogueProfileHeader': { CatalogueProfileHeader },
    './profile/CatalogueProfileLinks': { CatalogueProfileLinks },
    '../features/profile/useProfileProjectOrder': { useProfileProjectOrder: () => ({ order: [], isSaving: false }) },
    '../features/projects/useProjectManagement': { useProjectManagement: () => management },
    '../features/profile/useReorderOutsideTap': { useReorderOutsideTap() {} },
    '../features/profile/profileLinks': { resolveProfileLinks: () => [] },
    '../presentation/mobile/useMobilePortalPopupSize': { useMobilePortalPopupSize() {} },
    '../hooks/useDialogViewport': { useDialogViewport: () => react.useRef(null) },
    '../hooks/useMenuFocus': { useMenuFocus: () => ({}) },
    './ui/lazyWithMobileRecovery': { lazyWithMobileRecovery: () => 'LazySurface' },
    './ui/DeferredSurfaceOwner': { DeferredSurfaceOwnerContext: React.createContext({}) },
    '../app/routes': { buildPath: (kind, values) => kind === 'sharedProfile' ? `/share/${values.profileId}` : kind === 'profile' ? `/p/${values.profileId}` : `/${kind}` },
  });
  const { UserProfilePage } = sourceModule('src/components/UserProfilePage.tsx', imports, { window: { history: { state: { idx: options.historyIndex ?? 0 } } } });
  const follow = { isFollowing: false, isRequested: false, isResolving: false, isPending: false, resolveError: null, mutationError: null, onToggle: () => calls.push('follow'), onRetry: () => calls.push('retry'), ...options.follow };
  const props = { profile, viewerRole: options.viewerRole ?? 'visitor', follow, isSharedView: options.isSharedView,
    mobilePortalsView: React.createElement('portals'), onBack: () => calls.push('back'), onOpenProject() {}, onMessage: () => calls.push('message'), onSignInRequest: () => calls.push('sign-in'), ...options.props };
  const nodes = node => {
    if (!React.isValidElement(node)) return [];
    const expand = ['ProfileIdentityAndLinks', 'ProfileStats', 'MobileContextButton', 'CatalogueProfileHeader', 'CatalogueProfileSurface', 'CatalogueProfileLinks'].includes(node.type?.name);
    return [node, ...(expand ? nodes(node.type(node.props)) : React.Children.toArray(node.props.children).flatMap(nodes))];
  };
  return { calls, registrations, densityCalls, profile, follow, journey, nodes, moderationOptions, serviceBoundary,
    get model() { return [...registrations.values()].find(Boolean)?.model ?? null; },
    get pageModel() { return pageModels.at(-1); },
    setActive: value => { screenActive = value; }, setPresentation: value => { presentation = value; },
    render(overrides = {}) { cursor = 0; return UserProfilePage({ ...props, ...overrides }); },
    all(overrides = {}) { return nodes(this.render(overrides)); },
  };
}

test('ordinary mobile visitor gets Back above identity, one collapsible relationship row and one inline screen-actions opener', () => {
  const h = fixture(), tree = h.render(), all = h.nodes(tree);
  assert.equal(tree.props['data-mobile-visitor-header'], '');
  const top = all.find(node => hasClass(node, 'mobile-profile-action-bar'));
  assert.ok(top);
  const leading = all.find(node => node.props['data-mobile-profile-leading-controls'] !== undefined);
  assert.equal(plainNodes(leading).find(node => hasClass(node, 'mobile-profile-action-bar')).props, top.props);
  assert.equal(plainNodes(top).filter(node => node.type === 'button').length, 1);
  assert.equal(plainNodes(top).find(node => node.type === 'button').props['aria-label'], 'Back to previous screen');
  assert.equal(plainNodes(top).some(node => node.props['data-profile-follow'] !== undefined || node.type === 'CreatorSaveButton'), false);
  const details = all.find(node => node.type === 'MobileProfileHeaderDetails');
  const row = React.Children.toArray(details.props.children)[0];
  assert.equal(hasClass(row, 'mobile-profile-relationship-row'), true, 'The relationship row collapses with the existing details region');
  assert.equal(plainNodes(row).filter(node => node.props['data-profile-follow'] !== undefined).length, 1);
  const bookmark = plainNodes(row).find(node => node.type === 'CreatorSaveButton');
  assert.equal(bookmark.props.profileId, h.profile.id);
  assert.equal(bookmark.props.registerScreenActions, false, 'Bookmark must not replace the profile’s screen model');
  const name = all.find(node => hasClass(node, 'profile-identity-name-row'));
  assert.equal(plainNodes(name).find(node => node.type === 'h1').props.children, h.profile.name);
  assert.equal(all.find(node => node.type === 'p' && node.props.title === h.profile.location).props.children, h.profile.location);
  assert.equal(all.filter(node => node.type === 'ProfileAvatar').length, 1);
  const inline = all.find(node => node.props['data-inline-screen-actions'] !== undefined);
  assert.ok(inline);
  const opener = h.nodes(inline).find(node => node.props['aria-label'] === 'Actions for this screen');
  assert.equal(opener.props['aria-haspopup'], 'dialog');
  opener.props.onClick();
  assert.deepEqual(h.calls, ['options']);
  assert.equal(h.model.kind, 'profile');
  assert.equal(h.model.title, h.profile.name);
  assert.equal(h.model.viewer.owner, false);
  assert.equal(all.some(node => hasClass(node, 'mobile-profile-summary')), false);
  assert.equal(all.some(node => node.type?.name === 'ProfileStats'), false, 'Visitor totals live in About rather than the header');
  assert.equal(all.filter(node => node.props['data-profile-visitor-actions'] !== undefined).length, 1);
});

test('visible Back and registered mobile Back retain the same origin-aware callback', () => {
  for (const [search, historyIndex, expected] of [
    ['', 0, 'back'], ['fromSearch=%2Fsearch%3Fq%3Ddesign', 0, '/search?q=design'],
    ['fromSearch=%2Fsearch%3Fq%3Ddesign', 2, -1],
    ['fromConnections=friend&connectionList=followers', 0, '/p/friend?view=followers'],
    ['fromConnections=friend&connectionList=following', 3, -1],
  ]) {
    const h = fixture({ search, historyIndex }), all = h.all();
    const back = all.filter(node => node.props['aria-label'] === 'Back to previous screen');
    assert.equal(back.length, 1);
    const registration = all.find(node => node.type === 'ScreenBack');
    assert.equal(registration.props.action, back[0].props.onClick);
    back[0].props.onClick();
    assert.equal(expected === 'back' ? h.calls.at(-1) : h.calls.at(-1).target, expected);
  }
});

test('relationship-row Follow keeps confirmed labels, private requests, busy and failure semantics in Catalogue and Timeline', () => {
  for (const journeyView of ['portfolio', 'journey']) for (const entry of [
    { follow: {}, label: 'Follow', pressed: false },
    { follow: { isFollowing: true }, label: 'Following', pressed: true },
    { isPrivate: true, follow: {}, label: 'Request', pressed: false },
    { isPrivate: true, follow: { isRequested: true }, label: 'Requested', pressed: true },
    { follow: { isPending: true }, label: 'Working…', pressed: false, busy: true, disabled: true },
    { follow: { isResolving: true }, label: 'Follow', pressed: false, disabled: true },
    { follow: { resolveError: 'Unavailable' } },
    { follow: { mutationError: 'Please retry' }, label: 'Follow', pressed: false },
  ]) {
    const h = fixture({ ...entry, journeyView }), all = h.all(), row = all.find(node => hasClass(node, 'mobile-profile-relationship-row'));
    assert.ok(row);
    const button = plainNodes(row).find(node => node.props['data-profile-follow'] !== undefined);
    assert.equal(Boolean(button), !entry.follow.resolveError);
    if (button) {
      assert.equal(text(button), entry.label);
      assert.equal(button.props['aria-pressed'], entry.pressed);
      assert.equal(button.props['aria-busy'], entry.busy || undefined);
      assert.equal(button.props.disabled, entry.disabled ?? false);
      assert.equal(button.props.onClick, h.follow.onToggle);
      if (!button.props.disabled) { button.props.onClick(); assert.equal(h.calls.at(-1), 'follow'); }
    }
    const retry = plainNodes(row).find(node => node.type === 'button' && text(node) === 'Try again');
    assert.equal(Boolean(retry), Boolean(entry.follow.mutationError));
    if (retry) { assert.equal(retry.props.onClick, h.follow.onRetry); retry.props.onClick(); assert.equal(h.calls.at(-1), 'retry'); }
    assert.equal(all.filter(node => node.type === 'CreatorSaveButton').length, 1);
    const followAction = h.model?.primary.find(action => action.id === 'follow');
    assert.equal(Boolean(followAction), journeyView === 'portfolio' && !entry.follow.resolveError && !entry.follow.isPending && !entry.follow.isResolving);
  }
});

test('guest follows still invite sign-in and never offer account-only profile menu actions', () => {
  for (const journeyView of ['portfolio', 'journey']) {
  const h = fixture({ viewerRole: 'guest', journeyView }), all = h.all();
  const row = all.find(node => hasClass(node, 'mobile-profile-relationship-row'));
  const signIn = plainNodes(row).find(node => node.type === 'button' && text(node) === 'Sign in to follow');
  assert.ok(signIn); signIn.props.onClick(); assert.deepEqual(h.calls, ['sign-in']);
  assert.equal(all.some(node => node.props['data-profile-follow'] !== undefined), false);
  assert.equal(h.model.viewer.signedIn, false);
  assert.equal(h.model.primary.some(action => ['follow', 'message', 'saveCreator'].includes(action.id)), false);
  assert.equal(h.model.groups.flat().some(action => ['share', 'copy', 'block', 'report'].includes(action.id)), false);
  const signInAction = h.model.groups.flat().find(action => action.id === 'signIn');
  assert.equal(signInAction.label, 'Sign in to block or report'); signInAction.run(); assert.deepEqual(h.calls, ['sign-in', 'sign-in']);
  }
});

test('switching Catalogue and Timeline retains one Follow and Bookmark row inside the scroll-away details', () => {
  const h = fixture({ follow: { isFollowing: true } });
  for (const view of ['journey', 'portfolio', 'journey']) {
    const toggle = h.all().find(node => node.type === 'JourneyToggle');
    const tabs = plainNodes(JourneyToggle(toggle.props));
    tabs.find(node => node.type === 'button' && text(node) === (view === 'journey' ? 'Timeline' : 'Catalogue')).props.onClick();
    const all = h.all(), leading = all.find(node => node.props['data-mobile-profile-leading-controls'] !== undefined);
    const leadingNodes = plainNodes(leading), details = all.find(node => node.type === 'MobileProfileHeaderDetails');
    const row = React.Children.toArray(details.props.children)[0], rowNodes = plainNodes(row);
    assert.ok(row); assert.equal(h.journey.view, view);
    assert.equal(hasClass(row, 'mobile-profile-relationship-row'), true);
    assert.equal(leadingNodes.some(node => node.props['data-profile-follow'] !== undefined || node.type === 'CreatorSaveButton'), false);
    assert.equal(all.filter(node => node.props['data-profile-visitor-actions'] !== undefined).length, 1);
    const follow = rowNodes.filter(node => node.props['data-profile-follow'] !== undefined);
    assert.equal(follow.length, 1); assert.equal(text(follow[0]), 'Following');
    assert.equal(follow[0].props['aria-pressed'], true); assert.equal(follow[0].props.onClick, h.follow.onToggle);
    const bookmarks = rowNodes.filter(node => node.type === 'CreatorSaveButton');
    assert.equal(bookmarks.length, 1); assert.equal(bookmarks[0].props.profileId, h.profile.id);
    assert.equal(bookmarks[0].props.registerScreenActions, false);
    assert.ok(all.findIndex(node => hasClass(node, 'mobile-profile-relationship-row')) > all.findIndex(node => hasClass(node, 'profile-identity-main')));
  }
});

test('signed-in visitor menu routes real Block/Report actions without Share or Copy and scopes its hook inputs', () => {
  for (const blocked of [false, true]) {
    const h = fixture({ moderation: { blocked } }); h.all();
    const items = [...h.model.primary, ...h.model.groups.flat()];
    assert.equal(items.some(item => ['share', 'copy', 'signIn'].includes(item.id)), false);
    const block = items.find(item => item.id === 'block'), report = items.find(item => item.id === 'report');
    assert.equal(block.label, blocked ? 'Unblock user' : 'Block user'); assert.equal(report.label, 'Report user');
    block.run(); report.run(); assert.deepEqual(h.calls, ['block', 'report']);
    const options = h.moderationOptions.at(-1);
    assert.equal(options.enabled, true); assert.equal(options.accountId, 'viewer-account'); assert.equal(options.viewerProfileId, 'viewer'); assert.equal(options.profileId, h.profile.id);
    assert.equal(options.messaging, h.serviceBoundary.messaging); assert.equal(options.profiles, h.serviceBoundary.profiles);
  }
});

test('moderation activates only for the current signed-in mobile visitor and preserves other-entry share capabilities', () => {
  for (const options of [{ viewerRole: 'owner' }, { viewerRole: 'guest' }, { isSharedView: true, viewerRole: 'visitor' },
    { presentation: 'web', viewerRole: 'visitor' }, { presentation: 'web', viewerRole: 'owner' }, { screenActive: false }]) {
    const h = fixture(options); h.all(); assert.equal(h.moderationOptions.at(-1).enabled, false);
    const items = [...h.pageModel.primary, ...h.pageModel.groups.flat()];
    assert.equal(items.some(item => ['block', 'report'].includes(item.id)), false);
    if (options.viewerRole === 'owner' || options.isSharedView || options.presentation === 'web') {
      assert.ok(items.some(item => item.id === 'share')); assert.ok(items.some(item => item.id === 'copy'));
    }
  }
  const selected = fixture(); selected.all({ mobileProjectSelected: true }); assert.equal(selected.moderationOptions.at(-1).enabled, false);
  const owner = fixture({ viewerRole: 'owner' }); owner.all();
  const share = [...owner.model.primary, ...owner.model.groups.flat()].find(item => item.id === 'share');
  assert.equal(share.label, 'Share link'); share.run(); assert.equal(owner.calls.at(-1).search, 'share=portfolio');
});

test('a visitor share query cannot bypass its menu restriction or mount the portfolio sharing flow', () => {
  for (const viewerRole of ['visitor', 'guest']) {
    const h = fixture({ search: 'share=portfolio', viewerRole }), tree = h.render(), all = h.nodes(tree);
    assert.equal(tree.props['data-mobile-visitor-header'], '');
    assert.equal(all.some(node => node.type === 'LazySurface'), false);
    assert.equal([...h.model.primary, ...h.model.groups.flat()].some(item => ['share', 'copy'].includes(item.id)), false);
  }
});

test('tabs sit once beneath the city inside identity, keep Portals navigation and return Timeline to projects', () => {
  const h = fixture(), tree = h.render(), all = h.nodes(tree);
  const identity = all.find(node => node.type?.name === 'ProfileIdentityAndLinks');
  assert.equal(identity.props.collapseControls, true);
  const toggles = all.filter(node => node.type === 'JourneyToggle');
  assert.equal(toggles.length, 1);
  assert.equal(identity.props.profileView.props, toggles[0].props);
  assert.equal(all.some(node => hasClass(node, 'mobile-profile-view-navigation')), false);
  const copy = all.find(node => hasClass(node, 'profile-identity-copy'));
  const copyChildren = React.Children.toArray(copy.props.children).filter(React.isValidElement);
  const cityIndex = copyChildren.findIndex(node => node.type === 'p' && node.props.title === h.profile.location);
  assert.ok(cityIndex >= 0);
  assert.equal(hasClass(copyChildren[cityIndex + 1], 'profile-identity-view'), true, 'Tabs follow the full city in the same identity column');
  assert.equal(copyChildren[cityIndex + 1].props['data-mobile-profile-tabs-viewport'], '');
  assert.equal(React.Children.toArray(copyChildren[cityIndex + 1].props.children)[0].props['data-mobile-profile-tabs-content'], '');
  assert.equal(plainNodes(copyChildren[cityIndex + 1]).find(node => node.type === 'JourneyToggle').props, toggles[0].props);
  const main = all.find(node => hasClass(node, 'profile-identity-main'));
  assert.equal(plainNodes(main).filter(node => node.type === 'ProfileAvatar').length, 1, 'Avatar and identity tab column remain together');
  toggles[0].props.portalsButton.props.onClick();
  assert.equal(h.calls.at(-1).search, 'view=portals');
  const next = h.all().find(node => node.type === 'JourneyToggle');
  next.props.onChange('journey');
  assert.equal(h.journey.view, 'journey');
  assert.equal(h.calls.at(-1).search, '');
  assert.equal(h.all().filter(node => node.type === 'JourneyToggle').length, 1);
});

test('visitor identity and tabs precede relationship controls, links and density without header totals', () => {
  const h = fixture(), all = h.all();
  const order = [
    node => hasClass(node, 'mobile-profile-action-bar'),
    node => hasClass(node, 'profile-identity-main'),
    node => hasClass(node, 'profile-identity-view'),
    node => hasClass(node, 'mobile-profile-relationship-row'),
    node => node.type === 'PlatformGrid',
    node => node.type === 'DensitySeparator',
  ].map(find => all.findIndex(find));
  assert.ok(order.every(index => index >= 0));
  assert.ok(order.every((index, position) => position === 0 || index > order[position - 1]));
  const top = all[order[0]];
  assert.equal(plainNodes(top).some(node => node.props['data-profile-follow'] !== undefined || node.type === 'CreatorSaveButton'), false);
  assert.equal(plainNodes(top).some(node => node.type === 'JourneyToggle'), false);
  assert.equal(all.some(node => node.type?.name === 'ProfileStats'), false);
});

test('owner, visitor and guest use the same identity tab slot and preserve real toggle roles and selected states', () => {
  for (const options of [{ viewerRole: 'owner' }, { viewerRole: 'visitor' }, { viewerRole: 'guest' },
    { viewerRole: 'visitor', showJourney: false }, { viewerRole: 'visitor', journeyView: 'journey' }]) {
    const h = fixture(options), all = h.all(), identity = all.find(node => node.type?.name === 'ProfileIdentityAndLinks');
    const toggle = all.find(node => node.type === 'JourneyToggle');
    assert.ok(toggle); assert.equal(all.filter(node => node.type === 'JourneyToggle').length, 1);
    assert.equal(identity.props.profileView.props, toggle.props);
    assert.equal(identity.props.collapseControls, options.viewerRole !== 'owner');
    const tabViewport = all.find(node => node.props['data-mobile-profile-tabs-viewport'] !== undefined);
    assert.equal(Boolean(tabViewport), options.viewerRole !== 'owner');
    assert.equal(all.some(node => hasClass(node, 'mobile-profile-view-navigation')), false);
    if (options.viewerRole === 'owner') assert.equal(all.some(node => hasClass(node, 'mobile-profile-action-bar')), false);
    const rendered = JourneyToggle(toggle.props), buttons = plainNodes(rendered).filter(node => node.type === 'button');
    assert.equal(rendered.props.role, 'group'); assert.equal(rendered.props['aria-label'], 'Profile view');
    assert.deepEqual(buttons.map(text), ['Catalogue', 'Portals', 'Timeline']);
    const catalogue = buttons.find(node => text(node) === 'Catalogue');
    assert.equal(catalogue.props['aria-pressed'], toggle.props.view === 'portfolio' && !toggle.props.portalsOpen);
    assert.equal(buttons.find(node => text(node) === 'Portals').props['aria-haspopup'], 'dialog');
    const timeline = buttons.find(node => text(node) === 'Timeline');
    if (timeline) assert.equal(timeline.props['aria-pressed'], toggle.props.view === 'journey' && !toggle.props.portalsOpen);
    catalogue.props.onClick(); assert.equal(h.journey.view, 'portfolio');
  }
});

test('contact, About counts and density retain their existing callbacks below the relationship row', () => {
  const h = fixture(), all = h.all();
  const grid = all.find(node => node.type === 'PlatformGrid');
  grid.props.onMessage(); assert.equal(h.calls.at(-1), 'message');
  grid.props.onOpenBio();
  const bio = h.all().find(node => node.type === 'ProfileBioSheet');
  assert.ok(bio); assert.equal(bio.props.profileId, h.profile.id); assert.equal(bio.props.canEdit, false);
  const counts = h.nodes(bio.props.profileStats).filter(node => node.type === 'button' && hasClass(node, 'profile-count-control'));
  assert.deepEqual(counts.map(text), ['0 projects', '1 followers', '1 following']);
  counts[1].props.onClick(); assert.equal(h.calls.at(-1).search, 'view=followers');
  assert.equal(h.all().some(node => node.type === 'ProfileBioSheet'), false);
  const density = h.all({}).find(node => node.type === 'DensitySeparator');
  assert.equal(density, undefined, 'Connection lists keep their existing absence of project density controls');
  counts[0].props.onClick();
  const restored = h.all().find(node => node.type === 'DensitySeparator');
  restored.props.onChange(2); assert.deepEqual(h.densityCalls, [2]);
});

test('mobile profile metrics appear only in About for owner, visitor and guest catalogues', () => {
  for (const viewerRole of ['owner', 'visitor', 'guest']) {
    const h = fixture({ viewerRole, connectionCounts: { followers: 7, following: 11 } });
    h.profile.projects = [{ id: 'published-one' }, { id: 'published-two' }];
    const initial = h.all();
    assert.equal(initial.some(node => node.type?.name === 'ProfileStats'), false, 'Catalogue headers have no duplicate metric group');
    assert.equal(initial.some(node => hasClass(node, 'mobile-profile-summary')), false, 'No empty summary row remains above profile links');
    initial.find(node => node.type === 'PlatformGrid').props.onOpenBio();
    const withAbout = h.all();
    assert.equal(withAbout.some(node => node.type?.name === 'ProfileStats'), false, 'Opening About does not restore metrics to the header');
    const bio = withAbout.find(node => node.type === 'ProfileBioSheet');
    const controls = h.nodes(bio.props.profileStats).filter(node => hasClass(node, 'profile-count-control'));
    assert.deepEqual(controls.map(text), ['2 projects', '7 followers', '11 following']);
    assert.deepEqual(controls.map(node => node.type), viewerRole === 'guest' ? ['button', 'span', 'span'] : ['button', 'button', 'button']);
    bio.props.onClose();
    assert.equal(h.all().some(node => node.type?.name === 'ProfileStats' || node.type === 'ProfileBioSheet'), false);
  }
});

test('mobile About shows canonical totals, dismisses for existing destinations and resets retained Timeline selection for Projects', () => {
  for (const viewerRole of ['owner', 'visitor']) for (const destination of ['projects', 'followers', 'following']) {
    const leftTimeline = [];
    const h = fixture({ viewerRole, journeyView: 'journey', search: 'view=following', connectionCounts: { followers: 7, following: 11 },
      props: { onLeaveTimeline: () => leftTimeline.push(true) } });
    // Both canonical projects lack covers: neither appears in the artwork wall.
    h.profile.projects = [{ id: 'published-one' }, { id: 'published-two' }];
    h.profile.categories = [{ id: 'work', label: 'Work' }];
    h.all().find(node => node.type === 'PlatformGrid').props.onOpenBio();
    const bio = h.all().find(node => node.type === 'ProfileBioSheet');
    assert.equal(bio.props.canEdit, viewerRole === 'owner');
    assert.equal(bio.props.bio, h.profile.headline);
    assert.ok(bio.props.profileStats, 'About receives the real summary component');
    assert.equal(hasClass(bio.props.profileStats, 'profile-about-counts'), true);
    const stats = h.nodes(bio.props.profileStats);
    const controls = stats.filter(node => hasClass(node, 'profile-count-control'));
    assert.deepEqual(controls.map(text), ['2 projects', '7 followers', '11 following']);
    assert.ok(controls.every(node => node.type === 'button' && node.props.disabled === false));
    const button = controls[['projects', 'followers', 'following'].indexOf(destination)];
    button.props.onClick();
    assert.equal(h.all().some(node => node.type === 'ProfileBioSheet'), false, 'Navigation dismisses the About sheet');
    assert.equal(h.calls.at(-1).search, destination === 'projects' ? '' : `view=${destination}`);
    assert.equal(h.journey.view, destination === 'projects' ? 'portfolio' : 'journey');
    assert.equal(leftTimeline.length, destination === 'projects' ? 1 : 0);
  }
});

test('mobile About preserves private and guest connection gates and distinguishes unavailable counts from confirmed zero', () => {
  for (const entry of [
    { viewerRole: 'guest', connectionCounts: {}, available: false, labels: ['— followers', '— following'] },
    { viewerRole: 'visitor', isPrivate: true, connectionCounts: {}, available: false, labels: ['— followers', '— following'] },
    { viewerRole: 'visitor', isPrivate: true, connectionCounts: { followers: 0, following: 0, canViewConnections: true }, available: true, labels: ['0 followers', '0 following'] },
    { viewerRole: 'owner', isPrivate: true, connectionCounts: {}, available: true, labels: ['— followers', '— following'] },
  ]) {
    const h = fixture(entry);
    h.profile.projects = [{ id: 'without-cover' }];
    h.all().find(node => node.type === 'PlatformGrid').props.onOpenBio();
    const bio = h.all().find(node => node.type === 'ProfileBioSheet');
    assert.equal(bio.props.canEdit, entry.viewerRole === 'owner');
    assert.ok(bio.props.profileStats);
    const controls = h.nodes(bio.props.profileStats).filter(node => hasClass(node, 'profile-count-control'));
    assert.deepEqual(controls.map(text), ['1 project', ...entry.labels]);
    assert.equal(controls[0].type, 'button');
    for (const control of controls.slice(1)) {
      assert.equal(control.type, entry.available ? 'button' : 'span');
      if (!entry.available) assert.equal(control.props.onClick, undefined, 'No new guest/private list-navigation capability');
    }
    if (!entry.available) assert.equal(h.all().some(node => node.type === 'ProfileBioSheet'), true);
  }
});

test('WEB Info keeps counts out of the header and preserves its owner editing gate', () => {
  for (const viewerRole of ['owner', 'visitor', 'guest']) {
    const h = fixture({ presentation: 'web', viewerRole, connectionCounts: { followers: 7, following: 11 } });
    assert.equal(h.all().some(node => node.type?.name === 'ProfileStats'), false);
    h.all().find(node => node.type === 'PlatformGrid').props.onOpenBio();
    const bio = h.all().find(node => node.type === 'ProfileBioSheet');
    assert.ok(bio);
    assert.equal(bio.props.canEdit, viewerRole === 'owner');
    assert.ok(bio.props.profileStats);
    const counts = h.nodes(bio.props.profileStats).filter(node => hasClass(node, 'profile-count-control'));
    assert.deepEqual(counts.map(text), ['0 projects', '7 followers', '11 following']);
    assert.deepEqual(counts.map(node => node.type), viewerRole === 'guest' ? ['button', 'span', 'span'] : ['button', 'button', 'button']);
    bio.props.onClose();
    assert.equal(h.all().some(node => node.type === 'ProfileBioSheet'), false);
    assert.equal(h.all().some(node => node.type?.name === 'ProfileStats'), false);
  }
});

test('owner, public catalogue and desktop do not acquire the new visitor toolbar or name actions', () => {
  for (const journeyView of ['portfolio', 'journey']) for (const options of [
    { viewerRole: 'owner' }, { isSharedView: true, viewerRole: 'visitor' }, { isSharedView: true, viewerRole: 'guest' },
    { presentation: 'web', viewerRole: 'visitor' }, { presentation: 'web', viewerRole: 'owner' },
  ]) {
    const h = fixture({ ...options, journeyView }), tree = h.render(), all = h.nodes(tree);
    assert.equal(tree.props['data-mobile-visitor-header'], undefined);
    assert.equal(all.some(node => hasClass(node, 'mobile-profile-action-bar')), false);
    assert.equal(all.some(node => hasClass(node, 'mobile-profile-relationship-row')), false);
    assert.equal(all.some(node => node.props['data-inline-screen-actions'] !== undefined), false);
    const identity = all.find(node => node.type?.name === 'ProfileIdentityAndLinks' || node.type === CatalogueProfileHeader);
    assert.ok(identity);
    assert.equal(identity.props.nameActions, undefined);
    if (identity.type === CatalogueProfileHeader) {
      assert.equal(options.presentation, 'web');
      assert.equal(identity.props.leadingActions !== undefined, options.viewerRole === 'visitor');
      assert.equal(all.some(node => node.type?.name === 'ProfileIdentityAndLinks'), false, 'The reusable WEB header replaces the former identity instead of duplicating it.');
    } else assert.equal(identity.props.collapseControls, false);
    assert.equal(all.some(node => node.props['data-mobile-profile-leading-controls'] !== undefined), false);
    assert.equal(all.some(node => node.props['data-mobile-profile-tabs-viewport'] !== undefined), false);
    assert.equal(all.some(node => node.props['data-mobile-profile-tabs-content'] !== undefined), false);
    assert.equal(all.filter(node => node.type === 'CreatorSaveButton').length,
      options.presentation === 'web' && options.viewerRole === 'visitor' && journeyView === 'portfolio' ? 1 : 0);
    if (options.isSharedView || options.presentation === 'web' && options.viewerRole === 'visitor') assert.equal(h.model, null);
  }
});

test('inactive retained profiles unregister their screen model and hide the inline opener', () => {
  const h = fixture();
  let all = h.all();
  assert.ok(h.model);
  assert.equal(all.filter(node => node.props['aria-label'] === 'Actions for this screen').length, 1);
  h.setActive(false); all = h.all();
  assert.equal(h.model, null);
  assert.equal(all.some(node => node.props['aria-label'] === 'Actions for this screen'), false);
  h.setActive(true); h.all(); assert.ok(h.model);
  h.render({ mobileProjectSelected: true }); assert.equal(h.model, null, 'A selected project owns the mobile screen context');
});
