import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const MobileReorderList = () => null;
const ProjectCover = () => null;
const ReorderGroup = () => null;
const PreviewCreatorName = () => null;
const CatalogueRowName = () => null;
function nodes(node) {
  if (!React.isValidElement(node)) return [];
  if (node.type?.name === 'ProjectIndexCover') return [node, ...nodes(node.type(node.props))];
  return [node, ...React.Children.toArray(node.props.children).flatMap(nodes)];
}
function harness({ presentation = 'mobile', isOwner = false, active = true, mobileLayout, sharedReadOnly, readOnlyBrowsing, showTextTooltips, publishedAt = '2026-09-14T12:00:00Z', projectFields, loadedProject } = {}) {
  const exports = {};
  const loads = [];
  const react = { ...React, lazy: () => MobileReorderList, useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: current => ({ current }), useCallback: fn => fn, useLayoutEffect() {} };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/profile/ProjectIndexList.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, document: { querySelector: () => ({}), body: {} }, require(name) {
    if (name === 'react') return react;
    if (name === 'react-dom') return { createPortal: node => node };
    if (name === 'framer-motion') return { Reorder: { Group: ReorderGroup, Item: 'li' }, useDragControls: () => ({}), AnimatePresence: () => null, motion: { div: 'div' } };
    if (name === 'lucide-react') return new Proxy({}, { get: () => () => null });
    if (name.endsWith('/useMobileProjectContext')) return { useMobileProjectContext: () => ({}) };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/MobileBackNavigation')) return { useMobileScreenActive: () => active };
    if (name.endsWith('/MobileReorderList')) return { MobileReorderList };
    if (name.endsWith('/PreviewCreatorName')) return { CatalogueRowName, PreviewCreatorName };
    if (name.endsWith('/ProjectCover')) return { ProjectCover };
    if (name.endsWith('/videoPlayback')) return { videoSources: attachment => [attachment.metadata?.playbackVideo?.sourceUrl, attachment.sourceUrl].filter(Boolean) };
    if (name.endsWith('/useInlineProjectContent')) return { useInlineProjectContent: options => {
      loads.push(options);
      return { project: options.enabled && loadedProject ? { ...options.project, ...loadedProject } : options.project };
    } };
    if (name.endsWith('/projectPresentation')) return { getProjectCoverPreview: () => undefined };
    if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon: () => null };
    if (name.endsWith('/useMenuFocus')) return { useMenuFocus: () => ({}) };
    return {};
  } });
  const project = { id: 'work', title: 'Plant Cell Microscope Photography', cover: '/cover.pdf', coverAlt: 'Plant cells',
    coverKind: 'document', coverPageNumber: 3, coverAspectRatio: 0.75, coverFrame: { x: 0.4, y: 0.6, zoom: 1.2 }, publishedAt, ...projectFields };
  const selections = [];
  const props = { profileId: 'creator', projects: [project], typefaceStacks: { work: 'Custom Project Typeface' }, typefaceIds: {},
    hiddenIds: [], pinnedIds: [], activeProjectId: 'work', isOwner, mobileLayout, sharedReadOnly, readOnlyBrowsing, showTextTooltips,
    onSelect: id => selections.push(id), onReorder() {}, onToggleHidden() {}, onTogglePinned() {} };
  const tree = exports.ProjectIndexList(props);
  const row = nodes(tree).find(node => node.props.project === project);
  const renderedRow = row.type(row.props);
  const label = nodes(renderedRow).find(node => node.type?.name === 'MobileProjectLabel');
  return { tree, project, row, renderedRow, label: label ? label.type(label.props) : undefined, selections, loads };
}

