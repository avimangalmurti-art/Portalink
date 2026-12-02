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
  const slots = [], calls = [], registrations = new Map(), densityCalls = [];
  const context = { register: (id, value) => registrations.set(id, value), refresh() {}, open: () => calls.push('options'), opened: false, button: { current: null } };
  const react = { ...React,
    useState(initial) { const index = cursor++; const slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next; }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useId() { const index = cursor++; return (slots[index] ??= { value: `visitor-header-${index}` }).value; },
    useMemo: create => create(), useCallback: callback => callback, useEffect() {}, useLayoutEffect: effect => effect(), useContext: () => context,
  };
  const auth = { user: { id: 'viewer-account' }, viewerProfileId: 'viewer', isAuthenticated: options.viewerRole !== 'guest' };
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
    '../presentation/mobile/MobileContextActions': actions, '../presentation/mobile/contextActions': contextActions,
    '../contexts/AuthContext': { useAuth: () => auth }, '../contexts/ServicesContext': { useServices: () => ({ profiles: {} }) },
    '../types/viewer': viewer, '../features/journey/journey': journeyHelpers,
    '../features/journey/useJourneySelection': { useJourneySelection: () => journey },
    '../features/profile/useProfileVisibility': { useProfileVisibility: () => ({ isPrivate: profile.isPrivate }) },
    '../features/follows/useFollowRequests': { useFollowRequests: () => ({ count: 0, requests: [] }) },
    '../features/follows/useProfileConnections': { useProfileConnections: () => ({ items: [], counts: { followers: 1, following: 1 }, loading: false, error: null, nextOffset: null }) },
    '../features/profile/useProjectGridDensity': { useProjectGridDensity: () => density },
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
    const expand = ['ProfileIdentityAndLinks', 'ProfileStats', 'MobileContextButton'].includes(node.type?.name);
    return [node, ...(expand ? nodes(node.type(node.props)) : React.Children.toArray(node.props.children).flatMap(nodes))];
  };
  return { calls, registrations, densityCalls, profile, follow, journey, nodes,
    get model() { return [...registrations.values()].find(Boolean)?.model ?? null; },
    setActive: value => { screenActive = value; }, setPresentation: value => { presentation = value; },
    render(overrides = {}) { cursor = 0; return UserProfilePage({ ...props, ...overrides }); },
    all(overrides = {}) { return nodes(this.render(overrides)); },
  };
}

