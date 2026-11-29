import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

function compile(path, require, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require, ...globals });
  return exports;
}
const EmptyState = () => null, LoadingState = () => null, ErrorState = () => null;
const FeatureInDesignPage = () => null;
const CategoryOptionsMenu = () => null, NewCategoryDialog = () => null;
const MobileReorderList = () => null;
const Icon = () => null;
const portalHierarchy = compile('../src/features/profile/portalHierarchy.ts');
function harness() {
  let presentation = 'mobile';
  let auth = { isAuthenticated: true, viewerProfileId: 'owner', phase: 'authenticated' };
  const slots = []; let cursor = 0;
  const effects = [], pendingEffects = [];
  const timers = new Map();
  let now = 0, nextTimer = 0;
  const window = {
    setTimeout(callback, delay) {
      const timer = ++nextTimer;
      timers.set(timer, { callback, deadline: now + delay });
      return timer;
    },
    clearTimeout(timer) { timers.delete(timer); },
  };
  const react = {
    ...React, useMemo: fn => fn(),
    useRef(value) {
      const index = cursor++;
      return slots[index] ??= { current: value };
    },
    useEffect(effect, deps) {
      const index = cursor++;
      const previous = effects[index];
      if (previous && deps.every((dep, i) => Object.is(dep, previous.deps[i]))) return;
      pendingEffects.push(() => {
        previous?.cleanup?.();
        effects[index] = { deps, cleanup: effect() };
      });
    },
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
    },
  };
  const { PortalsPage } = compile('../src/features/profile/PortalsPage.tsx', name => {
    if (name.endsWith('.css')) return {};
    if (name.endsWith('/SavedChangeNotice')) return { SavedChangeNotice: () => null };
    if (name === 'react') return react;
    if (name === 'lucide-react') return { ChevronLeftIcon: Icon, ChevronRightIcon: Icon, CheckIcon: Icon, PlusIcon: Icon, XIcon: Icon, LayoutGridIcon: Icon, ListIcon: Icon };
    if (name.endsWith('/AuthContext')) return { useAuth: () => auth };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/useMobilePortalScrollFade')) return { useMobilePortalScrollFade: () => () => {} };
    if (name.endsWith('/FeatureInDesignPage')) return { FeatureInDesignPage };
    if (name.endsWith('/StateViews')) return { EmptyState, LoadingState, ErrorState };
    if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon: Icon };
    if (name.endsWith('/categoryIcons')) return { getCategoryIcon: () => Icon };
    if (name.endsWith('/CategoryOptionsMenu')) return { CategoryOptionsMenu };
    if (name.endsWith('/NewCategoryDialog')) return { NewCategoryDialog };
    if (name.endsWith('/MobileReorderList')) return { MobileReorderList };
    if (name.endsWith('/useCategoryManagement')) return { MAX_CATEGORY_LABEL: 40 };
    if (name === './portalHierarchy') return portalHierarchy;
    throw new Error(`Unexpected import: ${name}`);
  }, { window });
  const chosen = [];
  const profile = { id: 'owner', categories: [
    { id: 'typography', label: 'Typography', iconName: 'type' },
    { id: 'design', label: 'Graphic Design', iconName: 'window' },
  ] };
  let continued = 0, retried = 0;
  const props = { profileQuery: { status: 'ready', profile, retry: () => retried++ },
    management: { categoryIcons: {}, arrangement: { categoryOrder: ['typography', 'design'], hiddenCategoryIds: [] },
      pending: null, failure: null, dismissFailure() {}, isLoadingArrangement: false,
      createCategory: async () => null, renameCategory: async () => false },
    theme: 'dark', accentColor: '#ff2d55', onChangeCategoryIcon() {},
    onboardingStatus: 'ready', onContinue: () => continued++, onSelectCategory: id => chosen.push(id), onBack() {} };
  return { props, chosen,
    render() {
      cursor = 0;
      const tree = PortalsPage(props);
      pendingEffects.splice(0).forEach(effect => effect());
      return tree;
    },
    advance(ms) {
      now += ms;
      for (const [id, { callback, deadline }] of timers) {
        if (deadline > now) continue;
        timers.delete(id);
        callback();
      }
    },
    setAuth: patch => { auth = { ...auth, ...patch }; }, setPresentation: value => { presentation = value; },
    get continued() { return continued; }, get retried() { return retried; } };
}
function elements(node) {
  if (!React.isValidElement(node)) return [];
  if (node.type === MobileReorderList) return [node, ...node.props.items.flatMap(item => elements(node.props.renderItem(item, {}, {})))];
  return [node, ...React.Children.toArray(node.props.children).flatMap(elements)];
}
const find = (tree, type) => elements(tree).find(node => node.type === type);

