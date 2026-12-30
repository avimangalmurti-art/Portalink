import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
import { projectPresentationPages } from './helpers/project-presentation.mjs';

const panels = sourceModule('src/utils/projectPanelLayout.ts');
const portalBrowsing = sourceModule('src/components/profile/portalProjectBrowsing.ts');
const pageLayout = sourceModule('src/features/projects/pageLayout.ts');
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const one = (tree, type) => nodes(tree).find(node => node.type === type);
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && (node.props['aria-label'] === label || node.props.children === label));
const plain = value => JSON.parse(JSON.stringify(value));
const text = tree => React.Children.toArray(tree?.props?.children).map(child => React.isValidElement(child) ? text(child) : String(child)).join('');
// The selected viewer owns the page bar; pending metadata uses the same control
// before its media component can mount.
const density = tree => {
  const viewer = one(tree, 'media-viewer');
  return viewer ? { value: viewer.props.pagesPerRow, onChange: viewer.props.onPagesPerRowChange,
    onCommit: viewer.props.onPagesPerRowCommit } : one(tree, 'desktop-page-bar')?.props.density;
};

function fixture(presentation = 'web', { empty = false } = {}) {
  const alpha = { id: 'alpha', categoryId: 'work', title: 'Alpha project', summary: 'First', design: { pagesPerRow: 4, typefaceId: 'alpha-face' }, attachments: [] };
  const beta = { id: 'beta', categoryId: 'work', title: 'Beta project', summary: 'Second', isPinned: true, design: { pagesPerRow: 2 }, attachments: [] };
  const state = { presentation, width: 1000, project: empty ? null : alpha, categoryId: empty ? 'empty' : undefined, loading: false,
    profile: { id: 'creator', name: 'Creator', categories: [{ id: 'work', label: 'Work' }, { id: 'empty', label: 'Empty portal' }],
      projects: [alpha, { id: 'hidden', categoryId: 'work', title: 'Hidden project', isPubliclyVisible: false, isPinned: true }, beta,
        { id: 'elsewhere', categoryId: 'other', title: 'Other portal project' }],
    },
  };
  const slots = [], calls = [], processingReads = [];
  let cursor = 0;
  const same = (left, right) => left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
  const react = { ...React,
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, value => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; }];
    },
    useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index]; },
    useMemo(factory, dependencies) {
      const index = cursor++;
      if (!same(slots[index]?.dependencies, dependencies)) slots[index] = { dependencies, value: factory() };
      return slots[index].value;
    },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
  };
  const { VisitorProjectPage } = sourceModule('src/visitor/VisitorProjectPage.tsx', {
    '../features/projects/projectPresentationPages': projectPresentationPages,
    '../features/projects/projectPortals': sourceModule('src/features/projects/projectPortals.ts'),
    '../features/profile/portalHierarchy': sourceModule('src/features/profile/portalHierarchy.ts'),
    '../features/profile/useSavedPortalOrder': { useSavedPortalOrder: (_profile, _category, enabled) => enabled ? state.savedOrder : undefined },
    '../components/profile/PortalChildren': { PortalChildren: 'child-portals' },
    '../components/profile/CreatorAvatar': { CreatorAvatar: 'creator-avatar' },
    react,
    'lucide-react': { ChevronLeftIcon: 'back-icon', ListIcon: 'list-icon', PanelLeftCloseIcon: 'collapse-icon', PanelLeftOpenIcon: 'expand-icon', SearchIcon: 'search-icon', XIcon: 'close-icon' },
    '../presentation/usePresentation': { usePresentation: () => state.presentation },
    '../components/profile/PublicProjectPanels': { usePublicProjectPanels: () => null },
    '../hooks/useModalFocus': { useModalFocus: () => undefined },
    '../components/media/ProjectMediaViewer': { ProjectMediaViewer: 'media-viewer' },
    '../components/media/DesktopProjectPageBar': { DesktopProjectPageBar: 'desktop-page-bar', ProjectPanelButton: 'project-panel-button' },
    '../components/media/ProjectPagesPerRowControl': { ProjectPagesPerRowControl: 'page-layout-control' },
    '../components/ui/ResizablePanelHandle': { useResizablePanelWidth: () => ({ width: 280, preferredWidth: 280 }) },
    '../features/media/useAssetProcessing': { useAssetProcessing: attachments => { processingReads.push(attachments); return { statuses: {} }; } },
    '../data/typefaces': { getTypefaceStack: id => `typeface:${id}` },
    '../utils/panelLayoutDefaults': { panelLayoutDefaults: { sharedDetails: 280 } },
    '../components/ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' },
    '../components/ui/StateViews': { LoadingSkeleton: 'loading-skeleton' },
    '../hooks/useElementSize': { useElementSize: () => ({ width: state.width, ref: null }) },
    '../utils/projectPanelLayout': panels,
    '../components/profile/ProjectIndexList': { ProjectIndexList: 'project-index' },
    '../components/profile/MobilePortalProjectToolbar': { MobilePortalProjectToolbar: 'portal-toolbar' },
    '../components/profile/PortalLinkCopyButton': { PortalLinkCopyButton: 'portal-link-copy' },
    '../components/profile/portalProjectBrowsing': portalBrowsing,
    '../features/projects/pageLayout': pageLayout,
    '../components/profile/web-reader-spacing.css': {},
  }, { requestAnimationFrame: callback => callback() });
  return { state, alpha, beta, calls, processingReads, render() {
    cursor = 0;
    return VisitorProjectPage({ profile: state.profile, project: state.project, categoryId: state.categoryId, loading: state.loading, pendingProjectId: state.pendingProjectId,
      onBack: () => calls.push('back'), onBackToProfile: () => calls.push('profile'), onSelect: id => calls.push(id), browsing: state.browsing, desktopNavigationStyle: state.desktopNavigationStyle, getBackSwipeUnderlay: state.getBackSwipeUnderlay });
  } };
}

