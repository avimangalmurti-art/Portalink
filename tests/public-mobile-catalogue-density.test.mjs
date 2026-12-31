import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const densityControls = tree => nodes(tree).filter(node => node.type === 'density-control');
const wall = tree => nodes(tree).find(node => node.type === 'image-wall' || node.type === 'catalogue-grid');
const { CatalogueProjectGrid } = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
  react: { ...React, useEffect() {}, useRef: current => ({ current }), useState: initial => [initial, () => {}] },
  'react-dom': { flushSync: callback => callback() },
  './JustifiedImageWall': { JustifiedImageWall: 'fixed-wall' },
  '../../presentation/usePresentation': { usePresentation: () => 'web' },
  '../../utils/pinchGesture': sourceModule('src/utils/pinchGesture.ts'),
  './catalogueGridGesture': { createCatalogueGridGesture() { assert.fail('Renderer-only fixtures do not activate desktop gestures.'); } },
  './ProjectPageBrowsingContext': { captureCatalogueDensityAnchor: () => null, restoreCatalogueDensityAnchor: () => () => {} },
});
const fixedWall = tree => CatalogueProjectGrid(wall(tree).props).props.children;

function fixture(initial = {}) {
  const state = { presentation: 'mobile', active: true, view: 'portfolio', search: '', categoryId: null, ...initial };
  const profile = { id: 'creator', name: 'Creator', location: 'London', showJourney: true, projectGridColumns: 3,
    categories: [{ id: 'work', label: 'Work' }],
    projects: [{ id: 'project-a', title: 'Project A', categoryId: 'work' }],
    links: [{ action: 'bio', label: 'Information' }], socialLinks: [],
  };
  const calls = [], changes = [], repairs = [], layoutEffects = [], host = { inert: false };
  let columns = profile.projectGridColumns;
  const density = {
    setColumns(value) { changes.push(['commit', value]); columns = value; },
    previewColumns(value) { changes.push(['preview', value]); columns = value; },
  };
  const react = { ...React, useEffect() {}, useLayoutEffect: effect => layoutEffects.push(effect), useMemo: create => create(),
    useRef: value => ({ current: value }),
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
  };
  const { VisitorProfileGrid } = sourceModule('src/visitor/VisitorProfileGrid.tsx', {
    '../data/typefaces': { getTypefaceStack: id => `stack:${id}` },
    '../features/projects/projectPortals': sourceModule('src/features/projects/projectPortals.ts'),
    '../features/profile/portalHierarchy': sourceModule('src/features/profile/portalHierarchy.ts'),
    react,
    'lucide-react': { MoonIcon: 'moon-icon', SunIcon: 'sun-icon' },
    'react-router-dom': { useSearchParams: () => [new URLSearchParams(state.search), () => {}] },
    '../components/ui/StateViews': { LoadingSkeleton: 'loading' },
    '../components/ui/DensitySeparator': { DensitySeparator: 'density-control' },
    '../components/ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' },
    '../features/employer/EmployerOverview': { EmployerOverview: 'employer-overview' },
    '../features/journey/JourneyToggle': { JourneyToggle: 'journey-toggle' },
    '../features/journey/useJourneySelection': { useJourneySelection: () => ({ view: state.view, select(value) { state.view = value; } }) },
    '../components/profile/ProfileAvatar': { ProfileAvatar: 'profile-avatar' },
    '../components/profile/CatalogueProfileHeader': { CatalogueProfileHeader: 'catalogue-header' },
    '../components/profile/CatalogueProfileLinks': { CatalogueProfileLinks: 'catalogue-links' },
    '../components/profile/CatalogueProjectGrid': { CatalogueProjectGrid: 'catalogue-grid' },
    '../components/profile/MobileProfileHeaderDetails': { MobileProfileHeaderDetails: 'mobile-header-details' },
    '../components/ui/AppearanceSwitch': { AppearanceSwitch: 'appearance-switch' },
    '../components/profile/PlatformGrid': { PlatformGrid: 'profile-links' },
    '../components/profile/JustifiedImageWall': { JustifiedImageWall: 'image-wall' },
    '../components/profile/ProjectPreviewCard': { ProjectPreviewCard: 'project-card' },
    '../utils/projectPresentation': { getProjectAspectRatio: () => 1 },
    '../features/profile/profileLinks': { resolveProfileLinks: links => links },
    '../components/profile/useCatalogueHeaderScroll': { useCatalogueHeaderScroll: () => ({ prepareViewChange() {}, onScrollToTop() {} }) },
    '../features/profile/useProjectGridDensity': { useProjectGridDensity: (...args) => { calls.push(args); return { columns, ...density }; } },
    '../app/routes': { buildPath: (_kind, params) => `/share/${params.profileId}` },
    '../contexts/AuthContext': { useAuth: () => ({ viewerProfileId: state.viewerProfileId ?? null }) },
    '../presentation/usePresentation': { usePresentation: () => state.presentation },
    '../components/profile/mobileCatalogueScroll': { repairMobileCatalogueScroll: element => { repairs.push(element); return false; }, observeMobileCatalogueScroll: () => () => {} },
    '../components/profile/profile-header.css': {},
    './MobileCatalogueAppearance': { MobileCatalogueAppearance: 'catalogue-appearance' },
    './mobile/shared-catalogue-header.css': {},
  });
  return { state, profile, calls, changes, density, host, repairs,
    render: () => {
      const tree = VisitorProfileGrid({ profile, categoryId: state.categoryId, active: state.active, onOpen() {}, onCollaboration() {}, onMessage() {}, onBack() {} });
      tree.ref.current = host;
      layoutEffects.splice(0).forEach(effect => effect());
      return tree;
    },
  };
}