test('mobile Portals fades only the scrolling edges that have hidden rows', () => {
  let resize, mutation;
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = new Set(); resize = this; }
    observe(target) { this.targets.add(target); }
    disconnect() { this.targets.clear(); }
  }
  class MutationObserver {
    constructor(callback) { this.callback = callback; mutation = this; }
    observe(target) { this.target = target; }
    disconnect() { this.target = undefined; }
  }
  const listeners = new Map();
  const classes = new Set(['is-at-top', 'is-at-bottom']);
  const rows = {}, replacementRows = {};
  const scroller = {
    children: [rows], scrollTop: 0, scrollHeight: 180, clientHeight: 200,
    classList: { toggle(name, force) { if (force) classes.add(name); else classes.delete(name); } },
    addEventListener(name, handler, options) { listeners.set(name, handler); assert.equal(options?.passive, true); },
    removeEventListener(name, handler) { if (listeners.get(name) === handler) listeners.delete(name); },
  };
  const { useMobilePortalScrollFade } = compile('../src/presentation/mobile/useMobilePortalScrollFade.ts', name => {
    assert.equal(name, 'react');
    return { useCallback: callback => callback, useRef: current => ({ current }) };
  }, { ResizeObserver, MutationObserver });
  const attach = useMobilePortalScrollFade();
  attach(scroller);
  const assertEdges = (top, bottom) => {
    assert.equal(classes.has('is-at-top'), top);
    assert.equal(classes.has('is-at-bottom'), bottom);
  };
  assertEdges(true, true);
  assert.deepEqual(resize.targets, new Set([scroller, rows]));
  assert.equal(mutation.target, scroller);

  scroller.scrollHeight = 500;
  resize.callback();
  assertEdges(true, false);
  scroller.scrollTop = 140;
  listeners.get('scroll')();
  assertEdges(false, false);
  scroller.scrollTop = 300;
  listeners.get('scroll')();
  assertEdges(false, true);

  scroller.children = [replacementRows];
  scroller.scrollHeight = 620;
  mutation.callback();
  assertEdges(false, false);
  assert.deepEqual(resize.targets, new Set([scroller, replacementRows]));

  attach(null);
  assert.equal(listeners.size, 0);
  assert.equal(resize.targets.size, 0);
  assert.equal(mutation.target, undefined);
});

test('mobile Portals lists the confirmed owner portals in saved order and selects by stable id', () => {
  const h = harness();
  let wentBack = 0;
  h.props.onBack = () => wentBack++;
  const header = find(h.render(), 'header');
  const headerChildren = React.Children.toArray(header.props.children);
  assert.equal(headerChildren[0].props['aria-label'], 'Go back');
  assert.equal(headerChildren[1].props.id, 'mobile-portals-title');
  const scroller = elements(h.render()).find(node => node.props.className?.includes('mobile-portals-scroll'));
  assert.match(scroller.props.className, /\bsidebar-scroll-fade\b/);
  assert.equal(typeof scroller.ref, 'function');
  headerChildren[0].props.onClick();
  assert.equal(wentBack, 1);
  const buttons = elements(h.render()).filter(node => node.type === 'button' && node.props.className === 'mobile-portal-row');
  assert.deepEqual(buttons.map(button => find(button, 'span').props.children), ['Typography', 'Graphic Design']);
  buttons[1].props.onClick();
  assert.deepEqual(h.chosen, ['design']);
});

