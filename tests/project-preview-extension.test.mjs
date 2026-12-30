import {motionFixture} from './helpers/motion-fixture.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const source = name => readFileSync(new URL(`../src/components/profile/${name}.tsx`, import.meta.url), 'utf8');
function load(name, require) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source(name), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText, { exports, require });
  return exports;
}
function nodes(node) {
  return React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
}
function textContent(node) {
  return React.isValidElement(node) ? React.Children.toArray(node.props.children).map(textContent).join('') : String(node);
}
const creator = { id: 'creator', name: 'Portalite', avatar: '/avatar.webp' };
const project = { id: 'project', title: 'Report', summary: 'Published research', cover: '/cover.webp', coverAlt: 'Report cover' };
const detailsButton = node => node.type === 'button' && node.props['aria-label'] === `Show details for ${project.title}`;
const artworkFrame = node => node.props['data-packing-base'] !== undefined;
const mobileInfo = node => node.props['data-mobile-project-info'] !== undefined;
const allColumns = Array.from({ length: 13 }, (_, index) => index + 1);

function cardHarness(presentation = 'mobile', inlineContent = {}) {
  const imports = [];
  const contentRequests = [];
  const previewRequests = [];
  const previewEvents = [];
  const state = [];
  const effectSlots = [], pendingEffects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  let cursor = 0, dirty = false, expanded = false, lazyFactory, opened = 0, details = 0;
  let inline = false;
  let columns = 13;
  const positions = new Map();
  const LazyExtension = () => null;
  const { ProjectPreviewCard } = load('ProjectPreviewCard', name => {
    imports.push(name);
    if (name === 'framer-motion' || name === './PreviewCreatorName') assert.fail('A bitmap card must not import animated attribution');
    if (name === 'react') return { ...React, useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], update => {
        const next = typeof update === 'function' ? update(state[index]) : update;
        if (!Object.is(state[index], next)) dirty = true;
        state[index] = next;
        if (typeof initial === 'boolean' && next === true) details++;
      }];
    }, lazy: factory => { lazyFactory = factory; return LazyExtension; }, useEffect(callback, deps) {
      const index = cursor++, before = effectSlots[index];
      if (same(before?.deps, deps)) return;
      const slot = effectSlots[index] = { deps };
      pendingEffects.push(() => { before?.cleanup?.(); slot.cleanup = callback(); });
    } };
    if (name === 'react-router-dom') return { Link: 'link' };
    if (name === 'lucide-react') return { MoreHorizontalIcon: 'horizontal-dots', InfoIcon: 'info-circle' };
    if (name === './ProjectPageBrowsingContext') return { useInlineProjectPages: () => inline, useProjectPreviewColumns: () => inline ? 1 : columns };
    if (name.endsWith('/cataloguePagePosition')) return { getCataloguePagePosition: id => positions.get(id), rememberCataloguePagePosition: (id, value) => positions.set(id, value) };
    if (name.endsWith('/cataloguePageNavigation')) return { withCataloguePageTarget: href => href };
    if (name.endsWith('/useInlineProjectContent')) return { useInlineProjectContent: request => { contentRequests.push(request); return { project: request.project, metadataComplete: true, ...inlineContent }; } };
    if (name.endsWith('/videoPlayback')) return { videoSources: attachment => [...new Set([attachment.metadata?.playbackVideo?.sourceUrl, attachment.sourceUrl].filter(Boolean))] };
    if (name === './inlineProjectPageModel') return { normalizeInlineProjectPosition: (_, position) => position, inlinePositionMatches: (left, right) => left === right };
    if (name.endsWith('/MobileContextActions')) return { useMobileActions: () => ({ open() {} }) };
    if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon: 'interface-icon' };
    if (name.endsWith('/warmDocumentRenderer')) return { warmProjectDocumentRenderer() {} };
    if (name.endsWith('/useMobileProjectContext')) return { useMobileProjectContext: () => ({}) };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/useContentPreview')) return { useContentPreview: (...args) => { previewRequests.push(args); return { expanded,
      events: Object.fromEntries(['onPointerDownCapture', 'onPointerMoveCapture', 'onFocusCapture'].map(name => [name, event => previewEvents.push([name, event.pointerType])])),
      ref: {}, open: (event, action) => action(), toggleDetails: () => details++ }; } };
    if (name.endsWith('/ExploreCardOverlay')) return { ExploreCardOverlay: 'explore-overlay' };
    if (name.endsWith('/projectPresentation')) return { getProjectAspectRatio: () => 0.75, getProjectCoverPreview: () => undefined };
    if (name.endsWith('/projectContinuity')) return { projectContinuityStyle: () => ({}), getProjectContinuityArtwork: () => project.cover, beginProjectContinuity() {} };
    if (name.endsWith('/ProjectCover')) return { ProjectCover: 'cover' };
    if (name.endsWith('/MobileProjectPopup')) return { MobileProjectPopup: 'project-popup' };
    if (name === './CreatorAvatar') return { CreatorAvatar: 'creator-avatar' };
    if (name === './ProjectHoverDetails') return { ProjectHoverDetails: 'details' };
    if (name === './CatalogueProjectTitle') return { CatalogueProjectTitle: 'catalogue-title' };
    if (name === './ProjectPreviewExtension') return { ProjectPreviewExtension: 'loaded-extension' };
    return {};
  });
  return { imports, contentRequests, previewRequests, previewEvents, LazyExtension, openCount: () => opened, detailsCount: () => details, loadExtension: () => lazyFactory(), setInline: value => { inline = value; }, setColumns: value => { columns = value; },
    render(props = {}, nextExpanded = false) {
      expanded = nextExpanded;
      for (let attempt = 0; attempt < 12; attempt++) {
        cursor = 0; dirty = false;
        const tree = ProjectPreviewCard({ project, creator, onOpen: () => opened++, ...props });
        pendingEffects.splice(0).forEach(run => run());
        if (!dirty) return tree;
      }
      assert.fail('Project card effects did not settle');
    },
  };
}

test('Explore keeps artwork and actions inside a fixed card and opens directly on touch', () => {
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation);
    h.setColumns(3);
    let creatorOpened = 0;
    const tree = h.render({ explorePreview: true, showMobileMetadata: true, metadataSecondary: 'creator', onOpenCreator: () => creatorOpened++ }, true);
    const all = nodes(tree);
    assert.equal(tree.props['data-expanded'], false);
    assert.equal(tree.props['data-project-hover-grow'], undefined);
    assert.equal(tree.props['data-has-extension'], false);
    assert.equal(h.previewRequests.at(-1)[2], true, 'Touch opens directly; CSS handles fine hover and keyboard focus');
    assert.equal(all.filter(node => node.type === 'explore-overlay').length, presentation === 'web' ? 1 : 0);
    assert.equal(all.some(node => node.type === 'details' || node.type === h.LazyExtension), false);
    const artwork = all.find(node => node.props['data-preview-open'] !== undefined);
    assert.equal(artwork.props['aria-expanded'], undefined);
    artwork.props.onClick({});
    assert.equal(h.openCount(), 1);
    const creatorLink = all.find(node => node.type === 'link' && node.props.className === 'mobile-project-info-author');
    assert.equal(creatorLink.props.to, '/p/creator');
    let prevented = false;
    creatorLink.props.onClick({ button: 0, preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(creatorOpened, 1);
    creatorLink.props.onClick({ button: 0, ctrlKey: true, preventDefault() { assert.fail('Modified profile links retain browser navigation'); } });
    assert.equal(creatorOpened, 1);
  }
});