test('visitor page forwards the trusted underlay accessor only to MOBILE navigation and never invokes it during render', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = fixture(presentation); let calls = 0;
    const underlay = { element: { retained: true }, x: 0, y: 720 };
    h.state.getBackSwipeUnderlay = () => { calls++; return underlay; };
    const viewer = one(h.render(), 'media-viewer');
    assert.equal(calls, 0);
    if (presentation === 'mobile') {
      assert.equal(viewer.props.mobileNavigation.getBackSwipeUnderlay, h.state.getBackSwipeUnderlay);
      assert.equal(viewer.props.mobileNavigation.getBackSwipeUnderlay(), underlay); assert.equal(calls, 1);
    } else assert.equal(viewer.props.mobileNavigation, undefined);
  }
});

test('WEB portal reader opens its public project index beside the read-only selected media', () => {
  const h = fixture(), tree = h.render(), index = one(tree, 'project-index'), viewer = one(tree, 'media-viewer');
  assert.equal(one(tree, 'aside').props['data-collapsed'], false);
  assert.equal(one(tree, 'nav').props['aria-label'], 'Work index');
  assert.deepEqual(index.props.projects.map(project => project.id), ['alpha', 'beta']);
  assert.deepEqual(plain(index.props.pinnedIds), ['beta']);
  assert.equal(index.props.activeProjectId, 'alpha');
  assert.equal(index.props.isOwner, false); assert.equal(index.props.sharedReadOnly, true);
  assert.equal(index.props.showTextTooltips, false);
  assert.deepEqual(plain(index.props.hiddenIds), []);
  assert.equal(index.props.onEdit, undefined); assert.equal(index.props.onDelete, undefined);
  assert.equal(viewer.key, 'alpha'); assert.equal(viewer.props.projectId, 'alpha');
  assert.equal(viewer.props.creator, h.state.profile);
  assert.equal(viewer.props.readOnlyShare, true); assert.equal(viewer.props.isOwner, false);
  assert.equal(viewer.props.showTextTooltips, false);
  assert.equal(viewer.props.onPagesPerRowCommit, undefined); assert.equal(viewer.props.onDeleteProject, undefined);
  assert.equal(viewer.props.mobileNavigation, undefined);
  assert.equal(viewer.props.contentTypefaceStack, 'typeface:alpha-face');
  assert.equal(tree.props['data-web-reader-spacing'], '');
  assert.equal(nodes(tree.props.children).filter(node => node.type === 'header').length, 1, 'The index toolbar is the only header outside the media viewer');
  assert.equal(one(tree, 'header'), one(one(tree, 'aside'), 'header'));
  assert.doesNotMatch(text(one(tree, 'header')), /Alpha project/);
  assert.equal(h.processingReads.every(attachments => attachments.length === 0), true, 'Public media never queries owner job tables');
  button(tree, 'Back').props.onClick(); viewer.props.onClose();
  assert.deepEqual(h.calls, ['back', 'back']);
});