test('profile Portals exposes one explicit close while the account collection retains its Back action', () => {
  const h = harness();
  let closed = 0;
  h.props.onBack = () => closed++;
  const closeButtons = tree => elements(tree).filter(node => node.type === 'button' && node.props['aria-label'] === 'Close portals');
  assert.equal(h.render().props['data-mobile-profile-popup'], undefined);
  assert.equal(closeButtons(h.render()).length, 0);
  elements(h.render()).find(node => node.props['aria-label'] === 'Go back').props.onClick();
  assert.equal(closed, 1);
  h.props.profileContext = true;
  const popup = h.render();
  assert.equal(popup.props['data-mobile-profile-popup'], '');
  assert.equal(closeButtons(popup).length, 1);
  closeButtons(popup)[0].props.onClick();
  assert.equal(closed, 2, 'The visible close delegates to the existing profile dismissal');
  assert.ok(elements(popup).some(node => node.props['aria-label'] === 'Add portal'), 'The frame preserves owner actions');
});

test('the owner workspace can opt into the popup frame without adopting public-profile access', () => {
  const h = harness();
  h.props.profileContext = false;
  h.props.profilePopup = true;
  const owner = h.render();
  assert.equal(owner.props['data-mobile-profile-popup'], '');
  assert.ok(elements(owner).some(node => node.props['aria-label'] === 'Close portals'));
  assert.ok(find(owner, MobileReorderList));
  assert.ok(elements(owner).some(node => node.props['aria-label'] === 'Add portal'));
  h.setAuth({ isAuthenticated: false, viewerProfileId: null });
  const guest = h.render();
  assert.equal(find(guest, MobileReorderList), undefined);
  assert.equal(find(guest, EmptyState).props.action.label, 'Sign in');
  h.setAuth({ isAuthenticated: true, viewerProfileId: 'another-account' });
  const another = h.render();
  assert.equal(find(another, MobileReorderList), undefined);
  assert.equal(find(another, ErrorState).props.title, 'Your profile isn’t available');
  h.setAuth({ viewerProfileId: 'owner' });
  h.props.onboardingStatus = 'required';
  assert.equal(find(h.render(), EmptyState).props.title, 'Create your profile');
});

test('signed-out and profile-setup states continue through the existing account flow', () => {
  const h = harness();
  h.setAuth({ isAuthenticated: false, viewerProfileId: null });
  const guest = h.render();
  assert.equal(elements(guest).some(node => node.type === 'button' && node.props['aria-label'] !== 'Go back'), false);
  find(guest, EmptyState).props.action.onClick();
  h.setAuth({ isAuthenticated: true });
  h.props.onboardingStatus = 'required';
  find(h.render(), EmptyState).props.action.onClick();
  assert.equal(h.continued, 2);
  h.props.onboardingStatus = 'not-required';
  assert.equal(find(h.render(), EmptyState).props.action, undefined);
});

test('loading, failure, missing profile and empty data never substitute another creator’s portals', () => {
  const h = harness();
  h.setAuth({ isInitializing: true });
  assert.ok(find(h.render(), LoadingState));
  h.setAuth({ isInitializing: false });
  const owner = h.props.profileQuery.profile;
  h.props.profileQuery.profile = null;
  for (const status of ['idle', 'loading']) {
    h.props.profileQuery.status = status;
    assert.ok(find(h.render(), LoadingState));
  }
  h.props.profileQuery.profile = owner;
  h.props.profileQuery.status = 'error';
  find(h.render(), ErrorState).props.onRetry();
  assert.equal(h.retried, 1);
  for (const status of ['ready', 'not-found']) {
    h.props.profileQuery.status = status;
    h.props.profileQuery.profile = { id: 'someone-else', categories: [{ id: 'private', label: 'Private' }] };
    assert.ok(find(h.render(), ErrorState));
    assert.equal(elements(h.render()).some(node => node.type === 'button' && node.props['aria-label'] !== 'Go back'), false);
  }
  h.props.profileQuery = { ...h.props.profileQuery, status: 'ready', profile: { id: 'owner', categories: [] } };
  assert.ok(find(h.render(), EmptyState));
});