test('Explore video preview reuses its feed cover without downloading full project descriptions', () => {
  const h = cardHarness('web');
  h.render({ explorePreview: true, videoCoverAutoplay: 'active', project: { ...project, coverKind: 'video', coverThumbnail: { sourceAttachmentId: 'video' } } });
  assert.equal(h.contentRequests.at(-1).previewOnly, true);
  h.setInline(true);
  h.render({ explorePreview: true });
  assert.equal(h.contentRequests.at(-1).previewOnly, true, 'One-column browsing also keeps full descriptions out of automatic reads');
});

test('catalogue cards reuse the artwork overlay without replacing project menus or opening a first-tap preview', () => {
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation);
    h.setColumns(3);
    let tree = h.render({ cataloguePreview: true, showMobileMetadata: true, project: { ...project, publishedAt: '2026-09-03T00:00:00Z' } }, true);
    let all = nodes(tree);
    assert.equal(tree.props['data-catalogue-preview'], true);
    assert.equal(tree.props['data-expanded'], false);
    assert.equal(tree.props['data-project-hover-grow'], undefined);
    assert.equal(tree.props['data-has-extension'], false);
    assert.equal(h.previewRequests.at(-1)[2], true);
    assert.equal(all.some(node => node.type === 'details' || node.type === h.LazyExtension), false);
    const overlay = all.find(node => node.type === 'explore-overlay');
    assert.ok(overlay, 'Keyboard focus can reveal the same Save control at every responsive size');
    assert.equal(overlay.props.showCount, false);
    assert.equal(overlay.props.showSave, true, 'Existing catalogue callers retain Save unless they opt out.');
    assert.equal(overlay.props.measureText, presentation === 'mobile', 'Only WEB catalogue copy waits for actual pointer or keyboard interest');
    assert.equal(all.find(node => node.type === 'catalogue-title').props.title, project.title);
    assert.equal(all.find(node => node.type === 'time').props.children, new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date('2026-09-03T00:00:00Z')));
    all.find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
    assert.equal(h.openCount(), 1);
    all.find(detailsButton).props.onClick({ preventDefault() {}, stopPropagation() {} });
    tree = h.render({ cataloguePreview: true, showMobileMetadata: true });
    all = nodes(tree);
    assert.ok(all.find(node => node.type === 'project-popup'), 'The existing catalogue menu, not the Explore menu, remains');
    assert.equal(h.contentRequests.at(-1).previewOnly, false, 'Catalogue video/content reads retain their existing contract');
  }
});

test('WEB catalogue Save opt-out reaches only the overlay while project opening and details stay available', () => {
  const h = cardHarness('web'), props = { cataloguePreview: true, showMobileMetadata: true, showSave: false };
  h.setColumns(3);
  let tree = h.render(props), all = nodes(tree);
  const overlay = all.find(node => node.type === 'explore-overlay');
  assert.equal(overlay.props.showSave, false);
  assert.equal(overlay.props.showCount, false);
  assert.equal(overlay.props.measureText, false);
  assert.equal(all.find(node => node.type === 'catalogue-title').props.title, project.title);
  assert.equal(tree.props['data-has-extension'], false);
  all.find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
  assert.equal(h.openCount(), 1);
  let prevented = 0, stopped = 0;
  all.find(detailsButton).props.onClick({ preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
  assert.deepEqual([prevented, stopped], [1, 1]);
  tree = h.render(props); all = nodes(tree);
  const popup = all.find(node => node.type === 'project-popup');
  assert.equal(popup.props.project, project); assert.equal(popup.props.creator, creator);
  popup.props.onClose();
  tree = h.render(props);
  assert.equal(nodes(tree).some(node => node.type === 'project-popup'), false);
  tree.props.onPointerEnter({ pointerType: 'mouse' });
  assert.equal(nodes(h.render(props)).find(node => node.type === 'explore-overlay').props.measureText, true,
    'Removing Save does not disable the existing description activation.');
  assert.equal(nodes(h.render({ ...props, showSave: true })).find(node => node.type === 'explore-overlay').props.showSave, true);
});

test('WEB text-tooltip opt-out retains heading, date, creator access and the project/detail actions', () => {
  const h = cardHarness('web'); h.setColumns(3);
  const publishedAt = '2026-10-14T12:00:00.000Z';
  const props = { cataloguePreview: true, showMobileMetadata: true, showTextTooltips: false, project: { ...project, publishedAt } };
  let tree = h.render(props), all = nodes(tree);
  const heading = all.find(node => node.type === 'catalogue-title');
  assert.equal(heading.props.title, project.title);
  assert.equal(heading.props.showTooltip, false);
  const date = all.find(node => node.type === 'time');
  assert.equal(date.props.title, undefined);
  assert.equal(date.props.dateTime, publishedAt);
  assert.equal(date.props.children, new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(publishedAt)));
  assert.equal(all.find(node => node.type === 'explore-overlay').props.showSave, true, 'Text tooltip policy does not remove icon actions from other callers');
  all.find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
  assert.equal(h.openCount(), 1);
  all.find(detailsButton).props.onClick({ preventDefault() {}, stopPropagation() {} });
  tree = h.render(props);
  const popup = nodes(tree).find(node => node.type === 'project-popup');
  assert.equal(popup.props.project, props.project);
  popup.props.onClose();
  let creatorOpened = 0;
  tree = h.render({ ...props, metadataSecondary: 'creator', onOpenCreator: () => creatorOpened++ });
  const creatorControl = nodes(tree).find(node => node.props['aria-label'] === `Open ${creator.name}'s profile`);
  assert.equal(creatorControl.props.title, undefined);
  assert.equal(textContent(creatorControl), creator.name);
  creatorControl.props.onClick({}); assert.equal(creatorOpened, 1);
});

test('ordinary WEB and MOBILE card callers retain their existing text tooltips by default', () => {
  const publishedAt = '2026-10-14T12:00:00.000Z';
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation); h.setColumns(3);
    const props = { showMobileMetadata: true, project: { ...project, publishedAt } };
    let all = nodes(h.render(props));
    assert.equal(all.find(node => node.type === 'h3').props.title, project.title);
    const date = all.find(node => node.type === 'time');
    assert.equal(date.props.title, date.props.children);
    all = nodes(h.render({ ...props, cataloguePreview: true }));
    assert.equal(all.find(node => node.type === 'catalogue-title').props.showTooltip, true);
    all = nodes(h.render({ ...props, metadataSecondary: 'creator', onOpenCreator() {} }));
    assert.equal(all.find(node => node.props['aria-label'] === `Open ${creator.name}'s profile`).props.title, creator.name);
  }
});