test('ordinary mobile visitor gets one top relationship bar, full identity and one inline screen-actions opener', () => {
  const h = fixture(), tree = h.render(), all = h.nodes(tree);
  assert.equal(tree.props['data-mobile-visitor-header'], '');
  const top = all.find(node => hasClass(node, 'mobile-profile-action-bar'));
  assert.ok(top);
  assert.equal(plainNodes(top).filter(node => node.props['data-profile-follow'] !== undefined).length, 1);
  const bookmark = plainNodes(top).find(node => node.type === 'CreatorSaveButton');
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
  const summary = all.find(node => hasClass(node, 'mobile-profile-summary'));
  assert.equal(plainNodes(summary).some(node => node.props['data-profile-visitor-actions'] !== undefined), false);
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

test('top follow keeps confirmed labels, private requests, busy and failure semantics', () => {
  for (const entry of [
    { follow: {}, label: 'Follow', pressed: false },
    { follow: { isFollowing: true }, label: 'Following', pressed: true },
    { isPrivate: true, follow: {}, label: 'Request', pressed: false },
    { isPrivate: true, follow: { isRequested: true }, label: 'Requested', pressed: true },
    { follow: { isPending: true }, label: 'Working…', pressed: false, busy: true, disabled: true },
    { follow: { isResolving: true }, label: 'Follow', pressed: false, disabled: true },
    { follow: { resolveError: 'Unavailable' } },
    { follow: { mutationError: 'Please retry' }, label: 'Follow', pressed: false },
  ]) {
    const h = fixture(entry), all = h.all(), top = all.find(node => hasClass(node, 'mobile-profile-action-bar'));
    const button = plainNodes(top).find(node => node.props['data-profile-follow'] !== undefined);
    assert.equal(Boolean(button), !entry.follow.resolveError);
    if (button) {
      assert.equal(text(button), entry.label);
      assert.equal(button.props['aria-pressed'], entry.pressed);
      assert.equal(button.props['aria-busy'], entry.busy || undefined);
      assert.equal(button.props.disabled, entry.disabled ?? false);
      assert.equal(button.props.onClick, h.follow.onToggle);
      if (!button.props.disabled) { button.props.onClick(); assert.equal(h.calls.at(-1), 'follow'); }
    }
    const retry = all.find(node => node.type === 'button' && text(node) === 'Try again');
    assert.equal(Boolean(retry), Boolean(entry.follow.mutationError));
    if (retry) { assert.equal(retry.props.onClick, h.follow.onRetry); retry.props.onClick(); assert.equal(h.calls.at(-1), 'retry'); }
    assert.equal(all.filter(node => node.type === 'CreatorSaveButton').length, 1);
    const followAction = h.model?.primary.find(action => action.id === 'follow');
    assert.equal(Boolean(followAction), !entry.follow.resolveError && !entry.follow.isPending && !entry.follow.isResolving);
  }
});

test('guest follows still invite sign-in and never offer account-only profile menu actions', () => {
  const h = fixture({ viewerRole: 'guest' }), all = h.all();
  const top = all.find(node => hasClass(node, 'mobile-profile-action-bar'));
  const signIn = plainNodes(top).find(node => node.type === 'button' && text(node) === 'Sign in to follow');
  assert.ok(signIn); signIn.props.onClick(); assert.deepEqual(h.calls, ['sign-in']);
  assert.equal(all.some(node => node.props['data-profile-follow'] !== undefined), false);
  assert.equal(h.model.viewer.signedIn, false);
  assert.equal(h.model.primary.some(action => ['follow', 'message', 'saveCreator'].includes(action.id)), false);
  assert.ok(h.model.groups.flat().some(action => action.id === 'copy'));
});

test('tabs move out of identity once, keep Portals navigation and return Timeline to projects', () => {
  const h = fixture(), tree = h.render(), all = h.nodes(tree);
  const identity = all.find(node => node.type?.name === 'ProfileIdentityAndLinks');
  assert.equal(identity.props.profileView, undefined);
  const navigation = all.find(node => hasClass(node, 'mobile-profile-view-navigation'));
  const toggles = all.filter(node => node.type === 'JourneyToggle');
  assert.equal(toggles.length, 1);
  assert.equal(plainNodes(navigation).find(node => node.type === 'JourneyToggle').props, toggles[0].props);
  toggles[0].props.portalsButton.props.onClick();
  assert.equal(h.calls.at(-1).search, 'view=portals');
  const next = h.all().find(node => node.type === 'JourneyToggle');
  next.props.onChange('journey');
  assert.equal(h.journey.view, 'journey');
  assert.equal(h.calls.at(-1).search, '');
  assert.equal(h.all().filter(node => node.type === 'JourneyToggle').length, 1);
});

test('contact, Bio, statistics and density retain their existing callbacks outside the top actions', () => {
  const h = fixture(), all = h.all();
  const grid = all.find(node => node.type === 'PlatformGrid');
  grid.props.onMessage(); assert.equal(h.calls.at(-1), 'message');
  grid.props.onOpenBio();
  const bio = h.all().find(node => node.type === 'ProfileBioSheet');
  assert.ok(bio); assert.equal(bio.props.profileId, h.profile.id); assert.equal(bio.props.canEdit, false);
  bio.props.onClose(); assert.equal(h.all().some(node => node.type === 'ProfileBioSheet'), false);
  const counts = h.all().filter(node => node.type === 'button' && hasClass(node, 'profile-count-control'));
  assert.deepEqual(counts.map(text), ['0 projects', '1 followers', '1 following']);
  counts[1].props.onClick(); assert.equal(h.calls.at(-1).search, 'view=followers');
  const density = h.all({}).find(node => node.type === 'DensitySeparator');
  assert.equal(density, undefined, 'Connection lists keep their existing absence of project density controls');
  counts[0].props.onClick();
  const restored = h.all().find(node => node.type === 'DensitySeparator');
  restored.props.onChange(2); assert.deepEqual(h.densityCalls, [2]);
});

test('owner, public catalogue and desktop do not acquire the new visitor toolbar or name actions', () => {
  for (const options of [
    { viewerRole: 'owner' }, { isSharedView: true, viewerRole: 'visitor' }, { isSharedView: true, viewerRole: 'guest' },
    { presentation: 'web', viewerRole: 'visitor' }, { presentation: 'web', viewerRole: 'owner' },
  ]) {
    const h = fixture(options), tree = h.render(), all = h.nodes(tree);
    assert.equal(tree.props['data-mobile-visitor-header'], undefined);
    assert.equal(all.some(node => hasClass(node, 'mobile-profile-action-bar')), false);
    assert.equal(all.some(node => node.props['data-inline-screen-actions'] !== undefined), false);
    const identity = all.find(node => node.type?.name === 'ProfileIdentityAndLinks');
    assert.equal(identity.props.nameActions, undefined);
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