test('the public project index keeps Portal browsing available without a copy action in WEB and MOBILE', () => {
  const web = fixture(), tree = web.render();
  assert.equal(one(tree, 'portal-link-copy'), undefined);
  button(tree, 'Collapse project list').props.onClick();
  assert.equal(one(web.render(), 'portal-link-copy'), undefined);
  const mobile = fixture('mobile');
  let screen = mobile.render();
  assert.equal(one(screen, 'portal-link-copy'), undefined);
  one(screen, 'media-viewer').props.mobileNavigation.onOpenIndex();
  screen = mobile.render();
  const toolbar = one(one(screen, 'media-viewer').props.mobileNavigation.index, 'portal-toolbar');
  assert.equal(toolbar.props.publicProfileId, undefined);
  assert.equal(toolbar.props.browsingControls, true);
  assert.equal(toolbar.props.category.id, 'work');
});

test('the reader keeps the selected Portal index when the open project is featured there', () => {
  const h = fixture();
  const featured = { ...h.alpha, additionalPortalIds: ['empty'] };
  h.state.profile.projects = [featured, ...h.state.profile.projects.slice(1)];
  h.state.categoryId = 'empty';
  h.state.project = featured;
  const tree = h.render();
  assert.equal(one(tree, 'nav').props['aria-label'], 'Empty portal index');
  assert.deepEqual(one(tree, 'project-index').props.projects.map(project => project.id), ['alpha']);
  assert.equal(one(tree, 'media-viewer').props.projectId, 'alpha');
});

test('WEB page-bar density survives project-list collapse without committing an owner change', () => {
  const h = fixture();
  h.alpha.attachments = [{ id: 'document', kind: 'document' }];
  let tree = h.render();
  assert.equal(density(tree).value, 4);
  assert.equal(one(tree, 'media-viewer').props.pageCount, null);
  one(tree, 'media-viewer').props.onDocumentPageCountResolved('document', 6);
  tree = h.render();
  const slider = density(tree);
  assert.equal(slider.value, 4);
  assert.equal(slider.onCommit, undefined);
  slider.onChange(2);
  tree = h.render();
  assert.equal(one(tree, 'media-viewer').props.pagesPerRow, 2);
  assert.equal(density(tree).value, 2);
  assert.equal(h.alpha.design.pagesPerRow, 4);
  button(tree, 'Collapse project list').props.onClick();
  tree = h.render();
  assert.equal(density(tree).value, 2, 'The page bar stays available when its neighboring panel closes');
  assert.ok(button(tree, 'Back'), 'The collapsed rail retains Back.');
  button(tree, 'Expand project list').props.onClick();
  assert.equal(density(h.render()).value, 2);

  h.beta.pageCount = 1;
  h.state.project = h.beta;
  assert.equal(density(h.render()).value, 2);
  h.state.presentation = 'mobile';
  h.state.project = h.alpha;
  assert.equal(one(h.render(), 'page-layout-control'), undefined);
  assert.equal(h.render().props['data-web-reader-spacing'], undefined);
});

test('WEB single images, videos, audio and generic files open at full width and accept live density changes', () => {
  for (const kind of ['image', 'video', 'audio', 'unknown', 'model3d', 'document']) {
    const h = fixture();
    h.state.project = { ...h.beta, design: undefined, pageCount: kind === 'document' ? 1 : undefined, attachments: [{ id: 'only', kind }] };
    let tree = h.render();
    const slider = density(tree);
    assert.equal(slider.value, 1, kind);
    assert.equal(one(tree, 'media-viewer').props.desktopMediaColumns, undefined);
    slider.onChange(2);
    tree = h.render();
    assert.equal(density(tree).value, 2);
    assert.equal(one(tree, 'media-viewer').props.desktopMediaColumns, 2);
  }
});