for (const surface of [
  { name: 'catalogue', props: { cataloguePreview: true } },
  { name: 'Home', props: { explorePreview: true, deferDesktopDetails: true } },
]) {
test(`WEB ${surface.name} description fitting activates on mouse interest, not touch, pen or pointer-induced focus`, () => {
  const h = cardHarness('web'), props = { ...surface.props, showMobileMetadata: true };
  const overlay = tree => nodes(tree).find(node => node.type === 'explore-overlay');
  let tree = h.render(props);
  assert.equal(overlay(tree).props.measureText, false);
  tree.props.onPointerEnter({ pointerType: 'touch' });
  tree.props.onPointerDownCapture({ pointerType: 'touch' });
  tree.props.onPointerMoveCapture({ pointerType: 'touch' });
  tree.props.onPointerEnter({ pointerType: 'pen' });
  tree.props.onFocusCapture({ target: { matches: selector => { assert.equal(selector, ':focus-visible'); return false; } } });
  tree = h.render(props);
  assert.equal(overlay(tree).props.measureText, false);
  assert.deepEqual(h.previewEvents.map(([name]) => name), ['onPointerDownCapture', 'onPointerMoveCapture', 'onFocusCapture'],
    'Existing gesture and focus handlers are composed with the activation gate');
  nodes(tree).find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
  assert.equal(h.openCount(), 1, 'Touch still opens the artwork on its first activation');
  tree.props.onPointerEnter({ pointerType: 'mouse' });
  tree = h.render(props);
  assert.equal(overlay(tree).props.measureText, true);
  assert.equal(overlay(h.render(props)).props.measureText, true, 'Once activated, the same project retains its fitted copy');
  assert.equal(h.detailsCount(), 0);
});

test(`keyboard focus and mouse movement activate only the current enabled WEB ${surface.name} project`, () => {
  const h = cardHarness('web'), props = surface.props;
  const overlay = tree => nodes(tree).find(node => node.type === 'explore-overlay');
  let tree = h.render(props);
  tree.props.onFocusCapture({ target: { matches: selector => selector === ':focus-visible' } });
  assert.equal(overlay(h.render(props)).props.measureText, true);
  const second = { ...project, id: 'another-project' };
  tree = h.render({ ...props, project: second });
  assert.equal(overlay(tree).props.measureText, false, 'A different project cannot inherit another description’s activation');
  tree.props.onPointerMoveCapture({ pointerType: 'mouse' });
  assert.equal(overlay(h.render({ ...props, project: second })).props.measureText, true);
  assert.equal(h.previewEvents.at(-1)[0], 'onPointerMoveCapture');
  for (const unavailable of [{ active: false }, { disabled: true }]) {
    tree = h.render({ ...props, project: second, ...unavailable });
    assert.equal(overlay(tree), undefined);
    tree.props.onPointerEnter({ pointerType: 'mouse' });
    tree.props.onFocusCapture({ target: { matches: () => true } });
    tree = h.render({ ...props, project: second });
    assert.equal(overlay(tree).props.measureText, false, 'Reopening an inactive or disabled card needs fresh interest');
    tree.props.onPointerMoveCapture({ pointerType: 'mouse' });
    assert.equal(overlay(h.render({ ...props, project: second })).props.measureText, true);
  }
});
}

test('twenty-two and sixty WEB Home cards defer hidden descriptions while retaining each Save overlay and metadata', () => {
  for (const count of [22, 60]) {
    const h = cardHarness('web');
    h.setColumns(3);
    for (let index = 0; index < count; index++) {
      const item = { ...project, id: `home-${index}`, title: `Work ${index}` };
      const tree = h.render({ project: item, explorePreview: true, deferDesktopDetails: true, showMobileMetadata: true, metadataSecondary: 'creator' });
      const all = nodes(tree), overlay = all.find(node => node.type === 'explore-overlay');
      assert.ok(overlay, 'The canonical Save overlay stays mounted');
      assert.equal(overlay.props.project, item);
      assert.equal(overlay.props.showCount, true, 'Home retains the canonical Save count');
      assert.equal(overlay.props.measureText, false, `Home card ${index} cannot fit hidden text during startup`);
      assert.ok(all.find(mobileInfo), 'The existing visible title and creator footer stays mounted');
      assert.equal(all.some(node => node.type === h.LazyExtension), false);
    }
  }
});

test('Home deferral can be opted out without carrying a previously activated description into a new deferred visit', () => {
  const h = cardHarness('web'), deferred = { explorePreview: true, deferDesktopDetails: true };
  const overlay = tree => nodes(tree).find(node => node.type === 'explore-overlay');
  let tree = h.render(deferred);
  tree.props.onPointerEnter({ pointerType: 'mouse' });
  assert.equal(overlay(h.render(deferred)).props.measureText, true);
  assert.equal(overlay(h.render({ explorePreview: true })).props.measureText, true, 'Ordinary Explore keeps immediate fitting');
  assert.equal(overlay(h.render(deferred)).props.measureText, false, 'A fresh Home deferral requires fresh interest');
});

test('description activation preserves default Explore and MOBILE catalogue measurement', () => {
  const web = cardHarness('web');
  const explore = nodes(web.render({ explorePreview: true })).find(node => node.type === 'explore-overlay');
  assert.equal(explore.props.measureText, true);
  const mobile = cardHarness('mobile');
  const catalogue = nodes(mobile.render({ cataloguePreview: true })).find(node => node.type === 'explore-overlay');
  assert.equal(catalogue.props.measureText, true);
  assert.equal(nodes(mobile.render({ explorePreview: true })).some(node => node.type === 'explore-overlay'), false);
  assert.equal(nodes(mobile.render({ explorePreview: true, deferDesktopDetails: true })).some(node => node.type === 'explore-overlay'), false,
    'Home’s deferred desktop detail opt-in does not add a MOBILE overlay');
  assert.equal(nodes(web.render()).some(node => node.type === 'explore-overlay'), false);
});

test('shared bitmap cards do not load the animated extension on WEB or MOBILE, even when details expand', () => {
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation);
    const props = { showCreator: false, showEngagementMetrics: false, priority: 'viewport', allowPdfFallback: false, allowVideoFallback: false };
    for (const expanded of [false, true]) {
      const tree = h.render(props, expanded);
      assert.equal(tree.props['data-has-extension'], false);
      assert.equal(nodes(tree).some(node => node.type === h.LazyExtension || node.type === React.Suspense), false);
      const cover = nodes(tree).find(node => node.type === 'cover');
      assert.equal(cover.props.priority, 'viewport');
      assert.equal(cover.props.allowPdfFallback, false);
      assert.equal(cover.props.allowVideoFallback, false);
      nodes(tree).find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
      assert.ok(nodes(tree).some(node => node.type === 'details'), 'Description behavior remains in the artwork');
      if (presentation === 'mobile') nodes(tree).find(node => node.props.className?.startsWith('mobile-preview-details')).props.onClick({
        preventDefault() { /* No native navigation in this component harness. */ },
        stopPropagation() { /* No parent event in this component harness. */ },
      });
    }
    assert.equal(h.openCount(), 2);
    assert.equal(h.detailsCount(), presentation === 'mobile' ? 2 : 0);
    assert.ok(!h.imports.includes('./ProjectPreviewExtension'));
  }
});

