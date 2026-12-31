import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const block = source.slice(source.indexOf('  const confirmedWebReader ='), source.indexOf('  // Pointer, touch, or keyboard intent'));
const readiness = source.slice(source.indexOf('  const isOwnerProfileRefreshing ='), source.indexOf('  // An account can exist without a profile'));
assert.ok(block && readiness);
const file = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let pendingCondition;
function visit(node) {
  if (ts.isConditionalExpression(node)
    && node.condition.getText(file).includes('viewedProfileQuery.status')
    && node.whenTrue.getText(file).includes('label="Opening profile…"')) pendingCondition = node.condition.getText(file);
  ts.forEachChild(node, visit);
}
visit(file);
assert.ok(pendingCondition, 'The route owns its existing initial profile-loading surface');
const projectPortals = sourceModule('src/features/projects/projectPortals.ts');
const { canAccessProfile } = sourceModule('src/domain/contentPlacement.ts', { '../features/projects/projectPortals': projectPortals });
const compiled = ts.transpileModule(`function render(input) {
  const { presentation, auth, follows, route, routeProfileId, routeCategoryId, activeProjectId, viewedProfileQuery, isSharedRoute } = input;
  ${block}
  ${readiness}
  return { viewedProfile, isWebReaderLoading, isProfileRouteReady, activeCategoryId, wholeWorkspaceLoading: Boolean(${pendingCondition}) };
}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

function fixture() {
  let reference;
  const profile = { id: 'creator', isPrivate: false, categories: [{ id: 'portal' }], projects: [
    { id: 'alpha', categoryId: 'portal' }, { id: 'beta', categoryId: 'portal' }, { id: 'elsewhere', categoryId: 'another' },
  ] };
  const state = { presentation: 'web', auth: { isAuthenticated: true, isInitializing: false, phase: 'authenticated', user: { id: 'account' }, viewerProfileId: 'creator' },
    follows: { isResolving: false, isFollowing: false }, route: { kind: 'project' }, routeProfileId: 'creator', routeCategoryId: 'portal', activeProjectId: 'alpha',
    viewedProfileQuery: { status: 'ready', profile }, isSharedRoute: false };
  const render = vm.runInNewContext(`${compiled}; render`, { canAccessProfile, ...projectPortals, useRef(initial) { return reference ??= { current: initial }; } });
  return { profile, state, render(changes = {}) { Object.assign(state, changes); return render(state); },
    pending(changes = {}) { return this.render({ activeProjectId: 'beta', viewedProfileQuery: { status: 'loading', profile: null }, ...changes }); } };
}

test('WEB same-portal uncached selection retains only its confirmed workspace until media resolves', () => {
  const h = fixture();
  h.render();
  let result = h.pending();
  assert.equal(result.viewedProfile, h.profile);
  assert.equal(result.isWebReaderLoading, true);
  assert.equal(result.isProfileRouteReady, true);
  assert.equal(result.activeCategoryId, 'portal');
  assert.equal(result.wholeWorkspaceLoading, false);
  const resolved = { ...h.profile, projects: [...h.profile.projects, { id: 'new', categoryId: 'portal' }] };
  result = h.render({ viewedProfileQuery: { status: 'ready', profile: resolved } });
  assert.equal(result.viewedProfile, resolved);
  assert.equal(result.isWebReaderLoading, false);
  assert.equal(result.isProfileRouteReady, true);
});

test('first entry and unknown or differently placed projects keep truthful route loading', () => {
  const first = fixture(), firstResult = first.pending();
  assert.equal(firstResult.viewedProfile, null);
  assert.equal(firstResult.isWebReaderLoading, false);
  assert.equal(firstResult.wholeWorkspaceLoading, true);
  for (const activeProjectId of ['unknown', 'elsewhere']) {
    const h = fixture(); h.render();
    const result = h.pending({ activeProjectId });
    assert.equal(result.viewedProfile, null);
    assert.equal(result.isWebReaderLoading, false);
    assert.equal(result.wholeWorkspaceLoading, true);
  }
});

test('WEB retention is immediately masked across account, creator, portal, route and presentation boundaries', () => {
  for (const change of [
    { presentation: 'mobile' }, { routeProfileId: 'other' }, { routeCategoryId: 'another' }, { route: { kind: 'profile' } },
    { isSharedRoute: true }, { auth: { user: { id: 'another' }, viewerProfileId: 'creator', isAuthenticated: true, phase: 'authenticated' } },
    { auth: { user: { id: 'account' }, viewerProfileId: 'other', isAuthenticated: true, phase: 'authenticated' } },
    { auth: { user: { id: 'account' }, viewerProfileId: 'creator', isAuthenticated: true, phase: 'authenticating' } },
    { auth: { user: { id: 'account' }, viewerProfileId: 'creator', isAuthenticated: true, phase: 'signing-out' } },
    { auth: { user: { id: 'account' }, viewerProfileId: 'creator', isAuthenticated: true, phase: 'authenticated', isInitializing: true } },
    { auth: { user: null, viewerProfileId: null, isAuthenticated: false, phase: 'unauthenticated' } },
  ]) {
    const h = fixture(); h.render();
    const original = { ...h.state };
    const result = h.pending(change);
    assert.equal(result.viewedProfile, null, JSON.stringify(change));
    assert.equal(result.isWebReaderLoading, false);
    const returned = h.render({ ...original, activeProjectId: 'beta', viewedProfileQuery: { status: 'loading', profile: null } });
    assert.equal(returned.isWebReaderLoading, false, 'Leaving a scope discards its retained record');
  }
});

test('query errors, not-found and idle clear retention instead of reviving stale content on retry', () => {
  for (const status of ['error', 'not-found', 'idle']) {
    const h = fixture(); h.render(); h.pending();
    const result = h.render({ viewedProfileQuery: { status, profile: null } });
    assert.equal(result.viewedProfile, null);
    assert.equal(result.isWebReaderLoading, false);
    assert.equal(h.pending().isWebReaderLoading, false);
  }
});

test('private access is rechecked and shared hidden work is never retained', () => {
  const owner = fixture(); owner.profile.isPrivate = true; owner.render();
  assert.equal(owner.pending().isWebReaderLoading, true, 'An authenticated owner retains their confirmed index');
  for (const follows of [{ isFollowing: false, isResolving: false }, { isFollowing: true, isResolving: true }]) {
    const h = fixture(); h.profile.isPrivate = true;
    h.state.auth.viewerProfileId = 'follower'; h.state.follows = { isFollowing: true, isResolving: false }; h.render();
    assert.equal(h.pending().isWebReaderLoading, true);
    assert.equal(h.render({ follows }).isWebReaderLoading, false);
    assert.equal(h.render({ follows: { isFollowing: true, isResolving: false } }).isWebReaderLoading, false, 'Lost or unresolved access discards the old record');
  }
  const shared = fixture(); shared.state.isSharedRoute = true; shared.state.route.kind = 'sharedProject';
  shared.profile.projects[1].isPubliclyVisible = false; shared.render();
  assert.equal(shared.pending().isWebReaderLoading, false);
  const privateShared = fixture(); privateShared.state.isSharedRoute = true; privateShared.state.route.kind = 'sharedProject';
  privateShared.profile.isPrivate = true; privateShared.render();
  assert.equal(privateShared.pending().isWebReaderLoading, false);
});

test('a successful query for another identity, portal or selected project cannot seed a confirmed reader', () => {
  for (const changed of [
    profile => ({ ...profile, id: 'other' }), profile => ({ ...profile, categories: [] }), profile => ({ ...profile, projects: [] }),
  ]) {
    const h = fixture(); h.render({ viewedProfileQuery: { status: 'ready', profile: changed(h.profile) } });
    assert.equal(h.pending().isWebReaderLoading, false);
  }
});

function panelFixture({ width = 1280, collapsed = false, presentation = 'web', enabled = true, scope = 'creator:portal' } = {}) {
  const slots = [], pending = [], changes = [], observers = [];
  let cursor = 0, dirty = false;
  const state = { collapsed, presentation, enabled, scope };
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, next => {
        const value = typeof next === 'function' ? next(slots[index].value) : next;
        if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; }
      }];
    },
    useEffect(effect, dependencies) {
      const index = cursor++, previous = slots[index];
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        slots[index] = { dependencies, cleanup: previous?.cleanup };
        pending.push(() => { slots[index].cleanup?.(); slots[index].cleanup = effect(); });
      }
    },
    useCallback: callback => callback,
  };
  const root = { clientWidth: width };
  const { useDesktopProjectPanels } = sourceModule('src/components/profile/useDesktopProjectPanels.ts', {
    react, '../../presentation/usePresentation': { usePresentation: () => state.presentation },
  }, { document: { documentElement: root }, ResizeObserver: class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(element) { assert.equal(element, root); }
    disconnect() { this.disconnected = true; }
  } });
  const render = () => {
    for (let pass = 0; pass < 10; pass++) {
      cursor = 0; dirty = false;
      const value = useDesktopProjectPanels(state.enabled, state.scope, state.collapsed,
        next => { changes.push(next); state.collapsed = next; });
      pending.splice(0).forEach(effect => effect());
      if (!dirty) return value;
    }
    assert.fail('Panel state must settle');
  };
  return { state, changes, observers, render,
    resize(next) { root.clientWidth = next; observers[0].callback([{ contentRect: { width: next } }]); },
    unmount() { slots.forEach(slot => slot.cleanup?.()); },
  };
}

test('narrow WEB viewer opens one overlay at a time without rewriting wide-screen sidebar memory', () => {
  const h = panelFixture();
  let panels = h.render();
  assert.equal(panels.overlay, false); assert.equal(panels.sidebarOpen, true);
  panels.onSidebarToggle(); panels = h.render();
  assert.deepEqual(h.changes, [true]); assert.equal(panels.sidebarOpen, false);
  h.resize(1100); panels = h.render();
  assert.equal(panels.overlay, true); assert.equal(panels.activePanel, null);
  panels.onSidebarToggle(); panels = h.render();
  assert.equal(panels.activePanel, 'sidebar'); assert.equal(panels.sidebarOpen, true);
  panels.onPanelChange('index'); panels = h.render();
  assert.equal(panels.activePanel, 'index'); assert.equal(panels.sidebarOpen, false);
  panels.onPanelChange('response'); panels = h.render();
  assert.equal(panels.activePanel, 'response');
  panels.onPanelChange(null); panels = h.render();
  assert.equal(panels.activePanel, null);
  assert.deepEqual(h.changes, [true], 'Overlay changes remain transient');
  h.resize(1280); panels = h.render();
  assert.equal(panels.overlay, false); assert.equal(panels.sidebarOpen, false);
  h.unmount(); assert.equal(h.observers[0].disconnected, true);
});

test('viewer overlay resets on creator or portal scope changes and never selects MOBILE presentation', () => {
  const h = panelFixture({ width: 900 });
  let panels = h.render();
  panels.onPanelChange('response'); assert.equal(h.render().activePanel, 'response');
  h.state.scope = 'other:portal'; panels = h.render();
  assert.equal(panels.activePanel, null);
  h.state.presentation = 'mobile'; panels = h.render();
  assert.equal(panels.overlay, false);
  h.state.presentation = 'web'; h.state.enabled = false; panels = h.render();
  assert.equal(panels.overlay, false, 'Public and non-viewer routes cannot opt into overlays');
  assert.deepEqual(h.changes, []);
  h.unmount();
});

test('App enables desktop viewer overlays only for a selected in-app project with a confirmed portal', () => {
  let call;
  const visitCall = node => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useDesktopProjectPanels') call = node;
    ts.forEachChild(node, visitCall);
  };
  visitCall(file); assert.ok(call);
  const enabled = vm.runInNewContext(`(activeProjectId, activeCategory, isSharedRoute) => (${call.arguments[0].getText(file)})`);
  assert.equal(enabled('work', { id: 'portal' }, false), true);
  assert.equal(enabled(null, { id: 'portal' }, false), false, 'Empty and unselected portals keep their existing index opener');
  assert.equal(enabled('work', null, false), false);
  assert.equal(enabled('work', { id: 'portal' }, true), false, 'Public shared links never activate in-app overlays');
});

test('actual reading header retains its full title and right-side order while openers follow closed panels', () => {
  const { DesktopProjectPageBar, ProjectPanelButton } = sourceModule('src/components/media/DesktopProjectPageBar.tsx', {
    react: React, 'lucide-react': { ListIcon: 'list', PanelLeftIcon: 'panel-left', PanelRightIcon: 'panel-right' },
    '../../presentation/usePresentation': { usePresentation: () => 'web' },
    '../ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' },
    './ProjectPagesPerRowControl': { ProjectPagesPerRowControl: 'density' }, './desktop-project-workspace.css': {},
  });
  const title = 'A very long project title that remains visible and has its complete words in the tooltip';
  for (const open of [false, true]) {
    const calls = [], counter = React.createElement('counter'), creator = React.createElement('creator'), details = React.createElement('details-toggle');
    const header = DesktopProjectPageBar({ title, counter, creator, detailsControl: details, density: { value: 3 },
      workspaceControls: { sidebarOpen: open, projectsOpen: open,
        onSidebarToggle: () => calls.push('sidebar'), onProjectsToggle: () => calls.push('projects') } });
    const children = React.Children.toArray(header.props.children);
    const controls = children.find(node => node.props['aria-label'] === 'Project panels');
    const heading = children.find(node => node.props['data-project-page-title'] !== undefined);
    const right = children.find(node => node.props['data-project-page-controls'] !== undefined);
    assert.equal(heading.type, 'h2'); assert.equal(heading.props.title, title); assert.equal(heading.props.children, title);
    assert.equal(heading.props.tabIndex, 0, 'Keyboard users can focus the truncated title');
    const buttons = React.Children.toArray(controls?.props.children)
      .map(node => node.type === ProjectPanelButton ? ProjectPanelButton(node.props) : node);
    assert.deepEqual(buttons.map(button => button.props['aria-label']), open ? [] : ['Show sidebar', 'Show projects']);
    for (const button of buttons) { assert.equal(button.props['aria-expanded'], open); assert.equal(button.props.title, button.props['aria-label']); button.props.onClick(); }
    assert.deepEqual(calls, open ? [] : ['sidebar', 'projects']);
    assert.deepEqual(React.Children.toArray(right.props.children).map(node => node.type), ['counter', 'creator', 'details-toggle']);
    if (!open) assert.equal(buttons[1].props.children.props.icon, 'list');
  }
});
