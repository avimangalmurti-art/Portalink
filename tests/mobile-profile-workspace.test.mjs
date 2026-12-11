import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

function harness(initialPresentation = 'mobile') {
  let presentation = initialPresentation;
  let identity;
  const calls = [];
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/presentation/AppScreenLayers.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require(name) {
    if (name === 'react') return { ...React, useLayoutEffect: () => {}, useRef: initial => identity ??= { current: initial }, useSyncExternalStore: () => 0 };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    // No mark in flight, so these cases exercise ordinary unmarked navigation.
    if (name.endsWith('/backNavigationTransition')) return {
      subscribeMobileScreenNavigation: () => () => {},
      getMobileScreenNavigationMark: () => 0,
      getServerMobileScreenNavigationMark: () => 0,
      isMobileScreenNavigationFresh: mark => mark > 0,
    };
    if (name.endsWith('/useScreenTransition')) return { useScreenTransition: (key, snapshot, reduce, skip) => {
      calls.push({ key, reduce, skip });
      return [{ id: 0, screenKey: key, phase: 'screen-active', snapshot }];
    } };
    return { MobileBackScope: 'back-scope' };
  } });
  return { calls, resize: value => { presentation = value; }, render: (screenKey, mobileProfileKey, skipLayerTransition = false, webPortalScope) => exports.AppScreenLayers({
    screenKey, mobileProfileKey, webPortalScope, snapshot: { content: React.createElement('profile'), mainClassName: 'screen', ariaLabel: 'Profile' },
    reduceMotion: false, skipLayerTransition, mainContentRef: { current: null }, onScroll() {},
  }) };
}

test('mobile profile and portal indexes share one transition identity', () => {
  const h = harness();
  for (const destination of ['profile-creator', 'in-design-portals', 'category-creator-a', 'category-creator-b', 'profile-creator']) {
    h.render(destination, 'mobile-profile-viewer-creator-false', destination.includes('category'));
  }
  assert.equal(new Set(h.calls.map(call => call.key)).size, 1);
  assert.equal(h.calls[2].skip, true, 'Media continuity remains available without replacing the profile');
});

test('other creators, access states, account changes, and public shares never inherit the prior workspace', () => {
  const h = harness();
  h.render('profile-creator', 'mobile-profile-viewer-creator-false');
  h.render('profile-other', 'mobile-profile-viewer-other-false');
  h.render('route-state-/p/other', undefined);
  h.render('profile-other', 'mobile-profile-viewer-other-false');
  h.render('profile-other', 'mobile-profile-new-account-other-false');
  h.render('shared-profile-other', 'mobile-profile-new-account-other-true');
  assert.notEqual(h.calls[0].key, h.calls[1].key);
  assert.equal(h.calls[2].key, 'route-state-/p/other');
  assert.notEqual(h.calls[2].key, h.calls[3].key);
  assert.notEqual(h.calls[3].key, h.calls[4].key);
  assert.notEqual(h.calls[4].key, h.calls[5].key);
});

test('WEB preserves destination transitions and resizing alone does not remount work', () => {
  const h = harness('web');
  h.render('profile-creator', 'profile-scope');
  h.render('category-creator-a', 'profile-scope');
  assert.deepEqual(h.calls.map(call => call.key), ['profile-creator', 'category-creator-a']);
  h.resize('mobile');
  h.render('category-creator-a', 'profile-scope');
  h.render('profile-creator', 'profile-scope');
  assert.equal(h.calls[2].key, h.calls[1].key);
  assert.equal(h.calls[3].key, h.calls[1].key);
  h.resize('web');
  h.render('profile-creator', 'profile-scope');
  assert.equal(h.calls[4].key, h.calls[3].key);
  h.render('category-creator-a', 'profile-scope');
  assert.notEqual(h.calls[5].key, h.calls[4].key, 'Returning to an old WEB destination still transitions after resizing');
  h.render('category-creator-b', 'profile-scope');
  assert.equal(h.calls[6].key, 'category-creator-b');
});