test('MOBILE owner and visitor rows show the canonical cover, title, and real publication date', () => {
  for (const isOwner of [true, false]) {
    const h = harness({ isOwner });
    assert.equal(h.tree.props['data-mobile-project-layout'], 'list');
    const thumbnail = nodes(h.label).find(node => node.props.className === 'mobile-project-index-cover');
    assert.equal(thumbnail.props['aria-hidden'], 'true');
    const cover = nodes(thumbnail).find(node => node.type === ProjectCover);
    for (const [prop, projectProp] of [['source', 'cover'], ['alt', 'coverAlt'], ['kind', 'coverKind'], ['frame', 'coverFrame'], ['pageNumber', 'coverPageNumber'], ['aspectRatio', 'coverAspectRatio']]) {
      assert.equal(cover.props[prop], h.project[projectProp]);
    }
    const title = nodes(h.label).find(node => node.type === PreviewCreatorName);
    assert.equal(title.props.name, h.project.title);
    assert.equal(title.props.style, undefined, 'Navigation uses interface typography on MOBILE');
    assert.match(title.props.className, /accent-text/);
    const date = nodes(h.label).find(node => node.type === 'time');
    assert.equal(date.props.children, 'Sep 14, 2026');
    assert.equal(date.props.dateTime, h.project.publishedAt);
    assert.equal(nodes(h.renderedRow).some(node => node.props['data-row-menu'] !== undefined), isOwner);
    const select = nodes(h.renderedRow).find(node => node.type === 'button' && node.props.title === h.project.title);
    assert.equal(select.props['aria-current'], 'true');
    assert.equal(select.props.onTouchStart, undefined, 'A project with no reorder target remains an ordinary button');
    select.props.onClick();
    assert.deepEqual(h.selections, ['work']);
  }
});

test('missing and invalid publication dates are omitted without inventing metadata', () => {
  for (const publishedAt of [null, '', 'not-a-date']) {
    const h = harness({ publishedAt });
    assert.equal(nodes(h.label).some(node => node.type === 'time'), false);
    assert.ok(nodes(h.label).some(node => node.type === ProjectCover));
  }
});

test('shared MOBILE grid/list thumbnails are viewport-prioritized bitmaps without PDF or video fallbacks', () => {
  for (const mobileLayout of ['list', 'grid']) {
    const h = harness({ sharedReadOnly: true, mobileLayout });
    const cover = nodes(h.label).find(node => node.type === ProjectCover);
    assert.equal(cover.props.priority, 'viewport');
    assert.equal(cover.props.allowPdfFallback, false);
    assert.equal(cover.props.allowVideoFallback, false);
  }
  for (const isOwner of [true, false]) {
    const cover = nodes(harness({ isOwner }).label).find(node => node.type === ProjectCover);
    assert.equal(cover.props.allowPdfFallback, true);
    assert.equal(cover.props.allowVideoFallback, true);
    assert.equal(cover.props.priority, undefined);
  }
});

test('MOBILE grid/list changes annotate the same owner and visitor navigation without changing selection', () => {
  for (const isOwner of [false, true]) {
    for (const mobileLayout of ['list', 'grid']) {
      const h = harness({ isOwner, mobileLayout });
      assert.equal(h.tree.props['data-mobile-project-layout'], mobileLayout);
      const title = nodes(h.label).find(node => node.props.className?.startsWith('mobile-project-index-title'));
      if (mobileLayout === 'list') {
        assert.equal(title.type, PreviewCreatorName);
        assert.equal(title.props.name, h.project.title);
        assert.equal(title.props.active, true);
        assert.equal(title.props.centered, true);
        assert.equal(title.props.visibleOnly, true);
        assert.equal(title.props.animatePosition, true);
        assert.equal(title.props.fadeInset, 8);
      } else {
        assert.equal(title.type, 'span');
        assert.equal(title.props.children, h.project.title);
      }
      const select = nodes(h.renderedRow).find(node => node.type === 'button' && node.props.title === h.project.title);
      select.props.onClick();
      assert.deepEqual(h.selections, ['work']);
    }
  }
});

