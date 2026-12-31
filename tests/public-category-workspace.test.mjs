import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const find = (tree, prop) => nodes(tree).find(node => node.props[prop] !== undefined);
const geometry = sourceModule('src/utils/projectPanelLayout.ts');
const pageLayout = sourceModule('src/features/projects/pageLayout.ts');
const pages = sourceModule('src/features/projects/projectPresentationPages.ts', {
  '../publishing/projectPresentation': { readProjectPresentation: () => null },
});
const portals = sourceModule('src/features/projects/projectPortals.ts');
const hierarchy = sourceModule('src/features/profile/portalHierarchy.ts');

function fixture({ mobile = false, width = mobile ? 420 : 1280, provided = true, shared = true, overlay = mobile } = {}) {
  const slots = [], calls = [], focus = [];
  let cursor = 0, tree;
  const panels = { enabled: true, overlay, sidebarCollapsed: false, sidebarOpen: true, indexOpen: !overlay, detailsOpen: false, activePanel: null,
    onSidebarToggle() { calls.push('sidebar'); panels.sidebarOpen = !panels.sidebarOpen; },
    onIndexChange(open) { calls.push(['index', open]); if (overlay) { panels.indexOpen = open; if (open) panels.detailsOpen = false; panels.activePanel = open ? 'index' : null; } else panels.indexOpen = open; },
    onDetailsChange(open) { calls.push(['details', open]); if (overlay) { panels.detailsOpen = open; if (open) panels.indexOpen = false; panels.activePanel = open ? 'response' : null; } else panels.detailsOpen = open; },
    onPanelChange(panel) { calls.push(['panel', panel]); panels.activePanel = panel; panels.indexOpen = panel === 'index'; panels.detailsOpen = panel === 'response'; },
  };
  const react = { ...React,
    useState(initial) { const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, next => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useId: () => 'public-category-id', useMemo: make => make(), useCallback: callback => callback, useEffect() {},
  };
  const attachments = [{ id: 'image-one', kind: 'image', order: 0, sourceUrl: '/one.png' }, { id: 'image-two', kind: 'image', order: 1, sourceUrl: '/two.png' }];
  const project = { id: 'work', categoryId: 'portal', title: 'Original project', summary: 'Original full description', pageCount: 2,
    publishedAt: '2026-10-01', design: { pagesPerRow: 3, typefaceId: 'original-face' }, attachments };
  const props = { profile: { id: 'creator', name: 'Creator Name', handle: 'creator-handle', categories: [{ id: 'portal' }],
    projects: [project, { ...project, id: 'second', title: 'Another project', summary: 'Second description' }] },
    category: { id: 'portal', label: 'Original portal' }, viewerRole: 'guest', activeProjectId: 'work', sharedReadOnly: shared,
    isIndexCollapsed: false, isEngagementOpen: false,
    onBack: () => calls.push('back'), onBackToPortals: () => calls.push('portals'), onOpenOwnerProfile: () => calls.push('profile'),
    onSelectProject: id => calls.push(['select', id]), onIndexCollapsedChange: value => calls.push(['legacy-index', value]),
    onEngagementOpenChange: value => calls.push(['legacy-details', value]),
  };
  const known = {
    react, '../../contexts/AuthContext': { useAuth: () => ({ phase: 'unauthenticated', isAuthenticated: false, isInitializing: false, viewerProfileId: null }) },
    './PublicProjectPanels': { usePublicProjectPanels: () => provided ? panels : null },
    '../../presentation/usePresentation': { usePresentation: () => mobile ? 'mobile' : 'web' },
    '../../presentation/mobile/MobileBackNavigation': { useMobileScreenActive: () => true, ScreenBack: 'screen-back' },
    '../../hooks/useElementSize': { useElementSize: () => ({ ref: { current: null }, width }) },
    '../../hooks/useModalFocus': { useModalFocus: (open, ref, close) => focus.push({ open, ref, close }) },
    '../../features/profile/useProjectArrangement': { useProjectArrangement: () => ({ arrange: value => value, hiddenIds: [], pinnedIds: [], order: [], isLoading: false, isSaving: false }) },
    '../../features/projects/useProjectManagement': { useProjectManagement: () => ({ editor: {}, deletion: { projectId: null } }) },
    '../../features/projects/useProjectTypography': { useProjectTypography: () => ({ resolveTypefaceId: () => 'original-face', resolvePagesPerRow: () => undefined, savingProjectId: null }) },
    '../../features/projects/projectPortals': portals, '../../features/projects/pageLayout': pageLayout,
    '../../features/projects/projectPresentationPages': pages, '../../features/profile/portalHierarchy': hierarchy,
    '../../features/media/projectAttachments': { resolveProjectAttachments: value => value.attachments },
    '../../features/media/useAssetProcessing': { useAssetProcessing: () => ({ statuses: {} }) },
    '../../utils/projectPanelLayout': geometry, '../../types/viewer': { canAuthor: role => role === 'owner' },
    '../../data/typefaces': { getTypefaceStack: id => `font:${id}` },
    '../../app/useAppRoute': { useAppRoute: () => ({ kind: 'sharedProject' }) },
    '../../utils/panelLayoutDefaults': { panelLayoutDefaults: { projectIndex: 280, sharedDetails: 240, engagement: 304 } },
    '../ui/ResizablePanelHandle': { ResizablePanelHandle: 'resize', useResizablePanelWidth: options => ({ width: options.defaultWidth, preferredWidth: options.defaultWidth }) },
    './portalProjectBrowsing': { sortPortalProjects: value => value }, '../media/ProjectMediaViewer': { ProjectMediaViewer: 'media-viewer' },
    '../media/DesktopProjectPageBar': { DesktopProjectPageBar: 'page-bar', ProjectPanelButton: 'panel-button' },
    '../media/ProjectPagesPerRowControl': { ProjectPagesPerRowControl: 'density-control' }, './ProjectIndexList': { ProjectIndexList: 'project-index' },
    '../media/MobileProjectIndexPortal': { MobileProjectIndexPortal: 'index-portal' }, './MobilePortalProjectToolbar': { MobilePortalProjectToolbar: 'mobile-toolbar' },
  };
  const imports = new Proxy(known, { has: () => true, get: (target, key) => key in target ? target[key] : new Proxy({}, { get: () => () => null }) });
  const { ProfileCategoryPage } = sourceModule('src/components/profile/ProfileCategoryPage.tsx', imports,
    { requestAnimationFrame: callback => { callback(); return 1; } });
  const render = (changes = {}) => { Object.assign(props, changes); cursor = 0; focus.length = 0; return tree = ProfileCategoryPage(props); };
  return { props, panels, calls, focus, project, attachments, render,
    get tree() { return tree; }, get viewer() { return nodes(tree).find(node => node.type === 'media-viewer'); },
    get index() { return find(tree, 'data-project-index-panel'); }, get density() { return nodes(tree).find(node => node.type === 'density-control'); },
  };
}

test('main-bundle public viewer gives its expanded project list one close control and reserves no closed panel width', () => {
  const h = fixture(); h.render();
  assert.equal(find(h.tree, 'data-public-project-workspace').props['data-public-project-workspace'], '');
  assert.equal(h.viewer.props.publicViewerLayout, true); assert.equal(h.index.props.style.width, '240px');
  assert.equal(h.viewer.props.desktopWorkspaceControls.sidebarOpen, true);
  assert.equal(nodes(h.index).some(node => node.props['data-project-list-back'] !== undefined || node.props['data-project-list-expand'] !== undefined || node.props['data-project-index-toggle'] !== undefined), false);
  assert.equal(nodes(h.index).filter(node => node.type === 'h2').length, 1);
  assert.equal(nodes(h.index).find(node => node.type === 'h2').props.children, 'Original portal');
  const listToggle = nodes(h.index).find(node => node.type === 'panel-button' && node.props.panel === 'projects');
  assert.ok(listToggle); assert.equal(listToggle.props.open, true);
  listToggle.props.onClick(); h.render();
  assert.equal(h.index.props.style.width, '0px'); assert.equal(h.index.props.style.display, 'none');
  assert.equal(h.viewer.props.isRailOpen, false); assert.equal(h.viewer.props.singlePanel, null);
  assert.equal(h.viewer.props.desktopWorkspaceControls.projectsOpen, false); assert.deepEqual(h.calls, [['index', false]]);
  h.viewer.props.onRailOpenChange(true); h.render(); assert.equal(h.viewer.props.isRailOpen, true);
  assert.equal(h.viewer.props.responseRailWidth.width, 240); assert.equal(h.index.props.style.width, '0px');
});

test('main-bundle public WEB list-header toggle follows the existing controller while MOBILE keeps its original header', () => {
  for (const mobile of [false, true]) {
    const h = fixture({ mobile }); h.panels.onIndexChange(true); h.render();
    let toggle = nodes(h.index).find(node => node.type === 'panel-button' && node.props.panel === 'projects');
    assert.equal(Boolean(toggle), !mobile);
    if (mobile) {
      h.viewer.props.desktopWorkspaceControls.onProjectsToggle(); h.render();
      assert.equal(h.index.props.style.display, 'none');
      continue;
    }
    h.calls.length = 0; toggle.props.onClick(); h.render();
    assert.deepEqual(h.calls, [['index', false]]); assert.equal(h.index.props.style.display, 'none');
    h.viewer.props.desktopWorkspaceControls.onProjectsToggle(); h.render();
    assert.equal(h.index.props.style.display, undefined); assert.equal(h.viewer.props.desktopWorkspaceControls.projectsOpen, true);
    toggle = nodes(h.index).find(node => node.type === 'panel-button' && node.props.panel === 'projects');
    assert.equal(toggle.props.open, true); assert.equal(nodes(h.index).find(node => node.type === 'h2').props.children, 'Original portal');
    assert.equal(h.viewer.props.attachments, h.attachments); assert.equal(h.viewer.props.projectId, h.project.id);
  }
});

test('public overlays share controller dismissal on phone and narrow WEB without introducing another index portal', () => {
  for (const mobile of [false, true]) {
    const h = fixture({ mobile, width: mobile ? 420 : 900, overlay: true }); h.render();
    assert.equal(h.index.props.style.width, '0px'); assert.equal(h.viewer.props.desktopPanelsOverlay, true);
    h.viewer.props.desktopWorkspaceControls.onProjectsToggle(); h.render();
    assert.equal(h.index.props.role, 'dialog'); assert.equal(h.index.props['aria-modal'], true);
    assert.equal(h.index.props['data-panel-overlay'], ''); assert.ok(h.focus.at(-1).open);
    assert.equal(nodes(h.tree).some(node => node.type === 'index-portal'), false);
    assert.equal(nodes(h.tree).some(node => node.props.className === 'mobile-project-back'), false);
    find(h.tree, 'data-workspace-panel-backdrop').props.onClick(); h.render(); assert.equal(h.panels.activePanel, null);
    h.viewer.props.desktopWorkspaceControls.onProjectsToggle(); h.render(); h.focus.at(-1).close(); h.render();
    assert.equal(h.index.props.style.width, '0px');
    h.viewer.props.desktopWorkspaceControls.onProjectsToggle(); h.render();
    nodes(h.index).find(node => node.type === 'project-index').props.onSelect('second');
    assert.deepEqual(h.calls.slice(-2), [['select', 'second'], ['index', false]]);
    assert.equal(h.viewer.props.mobileNavigation !== undefined, mobile, 'PHONE renderer identity stays intact.');
  }
});

test('public search remains under the list header without a density slider, while media and authoring gates stay unchanged', () => {
  for (const mobile of [false, true]) {
    const h = fixture({ mobile }); if (mobile) h.panels.onIndexChange(true); h.render();
    assert.equal(h.density, undefined, 'Public grid density has no index slider on either presentation.');
    if (!mobile) { h.viewer.props.onPagesPerRowChange(2); h.render(); assert.equal(h.viewer.props.pagesPerRow, 2, 'The existing local callback still updates its own state without authoring a layout'); }
    const search = nodes(h.index).find(node => node.type === 'input' && node.props.type === 'search');
    search.props.onChange({ target: { value: 'Another' } }); h.render();
    assert.deepEqual(Array.from(nodes(h.index).find(node => node.type === 'project-index').props.projects, value => value.id), ['second']);
    assert.equal(h.viewer.props.attachments, h.attachments); assert.equal(h.viewer.props.projectSummary, h.project.summary);
    assert.equal(h.viewer.props.contentTypefaceStack, 'font:original-face'); assert.equal(h.viewer.props.readOnlyShare, true);
    assert.equal(h.viewer.props.isOwner, false); assert.equal(h.viewer.props.descriptionEditor, undefined); assert.equal(h.viewer.props.onDeleteProject, undefined);
    assert.equal(h.viewer.props.onPagesPerRowCommit, undefined); assert.equal(h.viewer.props.onPagesPerRowChange !== undefined, !mobile);
  }
});

test('public loading header reuses title, panel controls, creator link and disabled shared details leaf on both presentations', () => {
  for (const mobile of [false, true]) {
    const h = fixture({ mobile }); h.render({ readerLoading: true });
    const bar = nodes(h.tree).find(node => node.type === 'page-bar'); assert.ok(bar);
    assert.equal(bar.props.title, 'Original project'); assert.ok(bar.props.workspaceControls);
    assert.equal(bar.props.detailsControl.type, 'panel-button'); assert.equal(bar.props.detailsControl.props.panel, 'details');
    assert.equal(bar.props.detailsControl.props.disabled, true);
    bar.props.creator.props.onClick(); assert.equal(h.calls.at(-1), 'profile');
    assert.equal(h.viewer, undefined);
  }
});

test('private and provider-free public readers keep their established layout opt-out', () => {
  for (const config of [{ shared: false }, { provided: false }]) {
    const h = fixture(config); h.render();
    assert.equal(h.viewer.props.publicViewerLayout, false); assert.equal(h.viewer.props.desktopWorkspaceControls, undefined);
    assert.equal(h.density, undefined); assert.equal(find(h.tree, 'data-public-project-workspace'), undefined);
    assert.ok(find(h.index, 'data-project-list-back'));
  }
});