test('WEB and MOBILE video covers lazily resolve the selected attachment and cap only opted-in previews', () => {
  const videoProject = { ...project, coverKind: 'video', cover: '/poster.webp', attachments: [], coverThumbnail: { sourceAttachmentId: 'selected-video' } };
  const selected = { id: 'selected-video', kind: 'video', sourceUrl: '/original.mov', metadata: { playbackVideo: { sourceUrl: '/compatible.mp4' }, coverFrame: { x: .2, y: .6, zoom: 1.5 } } };
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation, { project: { ...videoProject, attachments: [{ id: 'other', kind: 'video', sourceUrl: '/wrong.mp4' }, selected] } });
    for (const inline of [false, true]) {
      h.setInline(inline);
      const tree = h.render({ project: videoProject, videoCoverAutoplay: 'active' });
      const inlineSurface = nodes(tree).find(node => node.type === h.LazyExtension && node.props.onSelect);
      const cover = nodes(inlineSurface ? inlineSurface.props.cover : tree).find(node => node.type === 'cover');
      assert.deepEqual(Array.from(cover.props.autoplaySources), ['/compatible.mp4', '/original.mov']);
      assert.equal(cover.props.previewSeconds, 5);
      assert.equal(cover.props.frame, selected.metadata.coverFrame);
      assert.equal(h.contentRequests.at(-1).enabled, true);
      assert.equal(h.contentRequests.at(-1).creatorId, creator.id);
    }
    h.setInline(false);
    for (const props of [{ active: false }, { videoCoverAutoplay: 'paused' }]) {
      const cover = nodes(h.render({ project: videoProject, videoCoverAutoplay: 'active', ...props })).find(node => node.type === 'cover');
      assert.deepEqual(Array.from(cover.props.autoplaySources), []);
      assert.equal(h.contentRequests.at(-1).enabled, false);
    }
    for (const props of [{ videoCoverAutoplay: undefined }, { disabled: true }, { project }]) {
      const cover = nodes(h.render({ project: videoProject, videoCoverAutoplay: 'active', ...props })).find(node => node.type === 'cover');
      assert.equal(cover.props.autoplaySources, undefined);
      assert.equal(cover.props.previewSeconds, undefined);
      assert.equal(h.contentRequests.at(-1).enabled, false);
    }
    const custom = h.render({ project: videoProject, videoCoverAutoplay: 'active', cover: React.createElement('span', {}, 'Saved page') });
    assert.equal(nodes(custom).some(node => node.type === 'cover'), false);
    assert.equal(h.contentRequests.at(-1).enabled, false);
  }
});

test('explicit public video previews keep original/PDF fallback restrictions and silent default cards stay static', () => {
  const selected = { id: 'public-video', kind: 'video', sourceUrl: '/authorized.mp4' };
  const publicProject = { ...project, coverKind: 'video', coverThumbnail: { sourceAttachmentId: selected.id }, attachments: [] };
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation, { project: { ...publicProject, attachments: [selected] } });
    const props = { project: publicProject, allowPdfFallback: false, allowVideoFallback: false, videoCoverAutoplay: 'active' };
    let cover = nodes(h.render(props)).find(node => node.type === 'cover');
    assert.deepEqual(Array.from(cover.props.autoplaySources), ['/authorized.mp4']);
    assert.equal(cover.props.previewSeconds, 5); assert.equal(cover.props.allowPdfFallback, false); assert.equal(cover.props.allowVideoFallback, false);
    assert.equal(h.contentRequests.at(-1).enabled, true);
    cover = nodes(h.render({ ...props, videoCoverAutoplay: undefined })).find(node => node.type === 'cover');
    assert.equal(cover.props.autoplaySources, undefined); assert.equal(cover.props.allowVideoFallback, false); assert.equal(h.contentRequests.at(-1).enabled, false);
    cover = nodes(h.render({ ...props, active: false })).find(node => node.type === 'cover');
    assert.deepEqual(Array.from(cover.props.autoplaySources), []); assert.equal(h.contentRequests.at(-1).active, false); assert.equal(h.contentRequests.at(-1).enabled, false);
  }
});

test('missing signed cover data retains a poster while legacy video sources need no full project read', () => {
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation, { metadataComplete: false });
    const videoProject = { ...project, coverKind: 'video', coverThumbnail: { sourceAttachmentId: 'missing' }, attachments: [] };
    const poster = nodes(h.render({ project: videoProject, videoCoverAutoplay: 'active' })).find(node => node.type === 'cover');
    assert.equal(poster.props.thumbnail, videoProject.coverThumbnail);
    assert.deepEqual(Array.from(poster.props.autoplaySources), []);
    const legacy = nodes(h.render({ project: { ...videoProject, coverThumbnail: undefined, cover: '/legacy.mp4' }, videoCoverAutoplay: 'active' })).find(node => node.type === 'cover');
    assert.deepEqual(Array.from(legacy.props.autoplaySources), ['/legacy.mp4']);
    assert.equal(legacy.props.previewSeconds, 5);
    assert.equal(h.contentRequests.at(-1).enabled, false);
  }
});

test('one-column cards select the inline surface and information popup while denser cards retain their existing control', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = cardHarness(presentation); h.setInline(true);
    let tree = h.render();
    const inline = nodes(tree).find(node => node.type === h.LazyExtension && node.props.onSelect);
    assert.ok(inline); assert.equal(inline.props.project, project);
    assert.equal(tree.props['data-expanded'], false);
    const frame = nodes(tree).find(artworkFrame);
    assert.ok(nodes(frame).some(node => node.type === h.LazyExtension && node.props.onSelect), 'The carousel stays within the artwork frame');
    const [info, duplicate] = nodes(tree).filter(detailsButton);
    assert.ok(info); assert.equal(duplicate, undefined);
    assert.equal(info.props['aria-haspopup'], 'dialog');
    assert.equal(info.props['data-ui-shape'], presentation === 'web' ? 'capsule' : 'icon');
    assert.equal(nodes(info).find(node => node.type === 'interface-icon').props.icon, 'horizontal-dots');
    assert.equal(nodes(frame).some(detailsButton), presentation === 'web');
    assert.equal(nodes(tree).some(mobileInfo), presentation === 'mobile');
    if (presentation === 'mobile') assert.equal(nodes(tree).find(mobileInfo).props['data-compact'], undefined);
    assert.ok(info.props.className.includes(presentation === 'mobile' ? 'mobile-project-info-menu' : 'mobile-preview-details'));
    let stopped = false; info.props.onClick({ preventDefault() {}, stopPropagation() { stopped = true; } });
    assert.equal(stopped, true); assert.equal(h.detailsCount(), 1); assert.equal(h.openCount(), 0);
    const selected = { index: 2, key: 'page-two', attachmentId: 'image-two', page: 2 };
    inline.props.onSelect(selected);
    tree = h.render(); assert.equal(nodes(tree).find(node => node.type === h.LazyExtension && node.props.onSelect).props.position, selected);
    h.setInline(false); tree = h.render();
    assert.equal(nodes(tree).some(node => node.type === h.LazyExtension && node.props.onSelect), false);
    assert.equal(nodes(tree).some(mobileInfo), false);
    const denseFrame = nodes(tree).find(artworkFrame);
    assert.deepEqual(denseFrame.props.style, frame.props.style);
    const dots = nodes(denseFrame).find(detailsButton);
    assert.ok(dots?.props.className.includes('mobile-preview-details'));
    assert.equal(nodes(dots).find(node => node.type === 'interface-icon').props.icon, 'horizontal-dots');
    h.setInline(true);
    for (const props of [{ cover: React.createElement('span', {}, 'Saved page') }, { disabled: true }]) {
      const card = nodes(h.render(props));
      assert.equal(card.some(node => node.type === h.LazyExtension && node.props.onSelect), false);
      assert.equal(card.some(mobileInfo), false);
      const button = nodes(card.find(artworkFrame)).find(detailsButton);
      if (props.disabled) assert.equal(button, undefined);
      else assert.ok(button?.props.className.includes('mobile-preview-details'));
    }
    if (presentation === 'web') {
      const publishedAt = '2026-10-14T12:00:00.000Z';
      const optedIn = h.render({ showMobileMetadata: true, project: { ...project, publishedAt } });
      const elements = nodes(optedIn), row = elements.find(mobileInfo), artwork = elements.find(artworkFrame);
      assert.ok(row); assert.equal(row.props['data-compact'], true);
      assert.equal(row.props['data-mobile-project-info-creator'], false);
      assert.equal(textContent(row).includes(creator.name), false);
      assert.equal(nodes(row).find(node => node.type === 'time')?.props.dateTime, publishedAt);
      assert.equal(elements.find(node => node.type === h.LazyExtension && node.props.onSelect).props.position, selected,
        'WEB one-column metadata preserves the selected inline page');
      assert.equal(h.contentRequests.at(-1).enabled, true);
      assert.equal(elements.filter(detailsButton).length, 1);
      assert.equal(nodes(artwork).filter(detailsButton).length, 0);
      assert.equal(nodes(row).find(detailsButton).props['data-ui-shape'], 'icon', 'Metadata places the same details popup action below the inline artwork');
      assert.equal(nodes(row).filter(detailsButton).length, 1);
    }
  }
});