test('WEB retains its existing Portals destination regardless of account state', () => {
  const h = harness();
  h.setPresentation('web');
  assert.equal(h.render().type, FeatureInDesignPage);
  h.setAuth({ isAuthenticated: false });
  assert.equal(h.render().type, FeatureInDesignPage);
});

test('profile entry reuses the owner list and keeps its existing editing controls', () => {
  const h = harness();
  h.props.profileContext = true;
  const tree = h.render();
  assert.deepEqual(Array.from(find(tree, MobileReorderList).props.items, item => item.id), ['typography', 'design']);
  assert.equal(find(tree, MobileReorderList).props.disabled, false);
  assert.equal(elements(tree).filter(node => node.type === CategoryOptionsMenu).length, 2);
  assert.ok(elements(tree).some(node => node.props['aria-label'] === 'Add portal'));
});

test('visitor and guest profile entry shows that creator’s canonical portals without owner actions', () => {
  for (const isAuthenticated of [true, false]) {
    const h = harness();
    h.props.profileContext = true;
    h.props.onboardingStatus = 'required';
    h.setAuth({ isAuthenticated, viewerProfileId: isAuthenticated ? 'viewer' : null });
    h.props.profileQuery.profile = { id: 'creator', name: 'Creator', categories: [
      { id: 'design', label: 'Creator Design', iconName: 'window' },
      { id: 'typography', label: 'Creator Type', iconName: 'type' },
    ] };
    // Another account's arrangement must not reorder or hide the creator's rows.
    h.props.management.arrangement.hiddenCategoryIds = ['design'];
    h.props.management.reorderCategories = () => assert.fail('Visitor tried to reorder');
    const tree = h.render();
    const list = find(tree, MobileReorderList);
    assert.deepEqual(Array.from(list.props.items, item => item.id), ['design', 'typography']);
    assert.equal(list.props.disabled, true);
    list.props.onReorder([...list.props.items].reverse());
    assert.equal(elements(tree).some(node => node.type === CategoryOptionsMenu), false);
    assert.equal(elements(tree).some(node => node.props['aria-label'] === 'Add portal'), false);
    const rows = elements(tree).filter(node => node.props.className === 'mobile-portal-row');
    assert.ok(rows.every(node => node.props['data-hidden'] === undefined));
    rows[0].props.onClick();
    assert.deepEqual(h.chosen, ['design']);
    h.props.profileQuery.status = 'error';
    assert.ok(find(h.render(), ErrorState));
    assert.equal(find(h.render(), MobileReorderList), undefined);
  }
});

test('portal reordering saves the complete ordered IDs through the existing management boundary', async () => {
  const h = harness(), saves = [];
  h.props.management.reorderCategories = async ids => { saves.push(Array.from(ids)); return true; };
  const list = find(h.render(), MobileReorderList);
  assert.equal(list.props.disabled, false);
  list.props.onReorder([...list.props.items].reverse());
  await Promise.resolve();
  assert.deepEqual(saves, [['design', 'typography']]);
  assert.deepEqual(h.chosen, []);
  // No local committed draft conceals a failed save or a later canonical reload.
  assert.deepEqual(Array.from(find(h.render(), MobileReorderList).props.items, item => item.id), ['typography', 'design']);
});

test('portal hold cannot start while editing or saving, and hidden portals keep a separate group', () => {
  const h = harness();
  h.props.management.arrangement.hiddenCategoryIds = ['typography'];
  let list = find(h.render(), MobileReorderList);
  assert.deepEqual(Array.from(list.props.items, item => item.id), ['design', 'typography']);
  assert.equal(list.props.groupForItem(list.props.items[0]), 'visible');
  assert.equal(list.props.groupForItem(list.props.items[1]), 'hidden');
  h.props.management.pending = { kind: 'arrangement' };
  assert.equal(find(h.render(), MobileReorderList).props.disabled, true);
  h.props.management.pending = null;
  elements(h.render()).find(node => node.type === CategoryOptionsMenu).props.onRenameStart();
  assert.equal(find(h.render(), MobileReorderList).props.disabled, true);
});