test('mixed desktop projects start stacked and keep an authored opening density when present', () => {
  const h = fixture();
  const attachments = [{ id: 'image', kind: 'image' }, { id: 'pdf', kind: 'document', metadata: { pageCount: 4 } }];
  h.state.project = { ...h.beta, attachments, design: undefined, pageCount: 4 };
  assert.equal(density(h.render()).value, 1);
  h.state.project = { ...h.state.project, design: { pagesPerRow: 2 } };
  assert.equal(density(h.render()).value, 2);
});
test('shared WEB navigation colors reach the two reader rails without recoloring the media surface', () => {
  const h = fixture();
  const palette = { '--navigation-surface': '#eeeeee' };
  h.state.desktopNavigationStyle = palette;
  let tree = h.render();
  assert.equal(tree.props.style, undefined);
  assert.equal(one(tree, 'aside').props.style['--navigation-surface'], palette['--navigation-surface']);
  assert.equal(one(tree, 'media-viewer').props.sharedDesktopRailStyle, palette);

  button(tree, 'Collapse project list').props.onClick();
  tree = h.render();
  assert.equal(one(tree, 'aside').props.style['--navigation-surface'], palette['--navigation-surface']);
  assert.equal(one(tree, 'aside').props.style.width, 64);

  h.state.presentation = 'mobile';
  tree = h.render();
  assert.equal(one(tree, 'media-viewer').props.sharedDesktopRailStyle, undefined);
  assert.equal(one(tree, 'media-viewer').props.mobileNavigation.index.props.style, undefined);
});

test('WEB project selection keeps the index and its case-insensitive search mounted', () => {
  const h = fixture();
  one(h.render(), 'input').props.onChange({ target: { value: 'BETA' } });
  let tree = h.render(), index = one(tree, 'project-index');
  assert.deepEqual(index.props.projects.map(project => project.id), ['beta']);
  index.props.onSelect('beta'); h.state.project = h.beta;
  tree = h.render(); index = one(tree, 'project-index');
  assert.deepEqual(h.calls, ['beta']);
  assert.equal(one(tree, 'aside').props['data-collapsed'], false);
  assert.equal(one(tree, 'input').props.value, 'BETA');
  assert.equal(index.props.activeProjectId, 'beta');
  assert.equal(one(tree, 'media-viewer').key, 'beta');
  one(tree, 'input').props.onChange({ target: { value: 'missing' } });
  tree = h.render();
  assert.deepEqual(one(tree, 'project-index').props.projects, []);
  assert.match(text(one(tree, 'nav')), /No projects match “missing”/);
  assert.equal(one(tree, 'media-viewer').props.projectId, 'beta', 'Filtering the index never silently changes the selected work');
});

test('WEB index collapse and search survive a same-category project change', () => {
  const h = fixture();
  one(h.render(), 'input').props.onChange({ target: { value: 'project' } });
  button(h.render(), 'Collapse project list').props.onClick();
  h.state.project = h.beta;
  let tree = h.render();
  assert.equal(one(tree, 'aside').props['data-collapsed'], true);
  assert.equal(one(tree, 'project-index'), undefined);
  button(tree, 'Expand project list').props.onClick(); tree = h.render();
  assert.equal(one(tree, 'input').props.value, 'project');
  assert.equal(one(tree, 'project-index').props.activeProjectId, 'beta');
});

test('a valid empty WEB portal retains its index, title and Back without fabricating a reader', () => {
  const h = fixture('web', { empty: true }), tree = h.render();
  assert.equal(one(tree, 'media-viewer'), undefined);
  assert.equal(one(tree, 'loading-skeleton'), undefined);
  assert.equal(one(tree, 'aside').props['data-collapsed'], false);
  assert.deepEqual(one(tree, 'project-index').props.projects, []);
  assert.equal(one(tree, 'project-index').props.activeProjectId, null);
  assert.equal(one(tree, 'project-index').props.isOwner, false);
  assert.equal(one(tree, 'nav').props['aria-label'], 'Empty portal index');
  assert.ok(nodes(tree).some(node => node.type === 'h2' && text(node) === 'No projects in Empty portal'));
  assert.equal(text(one(one(tree, 'aside'), 'h2')), 'Empty portal');
  assert.match(text(tree), /No work has been published in this portal/);
  assert.match(text(one(tree, 'nav')), /No published projects in this portal/);
  assert.doesNotMatch(text(tree), /No projects match/);
  assert.equal(one(tree, 'section').props['aria-label'], 'Empty portal work');
  button(tree, 'Back').props.onClick(); assert.deepEqual(h.calls, ['back']);
});