test('a MOBILE one-column static preview keeps compact title/date and one footer details action without an avatar', () => {
  const publishedAt = '2026-10-14T12:00:00.000Z';
  for (const showMobileCreator of [true, false]) {
    const h = cardHarness('mobile'); h.setColumns(1);
    const tree = h.render({ showMobileMetadata: true, showCreator: false, showMobileCreator, project: { ...project, publishedAt } });
    const elements = nodes(tree), frame = elements.find(artworkFrame), row = elements.find(mobileInfo);
    assert.ok(row); assert.equal(row.props['data-single-preview'], true);
    assert.equal(row.props['data-compact'], undefined, 'The preserved static-one-column layout stays separate from the new two/three-column treatment.');
    assert.equal(nodes(row).some(node => node.type === 'creator-avatar'), false);
    assert.equal(textContent(row).includes(creator.name), false, 'The legacy creator option cannot reintroduce profile attribution');
    assert.equal(textContent(row).includes('·'), false);
    assert.ok(textContent(row).includes(project.title));
    assert.equal(nodes(row).find(node => node.type === 'time')?.props.dateTime, publishedAt);
    assert.equal(elements.some(node => node.type === h.LazyExtension && node.props.onSelect), false);
    assert.equal(h.contentRequests.at(-1).enabled, false);
    assert.equal(nodes(frame).filter(detailsButton).length, 0);
    const [details, duplicate] = nodes(row).filter(detailsButton);
    assert.ok(details?.props.className.includes('mobile-project-info-menu')); assert.equal(duplicate, undefined);
    assert.equal(details.props['data-ui-shape'], 'icon');
    assert.equal(elements.filter(detailsButton).length, 1);
    details.props.onClick({ preventDefault() {}, stopPropagation() {} });
    assert.equal(h.detailsCount(), 1); assert.equal(h.openCount(), 0);
    nodes(frame).find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
    assert.equal(h.openCount(), 1);
  }
});

test('profile and Explore secondary metadata follows explicit context at every visible density without extra page loading', () => {
  const publishedAt = '2026-10-14T12:00:00.000Z';
  for (const presentation of ['mobile', 'web']) for (const columns of presentation === 'web' ? allColumns : [1, 2, 3]) for (const metadataSecondary of ['date', 'creator', 'none']) {
    const h = cardHarness(presentation); h.setColumns(columns);
    const props = { showMobileMetadata: true, showMobileCreator: true, metadataSecondary, project: { ...project, publishedAt } };
    const tree = h.render(props), elements = nodes(tree), frame = elements.find(artworkFrame), row = elements.find(mobileInfo);
    assert.ok(row, 'The opted-in card keeps its title and selected secondary metadata');
    assert.ok(tree.props['data-project-card-frame'] !== undefined, 'Artwork and metadata share the card frame');
    assert.ok(row.props['data-project-card-metadata'] !== undefined);
    assert.equal(row.props['data-project-card-secondary'], metadataSecondary);
    assert.ok(textContent(row).includes(project.title));
    assert.equal(textContent(row).includes(creator.name), metadataSecondary === 'creator');
    assert.equal(nodes(row).some(node => node.type === 'creator-avatar'), false, 'Secondary metadata never adds an avatar');
    assert.equal(nodes(row).find(node => node.type === 'time')?.props.dateTime, metadataSecondary === 'date' ? publishedAt : undefined);
    assert.equal(textContent(row).includes('·'), false, 'A single secondary value has no join separator');
    assert.equal(elements.some(node => node.type === h.LazyExtension && node.props.onSelect), false, 'Metadata alone never creates a carousel');
    assert.equal(tree.props['data-inline-project-pages'], undefined);
    assert.equal(h.contentRequests.at(-1).enabled, false, 'Metadata does not fetch attachment pages');
    const [details, duplicate] = nodes(row).filter(detailsButton);
    assert.ok(details?.props.className.includes('mobile-project-info-menu')); assert.equal(duplicate, undefined);
    assert.equal(details.props['data-ui-shape'], 'icon');
    assert.equal(details.props['aria-haspopup'], 'dialog');
    assert.equal(nodes(frame).filter(detailsButton).length, 0);
    assert.equal(elements.filter(detailsButton).length, 1);
    nodes(frame).find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
    let prevented = false, stopped = false;
    details.props.onClick({ preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
    assert.equal(prevented, true); assert.equal(stopped, true);
    assert.equal(h.detailsCount(), 1); assert.equal(h.openCount(), 1, 'Opening details cannot open the project a second time');
    for (const publishedAt of [undefined, 'invalid']) {
      const undated = nodes(h.render({ ...props, project: { ...project, publishedAt } })).find(mobileInfo);
      assert.ok(textContent(undated).includes(project.title));
      assert.equal(nodes(undated).some(node => node.type === 'time'), false);
      assert.equal(textContent(undated).includes(creator.name), metadataSecondary === 'creator');
      assert.equal(nodes(undated).some(node => node.props.className === 'mobile-project-info-meta'), metadataSecondary === 'creator', 'No empty secondary row increases card height');
      assert.equal(undated.props['data-project-card-secondary'], metadataSecondary === 'creator' ? 'creator' : 'none', 'Missing or invalid dates use the title-only layout that reserves room for its details icon');
    }
  }
});

test('hover growth belongs only to active enabled WEB cards', () => {
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation);
    assert.equal(h.render().props['data-project-hover-grow'], presentation === 'web' ? '' : undefined);
    assert.equal(h.render({ active: false }).props['data-project-hover-grow'], undefined);
    assert.equal(h.render({ disabled: true }).props['data-project-hover-grow'], undefined);
  }
});