test('public cards retain MOBILE date ownership while WEB dates are viewable by everyone', () => {
  for (const presentation of ['mobile', 'web']) for (const viewerProfileId of [null, 'other-creator', 'creator']) for (const columns of [1, 2, 3, 4, 13]) {
    const h = fixture({ presentation, viewerProfileId });
    h.density.setColumns(columns);
    const tree = h.render(), items = wall(tree).props.items;
    assert.ok(items.length > 0);
    for (const item of items) {
      const card = nodes(item.content).find(node => node.type === 'project-card');
      assert.ok(card);
      assert.equal(card.props.showMobileMetadata, true);
      assert.equal(card.props.metadataSecondary, presentation === 'web' || viewerProfileId === h.profile.id ? 'date' : 'none');
      assert.equal(card.props.creator, h.profile);
    }
  }
});

test('active MOBILE images keep one named slider in the collapsing links header', () => {
 for (const presentation of ['mobile']) for (const viewerProfileId of [null, 'creator']) {
  const h = fixture({ presentation, viewerProfileId }), tree = h.render();
  const controls = densityControls(tree);
  assert.equal(controls.length, 1);
  const header = nodes(tree).find(node => node.props['data-profile-header'] !== undefined);
  const headerChildren = React.Children.toArray(header.props.children);
  const details = headerChildren.find(node => node.type === 'mobile-header-details');
  assert.ok(details, 'The mobile details boundary remains below the retained identity');
  assert.equal(headerChildren.at(-1), details, 'The details follow the retained identity');
  const children = React.Children.toArray(details.props.children);
  const controlIndex = children.findIndex(node => node.type === 'density-control');
  const linksIndex = children.findIndex(node => node.props.id === 'profile-navigation-tools');
  assert.ok(linksIndex >= 0, 'The expanded identity retains its existing profile links');
  const desktop = nodes(tree).find(node => node.type === 'desktop-profile-header');
  assert.ok(controlIndex > linksIndex, 'MOBILE retains the density control after the links');
  assert.equal(controlIndex, children.length - 1, 'MOBILE keeps density last inside its collapsing details');
  assert.equal(desktop, undefined);
  assert.equal(controls[0].props.label, 'Projects per row');
  assert.equal(controls[0].props.columns, 3);
  assert.equal(controls[0].props.onChange, h.density.setColumns);
  assert.equal(controls[0].props.onPreview, h.density.previewColumns);
  assert.equal(wall(tree).props.columns, controls[0].props.columns);
  assert.equal(wall(tree).props.allowLayoutControls, false, 'The gallery does not add a duplicate density control');
  assert.equal(nodes(tree).find(node => node.type === 'profile-links').props.isSharedView, true);
  assert.equal(h.calls[0][0], h.profile);
  assert.equal(h.calls[0][1], false, 'A public slider never enables profile writes');
  assert.equal(h.calls[0][2], 'public-catalogue', 'The public wall uses its own density preference.');
  assert.equal(tree.props['data-public-image-catalogue'], presentation === 'mobile' ? '' : undefined, 'MOBILE flow and scroll repair retain their existing scope');
  assert.equal(tree.props['data-web-launch-ready'], presentation === 'web' ? 'catalogue' : undefined);
 }
});

