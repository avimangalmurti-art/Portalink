import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const withClass = (tree, name) => nodes(tree).find(node => node.props.className?.split(' ').includes(name));
const { JourneyToggle } = sourceModule('src/features/journey/JourneyToggle.tsx', { react: React, './journey.css': {} });
const { CatalogueProjectGrid } = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
  react: { ...React, useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: initial => ({ current: initial }), useEffect() {} }, './JustifiedImageWall': { JustifiedImageWall: 'fixed-wall' },
  'react-dom': { flushSync: run => run() },
  '../../presentation/usePresentation': { usePresentation: () => 'web' },
  '../../utils/pinchGesture': sourceModule('src/utils/pinchGesture.ts'),
  './catalogueGridGesture': { createCatalogueGridGesture() { assert.fail('Composition fixtures do not activate desktop gestures.'); } },
  './ProjectPageBrowsingContext': { captureCatalogueDensityAnchor: () => null, restoreCatalogueDensityAnchor: () => () => {} },
});

// Real public-grid composition and state; only child widgets, route and data
// reads are inert. Browser measurements and Instagram/Safari are verified in
// the owner preview, not inferred from this element-tree harness.
function fixture(options = {}) {
  const state = { presentation: 'mobile', active: true, viewerProfileId: null, view: 'portfolio', categoryId: null, search: new URLSearchParams(), ...options };
  const profile = { id: 'creator', name: 'Avi Mangalmurti', location: 'San Francisco, USA', avatar: '/creator.webp', headline: 'Creator bio', showJourney: true,
    categories: [{ id: 'work', label: 'Work' }], links: [], socialLinks: {}, projects: [{ id: 'project', title: 'Project', categoryId: 'work' }] };
  const slots = [], calls = [], densityCalls = [], effects = [];
  let cursor = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = { ...React,
    useState(initial) { const index = cursor++, slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next; }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; }, useMemo: create => create(),
    useEffect(effect, deps) { const index = cursor++, previous = slots[index]; if (!same(previous?.deps, deps)) { const slot = slots[index] = { deps }; effects.push(() => { previous?.cleanup?.(); slot.cleanup = effect(); }); } },
    useLayoutEffect(effect, deps) { react.useEffect(effect, deps); },
  };
  const density = { columns: 3, setColumns: value => { density.columns = value; calls.push(['density', value]); }, previewColumns: value => { density.columns = value; calls.push(['preview', value]); } };
  const controls = { theme: 'light', highContrast: false, reduceTranslucency: false, onThemeChange: theme => { controls.theme = theme; calls.push(['theme', theme]); },
    onHighContrastChange: value => { controls.highContrast = value; calls.push(['contrast', value]); }, onReduceTranslucencyChange: value => { controls.reduceTranslucency = value; calls.push(['translucency', value]); }, ...options.controls };
  const root = { inert: false };
  const { VisitorProfileGrid } = sourceModule('src/visitor/VisitorProfileGrid.tsx', {
    '../data/typefaces': { getTypefaceStack: id => `stack:${id}` },
    react, 'react-router-dom': { useSearchParams: () => [state.search, update => { state.search = update(state.search); calls.push(['search', state.search.toString()]); }] },
    '../components/ui/StateViews': { LoadingSkeleton: 'loading' }, '../components/ui/DensitySeparator': { DensitySeparator: 'density' },
    '../features/employer/EmployerOverview': { EmployerOverview: 'employer-overview' }, '../features/journey/JourneyToggle': { JourneyToggle: 'journey-toggle' },
    '../features/journey/useJourneySelection': { useJourneySelection: () => ({ view: state.view, select: value => { state.view = value; } }) },
    '../components/profile/ProfileAvatar': { ProfileAvatar: 'avatar' },
    '../components/profile/CatalogueProfileHeader': { CatalogueProfileHeader: 'catalogue-header' },
    '../components/profile/CatalogueProfileLinks': { CatalogueProfileLinks: 'catalogue-links' },
    '../components/profile/CatalogueProjectGrid': { CatalogueProjectGrid: 'catalogue-grid' },
    '../components/ui/AppearanceSwitch': { AppearanceSwitch: 'appearance-switch' }, '../components/profile/PlatformGrid': { PlatformGrid: 'links' },
    '../components/profile/JustifiedImageWall': { JustifiedImageWall: 'wall' }, '../components/profile/ProjectPreviewCard': { ProjectPreviewCard: 'project-card' },
    '../utils/projectPresentation': { getProjectAspectRatio: () => 1 }, '../features/profile/profileLinks': { resolveProfileLinks: links => links },
    '../components/profile/useCatalogueHeaderScroll': { useCatalogueHeaderScroll: () => ({ prepareViewChange() {}, onScrollToTop() {} }) },
    '../features/profile/useProjectGridDensity': { useProjectGridDensity: (...args) => { densityCalls.push(args); return density; } },
    '../app/routes': { buildPath: (_kind, params) => `/share/${params.profileId}` }, '../contexts/AuthContext': { useAuth: () => ({ viewerProfileId: state.viewerProfileId, user: null, isInitializing: false }) },
    '../presentation/usePresentation': { usePresentation: () => state.presentation },
    '../components/profile/mobileCatalogueScroll': { repairMobileCatalogueScroll: () => false, observeMobileCatalogueScroll: () => () => {} },
    '../components/profile/profile-header.css': {}, '../components/profile/MobileProfileHeaderDetails': { MobileProfileHeaderDetails: 'header-details' },
    '../features/projects/projectPortals': sourceModule('src/features/projects/projectPortals.ts'),
    './MobileCatalogueAppearance': { MobileCatalogueAppearance: 'catalogue-appearance' },
    './mobile/shared-catalogue-header.css': {},
  });
  const props = { profile, categoryId: null, appearanceControls: controls, onOpen: (...args) => calls.push(['project', ...args]), onMessage: () => calls.push(['message']),
    onBack: () => calls.push(['back']), onOpenPortals: event => calls.push(['portals', event]), onLeaveTimeline: () => calls.push(['leave-timeline']), onCaptureOpener: event => calls.push(['capture', event]) };
  return { state, profile, controls, calls, density, densityCalls, root,
    render(overrides = {}) { cursor = 0; const tree = VisitorProfileGrid({ ...props, active: state.active, categoryId: state.categoryId, ...overrides }); tree.ref.current = root; while (effects.length) effects.shift()(); return tree; },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('MOBILE public identity owns one appearance entry beside the name without exposed old switches', () => {
  for (const theme of ['light', 'dark']) for (const highContrast of [false, true]) {
    const h = fixture({ controls: { theme, highContrast } }), tree = h.render();
    assert.equal(tree.props['data-mobile-shared-header'], '');
    const name = withClass(tree, 'mobile-shared-profile-name');
    assert.equal(nodes(name).find(node => node.type === 'h1').props.children, h.profile.name);
    const appearance = nodes(name).find(node => node.type === 'catalogue-appearance');
    assert.ok(appearance);
    assert.equal(appearance.props.theme, theme); assert.equal(appearance.props.highContrast, highContrast);
    assert.equal(appearance.props.scope, h.profile.id); assert.equal(appearance.props.active, true);
    assert.equal(appearance.props.onThemeChange, h.controls.onThemeChange);
    assert.equal(appearance.props.onHighContrastChange, h.controls.onHighContrastChange);
    assert.equal(nodes(tree).filter(node => node.type === 'catalogue-appearance').length, 1);
    assert.equal(nodes(tree).some(node => node.type === 'appearance-switch'), false);
    assert.equal(nodes(tree).some(node => /Switch to .* mode/.test(node.props['aria-label'] ?? '')), false);
    const copy = withClass(tree, 'profile-identity-copy');
    assert.equal(nodes(copy).find(node => node.type === 'p').props.children, h.profile.location);
    assert.equal(nodes(tree).find(node => node.type === 'avatar').props.avatar, h.profile.avatar);
  }
});

test('shared appearance delegates current values without a profile write or navigation', () => {
  const h = fixture();
  let appearance = nodes(h.render()).find(node => node.type === 'catalogue-appearance');
  appearance.props.onThemeChange('dark'); appearance.props.onHighContrastChange(true);
  appearance = nodes(h.render()).find(node => node.type === 'catalogue-appearance');
  assert.equal(appearance.props.theme, 'dark'); assert.equal(appearance.props.highContrast, true);
  assert.deepEqual(h.calls, [['theme', 'dark'], ['contrast', true]]);
  assert.ok(h.densityCalls.every(([profile, author, source]) => profile === h.profile && author === false && source === 'public-catalogue'));
  assert.equal(h.profile.publicAppearance, undefined);
});

test('MOBILE tabs follow the city inside identity and stay outside collapsing details in Catalogue, Timeline and category views', () => {
  for (const theme of ['light', 'dark']) for (const view of ['portfolio', 'journey']) for (const categoryId of [null, 'work']) {
    const h = fixture({ controls: { theme }, view, categoryId }), tree = h.render();
    const copy = withClass(tree, 'profile-identity-copy'), navigation = withClass(copy, 'mobile-shared-profile-navigation');
    assert.ok(navigation);
    assert.ok(navigation.props.className.split(' ').includes('profile-identity-view'));
    const children = React.Children.toArray(copy.props.children);
    const cityIndex = children.findIndex(node => node.type === 'p');
    const navigationIndex = children.findIndex(node => node.props.className?.split(' ').includes('mobile-shared-profile-navigation'));
    assert.equal(children[cityIndex].props.children, h.profile.location);
    assert.equal(navigationIndex, cityIndex + 1, 'Navigation immediately follows the city in the shared identity');
    const details = nodes(tree).find(node => node.type === 'header-details');
    assert.equal(nodes(details).some(node => node.type === 'journey-toggle'), false, 'Detail collapse cannot hide or make the tabs inert');
    assert.equal(nodes(tree).filter(node => node.type === 'journey-toggle').length, 1);
    const buttons = nodes(JourneyToggle(nodes(navigation).find(node => node.type === 'journey-toggle').props)).filter(node => node.type === 'button');
    assert.deepEqual(buttons.map(button => button.props.children), ['Catalogue', 'Portals', 'Timeline']);
    assert.equal(buttons[0].props['aria-pressed'], view !== 'journey' || categoryId !== null);
    assert.equal(buttons[2].props['aria-pressed'], view === 'journey' && categoryId === null);
    assert.equal(Boolean(nodes(details).find(node => node.props.id === 'profile-navigation-tools')), view !== 'journey' || categoryId !== null);
    h.dispose();
  }
});

test('pinned Catalogue, Portals and Timeline keep their existing navigation semantics', () => {
  const h = fixture(), tree = h.render(), details = nodes(tree).find(node => node.type === 'header-details');
  const children = React.Children.toArray(details.props.children);
  const navigation = withClass(tree, 'mobile-shared-profile-navigation');
  assert.ok(children.findIndex(node => node.props.id === 'profile-navigation-tools') < children.findIndex(node => node.type === 'density'));
  const toggles = nodes(tree).filter(node => node.type === 'journey-toggle'); assert.equal(toggles.length, 1);
  assert.equal(nodes(navigation).find(node => node.type === 'journey-toggle').props, toggles[0].props);
  const buttons = nodes(JourneyToggle(toggles[0].props)).filter(node => node.type === 'button');
  assert.deepEqual(buttons.map(button => button.props.children), ['Catalogue', 'Portals', 'Timeline']);
  const opener = buttons[1], event = {};
  assert.equal(opener.props['aria-haspopup'], 'dialog'); assert.equal(opener.props['aria-controls'], 'mobile-shared-profile-navigation');
  opener.props.onClick(event); assert.deepEqual(h.calls.at(-1), ['portals', event]);
  buttons[2].props.onClick(); assert.equal(h.state.view, 'journey');
  const next = nodes(JourneyToggle(nodes(h.render()).find(node => node.type === 'journey-toggle').props)).filter(node => node.type === 'button');
  next[0].props.onClick(); assert.equal(h.state.view, 'portfolio'); assert.deepEqual(h.calls.at(-1), ['leave-timeline']);
  h.dispose();
});

test('category and Portals return still clear their existing view instead of introducing routes', () => {
  for (const categoryId of [null, 'work']) {
    const h = fixture({ categoryId });
    if (!categoryId) h.state.search = new URLSearchParams('view=portals&keep=1');
    nodes(h.render()).find(node => node.type === 'journey-toggle').props.onChange('portfolio');
    if (categoryId) assert.deepEqual(h.calls.at(-1), ['back']);
    else { assert.equal(h.state.search.has('view'), false); assert.equal(h.state.search.get('keep'), '1'); }
  }
});

test('Bio, audio, density and project callbacks retain read-only public ownership for every viewer', () => {
  for (const viewerProfileId of [null, 'creator', 'another']) {
    const h = fixture({ viewerProfileId }), tree = h.render(), links = nodes(tree).find(node => node.type === 'links');
    assert.equal(links.props.isSharedView, true); assert.equal(links.props.profileAudio.editable, false); assert.equal(links.props.profileAudio.active, true);
    links.props.onMessage(); assert.deepEqual(h.calls.at(-1), ['message']);
    const density = nodes(tree).find(node => node.type === 'density');
    density.props.onChange(2); assert.equal(nodes(h.render()).find(node => node.type === 'wall').props.columns, 2);
    const card = nodes(h.render()).find(node => node.type === 'wall').props.items[0].content;
    assert.equal(card.props.metadataSecondary, viewerProfileId === h.profile.id ? 'date' : 'none');
    card.props.onOpen(); assert.deepEqual(h.calls.at(-1), ['project', 'work', 'project']);
    links.props.onOpenBio(); const opened = h.render();
    const bio = nodes(opened).find(node => node.props.profileId === h.profile.id && node.props.canEdit === false);
    assert.ok(bio); bio.props.onClose();
    assert.equal(nodes(h.render()).some(node => node.props.profileId === h.profile.id && node.props.canEdit === false), false);
  }
});

test('inactive retained catalogues gate appearance and audio while WEB keeps its header and delegates appearance to the footer', () => {
  const h = fixture(); h.render();
  h.state.active = false;
  let tree = h.render();
  assert.equal(tree.props.hidden, true); assert.equal(h.root.inert, true);
  assert.equal(nodes(tree).find(node => node.type === 'catalogue-appearance').props.active, false);
  assert.equal(nodes(tree).find(node => node.type === 'links').props.profileAudio.active, false);
  assert.ok(withClass(withClass(tree, 'profile-identity-copy'), 'mobile-shared-profile-navigation'), 'Retained catalogues keep the same identity composition');
  const inactiveDetails = nodes(tree).find(node => node.type === 'header-details');
  assert.equal(inactiveDetails.props.active, false);
  assert.equal(nodes(inactiveDetails).some(node => node.type === 'journey-toggle'), false);
  h.state.active = true; h.state.presentation = 'web'; tree = h.render();
  assert.equal(tree.props['data-mobile-shared-header'], undefined);
  assert.equal(nodes(tree).some(node => node.type === 'catalogue-appearance'), false);
  assert.equal(withClass(tree, 'mobile-shared-profile-name'), undefined);
  assert.equal(withClass(tree, 'mobile-shared-profile-navigation'), undefined);
  const header = nodes(tree).find(node => node.type === 'catalogue-header');
  assert.equal(header.props.profile, h.profile, 'WEB header reads the same saved profile object');
  const desktopToggle = header.props.navigation;
  assert.deepEqual(nodes(JourneyToggle(desktopToggle.props)).filter(node => node.type === 'button').map(node => node.props.children), ['Catalogue', 'Timeline']);
  assert.equal(header.props.zoom, undefined);
  const fixed = CatalogueProjectGrid(nodes(tree).find(node => node.type === 'catalogue-grid').props).props.children;
  assert.equal(fixed.props.columns, 5);
  assert.equal(fixed.props.fitColumns(13, 420), 7);
  assert.equal(fixed.props.allowZoom, false);
  assert.equal(fixed.props.onColumnsChange, undefined);
  assert.equal(header.props.links.type, 'catalogue-links');
  assert.equal(header.props.links.props.isSharedView, true);
  assert.equal(header.props.links.props.profileAudio.editable, false);
  assert.equal(header.props.highContrast, h.controls.highContrast);
  assert.equal(header.props.actions, undefined);
  assert.equal(nodes(tree).some(node => node.type === 'density' || node.type === 'desktop-header'), false, 'WEB has no old header or full-width slider');
  assert.equal(nodes(tree).some(node => node.type === 'appearance-switch'), false, 'WEB appearance controls live in the sidebar footer without duplicate grid switches');
  assert.equal(withClass(tree, 'public-profile-appearance-controls'), undefined);
  assert.equal(nodes(tree).some(node => node.props['aria-label'] === 'Catalogue appearance'), false);
  assert.equal(nodes(tree).filter(node => node.type === 'catalogue-header').length, 1);
  h.state.presentation = 'mobile'; tree = h.render();
  assert.equal(nodes(tree).filter(node => node.type === 'catalogue-appearance').length, 1);
  assert.equal(nodes(tree).find(node => node.type === 'catalogue-appearance').props.active, true);
  assert.equal(nodes(tree).find(node => node.type === 'links').props.profileAudio.active, true);
  assert.equal(h.root.inert, false);
});

test('missing appearance settings add no placeholder while legacy profiles retain actual Catalogue and Timeline selection', () => {
  for (const theme of ['light', 'dark']) for (const showJourney of [false, undefined]) {
    const h = fixture({ controls: { theme } }); h.profile.showJourney = showJourney;
    let tree = h.render({ appearanceControls: undefined });
    assert.equal(nodes(tree).some(node => node.type === 'catalogue-appearance' || node.type === 'appearance-switch'), false);
    const navigation = withClass(withClass(tree, 'profile-identity-copy'), 'mobile-shared-profile-navigation');
    assert.ok(navigation, 'Tabs keep their identity position without an Appearance control');
    const toggle = nodes(navigation).find(node => node.type === 'journey-toggle');
    const tabs = nodes(JourneyToggle(toggle.props)).filter(node => node.type === 'button');
    assert.deepEqual(tabs.map(node => node.props.children), ['Catalogue', 'Portals', 'Timeline']);
    assert.equal(tabs[0].props['aria-pressed'], true);
    assert.equal(h.state.view, 'portfolio', 'Availability alone does not change the selected view');
    assert.deepEqual(h.calls, []);
    tree = h.render({ appearanceControls: undefined, onOpenPortals: undefined });
    const withoutPortals = nodes(withClass(tree, 'profile-identity-copy')).find(node => node.type === 'journey-toggle');
    const remainingTabs = nodes(JourneyToggle(withoutPortals.props)).filter(node => node.type === 'button');
    assert.deepEqual(remainingTabs.map(node => node.props.children), ['Catalogue', 'Timeline']);
    remainingTabs[1].props.onClick();
    tree = h.render({ appearanceControls: undefined, onOpenPortals: undefined });
    assert.equal(h.state.view, 'journey');
    const timeline = nodes(tree).find(node => node.props.profile === h.profile && node.props.showPopular === false);
    assert.ok(timeline);
    assert.equal(timeline.props.owner, false);
    assert.equal(nodes(tree).some(node => node.type === 'wall'), false);
    const selected = nodes(JourneyToggle(nodes(tree).find(node => node.type === 'journey-toggle').props)).filter(node => node.type === 'button');
    assert.equal(selected[1].props['aria-pressed'], true);
    selected[0].props.onClick();
    tree = h.render({ appearanceControls: undefined, onOpenPortals: undefined });
    assert.equal(h.state.view, 'portfolio'); assert.deepEqual(h.calls.at(-1), ['leave-timeline']);
    assert.ok(nodes(tree).find(node => node.type === 'wall'));
    assert.equal(nodes(tree).some(node => node.type === 'catalogue-appearance' || node.type === 'appearance-switch'), false);
    assert.equal(h.profile.showJourney, showJourney, 'Reading a public Timeline never rewrites a legacy profile');
    h.dispose();
  }
});