test('an uncached WEB project shows reader loading while retaining the portal index and search', () => {
  const h = fixture();
  one(h.render(), 'input').props.onChange({ target: { value: 'BETA' } });
  one(h.render(), 'project-index').props.onSelect('beta');
  h.state.project = null; h.state.categoryId = 'work'; h.state.loading = true;
  let tree = h.render();
  assert.equal(one(tree, 'aside').props['data-collapsed'], false);
  assert.equal(one(tree, 'input').props.value, 'BETA');
  assert.deepEqual(one(tree, 'project-index').props.projects.map(project => project.id), ['beta']);
  assert.equal(one(tree, 'media-viewer'), undefined, 'The previous project is never shown while the next one loads');
  assert.equal(text(one(tree, 'h2')), 'Work', 'The Portal title remains available while its media loads');
  assert.equal(nodes(tree).some(node => node.type === 'h2' && /No projects in/.test(text(node))), false);
  assert.equal(one(tree, 'loading-skeleton').props.kind, 'reader');
  assert.equal(one(tree, 'loading-skeleton').props.label, 'Opening shared project…');
  h.state.project = h.beta; h.state.loading = false;
  tree = h.render();
  assert.equal(one(tree, 'loading-skeleton'), undefined);
  assert.equal(one(tree, 'media-viewer').props.projectId, 'beta');
  assert.equal(one(tree, 'media-viewer').props.pagesPerRow, 2);
  assert.equal(one(tree, 'input').props.value, 'BETA');
  assert.equal(one(tree, 'project-index').props.activeProjectId, 'beta');
});

test('WEB pending selection keeps its canonical toolbar, index highlight and reader scope without showing media', () => {
  const h = fixture(); h.alpha.pageCount = 9; h.beta.pageCount = 7;
  const old = one(h.render(), 'media-viewer');
  old.props.onPagesPerRowChange(6);
  h.state.project = null; h.state.categoryId = 'work'; h.state.loading = true; h.state.pendingProjectId = 'beta';
  let tree = h.render();
  assert.equal(one(tree, 'project-index').props.activeProjectId, 'beta');
  assert.equal(density(tree).value, 2);
  assert.equal(one(tree, 'media-viewer'), undefined);
  assert.equal(one(tree, 'desktop-page-bar').props.showTextTooltips, false);
  assert.ok(one(tree, 'loading-skeleton'));
  density(tree).onChange(5);
  old.props.onPagesPerRowChange(13); old.props.onDocumentPageCountResolved('document', 99);
  assert.equal(density(h.render()).value, 5, 'Prior-reader callbacks cannot overwrite the pending project');
  h.state.project = h.beta; h.state.loading = false; h.state.pendingProjectId = undefined;
  tree = h.render();
  assert.equal(one(tree, 'media-viewer').props.pagesPerRow, 5, 'Pending and resolved versions of the same project share the reader scope');
  assert.equal(one(tree, 'media-viewer').props.pageCount, 7);
  assert.equal(one(tree, 'project-index').props.activeProjectId, 'beta');
  assert.ok(h.processingReads.every(attachments => attachments.length === 0));
});

test('WEB pending metadata never borrows prior page totals or infers them from unconfirmed attachments', () => {
  for (const count of [undefined, 0, -1, NaN, Infinity]) {
    const h = fixture(); h.alpha.attachments = [{ id: 'document', kind: 'document' }];
    const old = one(h.render(), 'media-viewer'); old.props.onDocumentPageCountResolved('document', 99);
    assert.equal(one(h.render(), 'media-viewer').props.pageCount, 99);
    h.beta.pageCount = count; h.beta.attachments = [{ id: 'unconfirmed', kind: 'document', metadata: { pageCount: 123 } }];
    h.state.project = null; h.state.categoryId = 'work'; h.state.loading = true; h.state.pendingProjectId = 'beta';
    const tree = h.render();
    assert.equal(one(tree, 'project-index').props.activeProjectId, 'beta');
    assert.equal(density(tree).value, 2);
    assert.equal(one(tree, 'media-viewer'), undefined);
    assert.ok(one(tree, 'loading-skeleton'));
  }
});