test('MOBILE density previews, cancellation and commits feed the same local wall state', () => {
 for (const presentation of ['mobile']) for (const viewerProfileId of [null, 'creator']) {
  const h = fixture({ presentation, viewerProfileId });
  let tree = h.render();
  densityControls(tree)[0].props.onPreview(5);
  tree = h.render();
  assert.equal(wall(tree).props.columns, 5);
  assert.equal(densityControls(tree)[0].props.columns, 5);
  densityControls(tree)[0].props.onPreview(3);
  tree = h.render();
  assert.equal(wall(tree).props.columns, 3, 'Cancel can restore the original preview through the existing slider callback');
  assert.deepEqual(h.changes, [['preview', 5], ['preview', 3]]);
  for (const value of [1, 13]) {
    densityControls(tree)[0].props.onChange(value);
    tree = h.render();
    assert.equal(wall(tree).props.columns, value);
    assert.equal(densityControls(tree)[0].props.columns, value);
  }
  assert.deepEqual(h.changes.slice(2), [['commit', 1], ['commit', 13]]);
  h.state.active = false;
  const repairsBeforeHide = h.repairs.length;
  const inactive = h.render();
  assert.equal(densityControls(inactive).length, presentation === 'mobile' ? 1 : 0, 'MOBILE keeps the real retained underlay controls; WEB keeps its active-only header');
  assert.equal(inactive.props.hidden, true); assert.equal(inactive.props['aria-hidden'], true); assert.equal(inactive.props.style.display, 'none');
  assert.equal(h.host.inert, true, 'Retained density controls are not interactive while their catalogue is inactive');
  assert.equal(h.repairs.length, repairsBeforeHide, 'An inactive retained wall must not repair the active reader document');
  assert.equal(inactive.props['data-web-launch-ready'], undefined);
  h.state.active = true;
  const restored = h.render();
  assert.equal(densityControls(restored)[0].props.columns, 13, 'A retained catalogue returns to its current local density');
  assert.equal(restored.props.hidden, false); assert.equal(h.host.inert, false);
  assert.ok(h.calls.every(([receivedProfile, canSave]) => receivedProfile === h.profile && canSave === false), 'Even the signed-in owner remains a read-only public viewer');
  assert.equal(h.profile.projectGridColumns, 3, 'Local choices never mutate the published profile');
 }
});

test('Timeline and MOBILE Portals omit density while inactive MOBILE images retain it behind their visibility boundary', () => {
  for (const [name, options] of [
    ['WEB Timeline', { presentation: 'web', view: 'journey' }],
    ['inactive WEB images', { presentation: 'web', active: false }],
    ['MOBILE Timeline', { view: 'journey' }],
    ['MOBILE Portals', { search: 'view=portals' }],
    ['inactive MOBILE images', { active: false }],
  ]) {
    const h = fixture(options), tree = h.render();
    const retainedMobileImages = options.active === false && (options.presentation ?? 'mobile') === 'mobile';
    assert.equal(densityControls(tree).length, retainedMobileImages ? 1 : 0, name);
    assert.equal(tree.props['data-public-image-catalogue'], retainedMobileImages ? '' : undefined, name);
    if (options.active === false) {
      assert.equal(tree.props.hidden, true, name); assert.equal(tree.props['aria-hidden'], true, name);
      assert.equal(tree.props.style.display, 'none', name); assert.equal(h.host.inert, true, name);
      assert.equal(h.repairs.length, 0, 'Inactive catalogue layout must not repair the current document');
    }
    assert.equal(tree.props['data-web-launch-ready'], undefined, 'Inactive or deferred content cannot release desktop launch');
    assert.ok(h.calls.every(([, canSave]) => canSave === false), name);
  }
});

test('returning from MOBILE Timeline or Portals restores one image-catalogue slider with the current local value', () => {
 for (const presentation of ['mobile']) {
  const h = fixture({ presentation });
  densityControls(h.render())[0].props.onChange(4);
  h.state.view = 'journey';
  assert.equal(densityControls(h.render()).length, 0);
  h.state.view = 'portfolio';
  assert.equal(densityControls(h.render())[0].props.columns, 4);
  h.state.search = 'view=portals';
  const portalsTree = h.render();
  assert.equal(densityControls(portalsTree).length, presentation === 'mobile' ? 0 : 1, 'MOBILE opens Portals while WEB retains its Catalogue');
  h.state.search = '';
  const tree = h.render();
  assert.equal(densityControls(tree).length, 1);
  assert.equal(densityControls(tree)[0].props.columns, 4);
  assert.equal(densityControls(tree)[0].props.columns, wall(tree).props.columns);
 }
});