test('own-profile mobile metadata omits creator identity while keeping project title date and details', () => {
  const publishedAt = '2026-10-14T12:00:00.000Z';
  for (const inline of [true, false]) {
    const h = cardHarness(); h.setInline(inline); h.setColumns(2);
    const props = { showMobileMetadata: !inline, showMobileCreator: false, project: { ...project, publishedAt } };
    const tree = h.render(props), row = nodes(tree).find(mobileInfo), elements = nodes(row);
    assert.ok(row, 'Owner cards keep the same project metadata at one, two and three per row');
    assert.equal(row.props['data-mobile-project-info-creator'], false);
    assert.equal(elements.some(node => node.type === 'creator-avatar'), false);
    assert.equal(elements.some(node => node.props['aria-label'] === `Open ${creator.name}'s profile`), false);
    assert.equal(textContent(row).includes(creator.name), false);
    assert.ok(textContent(row).includes(project.title));
    const metadata = elements.find(node => node.props.className === 'mobile-project-info-meta');
    assert.equal(nodes(metadata).find(node => node.type === 'time')?.props.dateTime, publishedAt);
    assert.equal(textContent(metadata).includes('·'), false, 'A date without a creator has no leading separator');
    const frame = nodes(tree).find(artworkFrame);
    assert.equal(elements.filter(detailsButton).length, 1);
    assert.equal(nodes(frame).filter(detailsButton).length, 0);
    assert.equal(nodes(tree).filter(detailsButton).length, 1);
    assert.equal(nodes(tree).some(node => node.type === h.LazyExtension && node.props.onSelect), inline, 'Only one-column owner cards retain inline pages');
    for (const date of [undefined, 'not a date']) {
      const undated = nodes(h.render({ ...props, project: { ...project, publishedAt: date } })).find(mobileInfo);
      assert.ok(textContent(undated).includes(project.title));
      assert.equal(nodes(undated).some(node => node.type === 'time'), false);
      assert.equal(textContent(undated).includes('·'), false);
      assert.equal(nodes(undated).some(node => node.props.className === 'mobile-project-info-meta'), false, 'No empty date row increases the footer height.');
    }
  }
});

test('every WEB density keeps opted-in title/date and one footer details control with lazy metrics and owner actions', () => {
  const publishedAt = '2026-10-14T12:00:00.000Z';
  for (const columns of allColumns) for (const ownProfile of [false, true]) {
    const h = cardHarness('web'); h.setColumns(columns);
    const calls = [];
    const metrics = React.createElement('span', {}, 'Canonical metrics');
    const footerEnd = React.createElement('button', { 'aria-label': 'Owner actions' });
    const onOpenCreator = () => calls.push('creator');
    const onOpenComments = () => calls.push('comments');
    const onWarmCreator = () => calls.push('warm');
    const props = { showMobileMetadata: true, showMobileCreator: !ownProfile, showCreator: !ownProfile, project: { ...project, publishedAt },
      onOpenCreator, onOpenComments, onWarmCreator, metrics, footerEnd, deferDesktopDetails: true };
    const tree = h.render(props), elements = nodes(tree), row = elements.find(mobileInfo), frame = elements.find(artworkFrame);
    assert.ok(row); assert.equal(row.props['data-compact'], true);
    assert.ok(textContent(row).includes(project.title));
    assert.equal(nodes(row).find(node => node.type === 'time')?.props.dateTime, publishedAt);
    assert.equal(nodes(row).some(node => node.type === 'creator-avatar'), false);
    assert.equal(nodes(row).some(node => node.props['aria-label'] === `Open ${creator.name}'s profile`), false);
    assert.equal(textContent(row).includes(creator.name), false);
    assert.equal(nodes(row).filter(detailsButton).length, 1);
    assert.equal(nodes(frame).some(detailsButton), false);
    assert.equal(nodes(row).find(detailsButton).props['data-ui-shape'], 'icon');
    assert.equal(elements.filter(detailsButton).length, 1);
    assert.equal(tree.props['data-inline-project-pages'], undefined);
    assert.equal(h.contentRequests.at(-1).enabled, false, 'Reading metadata never fetches attachment pages');
    assert.deepEqual({ ...frame.props.style }, { aspectRatio: .75, height: 'var(--project-cover-height, auto)' });
    const extension = elements.find(node => node.type === h.LazyExtension);
    assert.ok(extension); assert.equal(extension.props.showCreator, false,
      'Visible metadata suppresses duplicate hover identity at every WEB density while retaining other extension actions');
    assert.equal(extension.props.metrics, metrics); assert.equal(extension.props.footerEnd, footerEnd);
    assert.equal(extension.props.showEngagementMetrics, true); assert.equal(extension.props.onOpenComments, onOpenComments);
    assert.equal(extension.props.deferUntilExpanded, true);
    const expandedExtension = nodes(h.render(props, true)).find(node => node.type === h.LazyExtension);
    assert.equal(expandedExtension.props.expanded, true);
    assert.equal(expandedExtension.props.showCreator, false, 'Expanding details cannot reintroduce duplicate creator identity');
    assert.equal(h.openCount(), 0);
    nodes(row).find(detailsButton).props.onClick({ preventDefault() {}, stopPropagation() {} });
    assert.equal(h.detailsCount(), 1); assert.equal(h.openCount(), 0);
    nodes(frame).find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
    assert.equal(h.openCount(), 1);
    for (const publishedAt of [undefined, 'invalid']) {
      const undated = nodes(h.render({ ...props, project: { ...project, publishedAt } })).find(mobileInfo);
      assert.equal(nodes(undated).some(node => node.type === 'time'), false);
      assert.equal(textContent(undated).includes('·'), false);
      assert.equal(nodes(undated).some(node => node.props.className === 'mobile-project-info-meta'), false);
    }
  }
});