test('pending metadata is limited to a visible project in this WEB portal and leaves MOBILE unchanged', () => {
  for (const pendingProjectId of ['unknown', 'hidden', 'elsewhere']) {
    const h = fixture(); h.state.project = null; h.state.categoryId = 'work'; h.state.loading = true; h.state.pendingProjectId = pendingProjectId;
    const tree = h.render();
    assert.equal(one(tree, 'project-index').props.activeProjectId, null);
    assert.equal(one(tree, 'page-layout-control'), undefined);
    assert.equal(one(tree, 'media-viewer'), undefined);
  }
  const privateProfile = fixture(); privateProfile.state.profile.isPrivate = true;
  privateProfile.state.project = null; privateProfile.state.categoryId = 'work'; privateProfile.state.loading = true; privateProfile.state.pendingProjectId = 'beta';
  assert.equal(one(privateProfile.render(), 'project-index').props.activeProjectId, null);
  const mobile = fixture('mobile'); mobile.beta.pageCount = 7;
  mobile.state.project = null; mobile.state.categoryId = 'work'; mobile.state.loading = true;
  const before = JSON.stringify(mobile.render());
  mobile.state.pendingProjectId = 'beta';
  assert.equal(JSON.stringify(mobile.render()), before);
});

test('MOBILE keeps its closed index, portal toolbar and close-after-selection behavior', () => {
  const h = fixture('mobile');
  let tree = h.render(), viewer = one(tree, 'media-viewer');
  assert.equal(viewer.props.mobileNavigation.isIndexOpen, false);
  assert.equal(one(tree, 'aside'), undefined);
  assert.ok(button(tree, 'Go back'));
  viewer.props.mobileNavigation.onOpenIndex(); tree = h.render(); viewer = one(tree, 'media-viewer');
  assert.equal(viewer.props.mobileNavigation.isIndexOpen, true);
  assert.equal(button(tree, 'Go back'), undefined);
  const index = viewer.props.mobileNavigation.index;
  assert.equal(one(index, 'input'), undefined);
  assert.equal(one(index, 'portal-toolbar').props.sharedReadOnly, true);
  assert.equal(one(index, 'portal-toolbar').props.browsingControls, true);
  assert.equal(one(index, 'portal-toolbar').props.category.label, 'Work');
  assert.deepEqual(Array.from(one(index, 'project-index').props.projects, project => project.id), ['alpha', 'beta']);
  one(index, 'portal-toolbar').props.onBack(); one(index, 'project-index').props.onSelect('beta');
  assert.deepEqual(h.calls, ['profile', 'beta']);
  assert.equal(one(h.render(), 'media-viewer').props.mobileNavigation.isIndexOpen, false);
});

test('MOBILE public reader offers local list/grid and sorting while retaining only published project rows', () => {
  const h = fixture('mobile');
  h.alpha.publishedAt = '2026-01-02T00:00:00Z';
  h.beta.publishedAt = '2026-01-04T00:00:00Z';
  h.state.profile.projects.push({ id: 'gamma', categoryId: 'work', title: 'Aardvark', publishedAt: 'invalid' });
  one(h.render(), 'media-viewer').props.mobileNavigation.onOpenIndex();
  const index = () => one(h.render(), 'media-viewer').props.mobileNavigation.index;
  const ids = tree => Array.from(one(tree, 'project-index').props.projects, project => project.id);
  let tree = index();
  assert.deepEqual(ids(tree), ['beta', 'alpha', 'gamma']);
  assert.equal(one(tree, 'project-index').props.mobileLayout, 'list');
  one(tree, 'portal-toolbar').props.onLayout('grid');
  one(tree, 'portal-toolbar').props.onSort('title');
  tree = index();
  assert.deepEqual(ids(tree), ['gamma', 'alpha', 'beta']);
  assert.equal(one(tree, 'project-index').props.mobileLayout, 'grid');
  one(tree, 'portal-toolbar').props.onSort('saved');
  tree = index();
  assert.deepEqual(ids(tree), ['alpha', 'beta', 'gamma']);
  const list = one(tree, 'project-index');
  assert.equal(list.props.isOwner, false);
  assert.equal(list.props.sharedReadOnly, true);
  assert.equal(list.props.showTextTooltips, true);
  assert.deepEqual(Array.from(list.props.hiddenIds), []);
  assert.deepEqual(Array.from(list.props.pinnedIds), ['beta']);
  assert.equal(one(tree, 'portal-toolbar').props.onCreate, undefined);
  assert.equal(one(h.render(), 'media-viewer').props.readOnlyShare, true);
  assert.equal(one(h.render(), 'media-viewer').props.showTextTooltips, true);
  assert.ok(h.processingReads.every(attachments => attachments.length === 0), 'Browsing never queries owner processing jobs.');
  assert.deepEqual(h.calls, []);
});