test('desktop portal switches skip the page animation within the same catalogue', () => {
  const h = harness('web');
  const open = (screenKey, scope) => {
    h.render(screenKey, undefined, false, scope);
    return h.calls.at(-1);
  };
  open('profile-owner');
  const first = open('category-owner-a', 'account:owner');
  assert.equal(first.skip, false, 'Entering the catalogue still uses the normal transition');
  const second = open('category-owner-b', 'account:owner');
  assert.equal(second.skip, true);
  assert.notEqual(first.key, second.key, 'Each portal gets its own local controls and editor state');
  assert.equal(open('category-owner-b', 'account:owner').key, second.key, 'Selecting a project keeps the current portal mounted');
  assert.equal(open('category-owner-a', 'account:owner').skip, true, 'Returning to the previous portal is also immediate');
  assert.equal(open('category-other-a', 'account:other').skip, false);
  assert.equal(open('category-other-b', 'new-account:other').skip, false);
  assert.equal(open('messages').skip, false);
  assert.equal(open('category-other-a', 'new-account:other').skip, false);
});

test('desktop portal motion does not override mobile navigation after resizing', () => {
  const h = harness('web');
  h.render('category-owner-a', 'mobile-owner', false, 'account:owner');
  h.render('category-owner-b', 'mobile-owner', false, 'account:owner');
  const desktopKey = h.calls.at(-1).key;
  h.resize('mobile');
  h.render('category-owner-b', 'mobile-owner', false, 'account:owner');
  assert.equal(h.calls.at(-1).key, desktopKey, 'Resizing preserves the mounted project');
  h.render('category-owner-c', 'mobile-owner', false, 'account:owner');
  assert.equal(h.calls.at(-1).key, desktopKey, 'Mobile continues in its existing profile workspace');
  assert.equal(h.calls.at(-1).skip, false);
});