test('the retained card details control isolates its click and forwards consolidated owner commands only on WEB', () => {
  const actions = [{ id: 'reads', label: 'Reads', onAction() {} }];
  for (const presentation of ['web', 'mobile']) {
    const h = cardHarness(presentation); h.setColumns(3);
    const props = { showMobileMetadata: true, showCreator: false, showEngagementMetrics: false, desktopOwnerActions: actions };
    const tree = h.render(props), control = nodes(tree).find(detailsButton);
    let prevented = 0, stopped = 0;
    control.props.onClick({ preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
    assert.equal(prevented, 1); assert.equal(stopped, 1); assert.equal(h.openCount(), 0);
    const opened = h.render(props);
    assert.equal(nodes(opened).filter(detailsButton).length, 1);
    assert.equal(nodes(opened).find(detailsButton).props['aria-expanded'], true);
    const popup = nodes(opened).find(node => node.type === 'project-popup');
    assert.ok(popup); assert.equal(popup.props.additionalOwnerActions, presentation === 'web' ? actions : undefined);
    popup.props.onClose();
    assert.equal(nodes(h.render(props)).some(node => node.type === 'project-popup'), false);
  }
});

test('Home opt-out and MOBILE dense cards retain their original artwork and metadata loading contracts', () => {
  const h = cardHarness('web');
  for (const columns of allColumns) {
    h.setColumns(columns);
    const tree = h.render({ showMobileMetadata: false, showMobileCreator: false });
    assert.equal(nodes(tree).some(mobileInfo), false, `${columns}-column WEB Home cards retain their metadata opt-out`);
    assert.ok(nodes(nodes(tree).find(artworkFrame)).find(detailsButton));
    assert.equal(nodes(tree).find(node => node.type === h.LazyExtension).props.showCreator, true);
    assert.equal(h.contentRequests.at(-1).enabled, false);
  }
  const phone = cardHarness('mobile');
  for (const columns of [4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
    phone.setColumns(columns);
    const tree = phone.render({ showMobileMetadata: true });
    assert.equal(nodes(tree).some(mobileInfo), false, `${columns}-column MOBILE cards retain their artwork-only presentation.`);
    assert.equal(nodes(nodes(tree).find(artworkFrame)).filter(detailsButton).length, columns <= 7 ? 1 : 0,
      `${columns}-column MOBILE grids retain details only through seven projects per row`);
    assert.equal(phone.contentRequests.at(-1).enabled, false);
    nodes(tree).find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
    assert.equal(phone.openCount(), columns - 3, 'Dense artwork still opens the project on its first tap');
  }
  phone.setColumns(7);
  assert.equal(nodes(phone.render({ showMobileMetadata: true })).filter(detailsButton).length, 1, 'Reducing density restores the existing menu');
  phone.setColumns(13);
  assert.equal(nodes(phone.render({ showMobileMetadata: false })).filter(detailsButton).length, 1,
    'Standalone Activity/Saved previews keep their menu despite the default thirteen-column context');
  h.setColumns(3);
  for (const props of [{ cover: React.createElement('span', {}, 'Saved page') }, { disabled: true }]) {
    const tree = h.render({ showMobileMetadata: true, ...props });
    assert.equal(nodes(tree).some(mobileInfo), false);
    assert.equal(h.contentRequests.at(-1).enabled, false);
    assert.equal(nodes(nodes(tree).find(artworkFrame)).some(detailsButton), !props.disabled);
  }
  const identityOnly = h.render({ showMobileMetadata: true, showEngagementMetrics: false });
  assert.ok(nodes(identityOnly).some(mobileInfo));
  assert.equal(nodes(identityOnly).some(node => node.type === h.LazyExtension), false, 'Metadata-only cards do not import an empty hover extension');
});

test('metadata opt-out preserves WEB identity while custom and disabled artwork keep their contracts at every density', () => {
  const desktop = cardHarness('web');
  const webTree = desktop.render({ showMobileMetadata: false, showMobileCreator: false }, true);
  assert.equal(nodes(webTree).some(mobileInfo), false);
  const extension = nodes(webTree).find(node => node.type === desktop.LazyExtension);
  assert.ok(extension);
  assert.equal(extension.props.showCreator, true, 'Metadata opt-out retains desktop attribution regardless of the MOBILE creator option');
  assert.ok(nodes(nodes(webTree).find(artworkFrame)).find(detailsButton));

  for (const presentation of ['mobile', 'web']) for (const columns of presentation === 'web' ? allColumns : [1, 2, 3]) for (const props of [{ showMobileMetadata: false }, { cover: React.createElement('span', {}, 'Saved page') }, { disabled: true }]) {
    const h = cardHarness(presentation); h.setColumns(columns);
    const tree = h.render({ showMobileMetadata: true, ...props });
    assert.equal(nodes(tree).some(mobileInfo), false);
    assert.equal(nodes(tree).some(node => node.type === h.LazyExtension && node.props.onSelect), false);
    assert.equal(h.contentRequests.at(-1).enabled, false);
    assert.equal(nodes(nodes(tree).find(artworkFrame)).filter(detailsButton).length, props.disabled ? 0 : 1);
  }
});

test('mobile keeps the loading cover tappable without an inline retry overlay', () => {
  let retries = 0;
  const failure = { metadataComplete: false, error: 'Offline', retry: () => { retries++; } };
  const mobile = cardHarness('mobile', failure); mobile.setInline(true);
  const elements = nodes(mobile.render({ showCoverLoading: true }));
  assert.equal(elements.some(node => node.props.className === 'inline-project-retry'), false);
  assert.equal(elements.find(node => node.type === 'cover').props.showLoadingIndicator, true);
  elements.find(node => node.props['data-preview-open'] !== undefined).props.onClick({});
  assert.equal(mobile.openCount(), 1);

  const desktop = cardHarness('web', failure); desktop.setInline(true);
  const retry = nodes(desktop.render()).find(node => node.props.className === 'inline-project-retry');
  retry.props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(retries, 1);
});

test('metadata follows its artwork as the same card and uses title plus one secondary value without an avatar', () => {
  const h = cardHarness(); h.setInline(true);
  const publishedAt = '2026-10-14T12:00:00.000Z';
  const tree = h.render({ showCreator: false, showEngagementMetrics: false, metadataSecondary: 'date', project: { ...project, publishedAt } });
  const children = React.Children.toArray(tree.props.children), frameIndex = children.findIndex(artworkFrame);
  assert.ok(frameIndex >= 0);
  const row = children[frameIndex + 1];
  assert.ok(row && mobileInfo(row), 'Metadata remains in flow immediately after the artwork');
  assert.ok(textContent(row).includes(project.title));
  assert.equal(nodes(row).some(node => node.type === 'creator-avatar'), false);
  assert.equal(textContent(row).includes(creator.name), false);
  assert.equal(nodes(row).find(node => node.type === 'time')?.props.dateTime, publishedAt);
  assert.equal(nodes(row).filter(detailsButton).length, 1);
  for (const contentTypeLabel of ['Image', 'PDF']) {
    const explore = nodes(h.render({ className: 'explore-feed-card', contentTypeLabel, metadataSecondary: 'creator', project: { ...project, publishedAt } }));
    const metadata = explore.find(node => node.props.className === 'mobile-project-info-meta');
    assert.ok(textContent(metadata).includes(creator.name));
    assert.equal(nodes(metadata).some(node => node.type === 'time'), false, 'Explore replaces the date with the creator name');
    assert.equal(textContent(metadata).includes(contentTypeLabel), false);
    assert.equal(textContent(explore.find(artworkFrame)).includes(contentTypeLabel), false);
  }
});

test('Explore creator text retains profile navigation without invoking artwork or project details', () => {
  const h = cardHarness(); h.setInline(true);
  const calls = [];
  const onOpenCreator = () => calls.push('open creator'), onWarmCreator = () => calls.push('warm creator');
  const infoElements = props => nodes(nodes(h.render({ metadataSecondary: 'creator', ...props })).find(mobileInfo));
  const creatorAction = elements => {
    const actions = elements.filter(node => node.props['aria-label'] === `Open ${creator.name}'s profile`);
    assert.equal(actions.length, 1);
    const [action] = actions;
    assert.ok(textContent(action).includes(creator.name));
    assert.equal(nodes(action).some(node => node.type === 'creator-avatar'), false);
    assert.equal(action.props.onPointerEnter, onWarmCreator);
    assert.equal(action.props.onFocus, onWarmCreator);
    return action;
  };
  const elements = infoElements({ onOpenCreator, onWarmCreator, creatorHref: '/share/creator' });
  const action = creatorAction(elements);
  assert.equal(action.type, 'button'); assert.equal(action.props.type, 'button');
  action.props.onPointerEnter(); action.props.onFocus(); action.props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(calls, ['warm creator', 'warm creator', 'open creator']);
  assert.equal(h.openCount(), 0); assert.equal(h.detailsCount(), 0);
  elements.find(detailsButton).props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(h.detailsCount(), 1); assert.equal(h.openCount(), 0);
  for (const [props, destination] of [[{ showCreator: false, creatorHref: '/share/creator' }, '/share/creator'], [{}, '/p/creator']]) {
    const link = creatorAction(infoElements({ ...props, onWarmCreator }));
    assert.equal(link.type, 'link'); assert.equal(link.props.to, destination);
  }
});

test('ordinary cards request their extension with the same creator/actions and only the lazy factory imports it', async () => {
  const h = cardHarness('web');
  const onOpenCreator = () => undefined, onOpenComments = () => undefined, onWarmCreator = () => undefined;
  const tree = h.render({ onOpenCreator, onOpenComments, onWarmCreator, creatorHref: '/share/creator' }, true);
  assert.equal(tree.props['data-has-extension'], true);
  const extension = nodes(tree).find(node => node.type === h.LazyExtension);
  assert.equal(extension.props.creator, creator);
  assert.equal(extension.props.projectId, project.id);
  assert.equal(extension.props.expanded, true);
  assert.equal(extension.props.showCreator, true);
  assert.equal(extension.props.showEngagementMetrics, true);
  assert.equal(extension.props.onOpenCreator, onOpenCreator);
  assert.equal(extension.props.onOpenComments, onOpenComments);
  assert.equal(extension.props.onWarmCreator, onWarmCreator);
  assert.equal(extension.props.creatorHref, '/share/creator');
  assert.equal(extension.props.deferUntilExpanded, false);
  assert.ok(!h.imports.includes('./ProjectPreviewExtension'));
  assert.equal((await h.loadExtension()).default, 'loaded-extension');
  assert.ok(h.imports.includes('./ProjectPreviewExtension'));
});

test('deferred WEB detail loading reaches the extension while one-column and MOBILE cards keep their entry behavior', () => {
  const web = cardHarness('web');
  const props = { deferDesktopDetails: true };
  const extension = nodes(web.render(props)).find(node => node.type === web.LazyExtension);
  assert.equal(extension.props.deferUntilExpanded, true);
  web.setInline(true);
  assert.equal(nodes(web.render(props)).some(node => node.type === web.LazyExtension && 'deferUntilExpanded' in node.props), false);
  const mobile = cardHarness('mobile');
  assert.equal(nodes(mobile.render(props)).some(node => node.type === mobile.LazyExtension), false);
});

function extensionHarness(reducedMotion = false) {
  const state = [], effects = [], element = { inert: undefined };
  let cursor = 0;
  const { ProjectPreviewExtension } = load('ProjectPreviewExtension', name => {
    if(name.endsWith('/motion/motion')) return motionFixture;
    if (name === 'react') return { ...React,
      useRef: () => ({ current: element }), useLayoutEffect: effect => effects.push(effect),
      useState(initial) { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], next => { state[i] = next; }]; },
    };
    if (name === 'framer-motion') return { motion: { div: 'motion.div' }, useReducedMotion: () => reducedMotion };
    if (name === 'react-router-dom') return { Link: 'link' };
    if (name === './CreatorAvatar') return { CreatorAvatar: 'avatar' };
    if (name === './PreviewCreatorName') return { PreviewCreatorName: 'name' };
    if (name === './ProjectHoverDetails') return { ProjectPreviewMetrics: 'metrics' };
    return {};
  });
  return { element, layout() { effects.splice(0).forEach(effect => effect()); },
    render(props = {}) { cursor = 0; return ProjectPreviewExtension({ expanded: false, creator, projectId: project.id, showCreator: true, showEngagementMetrics: true, ...props }); },
  };
}

test('animated owner extension preserves sizing, motion, inert handling and overflow through expand/collapse', () => {
  const h = extensionHarness();
  let tree = h.render(); h.layout();
  assert.equal(tree.type, 'motion.div');
  assert.equal(tree.props.className, 'project-preview-extension');
  assert.equal(tree.props.initial, false);
  assert.equal(tree.props.animate.height, 0);
  assert.equal(tree.props.animate.opacity, 0);
  assert.equal(tree.props.transition.duration, 0.18);
  assert.deepEqual(Array.from(tree.props.transition.ease), [0.2, 0.8, 0.2, 1]);
  assert.equal(h.element.inert, true);
  tree = h.render({ expanded: true }); h.layout();
  assert.equal(tree.props.animate.height, 'auto');
  assert.equal(tree.props.animate.opacity, 1);
  assert.equal(tree.props['aria-hidden'], false);
  assert.equal(tree.props.style.overflow, 'hidden');
  assert.equal(h.element.inert, false);
  tree.props.onAnimationComplete();
  tree = h.render({ expanded: true });
  assert.equal(tree.props.style.overflow, 'visible');
  assert.equal(nodes(tree).find(node => node.type === 'name').props.active, true);
  tree.props.onAnimationStart();
  tree = h.render(); h.layout();
  assert.equal(tree.props.style.overflow, 'hidden');
  assert.equal(tree.props['aria-hidden'], true);
  assert.equal(h.element.inert, true);
  assert.equal(nodes(tree).find(node => node.type === 'name').props.active, false);
});

test('extension retains reduced motion, canonical metrics, custom controls and creator navigation', () => {
  const h = extensionHarness(true);
  let tree = h.render({ expanded: true });
  assert.equal(tree.props.transition.duration, 0);
  assert.equal(tree.props.style.overflow, 'visible');
  assert.equal(nodes(tree).find(node => node.type === 'metrics').props.projectId, project.id);
  assert.equal(nodes(tree).find(node => node.type === 'link').props.to, '/p/creator');
  const customMetrics = React.createElement('span', null, 'Counts'), footerEnd = React.createElement('button', null, 'Edit');
  let opens = 0, warms = 0;
  const onOpenCreator = () => opens++, onWarmCreator = () => warms++;
  tree = h.render({ expanded: true, metrics: customMetrics, footerEnd, onOpenCreator, onWarmCreator });
  assert.equal(nodes(tree).some(node => node.type === 'metrics'), false);
  assert.ok(nodes(tree).some(node => node.type === customMetrics.type && node.props.children === 'Counts'));
  assert.ok(nodes(tree).some(node => node.type === footerEnd.type && node.props.children === 'Edit'));
  const creatorButton = nodes(tree).find(node => node.props['aria-label'] === "Open Portalite's profile");
  creatorButton.props.onClick(); creatorButton.props.onFocus(); creatorButton.props.onPointerEnter();
  assert.equal(opens, 1); assert.equal(warms, 2);
  assert.equal(nodes(tree).find(node => node.type === 'avatar').props.avatar, creator.avatar);
});

test('Home deferred details mount on first expansion and remain mounted through collapse and reopening', () => {
  const h = extensionHarness(), props = { deferUntilExpanded: true };
  let tree = h.render(props); h.layout();
  assert.equal(tree.props.animate.height, 0);
  assert.equal(nodes(tree).some(node => ['metrics', 'avatar', 'name'].includes(node.type)), false,
    'Collapsed Home cards cannot mount the network-backed metrics or avatar');
  const onOpenComments = () => undefined, onOpenCreator = () => undefined;
  tree = h.render({ ...props, expanded: true, onOpenComments, onOpenCreator }); h.layout();
  assert.equal(nodes(tree).find(node => node.type === 'metrics').props.onOpenComments, onOpenComments);
  assert.equal(h.element.inert, false);
  assert.equal(nodes(tree).find(node => node.props['aria-label'] === "Open Portalite's profile").props.onClick, onOpenCreator);
  tree = h.render(props); h.layout();
  assert.equal(h.element.inert, true);
  assert.equal(nodes(tree).some(node => node.type === 'metrics'), true,
    'Closing preserves resolved detail children for the next preview');
  tree = h.render({ ...props, expanded: true }); h.layout();
  assert.equal(h.element.inert, false);
  assert.equal(tree.props.animate.opacity, 1);
  assert.equal(nodes(tree).find(node => node.type === 'name').props.active, true);
});