test('MOBILE public reader consumes shared browsing preferences and delegates changes without owner callbacks', () => {
  const h = fixture('mobile'), changes = [];
  h.state.browsing = { layout: 'grid', sort: 'title', onLayout: value => changes.push(['layout', value]), onSort: value => changes.push(['sort', value]) };
  one(h.render(), 'media-viewer').props.mobileNavigation.onOpenIndex();
  let index = one(h.render(), 'media-viewer').props.mobileNavigation.index;
  assert.equal(one(index, 'project-index').props.mobileLayout, 'grid');
  assert.equal(one(index, 'portal-toolbar').props.sort, 'title');
  one(index, 'portal-toolbar').props.onLayout('list');
  one(index, 'portal-toolbar').props.onSort('saved');
  assert.deepEqual(changes, [['layout', 'list'], ['sort', 'saved']]);
  h.state.browsing = { ...h.state.browsing, layout: 'list', sort: 'saved' };
  h.state.savedOrder = null;
  index = one(h.render(), 'media-viewer').props.mobileNavigation.index;
  assert.equal(one(index, 'project-index'), undefined);
  assert.ok(nodes(index).some(node => node.props['aria-label'] === 'Loading saved order'));
  h.state.savedOrder = ['hidden', 'beta', 'alpha'];
  index = one(h.render(), 'media-viewer').props.mobileNavigation.index;
  assert.equal(one(index, 'project-index').props.mobileLayout, 'list');
  assert.deepEqual(Array.from(one(index, 'project-index').props.projects, project => project.id), ['beta', 'alpha']);
  assert.equal(one(index, 'portal-toolbar').props.sort, 'saved');
  assert.equal(one(index, 'project-index').props.isOwner, false);
});

test('project density, focus and document counts reset on selection and ignore late prior-reader callbacks', () => {
  for (const presentation of ['web', 'mobile']) {
    const h = fixture(presentation);
    h.alpha.attachments = [{ id: 'document', kind: 'document' }];
    h.beta.attachments = [{ id: 'document', kind: 'document' }];
    const old = one(h.render(), 'media-viewer');
    old.props.onPagesPerRowChange(6); old.props.onDocumentPageCountResolved('document', 12); old.props.onPageFocusModeChange(true);
    let viewer = one(h.render(), 'media-viewer');
    assert.equal(viewer.props.pagesPerRow, 6); assert.equal(viewer.props.pageCount, 12);
    if (presentation === 'mobile') assert.equal(button(h.render(), 'Go back'), undefined);
    h.state.project = h.beta; let tree = h.render(); viewer = one(tree, 'media-viewer');
    assert.equal(viewer.props.pagesPerRow, 2); assert.equal(viewer.props.pageCount, null);
    if (presentation === 'mobile') assert.ok(button(tree, 'Go back'));
    viewer.props.onPagesPerRowChange(5); viewer.props.onDocumentPageCountResolved('document', 8);
    old.props.onPagesPerRowChange(13); old.props.onDocumentPageCountResolved('document', 99); old.props.onPageFocusModeChange(true);
    tree = h.render(); viewer = one(tree, 'media-viewer');
    assert.equal(viewer.props.pagesPerRow, 5); assert.equal(viewer.props.pageCount, 8);
    if (presentation === 'mobile') assert.ok(button(tree, 'Go back'));
    h.state.project = h.alpha; tree = h.render(); viewer = one(tree, 'media-viewer');
    assert.equal(viewer.props.pagesPerRow, 4); assert.equal(viewer.props.pageCount, null, 'Returning creates a fresh reader session for the original project');
    old.props.onDocumentPageCountResolved('document', 99);
    assert.equal(one(h.render(), 'media-viewer').props.pageCount, null);
  }
});