const byLabel = (tree, label) => elements(tree).find(node => node.props['aria-label'] === label);
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

test('plus creates through management, retains the dialog on failure and opens the confirmed new portal', async () => {
  const h = harness();
  byLabel(h.render(), 'Add portal').props.onClick();
  assert.ok(find(h.render(), NewCategoryDialog));
  find(h.render(), NewCategoryDialog).props.onCreate('My portal', 'camera');
  await flush();
  assert.ok(find(h.render(), NewCategoryDialog));
  assert.deepEqual(h.chosen, []);
  h.props.management.createCategory = async (label, icon) => {
    assert.equal(label, 'My portal'); assert.equal(icon, 'camera');
    return { id: 'created-portal' };
  };
  find(h.render(), NewCategoryDialog).props.onCreate('My portal', 'camera');
  await flush();
  assert.equal(find(h.render(), NewCategoryDialog), undefined);
  assert.deepEqual(h.chosen, ['created-portal']);
});

test('row options retain rejected drafts and confirm a saved rename in green before closing', async () => {
  const h = harness(); const calls = [];
  h.props.management.toggleCategoryHidden = id => calls.push(['hide', id]);
  h.props.management.deleteCategory = id => calls.push(['delete', id]);
  h.props.management.readDeletionCapability = id => calls.push(['capability', id]);
  h.props.onChangeCategoryIcon = id => calls.push(['icon', id]);
  const menu = elements(h.render()).filter(node => node.type === CategoryOptionsMenu)[1];
  assert.equal(menu.props.mobile, true);
  menu.props.onHideToggle(); menu.props.onChangeIcon(); menu.props.readDeletionCapability();
  assert.deepEqual(calls, [['hide', 'design'], ['icon', 'design'], ['capability', 'design']]);
  assert.deepEqual(h.chosen, []);
  menu.props.onRenameStart();
  byLabel(h.render(), 'Rename Graphic Design').props.onChange({ target: { value: 'New name' } });
  const submit = () => find(h.render(), 'form').props.onSubmit({ preventDefault() {} });
  const saveButton = () => byLabel(h.render(), 'Save portal name');
  let resolveRename;
  h.props.management.renameCategory = (id, label) => {
    assert.equal(id, 'design');
    assert.equal(label, 'New name');
    h.props.management.pending = { kind: 'rename', categoryId: id };
    return new Promise(resolve => { resolveRename = resolve; });
  };
  submit();
  assert.equal(saveButton().props.disabled, true);
  assert.equal(saveButton().props.children.props.style, undefined);
  h.props.management.pending = null;
  resolveRename(false);
  await flush();
  assert.equal(byLabel(h.render(), 'Rename Graphic Design').props.value, 'New name');
  assert.equal(saveButton().props.disabled, false);
  assert.equal(saveButton().props.children.props.style, undefined);

  submit();
  h.props.profileQuery.profile.categories[1].label = 'New name';
  h.props.management.pending = null;
  resolveRename(true);
  await flush();
  const saved = saveButton();
  assert.equal(saved.props.disabled, true);
  assert.equal(saved.props.children.props.keepColor, true);
  assert.equal(saved.props.children.props.style.color, 'var(--status-success)');
  assert.ok(elements(h.render()).some(node => node.props.role === 'status' && node.props.children === 'Portal name saved'));
  h.advance(849);
  assert.ok(find(h.render(), 'form'));
  h.advance(1);
  assert.equal(find(h.render(), 'form'), undefined);
  assert.ok(elements(h.render()).some(node => node.props.className === 'mobile-portal-label' && node.props.children === 'New name'));
  assert.deepEqual(h.chosen, []);
});