const appSource = ts.createSourceFile('App.tsx', readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function appInitializer(name) {
  let result;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(appSource) === name) result = node.initializer.getText(appSource);
    ts.forEachChild(node, visit);
  }
  visit(appSource);
  assert.ok(result, `Expected App rendering boundary ${name}`);
  return ts.transpileModule(`result = (${result});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
}
const appBoundaries = ['isCollaborationOpen', 'isOwnerProfileRefreshing', 'isProfileRouteReady', 'routeStateView', 'screenTransitionKey', 'isTimelineReader', 'mobileProfileKey', 'webPortalScope'];
const appExpressions = Object.fromEntries(appBoundaries.map(name => [name, appInitializer(name)]));
function profileRender(overrides = {}) {
  const profile = { id: 'owner', name: 'Owner', projectGridColumns: 2, categories: [{ id: 'portal' }] };
  const context = vm.createContext({
    React, LoadingSkeleton: 'loading', openingProjectId:null, LoadingState: 'loading', EmptyState: 'empty', ErrorState: 'error', RouteError: 'route-error', routeErrorKind: () => 'network',
    presentation: 'mobile', route: { kind: 'profile' }, pathname: '/p/owner', routeProfileId: 'owner', viewedProfileId: 'owner', routeCategoryId: null,
    auth: { user: { id: 'account' }, viewerProfileId: 'owner', isAuthenticated: true, phase: 'authenticated' },
    viewedProfile: profile, viewedProfileQuery: { profile, status: 'ready', error: null, retry() {} },
    isProfileEditorRoute: false, isRouteBlocked: false, routeItemId: null, isSharedRoute: false,
    isPrivateProfileAccessResolving: false, isProfileAccessDenied: false, isCategoryRouteMissing: false,
    personalScreen: null, isControlCenterOpen: false, iconPickerCategoryId: null, inDesignFeature: null,
    isMessagesOpen: false, isSearchOpen: false, routeActivityKind: null, activeCategoryId: null,
    categoryPage: null, isPortalsOpen: false, canShowOwnPortalsWorkspace: false, nav: { home() {} },
    isWebReaderLoading: false, navigationState: null,
    ...overrides,
  });
  for (const name of appBoundaries) {
    vm.runInContext(appExpressions[name], context);
    context[name] = context.result;
  }
  return context;
}

test('portal motion scope follows the visible catalogue, viewer and access mode', () => {
  const category = { presentation: 'web', route: { kind: 'category' }, categoryPage: React.createElement('portal-index'), activeCategoryId: 'a' };
  const scope = profileRender(category).webPortalScope;
  assert.ok(scope);
  assert.equal(profileRender({ ...category, route: { kind: 'project' }, activeCategoryId: 'b' }).webPortalScope, scope);
  for (const change of [
    { viewedProfileId: 'another-creator' },
    { auth: { user: { id: 'another-account' } } },
    { isSharedRoute: true, route: { kind: 'sharedCategory' } },
  ]) assert.notEqual(profileRender({ ...category, ...change }).webPortalScope, scope);
  assert.equal(profileRender().webPortalScope, undefined);
  assert.equal(profileRender({ ...category, iconPickerCategoryId: 'a' }).webPortalScope, undefined);
  assert.equal(profileRender({ ...category, isProfileAccessDenied: true }).webPortalScope, undefined);
});

for (const presentation of ['mobile', 'web']) test(`saving density keeps the existing ${presentation} owner profile layer through its background refresh`, () => {
  const layers = harness(presentation);
  const ready = profileRender({ presentation });
  const refreshing = profileRender({ presentation, viewedProfileQuery: { status: 'loading' } });
  const confirmed = profileRender({ presentation, viewedProfile: { id: 'owner', name: 'Owner', projectGridColumns: 4 } });
  for (const state of [ready, refreshing, confirmed]) {
    assert.equal(state.isProfileRouteReady, true);
    assert.equal(state.routeStateView, null);
    layers.render(state.screenTransitionKey, state.mobileProfileKey);
  }
  assert.equal(refreshing.isOwnerProfileRefreshing, true);
  assert.equal(new Set(layers.calls.map(call => call.key)).size, 1, 'Open Layout controls must retain their mounted state until Done');
});

test('saving project order keeps the same mobile owner Portal open through its background refresh', () => {
  const layers = harness();
  const portal = { route: { kind: 'category' }, pathname: '/p/owner/c/portal', routeCategoryId: 'portal',
    activeCategoryId: 'portal', categoryPage: React.createElement('portal-index') };
  for (const status of ['ready', 'loading', 'ready']) {
    const state = profileRender({ ...portal, viewedProfileQuery: { status } });
    assert.equal(state.isOwnerProfileRefreshing, status === 'loading');
    assert.equal(state.isProfileRouteReady, true);
    assert.equal(state.routeStateView, null);
    layers.render(state.screenTransitionKey, state.mobileProfileKey);
  }
  assert.equal(new Set(layers.calls.map(call => call.key)).size, 1);
});

test('profile refresh preservation never applies to visitors, shares, other routes or account transitions', () => {
  const cases = [
    { viewedProfile: { id: 'another', name: 'Another creator' }, viewedProfileId: 'another', routeProfileId: 'another' },
    { route: { kind: 'sharedProfile' }, isSharedRoute: true },
    { route: { kind: 'sharedCategory' }, routeCategoryId: 'portal', isSharedRoute: true },
    { route: { kind: 'category' }, routeCategoryId: 'unknown' },
    { route: { kind: 'category' }, routeCategoryId: 'portal', presentation: 'web' },
    { route: { kind: 'category' }, routeCategoryId: 'portal', routeProfileId: 'another' },
    { route: { kind: 'category' }, routeCategoryId: 'portal', viewedProfile: null },
    { route: { kind: 'project' } },
    { viewedProfile: null },
    { auth: { user: null, viewerProfileId: null, isAuthenticated: false, phase: 'unauthenticated' } },
    { auth: { user: { id: 'account' }, viewerProfileId: 'owner', isAuthenticated: true, phase: 'signing-out' } },
    { auth: { user: { id: 'new-account' }, viewerProfileId: 'new-owner', isAuthenticated: true, phase: 'authenticated' } },
  ];
  for (const overrides of cases) {
    const state = profileRender({ viewedProfileQuery: { status: 'loading' }, ...overrides });
    assert.equal(state.isOwnerProfileRefreshing, false);
    assert.equal(state.isProfileRouteReady, false);
    assert.equal(state.routeStateView.type, 'loading');
    if (state.presentation === 'mobile' && state.route.kind === 'project') {
      assert.match(state.mobileProfileKey, /^mobile-project-reader-/);
      assert.notEqual(state.mobileProfileKey, profileRender().mobileProfileKey);
    } else assert.equal(state.mobileProfileKey, undefined);
  }
});

test('failed or missing owner refresh replaces the gallery with the shared route error', () => {
  for (const [status, expected] of [['error', 'network'], ['not-found', 'not-found']]) {
    const state = profileRender({ viewedProfile: null, viewedProfileQuery: { status, error: 'Unavailable', retry() {} } });
    assert.equal(state.isProfileRouteReady, false);
    assert.equal(state.routeStateView.type, 'route-error');
    assert.equal(state.routeStateView.props.kind, expected);
    assert.equal(state.mobileProfileKey, undefined);
  }
});

test('a Timeline reader retains a separate mobile workspace from first load to ready', () => {
  const layers = harness();
  const origin = profileRender();
  const reader = { navigationState: { fromTimeline: true }, route: { kind: 'project' }, activeCategoryId: 'portal', pathname: '/p/owner/c/portal/project', categoryPage: React.createElement('reader') };
  const loading = profileRender({ ...reader, categoryPage: null, viewedProfile: null, viewedProfileQuery: { status: 'loading' } });
  const ready = profileRender(reader);
  for (const state of [origin, loading, ready, origin]) layers.render(state.screenTransitionKey, state.mobileProfileKey);
  const [before, pending, opened, after] = layers.calls.map(call => call.key);
  assert.notEqual(before, pending);
  assert.equal(pending, opened);
  assert.equal(after, before);
  const regularReader = profileRender({ ...reader, navigationState: null }).mobileProfileKey;
  assert.notEqual(regularReader, origin.mobileProfileKey);
  assert.notEqual(regularReader, ready.mobileProfileKey);
  assert.equal(profileRender({ ...reader, presentation: 'web' }).mobileProfileKey, origin.mobileProfileKey);
});

test('ordinary mobile readers preserve the real profile or portal predecessor through load and project selection', () => {
  const { advanceMobileScreenStack } = sourceModule('src/presentation/mobile/mobileScreenStack.ts');
  for (const shared of [false, true]) for (const portalOrigin of [false, true]) {
    const originProps = { isSharedRoute: shared, route: { kind: shared ? portalOrigin ? 'sharedCategory' : 'sharedProfile' : portalOrigin ? 'category' : 'profile' },
      ...(portalOrigin ? { activeCategoryId: 'portal', routeCategoryId: 'portal', categoryPage: React.createElement('portal-index') } : {}) };
    const origin = profileRender(originProps);
    const readerProps = { isSharedRoute: shared, route: { kind: shared ? 'sharedProject' : 'project', profileId: 'owner', categoryId: 'portal', projectId: 'first' },
      activeCategoryId: 'portal', routeCategoryId: 'portal', pathname: `${shared ? '/share' : '/p'}/owner/c/portal/first`, categoryPage: React.createElement('reader') };
    const loading = profileRender({ ...readerProps, viewedProfile: null, categoryPage: null, viewedProfileQuery: { status: 'loading' } });
    const ready = profileRender(readerProps);
    const selected = profileRender({ ...readerProps, route: { ...readerProps.route, categoryId: 'another-portal', projectId: 'second' }, activeCategoryId: 'another-portal',
      pathname: `${shared ? '/share' : '/p'}/owner/c/another-portal/second` });
    assert.notEqual(origin.mobileProfileKey, loading.mobileProfileKey);
    assert.equal(loading.mobileProfileKey, ready.mobileProfileKey, 'Route identity owns the reader before its record is loaded');
    assert.equal(selected.mobileProfileKey, ready.mobileProfileKey, 'Project selections keep the same mounted reader frame');
    const layers = harness();
    for (const state of [origin, loading, ready, selected, origin]) layers.render(state.screenTransitionKey, state.mobileProfileKey);
    const [originKey, loadingKey, readyKey, selectedKey, restoredKey] = layers.calls.map(call => call.key);
    assert.notEqual(originKey, loadingKey); assert.equal(loadingKey, readyKey); assert.equal(selectedKey, readyKey); assert.equal(restoredKey, originKey);

    let id = 0;
    const allocate = () => id++;
    const originSnapshot = { content: React.createElement(portalOrigin ? 'portal-index' : 'profile') };
    let stack = advanceMobileScreenStack(null, { entryKey: 'origin', action: 'POP', scope: `account:${shared}` }, originKey, originSnapshot, allocate);
    const originId = stack.frames[0].id;
    stack = advanceMobileScreenStack(stack, { entryKey: 'reader', action: 'PUSH', scope: `account:${shared}` }, loadingKey, { content: 'loading' }, allocate);
    assert.equal(stack.frames.length, 2); assert.equal(stack.frames[0].underlay, true); assert.equal(stack.frames[0].snapshot, originSnapshot);
    const readerId = stack.frames[1].id;
    for (const [entryKey, screenKey] of [['reader', readyKey], ['selected', selectedKey]]) {
      stack = advanceMobileScreenStack(stack, { entryKey, action: 'PUSH', scope: `account:${shared}` }, screenKey, { content: 'reader' }, allocate);
      assert.equal(stack.frames.length, 2); assert.equal(stack.frames[1].id, readerId); assert.equal(stack.frames[0].id, originId);
    }
    stack = advanceMobileScreenStack(stack, { entryKey: 'origin', action: 'POP', scope: `account:${shared}` }, restoredKey, originSnapshot, allocate);
    assert.equal(stack.frames.length, 1); assert.equal(stack.frames[0].id, originId); assert.equal(stack.frames[0].restored, true);
  }
});

test('mobile reader identity is route, account and access scoped while WEB keeps its workspace rules', () => {
  const reader = { route: { kind: 'project', profileId: 'owner', categoryId: 'portal', projectId: 'first' }, activeCategoryId: 'portal', categoryPage: React.createElement('reader') };
  const mobile = profileRender(reader).mobileProfileKey;
  assert.equal(profileRender({ ...reader, viewedProfile: { id: 'stale-record' } }).mobileProfileKey, mobile, 'A stale loaded record cannot choose the reader owner');
  assert.notEqual(profileRender({ ...reader, routeProfileId: 'another' }).mobileProfileKey, mobile);
  assert.notEqual(profileRender({ ...reader, auth: { user: { id: 'another-account' } } }).mobileProfileKey, mobile);
  assert.notEqual(profileRender({ ...reader, isSharedRoute: true, route: { ...reader.route, kind: 'sharedProject' } }).mobileProfileKey, mobile);
  const webProfile = profileRender({ presentation: 'web' }).mobileProfileKey;
  assert.equal(profileRender({ ...reader, presentation: 'web' }).mobileProfileKey, webProfile);
  assert.equal(profileRender({ ...reader, presentation: 'web', viewedProfile: null, categoryPage: null, viewedProfileQuery: { status: 'loading' } }).mobileProfileKey, undefined);
  let id = 0;
  const { advanceMobileScreenStack } = sourceModule('src/presentation/mobile/mobileScreenStack.ts');
  const deepLink = advanceMobileScreenStack(null, { entryKey: 'direct', action: 'POP', scope: 'account' }, mobile, {}, () => id++);
  assert.equal(deepLink.frames.length, 1); assert.equal(Boolean(deepLink.frames[0].underlay), false, 'A cold direct link has no invented previous screen');
});

test('only an eligible active mobile screen exposes its genuine Back underlay marker', () => {
  for (const presentation of ['mobile', 'web']) for (const active of [false, true]) for (const backUnderlay of [false, true]) {
    const h = harness(presentation);
    const rendered = h.render('reader', 'reader-scope');
    const screen = React.Children.toArray(rendered.props.children)[0];
    const host = screen.type({ ...screen.props, active, layer: { ...screen.props.layer, backUnderlay } });
    assert.equal(host.props['data-mobile-back-underlay'], presentation === 'mobile' && active && backUnderlay ? '' : undefined);
  }
});

// Run both real layer coordinators together: a stable derived key is insufficient
// if useScreenTransition would still allocate a new React reconciliation ID.
function mountedLayersHarness() {
  const slots = [], same = (left, right) => left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
  let cursor = 0, effects = [], dirty = false, presentation = 'mobile';
  const hookReact = { ...React,
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) {
      const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, next => { const value = typeof next === 'function' ? next(slots[index].value) : next;
        if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }];
    },
    useLayoutEffect(callback, deps) {
      const index = cursor++, previous = slots[index];
      if (!same(previous?.deps, deps)) { slots[index] = { deps }; effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = callback(); }); }
    },
    useSyncExternalStore: () => 0,
  };
  const document = { documentElement: { dataset: {} } };
  const stack = sourceModule('src/presentation/mobile/mobileScreenStack.ts');
  const transitions = sourceModule('src/app/useScreenTransition.ts', { react: hookReact,
    '../presentation/mobile/mobileScreenStack': stack, '../presentation/motion/motion': { motionMs: () => 180 } }, { document });
  const { AppScreenLayers } = sourceModule('src/presentation/AppScreenLayers.tsx', { react: hookReact,
    './mobile/pull-dismiss-mobile.css': {},
    '../app/useScreenTransition': transitions, './usePresentation': { usePresentation: () => presentation },
    './mobile/MobileBackNavigation': { MobileBackScope: 'back-scope' }, './mobile/pullDismissMotion': { finishPullDismiss() {} },
    './mobile/backNavigationTransition': { subscribeMobileScreenNavigation: () => () => {}, getMobileScreenNavigationMark: () => 0,
      getServerMobileScreenNavigationMark: () => 0, isMobileScreenNavigationFresh: () => false },
    'react-router-dom': { UNSAFE_LocationContext: { Provider: 'route-context' } },
  }, { document });
  return {
    render(state, entryKey, action = 'PUSH', scope = 'account:false') {
      presentation = state.presentation;
      let tree, attempts = 0;
      do {
        cursor = 0; effects = []; dirty = false;
        tree = AppScreenLayers({ screenKey: state.screenTransitionKey, mobileProfileKey: state.mobileProfileKey, webPortalScope: state.webPortalScope,
          snapshot: { content: React.createElement('workspace'), mainClassName: 'screen', ariaLabel: 'Workspace' }, reduceMotion: true,
          skipLayerTransition: false, mainContentRef: { current: null }, onScroll() {},
          navigation: { location: { key: entryKey, pathname: state.pathname, search: '', hash: '', state: null }, navigationType: action, scope } });
        effects.forEach(fn => fn());
        assert.ok(++attempts <= 8, 'Layer effects must settle');
      } while (dirty);
      const layers = React.Children.toArray(tree.props.children).map(element => ({ id: element.key, active: element.props.active, layer: element.props.layer }));
      return { layers, active: layers.find(layer => layer.active) };
    },
  };
}

test('actual ordinary and Timeline reader layer IDs survive mobile and WEB resizes with App-derived keys', () => {
  for (const timeline of [false, true]) for (const shared of [false, true]) {
    const h = mountedLayersHarness();
    const originProps = { isSharedRoute: shared, route: { kind: shared ? 'sharedProfile' : 'profile' } };
    const readerProps = { isSharedRoute: shared, route: { kind: shared ? 'sharedProject' : 'project', projectId: 'first' },
      navigationState: timeline ? { fromTimeline: true } : null, activeCategoryId: 'portal', routeCategoryId: 'portal',
      pathname: `${shared ? '/share' : '/p'}/owner/c/portal/first`, categoryPage: React.createElement('reader') };
    const origin = profileRender(originProps), reader = profileRender(readerProps), web = profileRender({ ...readerProps, presentation: 'web' });
    assert.notEqual(reader.mobileProfileKey, web.mobileProfileKey, 'The test must exercise real presentation-dependent metadata');
    const before = h.render(origin, 'origin', 'POP', `account:${shared}`);
    const opened = h.render(reader, 'reader', 'PUSH', `account:${shared}`);
    assert.notEqual(opened.active.id, before.active.id); assert.equal(opened.layers.length, 2);
    for (const state of [web, reader, web, reader]) {
      const resized = h.render(state, 'reader', 'PUSH', `account:${shared}`);
      assert.equal(resized.active.id, opened.active.id, 'Resizing alone must not remount the active reader');
      assert.equal(resized.layers.find(layer => !layer.active).id, before.active.id, 'The genuine origin remains mounted too');
    }
    const selected = h.render(profileRender({ ...readerProps, route: { ...readerProps.route, projectId: 'second' } }), 'selected', 'PUSH', `account:${shared}`);
    assert.equal(selected.active.id, opened.active.id, 'A later reader selection still uses the stable reader identity');
    const returned = h.render(origin, 'origin', 'POP', `account:${shared}`);
    assert.equal(returned.active.id, before.active.id, 'Actual Back still restores the original mounted workspace');
  }
});

test('a WEB reader entering mobile also retains its mounted ID and does not invent an underlay', () => {
  const h = mountedLayersHarness(), props = { route: { kind: 'project', projectId: 'first' }, activeCategoryId: 'portal', routeCategoryId: 'portal', categoryPage: React.createElement('reader') };
  const web = profileRender({ ...props, presentation: 'web' }), mobile = profileRender(props);
  const before = h.render(web, 'reader', 'POP');
  for (const state of [mobile, web, mobile]) {
    const resized = h.render(state, 'reader');
    assert.equal(resized.active.id, before.active.id); assert.equal(resized.layers.length, 1); assert.equal(Boolean(resized.active.layer.backUnderlay), false);
  }
});

test('presentation changes cannot disguise account scope or permission-state navigation as a resize', () => {
  const props = { route: { kind: 'project', projectId: 'first' }, activeCategoryId: 'portal', routeCategoryId: 'portal', categoryPage: React.createElement('reader') };
  const h = mountedLayersHarness();
  h.render(profileRender(), 'origin', 'POP');
  const reader = h.render(profileRender(props), 'reader');
  const account = h.render(profileRender({ ...props, presentation: 'web', auth: { user: { id: 'different-account' } } }), 'reader', 'PUSH', 'different-account:false');
  assert.notEqual(account.active.id, reader.active.id); assert.equal(account.layers.length, 1, 'Another account cannot retain prior account screens');
  const denied = h.render(profileRender({ ...props, presentation: 'mobile', isProfileAccessDenied: true }), 'denied', 'PUSH', 'different-account:false');
  assert.notEqual(denied.active.id, account.active.id, 'A real permission destination still changes the workspace');
  const sameEntry = mountedLayersHarness();
  const allowed = sameEntry.render(profileRender(props), 'reader', 'POP');
  const accessChanged = sameEntry.render(profileRender({ ...props, presentation: 'web', isProfileAccessDenied: true }), 'reader');
  assert.notEqual(accessChanged.active.id, allowed.active.id, 'Permission changes on the same browser entry cannot be classified as resizing alone');
});