test('MOBILE shared index reveals titles only on the active screen, while the WEB chooser keeps static titles', () => {
  const mobile = harness({ active: false, mobileLayout: 'list', sharedReadOnly: true });
  const scrollingTitle = nodes(mobile.label).find(node => node.type === PreviewCreatorName);
  assert.equal(scrollingTitle.props.active, false);
  assert.equal(scrollingTitle.props.name, mobile.project.title);
  const web = harness({ presentation: 'web', mobileLayout: 'list', sharedReadOnly: true, readOnlyBrowsing: true });
  assert.equal(web.tree.props['data-web-project-layout'], 'list');
  assert.equal(nodes(web.label).some(node => node.type === PreviewCreatorName), false);
  const title = nodes(web.label).find(node => node.props.className?.startsWith('mobile-project-index-title'));
  assert.equal(title.props.children, web.project.title);
});

test('MOBILE video grid resolves the matching poster-only attachment and does not autoplay in list view', () => {
  const projectFields = { coverKind: 'video', cover: '', coverThumbnail: { sourceAttachmentId: 'cover-video' } };
  const loadedProject = { attachments: [
    { id: 'other-video', kind: 'video', sourceUrl: '/other.mp4' },
    { id: 'cover-video', kind: 'video', sourceUrl: '/original.mov', metadata: { playbackVideo: { sourceUrl: '/converted.mp4' } } },
  ] };
  const grid = harness({ mobileLayout: 'grid', sharedReadOnly: true, projectFields, loadedProject });
  const videoCover = nodes(grid.label).find(node => node.type?.name === 'ProjectIndexVideoCover');
  const cover = nodes(videoCover.type(videoCover.props)).find(node => node.type === ProjectCover);
  assert.deepEqual(Array.from(cover.props.autoplaySources), ['/converted.mp4', '/original.mov']);
  assert.equal(cover.props.thumbnail, projectFields.coverThumbnail);
  assert.equal(grid.loads[0].creatorId, 'creator');
  assert.equal(grid.loads[0].enabled, true);
  const list = harness({ mobileLayout: 'list', sharedReadOnly: true, projectFields, loadedProject });
  assert.equal(nodes(list.label).find(node => node.type === ProjectCover).props.autoplaySources, undefined);
  assert.deepEqual(list.loads, []);
});

test('WEB keeps its existing title-only project typography and does not receive MOBILE layout', () => {
  for (const isOwner of [false, true]) {
    const h = harness({ presentation: 'web', isOwner, mobileLayout: 'grid' });
    assert.equal(h.tree.props['data-mobile-project-layout'], undefined);
    assert.equal(h.label, undefined);
    assert.equal(nodes(h.renderedRow).some(node => node.type === ProjectCover || node.type === 'time'), false);
    const title = nodes(h.renderedRow).find(node => node.props['data-font-preview'] !== undefined);
    assert.equal(title.props.style.fontFamily, 'Custom Project Typeface');
    assert.equal(title.props.children.type, CatalogueRowName);
    assert.equal(title.props.children.props.name, h.project.title);
  }
});

test('only opted shared WEB index rows suppress text tooltips while preserving full labels and selection', () => {
  for (const presentation of ['web', 'mobile']) for (const sharedReadOnly of [false, true]) for (const showTextTooltips of [undefined, false]) {
    const h = harness({ presentation, sharedReadOnly, showTextTooltips });
    const select = nodes(h.renderedRow).find(node => node.type === 'button' && node.props['data-preview-open'] === '');
    const suppressed = presentation === 'web' && sharedReadOnly && showTextTooltips === false;
    assert.equal(select.props.title, suppressed ? undefined : h.project.title);
    assert.equal(select.props['aria-current'], 'true');
    if (presentation === 'web') {
      const copy = nodes(h.renderedRow).find(node => node.props['data-font-preview'] === '');
      assert.equal(copy.props.title, suppressed ? undefined : h.project.title);
      assert.equal(copy.props.children.props.name, h.project.title);
      assert.equal(copy.props.children.props.showTooltip, !suppressed, 'The nested text cannot reintroduce a tooltip');
    } else assert.ok(nodes(h.label).some(node => node.props.name === h.project.title));
    select.props.onClick(); assert.deepEqual(h.selections, ['work']);
  }
});