test('pending or unreadable arrangement disables editing, while empty owner profiles retain Add', () => {
  const h = harness();
  h.props.management.arrangementError = 'Unavailable';
  assert.equal(byLabel(h.render(), 'Add portal').props.disabled, true);
  for (const menu of elements(h.render()).filter(node => node.type === CategoryOptionsMenu)) assert.equal(menu.props.disabled, true);
  h.props.management.arrangementError = null;
  h.props.management.pending = { kind: 'create', categoryId: null };
  assert.equal(byLabel(h.render(), 'Add portal').props.disabled, true);
  h.props.management.pending = null;
  h.props.profileQuery.profile.categories = [];
  assert.equal(byLabel(h.render(), 'Add portal').props.disabled, false);
});

test('mobile project index owns the entire width including wider phones and restores without changing preferences', () => {
  const { allocateProjectPanels: allocate } = compile('../src/utils/projectPanelLayout.ts');
  for (const width of [0, 320, 390, 440, 592, 639]) {
    const preferences = [width, true, true, 315, 400, 304, 'response', null, false];
    const before = allocate(...preferences);
    const index = allocate(...preferences, true);
    assert.deepEqual([index.indexWidth, index.workWidth, index.responseWidth], [width, 0, 0]);
    assert.equal(index.singlePanel, 'index');
    assert.equal(index.indexOpen, true);
    assert.equal(index.responseOpen, false);
    assert.deepEqual(allocate(...preferences), before);
  }
});

test('portal view switch preserves stable selection and saved order without a management write',()=>{
 const h=harness();let tree=h.render();
 assert.equal(tree.props['data-portals-layout'],'list');
 elements(tree).find(n=>n.props['aria-label']==='Show portals as cards').props.onClick();tree=h.render();
 assert.equal(tree.props['data-portals-layout'],'grid');
 const list=find(tree,MobileReorderList);assert.equal(list.props.layout,'grid');
 assert.deepEqual(Array.from(list.props.items,item=>item.id),['typography','design']);
 elements(tree).filter(n=>n.type==='button'&&n.props.className==='mobile-portal-row')[1].props.onClick();assert.deepEqual(h.chosen,['design']);
 elements(tree).find(n=>n.props['aria-label']==='Show portals as list').props.onClick();assert.equal(h.render().props['data-portals-layout'],'list');
});

test('the mobile Portals screen shows roots and reorders only their saved slots', () => {
  const h = harness();
  const child = { id: 'lettering', label: 'Lettering', iconName: 'type', parentId: 'typography' };
  const grandchild = { id: 'posters', label: 'Posters', iconName: 'type', parentId: 'lettering' };
  const orphan = { id: 'available-child', label: 'Available child', iconName: 'window', parentId: 'unavailable-parent' };
  h.props.profileQuery.profile.categories.push(child, grandchild, orphan);
  h.props.management.arrangement.categoryOrder = ['typography', 'lettering', 'design', 'posters', 'available-child'];
  const writes = [];
  h.props.management.reorderCategories = order => writes.push(Array.from(order));
  const list = find(h.render(), MobileReorderList);
  assert.deepEqual(Array.from(list.props.items, item => item.id), ['typography', 'design', 'available-child']);
  list.props.onReorder([list.props.items[1], list.props.items[0], list.props.items[2]]);
  assert.deepEqual(writes, [['design', 'lettering', 'typography', 'posters', 'available-child']]);
});

test('a parent lists only direct children and keeps nested descendants in their order slots', () => {
  const categories = [
    { id: 'a' }, { id: 'b' }, { id: 'child-1', parentId: 'a' }, { id: 'other-child', parentId: 'b' },
    { id: 'grandchild', parentId: 'child-1' }, { id: 'child-2', parentId: 'a' },
  ];
  assert.deepEqual(Array.from(portalHierarchy.portalChildren(categories, 'a'), category => category.id), ['child-1', 'child-2']);
  assert.deepEqual(Array.from(portalHierarchy.applyPortalOrder(categories.map(category => category.id), ['child-2', 'child-1'])),
    ['a', 'b', 'child-2', 'other-child', 'grandchild', 'child-1']);
});