test('public Profile cards opt into bounded video playback on both presentations without changing read-only/PDF policy', () => {
  for (const presentation of ['web', 'mobile']) for (const categoryId of [null, 'work']) for (const active of [true, false]) {
    const h = fixture({ presentation, categoryId, active });
    const card = wall(h.render()).props.items[0].content;
    assert.equal(card.type, 'project-card'); assert.equal(card.props.active, active);
    assert.equal(card.props.videoCoverAutoplay, active ? 'active' : 'paused');
    assert.equal(card.props.allowPdfFallback, false); assert.equal(card.props.allowVideoFallback, true);
    assert.equal(card.props.showCreator, false); assert.equal(card.props.showEngagementMetrics, false);
    assert.ok(h.calls.every(([, canSave]) => canSave === false));
  }
});

test('public profile and category cards explicitly opt into bounded video previews without adding write or PDF permissions', () => {
  for (const presentation of ['mobile', 'web']) for (const viewerProfileId of [null, 'creator']) for (const categoryId of [null, 'work']) {
    const h = fixture({ presentation, viewerProfileId, categoryId });
    for (const active of [true, false]) {
      h.state.active = active;
      const card = wall(h.render()).props.items[0].content;
      assert.equal(card.type, 'project-card'); assert.equal(card.props.active, active);
      assert.equal(card.props.videoCoverAutoplay, active ? 'active' : 'paused');
      assert.equal(card.props.allowPdfFallback, false);
      assert.equal(card.props.allowVideoFallback, true, 'The pre-existing public fallback flag remains intact');
      assert.equal(card.props.sharedCoverFallback, true); assert.equal(card.props.showEngagementMetrics, false);
      assert.ok(h.calls.every(([, canSave]) => canSave === false));
    }
  }
});


test('WEB Catalogue, legacy URLs and category views start at five with local zoom and no owner writes', () => {
 for (const viewerProfileId of [null, 'creator', 'another']) for (const options of [{}, {search:'view=portals'}, {categoryId:'work',view:'journey'}]) {
  const h=fixture({presentation:'web',viewerProfileId,...options});
  let tree=h.render(),header=nodes(tree).find(node=>node.type==='catalogue-header');
  const grid=fixedWall(tree);
  assert.equal(header.props.profile,h.profile);
  assert.equal(header.props.zoom,undefined);
  assert.equal(header.props.links.type,'catalogue-links');
  assert.equal(header.props.links.props.isSharedView,true);
  assert.equal(header.props.links.props.profileAudio.editable,false);
  assert.equal(header.props.actions,undefined);
  assert.equal(header.props.active,true);
  assert.equal(grid.props.columns,5);
  assert.equal(grid.props.fitColumns(3,1200),3);
  assert.equal(grid.props.fitColumns(13,420),7);
  assert.equal(grid.props.allowZoom,false);
  assert.equal(grid.props.onColumnsChange,undefined);
  assert.equal(densityControls(tree).length,0,'The old full-width slider is removed on WEB');
  assert.equal(nodes(tree).some(node=>node.type==='zoom-dial'||node.props.role==='slider'),false);
  assert.equal(nodes(tree).some(node=>node.type==='desktop-profile-header'),false);
  assert.equal(tree.props['data-catalogue-profile'],'');
  assert.equal(tree.props['data-web-launch-ready'],'catalogue');
  assert.equal(h.profile.projectGridColumns,3,'WEB viewer zoom never edits the saved MOBILE preference');
  assert.deepEqual(h.changes,[]);
  assert.ok(h.calls.every(([,canSave])=>canSave===false));
  h.state.active=false;tree=h.render();header=nodes(tree).find(node=>node.type==='catalogue-header');
  assert.equal(tree.props.hidden,true);assert.equal(h.host.inert,true);
  assert.equal(header.props.active,false);
  assert.equal(header.props.zoom,undefined);
  assert.equal(fixedWall(tree).props.columns,5);
 }
});

test('WEB Timeline has no zoom slot and returns to the same fixed Catalogue layout', () => {
 const h=fixture({presentation:'web'});
 let header=nodes(h.render()).find(node=>node.type==='catalogue-header');
 assert.equal(header.props.zoom,undefined);
 h.state.view='journey';let tree=h.render();header=nodes(tree).find(node=>node.type==='catalogue-header');
 assert.equal(header.props.zoom,undefined);assert.equal(wall(tree),undefined);
 header.props.navigation.props.onChange('portfolio');tree=h.render();header=nodes(tree).find(node=>node.type==='catalogue-header');
 assert.equal(header.props.zoom,undefined);assert.equal(fixedWall(tree).props.columns,5);
 assert.equal(h.profile.projectGridColumns,3);
 assert.deepEqual(h.changes,[]);
});