test('a different creator using the same selected project identifier receives fresh media state', () => {
  const h = fixture(); let viewer = one(h.render(), 'media-viewer');
  viewer.props.onPagesPerRowChange(9);
  h.state.profile = { ...h.state.profile, id: 'another-creator' };
  viewer = one(h.render(), 'media-viewer');
  assert.equal(viewer.props.pagesPerRow, 4);
  assert.equal(viewer.props.creator.id, 'another-creator');
});

test('child Portal text can omit tooltips without losing its name or navigation and ordinary callers keep titles', () => {
  const { PortalChildren } = sourceModule('src/components/profile/PortalChildren.tsx', {
    react: React, 'lucide-react': { ChevronRightIcon: 'chevron' },
    '../../features/profile/portalHierarchy': sourceModule('src/features/profile/portalHierarchy.ts'),
    '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, './categoryIcons': { getCategoryIcon: () => 'folder' },
    './PreviewCreatorName': { CatalogueRowName: 'catalogue-row-name' },
  });
  const parent = { id: 'parent', label: 'Parent' }, child = { id: 'child', parentId: 'parent', label: 'Full child Portal name' };
  for (const showTextTooltips of [undefined, false]) {
    const selected = [], tree = PortalChildren({ categories: [parent, child], parent, showTextTooltips, onSelect: id => selected.push(id) });
    const link = one(tree, 'button'), copy = one(tree, 'catalogue-row-name');
    assert.equal(link.props.title, showTextTooltips === false ? undefined : child.label);
    assert.equal(copy.props.name, child.label); assert.equal(copy.props.showTooltip, showTextTooltips !== false);
    link.props.onClick(); assert.deepEqual(selected, ['child']);
  }
});

test('Portal popup explicitly forwards text-tooltip policy while retaining default main callers and MOBILE names', () => {
  for (const presentation of ['web', 'mobile']) for (const showTextTooltips of [undefined, false]) {
    const hooks = { ...React, useState: initial => [initial, () => {}], useRef: current => ({ current }), useLayoutEffect() {} };
    const { PortalProjectPopup } = sourceModule('src/components/profile/PortalProjectPopup.tsx', {
      react: hooks, 'lucide-react': { XIcon: 'close' }, '../../data/typefaces': { getTypefaceStack: () => 'interface font' },
      '../../hooks/useModalFocus': { useModalFocus() {} }, '../../hooks/useDialogViewport': { useDialogViewport: () => null },
      '../../presentation/usePresentation': { usePresentation: () => presentation }, '../../presentation/mobile/MobileBackNavigation': { ScreenBack: 'screen-back' },
      '../ui/ModalPortal': { ModalPortal: 'modal' }, '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, '../ui/StateViews': { EmptyState: 'empty' },
      './ProjectIndexList': { ProjectIndexList: 'project-index' }, './MobilePortalProjectToolbar': { MobilePortalProjectToolbar: 'portal-toolbar' },
      './portalProjectBrowsing': portalBrowsing, './PortalChildren': { PortalChildren: 'child-portals' },
      '../../features/profile/portalHierarchy': sourceModule('src/features/profile/portalHierarchy.ts'),
      '../../features/profile/useSavedPortalOrder': { useSavedPortalOrder: () => [] },
      './portal-project-popup.css': {}, './mobile-profile-popup.css': {}, '../../features/projects/projectPortals': sourceModule('src/features/projects/projectPortals.ts'),
    });
    const calls = [], profile = { id: 'creator', categories: [{ id: 'work', label: 'Work' }, { id: 'child', label: 'Child', parentId: 'work' }], projects: [{ id: 'project', categoryId: 'work', title: 'Project' }] };
    const tree = PortalProjectPopup({ profile, categoryId: 'work', showTextTooltips, desktopBrowsing: true, onOpenChild() {}, onClose: () => calls.push('close'), onSelect: (portal, project) => calls.push([portal, project]) });
    const expected = showTextTooltips !== false;
    assert.equal(one(tree, 'portal-toolbar').props.showTextTooltips, expected);
    assert.equal(one(tree, 'project-index').props.showTextTooltips, expected);
    assert.equal(one(tree, 'child-portals').props.showTextTooltips, presentation === 'mobile' || expected);
    assert.equal(one(tree, 'section').props['aria-label'], 'Work');
    one(tree, 'project-index').props.onSelect('project'); assert.deepEqual(calls, ['close', ['work', 'project']]);
  }
});
