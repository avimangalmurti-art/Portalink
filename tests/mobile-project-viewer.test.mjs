import { sourceModule } from './helpers/source-module.mjs';
import { projectPresentation as projectPresentationDomain, projectPresentationPages } from './helpers/project-presentation.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import * as mediaCore from '../public/portalink-media-core.js';
const actionMap = sourceModule('src/presentation/mobile/contextActions.ts', { 'lucide-react': new Proxy({}, { get: (_, key) => key }) });
const pageLayout = sourceModule('src/features/projects/pageLayout.ts', {});
const portalBrowsing = sourceModule('src/components/profile/portalProjectBrowsing.ts');
const projectCommentPage = sourceModule('src/components/media/projectCommentPage.ts');
const openedProjectPageHistory = sourceModule('src/components/media/openedProjectPageHistory.ts');
const publicOpenedProjectPage = sourceModule('src/components/media/publicOpenedProjectPage.ts');
const videoPlayback = sourceModule('src/features/media/videoPlayback.ts', { '../../../public/portalink-media-core.js': mediaCore });
const audioVisual = sourceModule('src/features/media/audioVisual.ts', { './videoPlayback': videoPlayback });
const coverSources = sourceModule('src/features/media/coverThumbnailSources.ts', { './publicMediaUrl': { publicMediaUrl: source => source } });
const audioArtwork = sourceModule('src/features/media/projectAudioArtwork.ts', { './coverThumbnailSources': coverSources });
const { ProjectPagesPerRowControl } = sourceModule('src/components/media/ProjectPagesPerRowControl.tsx', {
  react: React, '../../features/projects/pageLayout': pageLayout,
});
let pageBarPresentation = 'web';
const { DesktopProjectPageBar, ProjectPanelButton } = sourceModule('src/components/media/DesktopProjectPageBar.tsx', {
  react: React, './ProjectPagesPerRowControl': { ProjectPagesPerRowControl },
  '../../presentation/usePresentation': { usePresentation: () => pageBarPresentation },
  'lucide-react': new Proxy({}, { get: (_, key) => key }),
  '../ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' },
  './desktop-project-workspace.css': {},
});

const AttachmentRenderer = () => null, EngagementBar = () => null, CommentThreadView = () => null, MediaCommentsPopover = () => null, EngagementFeedback = () => null;
const MobileProjectPageCounter = () => null;
const DesktopProjectPageCounter = () => null;
const ProjectOpeningLoader = () => null;
const ProjectDetailsActions = () => null;
const ProjectDetailsContent = () => null;
const ProjectDetailsTabs = () => null;
const OpenedPageCommentsPanel = () => null;
const PublicOpenedPageActions = () => null;
const FollowContentInfoPopup = () => null;
const MobileVideoSequence = () => null;
const MobileVideoFrame = () => null;
const UnifiedProjectContent = () => null, UnifiedProjectFiles = () => null;
const ownerActionsExports = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/MobileProjectPopup.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText, { exports: ownerActionsExports, require: name => name === 'react' ? React : {} });
const ProjectPopupOwnerActions = ownerActionsExports.ProjectPopupOwnerActions;
function nodes(node) {
  if (!React.isValidElement(node)) return [];
  if (node.type === DesktopProjectPageBar || node.type === ProjectPagesPerRowControl || node.type === ProjectPanelButton) return [node, ...nodes(node.type(node.props))];
  const children = typeof node.props.children === 'function' ? node.props.children(node.props.onClose) : node.props.children;
  return [node, ...React.Children.toArray(children).flatMap(nodes)];
}
const withProp = (tree, prop) => nodes(tree).find(node => node.props[prop] !== undefined);
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && node.props['aria-label'] === label);
const detailsContent = tree => nodes(tree).find(node => node.type === ProjectDetailsTabs || node.type === ProjectDetailsContent);
function assertNoAiVerification(tree) {
  assert.equal(button(tree, 'Show AI verification services'), undefined);
  assert.equal(withProp(tree, 'data-ai-verification-visualization'), undefined);
  assert.equal(nodes(tree).some(node => node.type === MediaCommentsPopover && node.props.label === 'AI verification'), false);
}

function harness({ signedIn = true, auth = {}, mobile = true, readOnlyShare = false, empty = false, engagement = {}, comments = {}, pageComments = {}, mediaKind = 'video', search = '', hash = '', lifecycle = false, openingStage = null, appShell = null, sourceTransform = source => source, audioPlayback, historyInitialTarget = null } = {}) {
  engagement = { isPending: () => false, isEngaged: () => false, canEngage: true, isResolving: false, resolveError: null, retryResolve() {}, toggle() {}, ...engagement };
  const pageCommentReloads = [], pageCommentCalls = [], pageCommentStates = new Map();
  pageComments = { phase: 'ready', items: [], totalCount: 0, error: null, hasMore: false, isLoadingMore: false,
    loadMore() {}, reload: () => pageCommentReloads.push('reload'), ...pageComments };
  const detailsTabCalls = [], citationOptions = [];
  const publicShareCalls = [], publicShares = [];
  let publicShareFeedback = null;
  const pageHistoryCalls = [], pageHistoryActions = [];
  const openedPageCommentCalls = [], openedPageCommentStates = new Map();
  const openedPageComments = { target: null, phase: 'ready', items: [], totalCount: 0, loadError: null,
    reload() {}, hasMore: false, loadMore() {}, isLoadingMore: false,
    composer: { body: '', isSubmitting: false, error: null, errorCode: null, retry: null }, setBody() {}, async submit() { return true; },
    lastPosted: null, canWrite: signedIn, postingTarget: null, deletionRequestId: null, deletionTarget: null,
    requestDelete() {}, cancelDelete() {}, async confirmDelete() { return true; }, deletion: null };
  const pageHistory = { open(target) { pageHistoryActions.push({ action: 'open', target }); pageHistoryCalls.at(-1)?.onRequestOpen(target); },
    replace(target) { pageHistoryActions.push({ action: 'replace', target }); pageHistoryCalls.at(-1)?.onRequestOpen(target); },
    close() { pageHistoryActions.push({ action: 'close' }); pageHistoryCalls.at(-1)?.onRequestClose(); } };
  const slots = [], transitionUpdates = []; let cursor = 0, panel = null, dirty = false, lastOverrides = {}, childEffect = null, deferring = false;
  const pending = { layout: [], passive: [] };
  const frames = new Map();
  let nextFrame = 0, reportMutation;
  const openingBrowser = openingStage ? {
    requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { reportMutation = this.callback; }
      disconnect() { reportMutation = undefined; }
    },
  } : {};
  const sameDeps = (previous, next) => previous && next && previous.length === next.length && next.every((value, index) => Object.is(previous[index], value));
  const schedule = (phase, effect, deps) => {
    if (!lifecycle) return;
    const index = cursor++, slot = slots[index] ??= {};
    if (sameDeps(slot.deps, deps)) return;
    slot.deps = deps;
    pending[phase].push(() => { slot.cleanup?.(); slot.cleanup = effect(); });
  };
  const serviceIds = [], gates = [], audioInterruptions = [], citationIds = [], citationOpens = [], modalCalls = [];
  const overviewReturnEvents = [];
  const inAppGridCalls = [], inAppGridState = { columns: mobile ? 1 : 3, width: mobile ? 420 : 1280, requestedColumns: null,
    adoptOverview: () => overviewReturnEvents.push('adopt') };
  let screenActive = true;
  const viewerMemory = new Map(), memoryWrites = [];
  const swipeCalls = [], navigationCalls = [], outsideCalls = [], optionCalls = [], screenActions = [], sharedTargets = [], copies = [], readingScroll = [];
  const onBack = () => navigationCalls.push('back'), onClose = () => navigationCalls.push('close');
  const swipeHandlers = { onPointerUpCapture() {}, onClickCapture() {} };
  const react = { ...React,
    useId: () => 'project-response-content',
    useEffect: (effect, deps) => schedule('passive', effect, deps),
    useLayoutEffect: (effect, deps) => schedule('layout', effect, deps),
    useCallback(fn, deps) {
      if (!lifecycle) return fn;
      const index = cursor++, slot = slots[index];
      if (!slot || !sameDeps(slot.deps, deps)) slots[index] = { deps, value: fn };
      return slots[index].value;
    },
    useMemo(factory, deps) {
      if (!lifecycle) return factory();
      const index = cursor++, slot = slots[index];
      if (!slot || !sameDeps(slot.deps, deps)) slots[index] = { deps, value: factory() };
      return slots[index].value;
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => {
        const update = () => {
          const value = typeof next === 'function' ? next(slots[i]) : next;
          if (!Object.is(value, slots[i])) { slots[i] = value; dirty = true; }
        };
        if (deferring) transitionUpdates.push(update); else update();
      }];
    },
  };
  const { useProjectDetailsTabs: actualDetailsTabs } = sourceModule('src/components/media/useProjectDetailsTabs.ts', { react });
  const exports = {};
  const browserWindow = { history: { state: null }, innerWidth: 420, innerHeight: 912, addEventListener() {}, removeEventListener() {},
    setTimeout: () => 1, clearTimeout() {}, location: { pathname: readOnlyShare ? '/share/creator/c/portal/project' : '/p/creator/c/portal/project',
      origin: 'https://portalink.test', href: 'https://portalink.test/p/creator/c/portal/project' + search + hash, search, hash } };
  vm.runInNewContext(ts.transpileModule(sourceTransform(readFileSync(new URL('../src/components/media/ProjectMediaViewer.tsx', import.meta.url), 'utf8')), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, URL, URLSearchParams, document: { querySelector: selector => selector === '.app-shell' ? appShell : null },
    requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame; }, cancelAnimationFrame: id => frames.delete(id),
    ...openingBrowser, window: browserWindow, require(name) {
    if (name.endsWith('/publicOrigin')) return { PUBLIC_ORIGIN: 'https://portalinknetworks.com' };
    if (name.endsWith('/useCiteProject')) return { useCiteProject: (projectId, options) => {
      citationIds.push(projectId); citationOptions.push(options); return { isOpen: false, surface: null, open: trigger => citationOpens.push({ projectId, trigger }) };
    } };
    if (name.endsWith('/usePublicProjectShare')) return { usePublicProjectShare: options => {
      publicShareCalls.push(options);
      return { feedback: publicShareFeedback, share: () => {
        assert.equal(options.enabled, true, 'Only the active public header can invoke public sharing.');
        publicShares.push({ title: options.title, url: options.url });
        publicShareFeedback = React.createElement('p', { role: 'status' }, 'Link copied');
      } };
    } };
    if (name.endsWith('/InternalContentShare')) return { useInternalContentShare: () => target => sharedTargets.push(target) };
    if (name.endsWith('/copyPublicLink')) return { copyPublicLink: async value => copies.push(value) };
    if (name.endsWith('/ExportSheet')) return {ExportSheet:'export-sheet'};
    if (name === 'react') return react;
    if (name.endsWith('/contextActions')) return actionMap;
    if (name.endsWith('/useProjectReach')) return { useProjectReach() {} };
    if (name.endsWith('/useInAppPageGrid')) return { useInAppPageGrid: options => { inAppGridCalls.push(options); return inAppGridState; } };
    if (name.endsWith('/projectPageScroll')) return { projectPageSelector: '[data-project-page-number][data-project-page-total]',
      jumpToProjectPage: (_surface, number) => { overviewReturnEvents.push(`jump:${number}`); return true; } };
    if (name.endsWith('/useModalFocus')) return { useModalFocus: (open, ref, close, preventScroll) => modalCalls.push({ open, ref, close, preventScroll }) };
    if (name === 'react-router-dom') return { useNavigate: () => path => navigationCalls.push(path) };
    if (name.endsWith('/app/routes')) return { buildPath: (kind, {profileId, categoryId, projectId}) => kind === 'sharedProject'
      ? `/share/${encodeURIComponent(profileId)}/c/${encodeURIComponent(categoryId)}/${encodeURIComponent(projectId)}` : `${kind}:${profileId}` };
    if (name.endsWith('/AuthContext')) return { useAuth: () => ({ phase: signedIn ? 'authenticated' : 'unauthenticated', isAuthenticated: signedIn, requestAuthenticatedDestination: (intent,view) => gates.push({intent,view}), isInitializing: false, viewerProfileId: signedIn ? 'creator' : null, ...auth }) };
    if (name.endsWith('/ProfileDataContext')) return { useProfileQuery: id => ({ profile: id ? { name: 'Canonical viewer', avatar: '/viewer.png' } : undefined }) };
    if (name.endsWith('/ProjectSharePathContext')) return { ProjectSharePathContext: { Provider: 'project-share-path' } };
    if (name.endsWith('/MobilePageContext')) return { MobilePageContext: { Provider: 'mobile-page-context' } };
    if (name.endsWith('/InAppOpenedPageContext')) return { InAppOpenedPageContext: { Provider: 'in-app-opened-page-context' } };
    if (name.endsWith('/useOpenedProjectPageHistory')) return { useOpenedProjectPageHistory: options => {
      pageHistoryCalls.push(options);
      if (historyInitialTarget) react.useLayoutEffect(() => {
        if (options.enabled && options.active) options.onRequestOpen(historyInitialTarget);
      }, [options.enabled, options.active, options.projectId]);
      return pageHistory;
    } };
    if (name.endsWith('/openedProjectPageHistory')) return openedProjectPageHistory;
    if (name.endsWith('/publicOpenedProjectPage')) return publicOpenedProjectPage;
    if (name.endsWith('/PublicOpenedPageActions')) return { PublicOpenedPageActions };
    if (name.endsWith('/MobileContextActions')) return { MobileContextButton: 'context-button', useMobileActions: () => ({ open(model) { optionCalls.push(model); } }), useMobileScreenActions(model, priority, onOpen) { screenActions.push({model,priority,onOpen}); } };
    if (name.endsWith('/MobileBackNavigation')) return { useMobileScreenActive: () => screenActive };
    if (name.endsWith('/profileAudioPlayback')) return audioPlayback ?? {
      suspendProfileAudioForVideo: () => {
        audioInterruptions.push('video opened');
        return () => { audioInterruptions.push('video left'); };
      },
      suspendProfileAudioForMedia: () => {
        audioInterruptions.push('audio selected');
        return () => { audioInterruptions.push('audio left'); };
      },
    };
    if (name.endsWith('/MediaInteractionBar')) return { MediaInteractionBar: 'media-interaction-bar' };
    if (name.endsWith('/AttachmentRenderer')) return { AttachmentRenderer };
    if (name.endsWith('/projectPresentation')) return projectPresentationDomain;
    if (name.endsWith('/UnifiedProjectContent')) return { UnifiedProjectContent, UnifiedProjectFiles };
    if (name.endsWith('/audioVisual')) return audioVisual;
    if (name.endsWith('/projectAudioArtwork')) return audioArtwork;
    if (name.endsWith('/StateViews')) return { ProjectOpeningLoader };
    if (name.endsWith('/useDocumentReadingScroll')) return { useDocumentReadingScroll: (...args) => readingScroll.push(args) };
    if (name.endsWith('/MobileVideoSequence')) return { MobileVideoSequence };
    if (name.endsWith('/MobileVideoFrame')) return { MobileVideoFrame };
    if (name.endsWith('/MobileProjectPageCounter')) return { DesktopProjectPageCounter, MobileProjectPageCounter };
    if (name.endsWith('/DesktopProjectPageBar')) return { DesktopProjectPageBar, ProjectPanelButton };
    if (name.endsWith('/ProjectDetailsActions')) return { ProjectDetailsActions };
    if (name.endsWith('/ProjectDetailsContent')) return { ProjectDetailsContent };
    if (name.endsWith('/ProjectDetailsTabs')) return { ProjectDetailsTabs };
    if (name.endsWith('/OpenedPageCommentsPanel')) return { OpenedPageCommentsPanel };
    if (name.endsWith('/useOpenedPageComments')) return { useOpenedPageComments: (id, target, enabled) => {
      openedPageCommentCalls.push({ projectId: id, target, enabled });
      const state = openedPageCommentStates.get(target ? `${target.attachmentId}:${target.pageIndex}` : '') ?? openedPageComments;
      state.target = id ? target : null; return state;
    } };
    if (name.endsWith('/useProjectDetailsTabs')) return { useProjectDetailsTabs: (projectId, active) => { detailsTabCalls.push({projectId,active}); return actualDetailsTabs(projectId, active); } };
    if (name.endsWith('/useProjectPageComments')) return { useProjectPageComments: id => { pageCommentCalls.push(id); return id === null ? { ...pageComments, items: [], totalCount: null, phase: 'ready' } : pageCommentStates.get(id) ?? pageComments; } };
    if (name.endsWith('/projectCommentPage')) return projectCommentPage;
    if (name.endsWith('/EngagementBar')) return { EngagementBar, EngagementFeedback };
    if (name.endsWith('/CommentThreadView')) return { CommentThreadView };
    if (name.endsWith('/FollowContentInfoPopup')) return { FollowContentInfoPopup };
    if (name.endsWith('/MobileProjectPopup')) return { ProjectPopupOwnerActions };
    if (name.endsWith('/MediaCommentsPopover')) return { MediaCommentsPopover };
    if (name.endsWith('/useNavigationOutsideTap')) return { useNavigationOutsideTap: (open, layer, onClose) => {
      outsideCalls.push({ open, layer, onClose });
    } };
    if (name.endsWith('/useProjectBackSwipe')) return { useProjectBackSwipe: (surfaceRef, options) => {
      swipeCalls.push({ surfaceRef, ...options });
      return swipeHandlers;
    } };
    if (name.endsWith('/useProjectEngagement')) return { useProjectEngagement: id => { serviceIds.push(id); return engagement; } };
    if (name.endsWith('/useProjectComments')) return { useProjectComments: id => { serviceIds.push(id); return comments; } };
    if (name.endsWith('/pageLayout')) return pageLayout;
    if (name.endsWith('/viewerMemory')) return {
      readViewerMemory: key => viewerMemory.get(key) ?? {},
      updateViewerMemory(key, patch) {
        viewerMemory.set(key, { ...viewerMemory.get(key), ...patch });
        memoryWrites.push([key, patch.activeAttachmentId]);
      },
    };
    if (name.endsWith('/projectContinuity')) return { projectContinuityStyle: () => ({}) };
    return new Proxy({}, { get: () => () => null });
  } });
  const attachments = empty ? [] : ['first', 'second'].map(id => ({ id, kind: mediaKind, displayName: id, typeLabel: 'Video' }));
  const index = React.createElement('aside', { 'data-project-index-panel': '' }, React.createElement('button', { onClick: () => { panel = null; }, 'aria-label': 'Collapse document list' }));
  let unmounted = false;
  return { publicShareCalls, publicShares, auth, engagement, comments, pageComments, pageCommentCalls, pageCommentStates, pageCommentReloads, detailsTabCalls, citationOptions, pageHistoryCalls, pageHistoryActions, openedPageComments, openedPageCommentCalls, openedPageCommentStates, gates, attachments, inAppGridCalls, inAppGridState, overviewReturnEvents, optionCalls, screenActions, sharedTargets, copies, serviceIds, citationIds, citationOpens, modalCalls, viewerMemory, memoryWrites, swipeCalls, swipeHandlers, navigationCalls, outsideCalls, readingScroll, onBack, audioInterruptions, openIndex() { panel = 'index'; }, setScreenActive(active) { screenActive = active; },
    setBrowserRoute(nextSearch, state = null, nextHash = '') {
      const url = new URL(browserWindow.location.href); url.search = nextSearch; url.hash = nextHash;
      Object.assign(browserWindow.location, { search: url.search, hash: url.hash, href: url.href }); browserWindow.history.state = state;
    },
    transition(callback) { deferring = true; try { callback(); } finally { deferring = false; } },
    flushTransitions() { transitionUpdates.splice(0).forEach(update => update()); },
    unmount() {
      if (unmounted) return;
      unmounted = true;
      pending.layout.length = 0; pending.passive.length = 0;
      slots.forEach(slot => slot?.cleanup?.());
    },
    inspectOpeningFrame() {
      reportMutation?.();
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach(callback => callback());
    },
    // Model React's commit order without mounting media or invoking backend APIs:
    // parent layout effects, child focus-report passive effect, parent passive effects.
    // The callback comes from the actual AttachmentRenderer element, as it does
    // when ImageAttachment restores a focused page from viewer memory.
    commitFocusedPage(focused, overrides = lastOverrides) {
      assert.equal(lifecycle, true);
      let tree;
      for (let commits = 0; commits < 12; commits++) {
        dirty = false;
        tree = this.render(overrides);
        if (openingStage) withProp(tree, 'data-project-stage').ref.current = openingStage;
        pending.layout.splice(0).forEach(run => run());
        const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
        const part = nodes(tree).find(node => node.props.renderer?.attachment.kind === 'document')?.props;
        const callback = focused === null ? null : renderer?.props.onFocusModeChange ?? part?.onFocus;
        // Keep the focused page object stable across scope changes: the real
        // child's effect re-runs only if focus or its reporting callback changes.
        if (childEffect?.callback !== callback || childEffect?.focused !== focused) {
          childEffect?.report(false);
          const report = part && !renderer ? value => callback?.(part.renderer.attachment.id, value) : value => callback?.(value);
          childEffect = callback ? { callback, focused, report } : null;
          report(focused);
        }
        pending.passive.splice(0).forEach(run => run());
        if (!dirty) return tree;
      }
      assert.fail('The real parent effects and child focus report must settle');
    },
    render(overrides = {}) {
    pageBarPresentation = mobile ? 'mobile' : 'web';
    cursor = 0;
    lastOverrides = overrides;
    return exports.ProjectMediaViewer({ projectId: 'project', projectTitle: 'Work', creator: { id: 'creator', name: 'Creator' }, attachments, pageCount: null,
      responseRailWidth: { width: panel === 'response' ? 320 : 52 }, singlePanel: null, readOnlyShare,
      mobileNavigation: mobile ? { index, isIndexOpen: panel === 'index', onOpenIndex: () => { panel = 'index'; }, onCloseIndex: () => { panel = null; }, onBack } : undefined,
      isRailOpen: panel === 'response', onRailOpenChange: open => { panel = open ? 'response' : null; },
      processing: { resolveState: () => 'ready', resolveMessage: () => '', canRetry: () => false, retrying: [] }, onClose,
      ...overrides,
    });
  } };
}

test('opt-in source-only packages mount one composition on WEB and MOBILE without raw file tabs', () => {
  for (const mobile of [false, true]) for (const readOnlyShare of [false, true]) for (const showTextTooltips of [undefined, mobile || !readOnlyShare]) {
    const h = harness({ mobile, readOnlyShare, empty: true });
    const files = [{ id: 'cad', kind: 'unknown', fileName: 'model.dwg', displayName: 'CAD source', typeLabel: 'CAD', order: 0, metadata: { projectRole: 'source' } }];
    const plan = projectPresentationDomain.createPresentationPlan('package', files);
    const attachments = projectPresentationDomain.applyProjectPresentation(plan, files);
    const tree = h.render({ attachments, showTextTooltips });
    const composition = nodes(tree).find(node => node.type === UnifiedProjectContent);
    assert.ok(composition, 'A source-only package must not be mistaken for an empty project');
    assert.equal(composition.props.attachments, attachments);
    assert.equal(composition.props.showTextTooltips, showTextTooltips !== false, 'Main read-only callers keep their default until the public entry explicitly opts out');
    assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer), undefined);
    assert.ok(withProp(tree, 'data-unified-work-surface'));
  }
});

test('reader supporting files sit outside the full-height page surface in the existing work column', () => {
  for (const showTextTooltips of [undefined, false]) {
  const h = harness({ mobile: false, empty: true, readOnlyShare: true });
  const files = [
    { id: 'pdf', kind: 'document', fileName: 'portfolio.pdf', displayName: 'Portfolio', typeLabel: 'PDF', order: 0, metadata: { projectRole: 'page', pageCount: 3 } },
    { id: 'source', kind: 'unknown', fileName: 'sources.zip', displayName: 'Sources', typeLabel: 'ZIP', order: 1, metadata: { projectRole: 'support' } },
  ];
  const plan = projectPresentationDomain.createPresentationPlan('reader', files);
  const attachments = projectPresentationDomain.applyProjectPresentation(plan, files);
  const tree = h.render({ attachments, showTextTooltips });
  const stage = withProp(tree, 'data-project-stage'), footer = withProp(tree, 'data-unified-reader-files');
  assert.ok(stage); assert.ok(footer);
  assert.equal(nodes(stage).some(node => node === footer), false, 'The files cannot be clipped below a full-height document');
  const filesControl = nodes(footer).find(node => node.type === UnifiedProjectFiles);
  assert.equal(filesControl.props.attachments, attachments);
  assert.equal(filesControl.props.showTextTooltips, showTextTooltips !== false, 'Read-only main defaults survive while the public WEB entry can opt out');
  assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
  }
});

test('an explicit page citation preserves the legacy attachment target for a composed project', () => {
  const h = harness({ mobile: false, empty: true, search: '?view=page&media=pdf&page=2' });
  const files = [{ id: 'pdf', kind: 'document', fileName: 'intro.pdf', displayName: 'Intro', typeLabel: 'PDF', order: 0, metadata: { projectRole: 'preview', pageCount: 3 } }];
  const attachments = projectPresentationDomain.applyProjectPresentation(projectPresentationDomain.createPresentationPlan('package', files), files);
  const tree = h.render({ attachments });
  assert.equal(nodes(tree).find(node => node.type === UnifiedProjectContent), undefined);
  assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id, 'pdf');
});

test('audio readers resolve only their selected video cover in WEB and MOBILE platform/shared projects', () => {
  for (const mobile of [true, false]) for (const readOnlyShare of [true, false]) {
    const h = harness({ mobile, readOnlyShare });
    const track = { id: 'track', kind: 'audio', displayName: 'Track', typeLabel: 'Audio', sourceUrl: '/track.mp3' };
    const visual = { id: 'visual', kind: 'video', displayName: 'Visual', typeLabel: 'Video', isCover: true, sourceUrl: '/loop.mp4' };
    const other = { id: 'other', kind: 'video', displayName: 'Other', typeLabel: 'Video', sourceUrl: '/other.mp4' };
    const attachments = [track, other, visual];
    let tree = h.render({ attachments });
    let renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    assert.equal(renderer.props.attachment, track);
    assert.equal(renderer.props.audioVisual, visual);
    assert.equal(renderer.props.autoPlay, undefined, 'A visual association does not request audio autoplay');
    assert.deepEqual(h.audioInterruptions, [], 'The passive visual does not acquire the ordinary video-viewer hold');
    const unselected = h.render({ attachments: attachments.map(item => ({ ...item, isCover: false })) });
    assert.equal(nodes(unselected).find(node => node.type === AttachmentRenderer).props.audioVisual, undefined);
    tree = h.render({ attachments });
    button(tree, mobile ? 'Video 1, Other' : 'Other, Video').props.onClick();
    renderer = nodes(h.render({ attachments })).find(node => node.type === AttachmentRenderer);
    assert.equal(renderer.props.attachment, other, 'The separately selected original video retains its own reader');
    assert.equal(renderer.props.muted, undefined);
  }
});

test('project audio interruption belongs to the active video, including on shared catalogues', () => {
  for (const readOnlyShare of [true, false]) {
    const h = harness({ lifecycle: true, mediaKind: 'image', readOnlyShare });
    const attachments = [...h.attachments, { id: 'video', kind: 'video', displayName: 'Clip', typeLabel: 'Video' }];
    let tree = h.commitFocusedPage(null, { attachments });
    assert.deepEqual(h.audioInterruptions, []);
    button(tree, 'Clip, Video').props.onClick();
    tree = h.commitFocusedPage(null);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.videoActive, true);
    assert.deepEqual(h.audioInterruptions, ['video opened']);
    h.setScreenActive(false);
    tree = h.commitFocusedPage(null);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.videoActive, false);
    assert.deepEqual(h.audioInterruptions, ['video opened', 'video left']);
    h.setScreenActive(true);
    tree = h.commitFocusedPage(null);
    button(tree, 'first, Video').props.onClick();
    h.commitFocusedPage(null);
    assert.deepEqual(h.audioInterruptions, ['video opened', 'video left', 'video opened', 'video left']);
  }
});

test('MOBILE audio files retain separate paused-resume checkpoints and readable choices in workspace and public viewers', () => {
  for (const readOnlyShare of [false, true]) {
    const h = harness({ mediaKind: 'audio', readOnlyShare });
    const renderer = tree => nodes(tree).find(node => node.type === AttachmentRenderer);
    let tree = h.render();
    assert.equal(withProp(tree, 'data-mobile-audio-project').props['data-mobile-audio-project'], true);
    assert.equal(renderer(tree).props.audioInitialPosition, undefined);
    renderer(tree).props.onAudioPositionChange(37.5);
    renderer(tree).props.onAudioPositionChange(NaN);
    renderer(tree).props.onAudioPositionChange(-1);
    tree = h.render();
    assert.equal(renderer(tree).props.audioInitialPosition, 37.5);
    button(tree, 'Audio 2, second').props.onClick();
    tree = h.render();
    assert.equal(renderer(tree).props.attachment.id, 'second');
    assert.equal(renderer(tree).props.audioInitialPosition, undefined);
    renderer(tree).props.onAudioPositionChange(12);
    button(tree, 'Audio 1, first').props.onClick();
    tree = h.render();
    assert.equal(renderer(tree).props.audioInitialPosition, 37.5);
    assert.equal(h.viewerMemory.get(`${readOnlyShare ? 'shared' : 'workspace'}:project:project:audio:second`).playbackTimeSeconds, 12);
    tree = h.render({ projectId: 'different-project' });
    assert.equal(renderer(tree).props.audioInitialPosition, undefined, 'Another project never inherits this position');
  }
  const web = harness({ mediaKind: 'audio', mobile: false }).render();
  const native = nodes(web).find(node => node.type === AttachmentRenderer);
  assert.equal(native.props.audioInitialPosition, undefined);
  assert.equal(native.props.onAudioPositionChange, undefined);
  assert.equal(withProp(web, 'data-mobile-audio-project'), undefined);
  assert.ok(button(web, 'second, Video'), 'WEB keeps its named attachment choices');
});

test('MOBILE audio uses the creator-selected image cover and exposes original file details without substituting identity artwork', () => {
  const h = harness({ mediaKind: 'audio' });
  const attachments = [...h.attachments, { id: 'image-first', kind: 'image', sourceUrl: '/first.jpg', displayName: 'First image' },
    { id: 'image-cover', kind: 'image', sourceUrl: '/cover.jpg', displayName: 'Selected cover', isCover: true }];
  let tree = h.render({ attachments });
  assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.artwork.url, '/cover.jpg');
  button(tree, 'Show project information').props.onClick();
  tree = h.render({ attachments });
  const info = nodes(tree).find(node => node.type === FollowContentInfoPopup);
  assert.ok(info.props.fileDetails);
  assert.ok(nodes(info.props.fileDetails).some(node => node.type === 'dd' && node.props.children === 'first'));
});

test('MOBILE main and shared audio receive the existing project cover bitmap before a paired video decodes, while WEB keeps its attachment artwork', () => {
  for (const readOnlyShare of [false, true]) for (const mobile of [false, true]) {
    const h = harness({ mediaKind: 'audio', mobile, readOnlyShare });
    const attachments = [...h.attachments,
      { id: 'video-cover', kind: 'video', isCover: true, sourceUrl: '/actual-cover.mp4', displayName: 'Selected video cover' },
      { id: 'image-extra', kind: 'image', sourceUrl: '/extra-image.jpg', displayName: 'Extra image' }];
    const projectCover = { cover: '/actual-cover.mp4', coverAlt: 'Creator selected cover', coverKind: 'video', attachments,
      coverThumbnail: { variants: [{ sourceUrl: '/actual-cover-800.webp', width: 800, height: 450 }] } };
    const tree = h.render({ attachments, projectCover });
    const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    assert.equal(renderer.props.artwork.url, mobile ? '/actual-cover-800.webp' : '/extra-image.jpg');
    assert.equal(renderer.props.audioVisual.id, 'video-cover');
    assert.notEqual(renderer.props.artwork.url, '/actual-cover.mp4');
  }
});

test('only shared audio selection interrupts before the deferred player opens, across MOBILE and WEB', () => {
  for (const mobile of [true, false]) for (const readOnlyShare of [true, false]) {
    const h = harness({ mobile, readOnlyShare, lifecycle: true, mediaKind: 'image' });
    const audio = { id: 'audio', kind: 'audio', displayName: 'Track', typeLabel: 'Audio', sourceUrl: '/track.m4a' };
    const unavailable = { id: 'pending', kind: 'audio', displayName: 'Pending track', typeLabel: 'Audio', status: 'processing' };
    const video = { id: 'video', kind: 'video', displayName: 'Clip', typeLabel: 'Video' };
    const attachments = [{ ...h.attachments[0], typeLabel: 'Image' }, audio, unavailable, video];
    let tree = h.commitFocusedPage(null, { attachments });
    const select = label => {
      const mobileLabels = { 'Track, Audio': 'Audio 1, Track', 'Pending track, Audio': 'Audio 2, Pending track', 'first, Image': 'Image, first', 'Clip, Video': 'Video, Clip' };
      button(tree, mobile ? mobileLabels[label] : label).props.onClick();
      tree = h.commitFocusedPage(null);
    };
    select('Track, Audio');
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment, audio);
    assert.deepEqual(h.audioInterruptions, readOnlyShare ? ['audio selected'] : [], 'The viewer must own selection before its unmounted lazy child can play');
    select('Pending track, Audio');
    assert.deepEqual(h.audioInterruptions, readOnlyShare ? ['audio selected'] : [], 'Audio-to-audio changes retain one hold even without a playable source');
    tree = h.commitFocusedPage(null, { attachments: attachments.map(item => item === unavailable ? { ...item, status: 'processing-failed' } : item) });
    assert.deepEqual(h.audioInterruptions, readOnlyShare ? ['audio selected'] : [], 'An unavailable selection still owns the shared listening context');
    select('first, Image');
    assert.deepEqual(h.audioInterruptions, readOnlyShare ? ['audio selected', 'audio left'] : []);
    select('Clip, Video');
    assert.equal(h.audioInterruptions.at(-1), 'video opened', 'Existing platform and shared video selection behavior remains');
    select('Track, Audio');
    assert.deepEqual(h.audioInterruptions.slice(-2), readOnlyShare ? ['video left', 'audio selected'] : ['video opened', 'video left']);
    h.setScreenActive(false); tree = h.commitFocusedPage(null);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.videoActive, false);
    if (readOnlyShare) assert.equal(h.audioInterruptions.at(-1), 'audio left');
    h.setScreenActive(true); h.commitFocusedPage(null);
    if (readOnlyShare) assert.equal(h.audioInterruptions.at(-1), 'audio selected');
    const beforeUnmount = h.audioInterruptions.length;
    h.unmount(); h.unmount();
    assert.equal(h.audioInterruptions.length, beforeUnmount + (readOnlyShare ? 1 : 0), 'Unmount releases the selection exactly once');
    assert.equal(h.audioInterruptions.filter(value => value === 'audio selected').length, readOnlyShare ? 3 : 0, 'Platform audio keeps its existing actual-play-only lifecycle');
  }
});

function soundtrackPlayback() {
  const players = [], attempts = [];
  class NativeAudio extends EventTarget {
    paused = true; ended = false; error = null; currentTime = 0; duration = 180; volume = 1;
    constructor() { super(); players.push(this); }
    play() {
      attempts.push({ source: this.src, position: this.currentTime });
      this.paused = false;
      queueMicrotask(() => { if (!this.paused) this.dispatchEvent(new Event('playing')); });
      return Promise.resolve();
    }
    pause() {
      if (this.paused) return;
      this.paused = true;
      queueMicrotask(() => this.dispatchEvent(new Event('pause')));
    }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    load() { this.currentTime = 0; }
  }
  const playback = sourceModule('src/features/profile/profileAudioPlayback.ts', {}, { Audio: NativeAudio, DOMException, queueMicrotask, navigator: {} });
  const track = { key: 'creator/soundtrack', url: 'https://audio.example.invalid/profile.m4a' };
  playback.setProfileAudioAccount('account');
  playback.setProfileAudioQueue('creator', [track], true);
  const player = players.find(item => item.preload === 'metadata');
  player.currentTime = 37; player.dispatchEvent(new Event('timeupdate'));
  playback.setProfileAudioVolume(.35);
  return { playback, track, player, attempts };
}

test('shared selection and native-play holds use the real coordinator and resume only after both release', async () => {
  for (const mobile of [true, false]) {
    const { playback, player, attempts, track } = soundtrackPlayback();
    await setImmediate();
    assert.equal(player.paused, false);
    const h = harness({ mobile, readOnlyShare: true, lifecycle: true, mediaKind: 'audio', audioPlayback: playback });
    h.commitFocusedPage(null);
    assert.equal(player.paused, true, 'Opening shared audio pauses before a native project Play event');
    assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, true);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, true);
    const releaseNativePlay = playback.suspendProfileAudioForMedia();
    releaseNativePlay(); releaseNativePlay(); await setImmediate();
    assert.equal(player.paused, true, 'Native Pause/end cannot release the still-selected shared audio');
    assert.equal(attempts.length, 1);
    const releaseReplayedNative = playback.suspendProfileAudioForMedia();
    h.unmount(); await setImmediate();
    assert.equal(player.paused, true, 'Reader cleanup cannot release a remaining native-play hold');
    assert.equal(attempts.length, 1);
    releaseReplayedNative(); await setImmediate();
    assert.equal(player.paused, false);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, false);
    assert.equal(playback.getProfileAudioSnapshot().key, track.key);
    assert.equal(playback.getProfileAudioSnapshot().position, 37);
    assert.equal(playback.getProfileAudioSnapshot().volume, .35);
    assert.deepEqual(attempts, [{ source: track.url, position: 0 }, { source: track.url, position: 37 }]);
    playback.clearProfileAudio();
  }
});

test('shared audio release cannot override a manual soundtrack Pause before or after cleanup schedules resume', async () => {
  for (const mobile of [true, false]) for (const pauseAfterCleanup of [true, false]) {
    const { playback, player, attempts, track } = soundtrackPlayback();
    await setImmediate();
    const h = harness({ mobile, readOnlyShare: true, lifecycle: true, mediaKind: 'audio', audioPlayback: playback });
    h.commitFocusedPage(null);
    if (pauseAfterCleanup) h.unmount();
    playback.toggleProfileAudio(track);
    if (!pauseAfterCleanup) h.unmount();
    await setImmediate();
    assert.equal(player.paused, true);
    assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, false);
    assert.equal(attempts.length, 1);
    playback.clearProfileAudio();
  }
});

test('creator or account exit while shared audio is selected prevents old soundtrack revival on cleanup', async () => {
  for (const mobile of [true, false]) for (const exit of ['creator', 'account']) {
    const { playback, player, attempts } = soundtrackPlayback();
    await setImmediate();
    const h = harness({ mobile, readOnlyShare: true, lifecycle: true, mediaKind: 'audio', audioPlayback: playback });
    h.commitFocusedPage(null);
    if (exit === 'creator') playback.clearProfileAudioForProfile('creator');
    else playback.setProfileAudioAccount('next-account');
    h.unmount(); await setImmediate();
    assert.equal(player.paused, true);
    assert.equal(playback.getProfileAudioSnapshot().key, null);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, false);
    assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
    assert.equal(attempts.length, 1);
  }
});

test('project sharing and copying use the official public destination with the current page state', async () => {
  for (const mobile of [true, false]) for (const readOnlyShare of [true, false]) {
    const h = harness({ mobile, readOnlyShare, search: '?media=first&page=2&view=page&via=friend', hash: '#references' });
    const tree = h.render({ primaryPortalId: 'original' });
    const model = h.screenActions.at(-1).model;
    const actions = [...model.primary, ...model.groups.flat()];
    actions.find(action => action.id === 'share').run();
    await actions.find(action => action.id === 'copy').run();
    const expected = 'https://portalinknetworks.com/share/creator/c/original/project?media=first&page=2&view=page&via=friend#references';
    assert.equal(nodes(tree).find(node => node.type === 'project-share-path').props.value,
      (readOnlyShare ? '/share' : '/p') + '/creator/c/original/project');
    assert.equal(h.sharedTargets[0].url, expected);
    assert.deepEqual(h.copies, [expected]);
    assert.equal(h.sharedTargets[0].title, 'Work');
  }
});

test('project overview attaches mobile swipe Back to the work stage and uses navigation rather than media Close', () => {
  const h = harness();
  const tree = h.render(), stage = withProp(tree, 'data-project-stage'), swipe = h.swipeCalls.at(-1);
  assert.equal(swipe.enabled, true);
  assert.equal(swipe.scope, 'project:first:member');
  assert.equal(stage.ref, swipe.surfaceRef);
  assert.equal(stage.props.onPointerUpCapture, h.swipeHandlers.onPointerUpCapture);
  assert.equal(stage.props.onClickCapture, h.swipeHandlers.onClickCapture);
  assert.equal(swipe.onBack, h.onBack);
  assert.notEqual(swipe.onBack, nodes(tree).find(node => node.type === AttachmentRenderer).props.onClose);
  swipe.onBack();
  assert.deepEqual(h.navigationCalls, ['back']);
  button(tree, 'second, Video').props.onClick();
  h.render();
  assert.equal(h.swipeCalls.at(-1).scope, 'project:second:member', 'Switching content must invalidate a gesture from the previous attachment');
});

test('MOBILE swipe ownership changes with the viewer account while project and attachment remain fixed', () => {
  for (const readOnlyShare of [false, true]) {
    const auth = { isAuthenticated: false, user: null };
    const h = harness({ auth, readOnlyShare, mediaKind: 'image' });
    const readScope = () => {
      const tree = h.render();
      assert.equal(withProp(tree, 'data-project-continuity-id').props['data-project-continuity-id'], 'project');
      assert.equal(h.swipeCalls.at(-1).enabled, true);
      return h.swipeCalls.at(-1).scope;
    };
    const scopes = [readScope()];
    assert.equal(scopes.at(-1), 'project:first:guest');
    auth.isAuthenticated = true; scopes.push(readScope());
    assert.equal(scopes.at(-1), 'project:first:member', 'Resolving member state invalidates an already-tracking signed-out gesture');
    auth.user = { id: 'account-a' }; scopes.push(readScope());
    assert.equal(scopes.at(-1), 'project:first:account-a');
    auth.user = { id: 'account-b' }; scopes.push(readScope());
    assert.equal(scopes.at(-1), 'project:first:account-b', 'Another account cannot inherit the previous viewer swipe authority');
    auth.user = null; auth.isAuthenticated = false; scopes.push(readScope());
    assert.equal(scopes.at(-1), 'project:first:guest');
    assert.ok(scopes.slice(1).every((scope, index) => scope !== scopes[index]));
    assert.deepEqual(h.navigationCalls, [], 'Changing scope cannot itself navigate Back');
    h.unmount();
  }
});

test('shared project details retain disclosure and content without a layout resize handle', () => {
  const h = harness({ mobile: false, readOnlyShare: true, mediaKind: 'document' });
  const tree = h.render({ isRailOpen: true, attachments: [h.attachments[0]], projectSummary: '' });
  assert.ok(button(tree, 'Collapse details'));
  const rail = withProp(tree, 'data-project-response-rail');
  const content = detailsContent(rail);
  assert.ok(content);
  assert.equal(content.props.projectSummary, '', 'The content component receives the empty description and owns its empty state.');
  assert.equal(content.props.showComments, false);
  assert.equal(content.props.engagement, undefined);
  assert.ok(nodes(tree).find(node => node.type === AttachmentRenderer));
  assert.equal(withProp(tree, 'data-panel-resize-handle'), undefined);
  assert.equal(nodes(tree).some(node => /Resize (?:project details|engagement sidebar)/.test(node.props.label ?? '')), false);
});

test('video scrolling remembers its attachment before canonical navigation and opens mixed-media targets without a first-frame fallback', () => {
  for (const readOnlyShare of [false, true]) {
    const h = harness({ readOnlyShare }), navigations = [];
    const creator = { name: 'Source creator', avatar: 'source-creator-avatar.jpg' };
    const image = { id: 'target-image', kind: 'image', displayName: 'Artwork', typeLabel: 'Image' };
    const targetVideos = ['target-video', 'target-video-2'].map(id => ({ id, kind: 'video', displayName: id, typeLabel: 'Video' }));
    const entries = [
      { projectId: 'project', projectTitle: 'Work', attachment: h.attachments[0] },
      ...targetVideos.map(attachment => ({ projectId: 'target', projectTitle: 'Target project', attachment })),
    ];
    const memoryScope = readOnlyShare ? 'shared' : 'workspace';
    const videoSequence = { scope: `${memoryScope}:creator:portal`, entries, onSelectProject(id) {
      assert.equal(h.viewerMemory.get(`${memoryScope}:project:${id}`).activeAttachmentId, 'target-video',
        'The selected video must already be remembered when the route handler runs');
      navigations.push(id);
    } };
    const sequence = tree => nodes(tree).find(node => node.type === MobileVideoSequence);
    const openingTree = h.render({ videoSequence, creator });
    const opening = sequence(openingTree);
    assert.equal(opening.props.activeId, 'project:first');
    assert.equal(opening.props.creator, creator);
    assert.equal(nodes(openingTree).some(node => node.type === MobileVideoFrame), false,
      'A queue owns one metadata frame per entry, without an extra frame around the entire queue');
    opening.props.onSelect(entries[1]);
    assert.deepEqual(navigations, ['target']);
    assert.deepEqual(h.memoryWrites.at(-1), [`${memoryScope}:project:target`, 'target-video']);

    const targetProps = { videoSequence, creator, projectId: 'target', projectTitle: 'Target project', attachments: [image, ...targetVideos] };
    // This harness does not run effects: this is the target route's first render.
    const target = sequence(h.render(targetProps));
    assert.ok(target, 'The video sequence must remain mounted although the target project begins with an image');
    assert.equal(target.key, opening.key, 'Cross-project navigation retains the same sequence identity');
    assert.equal(target.props.activeId, 'target:target-video');
    assert.equal(target.props.creator, creator, 'Canonical project navigation retains the source creator');
    assert.deepEqual(h.serviceIds.slice(-2), readOnlyShare ? [null, null] : ['target', 'target']);
    const playing = target.props.renderVideo(entries[1], true);
    assert.equal(playing.props.projectId, 'target');
    assert.equal(playing.props.attachment.id, 'target-video');
    assert.equal(playing.props.projectTitle, 'Target project');
    assert.equal(playing.props.videoActive, true);
    assert.equal(playing.props.showMediaInteractions, !readOnlyShare);
    assert.equal(target.props.renderVideo(entries[0], false).props.projectTitle, 'Work',
      'Neighboring clips retain their own project titles after the active project changes');
    assert.equal(target.props.renderVideo(entries[0], false).props.videoActive, false);
    assert.equal(target.props.renderVideo(entries[0], false).props.showMediaInteractions, !readOnlyShare,
      'Neighboring clips follow the same shared-reader engagement boundary');

    target.props.onSelect(entries[2]);
    assert.deepEqual(navigations, ['target'], 'Changing videos inside one project does not navigate again');
    assert.equal(sequence(h.render(targetProps)).props.activeId, 'target:target-video-2');
    assert.deepEqual(h.memoryWrites.at(-1), [`${memoryScope}:project:target`, 'target-video-2']);
  }
});

test('single mobile videos use their project title and source creator with or without a one-entry queue', () => {
  for (const readOnlyShare of [false, true]) {
    for (const hasQueue of [false, true]) {
      const h = harness({ readOnlyShare });
      const creator = { name: 'The uploader', avatar: 'uploader-avatar.jpg' };
      const attachment = { ...h.attachments[0], displayName: 'camera-original-file.mp4' };
      const projectTitle = 'The uploaded project';
      const videoSequence = hasQueue ? { scope: 'creator:portal', entries: [
        { projectId: 'project', projectTitle, attachment },
      ], onSelectProject() { assert.fail('A single video must not navigate through a queue'); } } : undefined;
      const tree = h.render({ creator, projectTitle, attachments: [attachment], videoSequence });
      const frames = nodes(tree).filter(node => node.type === MobileVideoFrame);
      assert.equal(frames.length, 1);
      assert.equal(frames[0].props.creator, creator);
      assert.equal(frames[0].props.sourceTitle, projectTitle);
      assert.notEqual(frames[0].props.sourceTitle, attachment.displayName);
      assert.equal(frames[0].props.children.type, AttachmentRenderer);
      assert.equal(frames[0].props.children.props.attachment, attachment);
      assert.equal(frames[0].props.children.props.showMediaInteractions, !readOnlyShare);
      assert.equal(nodes(tree).some(node => node.type === MobileVideoSequence), false);
    }
  }
});

test('video metadata and sequences leave WEB and non-video mobile attachments in their existing viewers', () => {
  for (const options of [{ mobile: false }, { mediaKind: 'document' }, { mediaKind: 'image' }, { mediaKind: 'audio' }]) {
    const h = harness(options);
    const videoSequence = { scope: 'creator:portal', entries: [
      { projectId: 'project', attachment: { id: 'video-one', kind: 'video' } },
      { projectId: 'other', attachment: { id: 'video-two', kind: 'video' } },
    ], onSelectProject() { assert.fail('Unrelated viewers must not navigate through videos'); } };
    const tree = h.render({ attachments: [h.attachments[0]], videoSequence, creator: { name: 'Source creator', avatar: 'creator.jpg' } });
    assert.equal(nodes(tree).some(node => node.type === MobileVideoSequence), false);
    assert.equal(nodes(tree).some(node => node.type === MobileVideoFrame), false);
    assert.equal(nodes(tree).some(node => node.props.className === 'mobile-video-single'), false);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment, h.attachments[0]);
  }
});

test('mobile overview Back yields to focused pages, the project index and response popups', () => {
  const h = harness();
  let tree = h.render();
  nodes(tree).find(node => node.type === AttachmentRenderer).props.onFocusModeChange(true);
  tree = h.render();
  assert.equal(h.swipeCalls.at(-1).enabled, false);
  nodes(tree).find(node => node.type === AttachmentRenderer).props.onFocusModeChange(false);
  tree = h.render();
  assert.equal(h.swipeCalls.at(-1).enabled, true);
  h.openIndex();
  tree = h.render();
  assert.equal(h.swipeCalls.at(-1).enabled, false);
  button(tree, 'Close project list').props.onClick();
  tree = h.render();
  assert.equal(h.swipeCalls.at(-1).enabled, true);
  for (const label of ['Show comments', 'Show project description']) {
    button(tree, label).props.onClick();
    tree = h.render();
    assert.equal(h.swipeCalls.at(-1).enabled, false);
    if (label === 'Show project description') nodes(tree).find(node => node.type === FollowContentInfoPopup).props.onClose();
    else button(tree, 'Close project popup').props.onClick();
    tree = h.render();
    assert.equal(h.swipeCalls.at(-1).enabled, true);
  }
});

function assertFocusedControls(h, tree, focused) {
  assert.equal(withProp(tree, 'data-immersive').props['data-immersive'], String(focused));
  assert.equal(nodes(tree).find(node => node.type === MobileProjectPageCounter).props.showControl, !focused,
    'Only the focused renderer owns its counter while a page is focused');
  assert.equal(nodes(tree).some(node => node.props.className === 'mobile-content-action-bar'), !focused,
    'The normal project dock must not overlap the focused media controls');
  assert.equal(h.swipeCalls.at(-1).enabled, !focused,
    'Overview Back gestures remain available for documents and yield to focused pages');
}

test('restored MOBILE image focus survives child-before-parent passive effects in workspace and public readers', () => {
  for (const readOnlyShare of [false, true]) {
    const reports = [], h = harness({ lifecycle: true, mediaKind: 'image', readOnlyShare, search: '?media=first&page=2&view=page' });
    const props = { onPageFocusModeChange: value => reports.push(value) };
    const tree = h.commitFocusedPage(true, props);
    assertFocusedControls(h, tree, true);
    assert.equal(reports.at(-1), true, 'The containing profile must also hide its ordinary Back control');
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.showMediaInteractions, !readOnlyShare,
      'Public restored focus retains the existing read-only interaction boundary');
  }
  const legacy = harness({ lifecycle: true, mediaKind: 'image', search: '?media=first&page=2&view=page', sourceTransform(source) {
    const restoredPassiveReset = source.replace(/useLayoutEffect\(\(\) => \{\s*setIsImmersive\(false\);/, 'useEffect(() => { setIsImmersive(false);');
    assert.notEqual(restoredPassiveReset, source, 'The regression control must change only the attachment-focus reset phase');
    return restoredPassiveReset;
  } });
  assert.equal(withProp(legacy.commitFocusedPage(true), 'data-immersive').props['data-immersive'], 'false',
    'Restoring the old passive reset in memory reproduces the lost child focus report');
});

test('MOBILE restored focus is re-reported after a callback, project or viewer scope changes', () => {
  for (const readOnlyShare of [false, true]) {
    const original = [], replacement = [], h = harness({ lifecycle: true, mediaKind: 'image', readOnlyShare, search: '?media=first&page=2&view=page' });
    h.commitFocusedPage(true, { onPageFocusModeChange: value => original.push(value) });
    const props = { onPageFocusModeChange: value => replacement.push(value) };
    let tree = h.commitFocusedPage(true, props);
    assertFocusedControls(h, tree, true);
    assert.equal(replacement.at(-1), true, 'Callback replacement cannot reset an already focused child');
    const reportsBeforeProjectChange = replacement.length;
    tree = h.commitFocusedPage(true, { ...props, projectId: 'another-project' });
    assertFocusedControls(h, tree, true);
    assert.ok(replacement.length > reportsBeforeProjectChange, 'The same attachment id in another project has a new focus scope');
    assert.equal(replacement.at(-1), true);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.projectId, 'another-project');
    const reportsBeforeViewerChange = replacement.length;
    tree = h.commitFocusedPage(true, { ...props, projectId: 'another-project', readOnlyShare: !readOnlyShare });
    assertFocusedControls(h, tree, true);
    assert.ok(replacement.length > reportsBeforeViewerChange, 'A shared/workspace transition must re-report even for the same focused page object');
    assert.equal(replacement.at(-1), true);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.memoryScope, readOnlyShare ? 'workspace' : 'shared');
  }
});

test('leaving MOBILE image focus restores normal controls and switching attachments clears focused ownership', () => {
  for (const readOnlyShare of [false, true]) {
    const reports = [], h = harness({ lifecycle: true, mediaKind: 'image', readOnlyShare, search: '?media=first&page=2&view=page' });
    const attachments = [h.attachments[0], { ...h.attachments[1], kind: 'document', typeLabel: 'Document' },
      { id: 'clip', kind: 'video', displayName: 'Clip', typeLabel: 'Video' }];
    const props = { attachments, onPageFocusModeChange: value => reports.push(value) };
    assertFocusedControls(h, h.commitFocusedPage(true, props), true);
    let tree = h.commitFocusedPage(false, props);
    assertFocusedControls(h, tree, false);
    assert.equal(reports.at(-1), false);
    button(tree, 'second, Document').props.onClick();
    tree = h.commitFocusedPage(null, props);
    assertFocusedControls(h, tree, false);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id, 'second');
    assert.equal(reports.at(-1), false);
  }
});

const readingParts = tree => nodes(withProp(tree, 'data-project-stage')).filter(node => node.props.renderer).map(node => node.props);

test('MOBILE opens the cover and PDF in one vertical reader on both project routes', () => {
  for (const readOnlyShare of [false, true]) {
    const h = harness({ lifecycle: true, mediaKind: 'image', readOnlyShare });
    const [cover, pdf] = mixedCoverPdf(h.attachments);
    const scope = readOnlyShare ? 'shared' : 'workspace';
    h.viewerMemory.set(`${scope}:project:project`, { activeAttachmentId: cover.id });
    const tree = h.commitFocusedPage(false, { attachments: [cover, pdf] });
    const stage = withProp(tree, 'data-project-stage');
    const [image, document] = readingParts(tree);
    assert.equal(image.renderer.attachment, cover);
    assert.equal(document.renderer.attachment, pdf);
    assert.ok(h.readingScroll.some(args => args[0] && args[1] === stage.ref), 'Exactly the active stage owns overview scroll before the PDF loads');
    assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
    const counter = nodes(tree).find(node => node.type === MobileProjectPageCounter);
    assert.equal(counter.props.surfaceRef, stage.ref, 'One page navigator includes the cover and PDF');
    assert.equal(counter.props.scope, 'project:ordered-pages');
    const focused = h.commitFocusedPage(true);
    assert.equal(readingParts(focused)[0].hidden, true);
    assert.equal(readingParts(h.commitFocusedPage(false))[0].hidden, false);
  }
});

function mixedCoverPdf([cover, pdf]) {
  return [
    { ...cover, sourceUrl: '/cover.png', typeLabel: 'Image', isCover: true },
    { ...pdf, kind: 'document', sourceUrl: '/report.pdf', typeLabel: 'PDF' }
  ];
}

function openingMedia(state, top = 0, height = 400) {
  return {
    dataset: { readerMediaState: state },
    getBoundingClientRect: () => ({ top, bottom: top + height, left: 0, right: 420, width: 420, height }),
  };
}

test('MOBILE ordered projects reveal after the first visible page and keep later pages loading in place', () => {
  let media = [openingMedia('pending'), openingMedia(undefined, 400)];
  const openingStage = {
    querySelectorAll: () => media,
    querySelector: () => media.find(node => node.dataset.readerMediaState === 'pending'),
  };
  const h = harness({ lifecycle: true, mediaKind: 'image', readOnlyShare: true, openingStage });
  const tree = h.commitFocusedPage(null, { attachments: mixedCoverPdf(h.attachments) });
  assert.equal(nodes(tree).filter(node => node.type === ProjectOpeningLoader).length, 1);
  assert.equal(withProp(tree, 'data-project-opening').props['aria-busy'], true);
  assert.equal(readingParts(tree).length, 2, 'All ordered parts can load beneath the one indicator');
  h.inspectOpeningFrame();
  assert.equal(withProp(h.commitFocusedPage(null), 'data-project-opening').props['data-project-opening'], true,
    'A second page painting first cannot reveal the pending first page');

  media = [openingMedia(undefined), openingMedia('pending', 400)];
  h.inspectOpeningFrame();
  const loaded = h.commitFocusedPage(null);
  assert.equal(withProp(loaded, 'data-project-opening'), undefined);
  assert.equal(nodes(loaded).some(node => node.type === ProjectOpeningLoader), false);

  media = [openingMedia('pending')];
  h.inspectOpeningFrame();
  assert.equal(withProp(h.commitFocusedPage(true), 'data-project-opening'), undefined,
    'Lazy pages or a page-focus change do not restore the opening overlay');
});

test('MOBILE retained reader waits for its new project and reveals the visible retry surface on failure', () => {
  let media = [openingMedia(undefined)];
  const openingStage = {
    querySelectorAll: () => media,
    querySelector: () => media.find(node => node.dataset.readerMediaState === 'pending'),
  };
  const h = harness({ lifecycle: true, mediaKind: 'image', openingStage, search: '?media=first&page=2&view=page' });
  h.commitFocusedPage(true);
  h.inspectOpeningFrame();
  assert.equal(withProp(h.commitFocusedPage(true), 'data-project-opening'), undefined,
    'Already painted deep-linked content releases the opening loader');

  media = [openingMedia(undefined, -400), openingMedia('pending')];
  assert.equal(withProp(h.commitFocusedPage(true, { projectId: 'another-project' }), 'data-project-opening').props['data-project-opening'], true);
  h.inspectOpeningFrame();
  assert.equal(withProp(h.commitFocusedPage(true), 'data-project-opening').props['data-project-opening'], true,
    'A previously painted page outside the viewport cannot reveal a pending focused page');

  media = [openingMedia('error'), openingMedia('pending', 400)];
  h.inspectOpeningFrame();
  assert.equal(withProp(h.commitFocusedPage(true), 'data-project-opening'), undefined,
    'A visible retry must remain reachable even while later pages are still pending');
});

test('MOBILE continuous reading follows stored order across PDF covers, appendix images and additional PDFs', () => {
  const h = harness({ mediaKind: 'image' });
  const [cover, pdf] = mixedCoverPdf(h.attachments);
  const appendix = { ...cover, id: 'appendix', isCover: false, order: 2 };
  const supplementary = { ...pdf, id: 'supplementary', order: 3 };
  const tree = h.render({ attachments: [supplementary, { ...cover, isCover: false, order: 1 }, { ...pdf, isCover: true, order: 0 }, appendix] });
  assert.deepEqual(readingParts(tree).map(part => part.renderer.attachment.id), [pdf.id, cover.id, appendix.id, supplementary.id]);
  assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
});

test('WEB platform and shared readers place images and PDF pages in one grid while retaining attachment order', () => {
  for (const readOnlyShare of [false, true]) {
    const h = harness({ lifecycle: true, mobile: false, mediaKind: 'image', readOnlyShare });
    const [cover, pdf] = mixedCoverPdf(h.attachments);
    const attachments = [{ ...pdf, order: 1 }, { ...cover, order: 0 }, { ...pdf, id: 'report-two', order: 2 }];
    const stacked = h.commitFocusedPage(false, { attachments, pagesPerRow: 1 });
    assert.equal(withProp(stacked, 'data-project-stage').props['data-web-ordered-page-grid'], undefined);
    const tree = h.commitFocusedPage(false, { attachments, pagesPerRow: 4 });
    const parts = readingParts(tree);
    assert.deepEqual(parts.map(({ renderer }) => renderer.attachment.id), ['first', 'second', 'report-two']);
    assert.deepEqual(parts.map(({ renderer }) => renderer.imageColumns), [1, 1, 1]);
    assert.equal(withProp(tree, 'data-project-stage').props[readOnlyShare ? 'data-web-ordered-page-grid' : 'data-in-app-page-grid'], '');
    assert.equal(withProp(tree, 'data-project-stage').props.style[readOnlyShare ? '--ordered-page-columns' : '--in-app-page-columns'], readOnlyShare ? 4 : h.inAppGridState.columns);
    assert.ok(parts.every(({ renderer }) => renderer.manageReadingScroll === false));
    assert.ok(withProp(tree, 'data-web-ordered-reading'));
    assert.ok(withProp(tree, 'data-project-response-rail'));
    assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
    assert.equal(nodes(tree).some(node => node.type === MobileProjectPageCounter), false);
    assert.equal(nodes(withProp(tree, 'data-project-work-column')).filter(node => node.type === DesktopProjectPageCounter).length, 1);
    assert.equal(h.readingScroll.at(-1)[5], true);
    const focused = h.commitFocusedPage(true);
    assert.equal(readingParts(focused)[0].hidden, true);
    assert.equal(withProp(focused, 'data-project-stage').props['data-web-ordered-page-grid'], undefined);
    assert.equal(readingParts(h.commitFocusedPage(false))[0].hidden, false);
  }
});

test('public explicit page links and non-document media keep file switching on MOBILE and WEB', () => {
  for (const mobile of [true, false]) {
    for (const [search, otherKind, active] of [
      ['?media=second&page=1&view=page', 'image', 'second'],
      ['', 'video', 'first'],
    ]) {
      const h = harness({ mobile, search, mediaKind: 'image', readOnlyShare: Boolean(search) });
      const [cover, pdf] = mixedCoverPdf(h.attachments);
      const tree = h.render({ attachments: [{ ...cover, kind: otherKind }, pdf] });
      assert.equal(readingParts(tree).length, 0);
      assert.ok(withProp(tree, 'data-project-file-strip'));
      const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
      assert.equal(renderer.props.attachment.id, active);
      assert.equal(renderer.props.verticalReading, false);
    }
    for (const [id, page] of [['first', 1], ['second', 2]]) {
      const linked = harness({ mobile, mediaKind: 'image', search: `?media=${id}&page=${page}` });
      const tree = linked.render({ attachments: mixedCoverPdf(linked.attachments) });
      assert.deepEqual(readingParts(tree).map(part => part.renderer.attachment.id), ['first', 'second']);
      assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
      assert.deepEqual(linked.readingScroll.filter(args => args[0]).at(-1)?.slice(3), [page, id, !mobile], 'A continuous page link must remain the initial target of an enabled reader');
    }
  }
});

test('the mobile project switcher keeps both file choices compact and updates the active media', () => {
  const videoName = 'AC8FE756-0043-4BA1-9DAD-30240645F713.mov';
  const imageName = '8536649A-B758-47D2-9F9F-87995A39B562.png';
  const attachments = [
    { id: 'clip', kind: 'video', displayName: videoName, typeLabel: 'Video', order: 0 },
    { id: 'artwork', kind: 'image', displayName: imageName, typeLabel: 'Image', order: 1 },
  ];
  for (const mobile of [true, false]) for (const readOnlyShare of [true, false]) {
    const h = harness({ lifecycle: true, mobile, readOnlyShare });
    const readSwitcher = tree => {
      const strip = withProp(tree, 'data-project-file-strip');
      assert.ok(strip);
      assert.equal(strip.props['aria-label'], 'Work files');
      return nodes(strip).filter(node => node.type === 'button').map(choice => ({
        choice,
        current: choice.props['aria-current'],
        shape: choice.props['data-ui-shape'],
        accessibleName: choice.props['aria-label'],
        label: nodes(choice).find(node => node.type === 'span').props.children,
      }));
    };
    let tree = h.commitFocusedPage(null, { attachments });
    let files = readSwitcher(tree);
    assert.deepEqual(files.map(file => file.shape), Array(2).fill(mobile ? 'capsule' : undefined));
    assert.deepEqual(files.map(file => file.label), mobile ? ['Video', 'Image'] : [videoName, imageName]);
    assert.deepEqual(files.map(file => file.accessibleName), mobile
      ? [`Video, ${videoName}`, `Image, ${imageName}`]
      : [`${videoName}, Video`, `${imageName}, Image`]);
    assert.deepEqual(files.map(file => file.current), ['true', undefined]);
    files[1].choice.props.onClick();
    tree = h.commitFocusedPage(null);
    files = readSwitcher(tree);
    assert.deepEqual(files.map(file => file.current), [undefined, 'true']);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id, 'artwork');
    assert.equal(h.memoryWrites.at(-1)[1], 'artwork');
    files[0].choice.props.onClick();
    tree = h.commitFocusedPage(null);
    assert.deepEqual(readSwitcher(tree).map(file => file.current), ['true', undefined]);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id, 'clip');
  }
});

test('the mobile project switcher preserves named files and distinguishes multiple unnamed files of the same type', () => {
  const h = harness({ mobile: true });
  const attachments = [
    { id: 'clip-1', kind: 'video', displayName: 'AC8FE756-0043-4BA1-9DAD-30240645F713.mov', typeLabel: 'Video', order: 0 },
    { id: 'clip-2', kind: 'video', displayName: '626C652E-544B-42CF-8B48-4217A3EDB14D.mp4', typeLabel: 'Video', order: 1 },
    { id: 'artwork', kind: 'image', displayName: 'Storyboard.jpg', typeLabel: 'Image', order: 2 },
  ];
  const strip = withProp(h.render({ attachments }), 'data-project-file-strip');
  assert.ok(strip);
  const choices = nodes(strip).filter(node => node.type === 'button');
  assert.deepEqual(choices.map(choice => nodes(choice).find(node => node.type === 'span').props.children), ['Video 1', 'Video 2', 'Storyboard.jpg']);
  assert.deepEqual(choices.map(choice => choice.props['aria-label']), [
    `Video 1, ${attachments[0].displayName}`, `Video 2, ${attachments[1].displayName}`, 'Storyboard.jpg, Image',
  ]);
});

test('WEB focus lifecycle retains its existing rail without MOBILE controls', () => {
  for (const readOnlyShare of [false, true]) {
    const reports = [], h = harness({ lifecycle: true, mobile: false, mediaKind: 'image', readOnlyShare, search: '?media=first&page=2&view=page' });
    const sharedDesktopRailStyle = { '--navigation-surface': '#eeeeee' };
    const props = { sharedDesktopRailStyle, onPageFocusModeChange: value => reports.push(value) };
    for (const focused of [true, false]) {
      const tree = h.commitFocusedPage(focused, props);
      assert.equal(withProp(tree, 'data-immersive').props['data-immersive'], String(focused));
      assert.equal(reports.at(-1), focused);
      const rail = withProp(tree, 'data-project-response-rail');
      assert.ok(rail, 'The existing desktop rail remains mounted');
      assert.equal(rail.props.style['--navigation-surface'], readOnlyShare ? sharedDesktopRailStyle['--navigation-surface'] : undefined);
      assert.equal(nodes(tree).some(node => node.type === MobileProjectPageCounter || node.props.className === 'mobile-content-action-bar'), false);
    }
  }
});

test('overview swipe Back remains available on public mobile content but is disabled on WEB and 3D media', () => {
  const shared = harness({ readOnlyShare: true });
  shared.render();
  assert.equal(shared.swipeCalls.at(-1).enabled, true);
  assert.equal(shared.swipeCalls.at(-1).onBack, shared.onBack);
  const document = harness({ mediaKind: 'document' });
  document.render();
  assert.equal(document.swipeCalls.at(-1).enabled, true, 'Vertical document overview accepts a centre swipe Back');
  const web = harness({ mobile: false });
  web.render();
  assert.equal(web.swipeCalls.at(-1).enabled, false);
  assert.equal(web.swipeCalls.at(-1).onBack, undefined);
  const model = harness({ mediaKind: 'model3d' });
  model.render();
  assert.equal(model.swipeCalls.at(-1).enabled, false, 'Model manipulation must retain its horizontal gestures');
});

test('mobile keeps selected media while opening its floating project list and separate response popups', () => {
  const h = harness();
  let tree = h.render();
  button(tree, 'second, Video').props.onClick();
  tree = h.render();
  const work = withProp(tree, 'data-project-work-column');
  const media = nodes(work).find(node => node.type === AttachmentRenderer);
  assert.equal(media.props.attachment.id, 'second');
  h.openIndex();
  tree = h.render();
  assert.ok(withProp(tree, 'data-project-index-panel'));
  assert.equal(withProp(tree, 'data-project-response-rail'), undefined);
  assert.equal(withProp(tree, 'data-project-work-column').type, work.type);
  assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id, 'second');
  assert.ok(button(tree, 'Collapse document list'));
  button(tree, 'Close project list').props.onClick();
  tree = h.render();
  assert.equal(withProp(tree, 'data-project-index-panel'), undefined);
  assert.ok(withProp(tree, 'data-project-response-rail'));
  button(tree, 'Show comments').props.onClick();
  tree = h.render();
  assert.ok(nodes(tree).some(node => node.type === CommentThreadView));
  assert.equal(nodes(tree).find(node => node.type === MediaCommentsPopover).props.label, 'Project comments');
  assert.equal(nodes(tree).find(node => node.type === MediaCommentsPopover).props.mobileMotion, true);
  button(tree, 'Close project popup').props.onClick();
  tree = h.render();
  assert.equal(nodes(tree).some(node => node.type === MediaCommentsPopover), false);
  button(tree, 'Show project description').props.onClick();
  tree = h.render();
  assert.equal(nodes(tree).find(node => node.type === FollowContentInfoPopup).props.projectId, 'project');
  assert.equal(nodes(tree).some(node => node.type === CommentThreadView), false);
  assert.equal(withProp(tree, 'data-project-work-column').props.style.display, undefined);
  h.openIndex();
  assert.equal(withProp(h.render(), 'data-project-response-rail'), undefined);
});

test('mobile engagement failures keep the recovery popup accessible', () => {
  const h = harness({ engagement: { resolveError: 'Could not load engagement' } });
  button(h.render(), 'Review engagement error').props.onClick();
  const tree = h.render();
  assert.equal(nodes(tree).find(node => node.type === MediaCommentsPopover).props.label, 'Engagement update');
  assert.equal(nodes(tree).find(node => node.type === MediaCommentsPopover).props.mobileMotion, false);
  assert.ok(nodes(tree).some(node => node.type === EngagementFeedback));
});

test('the mobile action opens project information without changing WEB rail preferences', () => {
  for (const readOnlyShare of [false,true]) {
    const h=harness({readOnlyShare});
    const props={onRailOpenChange:()=>assert.fail('Information must not resize the WEB rail')};
    const opening = h.render(props);
    const trigger = button(opening, 'Show project information');
    assert.equal(trigger.props['aria-expanded'], false); assert.equal(trigger.props['aria-controls'], 'mobile-project-popup');
    trigger.props.onClick();
    const tree=h.render(props),sheet=nodes(tree).find(node=>node.type===FollowContentInfoPopup);
    assert.equal(button(tree, 'Show project information').props['aria-expanded'], true);
    assert.equal(sheet.props.projectId,'project');
    assert.equal(sheet.props.showEngagement,!readOnlyShare);
    assert.equal(withProp(tree,'data-mobile-engagement-content').props.hidden,true);
    sheet.props.onClose();
    const closed = h.render(props);
    assert.equal(nodes(closed).some(node=>node.type===FollowContentInfoPopup),false);
    assert.equal(button(closed, 'Show project information').props['aria-expanded'], false);
  }
});

test('project information owns dismissal while its obsolete inline rail stays closed', () => {
  const h=harness();button(h.render(),'Show project information').props.onClick();
  const tree=h.render();
  assert.equal(h.outsideCalls.at(-1).open,false);
  withProp(tree,'data-project-response-rail').props.onKeyDown({key:'Escape',preventDefault(){assert.fail('Modal owns Escape')},stopPropagation(){}});
  nodes(tree).find(node=>node.type===FollowContentInfoPopup).props.onClose();
  assert.equal(h.swipeCalls.at(-1).enabled,false);
  h.render();assert.equal(h.swipeCalls.at(-1).enabled,true);
});

test('opening the project index closes information and retains the selected attachment', () => {
  const h=harness();button(h.render(),'second, Video').props.onClick();
  button(h.render(),'Show project information').props.onClick();h.render();h.openIndex();
  const tree=h.render();assert.equal(nodes(tree).some(node=>node.type===FollowContentInfoPopup),false);
  assert.equal(nodes(tree).find(node=>node.type===AttachmentRenderer).props.attachment.id,'second');
  assert.equal(withProp(tree,'data-project-response-rail'),undefined);
});

test('WEB retains its response rail without the mobile engagement toggle for workspace and public views', () => {
  for (const readOnlyShare of [false, true]) {
    const h = harness({ mobile: false, readOnlyShare });
    const tree = h.render();
    assert.equal(button(tree, 'Show project engagement'), undefined);
    assert.equal(button(tree, 'Show project information'), undefined);
    assert.equal(button(tree, 'Hide project engagement'), undefined);
    assert.equal(withProp(tree, 'data-mobile-engagement-content'), undefined);
    assert.ok(withProp(tree, 'data-project-response-rail'));
    assert.equal(h.outsideCalls.at(-1).open, false);
  }
});

test('explicit public WEB policy suppresses labeled page-bar tooltips while default read-only and MOBILE callers keep their behavior', () => {
  for (const mobile of [false, true]) for (const readOnlyShare of [false, true]) for (const showTextTooltips of [undefined, mobile || !readOnlyShare]) {
    const changes = [], h = harness({ mobile, readOnlyShare, mediaKind: 'image' });
    const tree = h.render({ pagesPerRow: 4, showTextTooltips, onPagesPerRowChange: value => changes.push(value) });
    const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    const suppressed = showTextTooltips === false;
    assert.equal(renderer.props.showTextTooltips, !suppressed);
    if (!mobile) {
      const heading = withProp(tree, 'data-project-page-title'), control = withProp(tree, 'data-pages-per-row-control');
      assert.equal(heading.props.children, 'Work'); assert.equal(heading.props.title, suppressed ? undefined : 'Work');
      if (readOnlyShare) {
        assert.equal(control.props.title, suppressed ? undefined : 'Set the number of pages per row in your view');
        const slider = withProp(control, 'data-pages-per-row-slider');
        assert.equal(slider.props['aria-label'], 'Pages per row'); assert.equal(slider.props['aria-valuetext'], '4 pages per row');
        slider.props.onChange({ currentTarget: { value: '6' } }); assert.deepEqual(changes, [6]);
      } else assert.equal(control, undefined, 'Main reader density remains owned by the published page grid');
      const collapse = button(tree, 'Expand details');
      assert.equal(collapse.props.title, 'Expand details', 'The icon-only details toggle keeps its tooltip and accessible label');
    }
  }
});

test('empty mobile projects keep their project-list access; WEB keeps its existing empty state', () => {
  const mobile = harness({ empty: true });
  mobile.openIndex();
  assert.ok(withProp(mobile.render(), 'data-project-index-panel'));
  const web = harness({ mobile: false, empty: true }).render();
  assert.equal(withProp(web, 'data-project-response-rail'), undefined);
  assert.equal(button(web, 'Show project list'), undefined);
});

test('shared readers hide project and media engagement for signed-in and guest visitors on MOBILE and WEB', () => {
  for (const mobile of [true, false]) for (const signedIn of [true, false]) for (const mediaKind of ['document', 'image', 'video']) {
    const h = harness({ mobile, signedIn, mediaKind, readOnlyShare: true });
    const props = { attachments: [h.attachments[0]], isRailOpen: true, isOwner: true, descriptionEditor: { open() { assert.fail('Public readers cannot edit'); } },
      onDeleteProject() { assert.fail('Public readers cannot delete'); } };
    let tree = h.render(props);
    const media = nodes(tree).find(node => node.type === AttachmentRenderer);
    assertNoAiVerification(tree);
    assert.equal(media.props.showMediaInteractions, false, `${mobile ? 'MOBILE' : 'WEB'} ${mediaKind} hides per-media engagement`);
    assert.equal(media.props.isOwner, false);
    assert.equal(media.props.memoryScope, 'shared');
    if (mobile && mediaKind === 'document') {
      const counter = nodes(tree).find(node => node.type === MobileProjectPageCounter);
      counter.props.onPositionChange({ scope: counter.props.scope, current: 2, total: 4, ready: true });
      tree = h.render(props);
      assert.equal(nodes(tree).find(node => node.type === 'mobile-page-context').props.value.pageIndex, 1,
        'The document has an active page, so its missing interaction bar is intentional');
    }
    for (const component of [EngagementBar, EngagementFeedback, ProjectDetailsActions, ProjectDetailsTabs, CommentThreadView, MediaCommentsPopover, 'media-interaction-bar']) {
      assert.equal(nodes(tree).some(node => node.type === component), false, 'No shared engagement or comments surface is mounted');
    }
    for (const label of ['Show comments', 'Show project engagement', 'Hide project engagement', 'Review engagement error']) {
      assert.equal(button(tree, label), undefined, `Public readers omit ${label}`);
    }
    assert.equal(nodes(tree).some(node => node.type === 'button' && node.props.children === 'Show comments'), false,
      'The expanded WEB rail does not retain its text-only comments toggle');
    const actions = h.screenActions.at(-1).model;
    assert.equal([...actions.primary, ...actions.groups.flat()].some(action => ['saveProject', 'savePage', 'comment'].includes(action.id)), false);
    assert.equal(actions.target.handlers.saveProject, undefined, 'A shell action merge cannot reintroduce public saving');
    assert.ok(h.serviceIds.length >= 2);
    assert.ok(h.serviceIds.every(id => id === null), 'Public readers disable engagement and comments queries');
    assert.deepEqual(h.gates, []);
    assert.ok(withProp(tree, 'data-project-response-rail'), 'Public details and navigation retain their existing rail');
    if (!mobile) {
      const content = detailsContent(tree);
      assert.equal(content.props.showComments, false);
      assert.equal(content.props.engagement, undefined);
    }
  }
});

test('shared readers do not expose engagement recovery controls even when the disabled hook has stale errors', () => {
  for (const mobile of [true, false]) for (const signedIn of [true, false]) {
    const h = harness({ mobile, signedIn, readOnlyShare: true,
      engagement: { resolveError: 'A stale engagement failure', failure: 'A stale update failure' } });
    const tree = h.render({ isRailOpen: true });
    assert.equal(button(tree, 'Review engagement error'), undefined);
    assert.equal(nodes(tree).some(node => node.type === EngagementFeedback || node.type === MediaCommentsPopover), false);
  }
});

test('shared MOBILE information remains readable and dismissible without engagement or account prompts', () => {
  for (const signedIn of [true, false]) {
    const h = harness({ signedIn, readOnlyShare: true });
    const props = { isOwner: true, descriptionEditor: { open() { assert.fail('Public readers cannot edit'); } },
      onDeleteProject() { assert.fail('Public readers cannot delete'); } };
    button(h.render(props), 'second, Video').props.onClick();
    h.render(props);
    h.screenActions.at(-1).onOpen();
    const tree = h.render(props), info = nodes(tree).find(node => node.type === FollowContentInfoPopup);
    assert.ok(info);
    assert.equal(info.props.projectId, 'project');
    assert.equal(info.props.showEngagement, false);
    assert.equal(info.props.onComments, undefined);
    assert.equal(info.props.onRequireAccount, undefined);
    assert.equal(info.props.optionsContent, undefined);
    info.props.onClose();
    const closed = h.render(props);
    assert.equal(nodes(closed).some(node => node.type === FollowContentInfoPopup), false);
    assert.equal(nodes(closed).find(node => node.type === AttachmentRenderer).props.attachment.id, 'second');
    assert.deepEqual(h.gates, [], 'Reading and dismissing public information does not ask for an account');
  }
});

test('shared WEB opens and closes the creator’s project details for signed-in and guest visitors', () => {
  for (const signedIn of [true, false]) {
    const h = harness({ mobile: false, signedIn, readOnlyShare: true });
    const info = { projectTitle: 'Paper Pens', projectSummary: 'Folded from one sheet of paper.' };
    let tree = h.render(info);
    button(tree, 'Expand details').props.onClick();
    tree = h.render(info);
    const details = withProp(tree, 'data-project-response-rail');
    assert.equal(details.props['aria-label'], 'Details');
    assert.doesNotMatch(details.props['aria-label'], /verification/i);
    const content = nodes(details).find(node => node.type === ProjectDetailsContent);
    assert.equal(content.props.projectTitle, info.projectTitle);
    assert.equal(content.props.projectSummary, info.projectSummary);
    assert.equal(content.props.showComments, false);
    assert.equal(content.props.engagement, undefined);
    assertNoAiVerification(tree);
    assert.equal(nodes(tree).some(node => node.type === EngagementBar || node.type === ProjectDetailsActions || node.type === CommentThreadView), false);
    button(tree, 'Collapse details').props.onClick();
    const collapsed = h.render(info);
    assert.ok(button(collapsed, 'Expand details'));
    assert.equal(nodes(collapsed).some(node => node.type === ProjectDetailsContent), false);
  }
});

test('ordinary readers retain project engagement, information actions and media interactions', () => {
  for (const mobile of [true, false]) for (const mediaKind of ['document', 'image', 'video']) {
    const h = harness({ mobile, mediaKind });
    const props = { attachments: [h.attachments[0]], isRailOpen: true };
    let tree = h.render(props);
    assertNoAiVerification(tree);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.showMediaInteractions, true);
    assert.ok(nodes(tree).some(node => node.type === (mobile ? EngagementBar : ProjectDetailsActions)));
    assert.ok(h.serviceIds.every(id => id === 'project'));
    assert.equal(typeof h.screenActions.at(-1).model.target.handlers.saveProject, 'function');
    assert.ok(h.screenActions.at(-1).model.primary.some(action => action.id === 'saveProject'));
    if (mobile) {
      assert.ok(button(tree, 'Show comments'));
      if (mediaKind === 'document') {
        const counter = nodes(tree).find(node => node.type === MobileProjectPageCounter);
        counter.props.onPositionChange({ scope: counter.props.scope, current: 2, total: 4, ready: true });
        tree = h.render(props);
        assert.ok(nodes(tree).some(node => node.type === 'media-interaction-bar'), 'Ordinary document pages retain their interaction bar');
      }
      h.screenActions.at(-1).onOpen();
      const info = nodes(h.render(props)).find(node => node.type === FollowContentInfoPopup);
      assert.equal(info.props.showEngagement, true);
      assert.equal(typeof info.props.onComments, 'function');
    }
  }
});

test('WEB keeps mobile controls separate and closes details to an expand-only 64px rail', () => {
  const tree = harness({ mobile: false }).render();
  assert.equal(tree.props['data-mobile-combined-rail'], undefined);
  assert.equal(button(tree, 'Show project list'), undefined);
  assert.equal(button(tree, 'Close project list'), undefined);
  assert.ok(withProp(tree, 'data-project-response-rail'));
  assert.equal(withProp(tree, 'data-project-response-rail').props.style.width, '64px');
  assert.equal(nodes(withProp(tree, 'data-project-response-rail')).filter(node => node.type === 'button').length, 1);
  assert.equal(button(tree, 'Expand details').props.title, 'Expand details');
  assert.equal(nodes(tree).some(node => node.type === EngagementBar), false);
  assert.equal(nodes(tree).some(node => node.type === ProjectDetailsActions || node.type === ProjectDetailsContent || node.type === ProjectDetailsTabs), false);
  assert.equal(nodes(tree).some(node => node.type === MobileProjectPageCounter), false);
});

test('in-app workspace details consume no closed width and move the creator avatar between header positions', () => {
  const controls = { sidebarOpen: true, projectsOpen: true, onSidebarToggle() {}, onProjectsToggle() {} };
  for (const own of [false, true]) {
    const h = harness({ mobile: false, auth: { viewerProfileId: own ? 'creator' : 'reader' } });
    const props = { desktopWorkspaceControls: controls, creator: { id: 'creator', name: 'Creator', avatar: '/avatar.png' } };
    let tree = h.render(props), bar = withProp(tree, 'data-project-page-bar');
    const profileLabel = own ? 'View my profile' : "View Creator's profile";
    assert.equal(withProp(tree, 'data-project-response-rail'), undefined);
    assert.equal(withProp(bar, 'data-project-creator-avatar').props.title, profileLabel);
    assert.equal(withProp(bar, 'data-project-creator-avatar').props['aria-label'], profileLabel);
    assert.equal(nodes(tree).filter(node => 'data-project-creator-avatar' in node.props).length, 1);
    button(bar, profileLabel).props.onClick(); assert.deepEqual(h.navigationCalls, ['profile:creator']);
    button(bar, 'Show details').props.onClick(); tree = h.render(props);
    const rail = withProp(tree, 'data-project-response-rail'), header = withProp(rail, 'data-project-details-header');
    bar = withProp(tree, 'data-project-page-bar');
    assert.equal(withProp(bar, 'data-project-creator-avatar'), undefined);
    assert.equal(withProp(bar, 'data-workspace-details-toggle'), undefined);
    assert.equal(button(header, profileLabel).props.title, profileLabel);
    assert.equal(button(header, 'Hide details').props['aria-expanded'], true);
    assert.equal(nodes(tree).filter(node => node.props['data-workspace-details-toggle'] !== undefined).length, 1);
    const content = detailsContent(rail);
    assert.equal(content.props.comments, h.comments); assert.equal(content.props.engagement, h.engagement);
    assert.equal(content.type, ProjectDetailsTabs);
    assert.ok(content.props.state, 'The parent owns the private About/Comments state');
    button(header, 'Hide details').props.onClick(); tree = h.render(props);
    assert.equal(withProp(tree, 'data-project-response-rail'), undefined);
    assert.ok(button(withProp(tree, 'data-project-page-bar'), 'Show details'));
  }
  for (const mobile of [false, true]) {
    const publicTree = harness({ mobile, readOnlyShare: true }).render({ desktopWorkspaceControls: controls });
    assert.equal(withProp(publicTree, 'data-project-workspace-viewer'), undefined);
    assert.equal(button(publicTree, 'Show details'), undefined, 'Public shared links keep the existing details controls');
  }
});

test('WEB workspace page bars expose only closed-panel openers in sidebar-then-project order while MOBILE keeps both toggles', () => {
  for (const [mobile, readOnlyShare] of [[false, false], [false, true], [true, true]]) {
    for (const sidebarOpen of [false, true]) for (const projectsOpen of [false, true]) {
      const calls = [], controls = { sidebarOpen, projectsOpen,
        onSidebarToggle() { calls.push('sidebar'); controls.sidebarOpen = !controls.sidebarOpen; },
        onProjectsToggle() { calls.push('projects'); controls.projectsOpen = !controls.projectsOpen; } };
      const h = harness({ mobile, readOnlyShare, mediaKind: 'image' });
      const props = { publicViewerLayout: readOnlyShare, desktopWorkspaceControls: controls };
      let tree = h.render(props), bar = withProp(tree, 'data-project-page-bar');
      const labels = nodes(bar).filter(node => node.type === 'button' && /^(Show|Hide) (sidebar|projects)$/.test(node.props['aria-label'] ?? ''))
        .map(node => node.props['aria-label']);
      const expected = mobile ? [`${sidebarOpen ? 'Hide' : 'Show'} sidebar`, `${projectsOpen ? 'Hide' : 'Show'} projects`]
        : [...(!sidebarOpen ? ['Show sidebar'] : []), ...(!projectsOpen ? ['Show projects'] : [])];
      assert.deepEqual(labels, expected, `${mobile ? 'MOBILE' : readOnlyShare ? 'public WEB' : 'app WEB'} sidebar=${sidebarOpen}, projects=${projectsOpen}`);
      assert.equal(withProp(bar, 'data-project-page-title').props.children, 'Work');
      labels.forEach(label => button(bar, label).props.onClick());
      assert.deepEqual(calls, expected.map(label => label.endsWith('sidebar') ? 'sidebar' : 'projects'));
      tree = h.render(props); bar = withProp(tree, 'data-project-page-bar');
      if (!mobile) {
        assert.equal(button(bar, 'Show sidebar'), undefined); assert.equal(button(bar, 'Hide sidebar'), undefined); assert.equal(button(bar, 'Show projects'), undefined);
        assert.equal(button(bar, 'Hide projects'), undefined, 'Expanded panels retain their close controls in their own headers');
      } else {
        assert.ok(button(bar, `${sidebarOpen ? 'Show' : 'Hide'} sidebar`));
        assert.ok(button(bar, `${projectsOpen ? 'Show' : 'Hide'} projects`));
      }
      assert.equal(withProp(bar, 'data-project-page-title').props.children, 'Work');
    }
  }
});

function panelFocusFixture(panel, { focusOnMove = true, focused = true, move = 'removed' } = {}) {
  const frames = [], focusCalls = [], body = {}, modalInput = { isConnected: true };
  const document = { body, activeElement: null };
  const candidates = Object.fromEntries(['sidebar', 'projects'].map(name => {
    const target = { isConnected: true, disabled: false, getClientRects: () => [{}],
      focus: options => { focusCalls.push([name, options]); document.activeElement = target; } };
    return [name, target];
  }));
  const shell = { querySelectorAll: selector => {
    const target = candidates[selector === '[data-workspace-sidebar-toggle]' ? 'sidebar' : 'projects'];
    return [{ disabled: true, getClientRects: () => [{}], focus: () => assert.fail('Disabled control cannot receive focus') },
      { disabled: false, getClientRects: () => [], focus: () => assert.fail('Hidden control cannot receive focus') }, target];
  } };
  const trigger = { isConnected: true, visible: true, closest: () => shell,
    getClientRects: () => trigger.visible ? [{}] : [] };
  document.activeElement = focused ? trigger : modalInput;
  let calls = 0;
  const { ProjectPanelButton: FocusButton } = sourceModule('src/components/media/DesktopProjectPageBar.tsx', {
    react: React, './ProjectPagesPerRowControl': { ProjectPagesPerRowControl },
    '../../presentation/usePresentation': { usePresentation: () => 'web' },
    'lucide-react': new Proxy({}, { get: (_, key) => key }),
    '../ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' }, './desktop-project-workspace.css': {},
  }, { document, requestAnimationFrame: callback => { frames.push(callback); return frames.length; } });
  const control = FocusButton({ panel, open: true, focusOnMove, onClick() {
    calls++;
    if (move === 'visible') return;
    trigger.visible = false; trigger.isConnected = move !== 'removed';
    if (move === 'modal') document.activeElement = modalInput;
    else if (move === 'removed') document.activeElement = body;
  } });
  return { control, document, trigger, modalInput, candidates, frames, focusCalls,
    get calls() { return calls; }, flush: () => frames.splice(0).forEach(callback => callback()) };
}

test('WEB panel relocation follows keyboard focus to the visible sidebar or project-list counterpart', () => {
  for (const panel of ['sidebar', 'projects']) for (const move of ['removed', 'hidden']) {
    const h = panelFocusFixture(panel, { move });
    h.control.props.onClick({ currentTarget: h.trigger });
    assert.equal(h.calls, 1); assert.equal(h.frames.length, 1); assert.equal(h.focusCalls.length, 0);
    h.flush();
    assert.equal(h.document.activeElement, h.candidates[panel]);
    assert.equal(h.focusCalls[0][0], panel); assert.equal(h.focusCalls[0][1].preventScroll, true);
    assert.equal(h.focusCalls.length, 1);
  }
});

test('WEB panel relocation preserves modal focus and leaves a still-visible trigger in place', () => {
  for (const move of ['modal', 'visible']) {
    const h = panelFocusFixture('projects', { move });
    h.control.props.onClick({ currentTarget: h.trigger }); h.flush();
    assert.equal(h.calls, 1); assert.equal(h.focusCalls.length, 0);
    assert.equal(h.document.activeElement, move === 'modal' ? h.modalInput : h.trigger);
  }
});

test('MOBILE focus opt-out and unfocused panel activation retain callbacks without scheduling relocation', () => {
  for (const options of [{ focusOnMove: false }, { focused: false }]) {
    const h = panelFocusFixture('sidebar', options);
    h.control.props.onClick({ currentTarget: h.trigger }); h.flush();
    assert.equal(h.calls, 1); assert.equal(h.frames.length, 0); assert.equal(h.focusCalls.length, 0);
  }
  const h = panelFocusFixture('projects'); h.control.props.onClick();
  assert.equal(h.calls, 1); assert.equal(h.frames.length, 0);
});

test('public opt-in reuses the actual shared panel buttons and header while retaining public content and media identity', () => {
  const controls = { sidebarOpen: false, projectsOpen: false, onSidebarToggle() {}, onProjectsToggle() {} };
  for (const mobile of [false, true]) {
    const h = harness({ mobile, readOnlyShare: true, mediaKind: 'image', appShell: { isConnected: true } });
    const props = { publicViewerLayout: true, desktopWorkspaceControls: controls, projectSummary: 'Original public description' };
    let tree = h.render(props), bar = withProp(tree, 'data-project-page-bar');
    assert.ok(bar); assert.ok(button(bar, 'Show sidebar')); assert.ok(button(bar, 'Show projects'));
    assert.ok(button(bar, 'Show details')); assert.equal(withProp(tree, 'data-project-response-rail'), undefined);
    assert.equal(nodes(tree).filter(node => node.props['data-workspace-details-toggle'] !== undefined).length, 1);
    assert.equal(withProp(tree, 'data-mobile-page-reader') !== undefined, mobile);
    assert.equal(withProp(tree, 'data-project-stage').props['data-in-app-page-grid'], '');
    assert.equal(h.inAppGridCalls.at(-1).enabled, true);
    const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    assert.equal(renderer.props.inAppPageGrid, true); assert.equal(renderer.props.openedPageTitle, 'Work');
    assert.equal(renderer.props.showMediaInteractions, false);
    assert.equal(h.pageHistoryCalls.at(-1).enabled, true, 'Public pages now reuse the same opened-page history lifecycle.');
    assert.equal(h.pageHistoryCalls.at(-1).publicRoute, true);
    assert.equal(h.pageHistoryCalls.at(-1).target, null); assert.deepEqual(h.pageHistoryActions, []);
    const controller = nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
    assert.equal(controller.audience, 'public'); assert.equal(typeof controller.renderActions, 'function');
    assert.equal(controller.comments, undefined); assert.equal(controller.ownership, undefined);
    assert.equal(h.openedPageCommentCalls.at(-1).projectId, null); assert.equal(h.openedPageCommentCalls.at(-1).enabled, false);
    button(bar, 'Show details').props.onClick(); tree = h.render(props);
    const rail = withProp(tree, 'data-project-response-rail'), header = withProp(rail, 'data-project-details-header');
    assert.ok(button(header, 'Hide details')); assert.equal(button(header, 'Collapse details'), undefined);
    assert.equal(nodes(tree).filter(node => node.props['data-workspace-details-toggle'] !== undefined).length, 1);
    const content = detailsContent(rail); assert.equal(content.type, ProjectDetailsContent);
    assert.equal(content.props.projectSummary, 'Original public description'); assert.equal(content.props.showComments, false);
    assert.ok(h.serviceIds.every(id => id === null), 'A public header does not enable private comments or engagement reads.');
  }
});

test('public opened-page actions use the canonical attachment URL and global number without enabling private comments or owner tools', () => {
  for (const mobile of [false, true]) {
    const h = harness({ mobile, readOnlyShare: true, mediaKind: 'image', search: '?via=friend' });
    const attachments = [{ id: 'cover', kind: 'image', order: 0 }, { id: 'report', kind: 'document', order: 1, metadata: { pageCount: 3 } }];
    const props = { publicViewerLayout: true, primaryPortalId: 'portal', attachments };
    const tree = h.render(props), controller = nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
    const target = controller.target('report', 2), action = controller.renderActions(target, 3, 4);
    assert.equal(action.type, PublicOpenedPageActions); assert.equal(action.props.pageNumber, 3);
    assert.equal(action.props.title, 'Work'); assert.equal(action.props.projectId, 'project');
    assert.equal(action.props.url, 'https://portalinknetworks.com/share/creator/c/portal/project?media=report&page=2&view=page');
    assert.equal(h.pageHistoryCalls.at(-1).validateTarget({ attachmentId: 'report', page: 2 }), 'valid');
    assert.equal(h.pageHistoryCalls.at(-1).validateTarget({ attachmentId: 'missing', page: 1 }), 'invalid');
    assert.equal(h.pageHistoryCalls.at(-1).validateTarget({ attachmentId: 'report', page: 4 }), 'invalid');
    assert.equal(controller.comments, undefined); assert.equal(controller.ownership, undefined);
    assert.ok(h.serviceIds.every(id => id === null)); assert.ok(h.citationIds.every(id => id === null));
    assert.equal(h.openedPageCommentCalls.at(-1).projectId, null); assert.equal(h.openedPageCommentCalls.at(-1).enabled, false);
  }
});

test('the active public header shares only the whole-project URL and sends copy feedback to its public About body', () => {
  const controls = { sidebarOpen: false, projectsOpen: false, onSidebarToggle() {}, onProjectsToggle() {} };
  for (const mobile of [false, true]) {
    const h = harness({ mobile, readOnlyShare: true, mediaKind: 'image', search: '?media=first&page=2&view=page&via=friend' });
    const props = { publicViewerLayout: true, desktopWorkspaceControls: controls, primaryPortalId: 'original' };
    let tree = h.render(props); button(withProp(tree, 'data-project-page-bar'), 'Show details').props.onClick(); tree = h.render(props);
    const actions = nodes(tree).find(node => node.type === ProjectDetailsActions);
    assert.equal(actions.props.readOnly, true); actions.props.onShare(); tree = h.render(props);
    assert.equal(h.publicShares.length, 1); assert.equal(h.publicShares[0].title, 'Work');
    assert.equal(h.publicShares[0].url, 'https://portalinknetworks.com/share/creator/c/original/project');
    assert.equal(h.sharedTargets.length, 0, 'Public Share does not invoke internal account messaging.');
    const content = detailsContent(tree); assert.equal(content.props.publicAbout, true);
    assert.equal(content.props.shareFeedback.props.children, 'Link copied');
    assert.equal(h.publicShareCalls.at(-1).enabled, true);
    h.setScreenActive(false); h.render(props); assert.equal(h.publicShareCalls.at(-1).enabled, false);
  }
  const privateViewer = harness({ mobile: false }); let tree = privateViewer.render();
  assert.equal(privateViewer.publicShareCalls.at(-1).enabled, false);
  button(tree, 'Expand details').props.onClick(); tree = privateViewer.render();
  nodes(tree).find(node => node.type === ProjectDetailsActions).props.onShare();
  assert.equal(privateViewer.publicShares.length, 0); assert.equal(privateViewer.sharedTargets.length, 1);
});

test('narrow in-app details use the shared modal dismissal policy and preserve the comments instance', () => {
  const h = harness({ mobile: false });
  const props = { desktopPanelsOverlay: true,
    desktopWorkspaceControls: { sidebarOpen: false, projectsOpen: false, onSidebarToggle() {}, onProjectsToggle() {} } };
  button(h.render(props), 'Show details').props.onClick();
  const tree = h.render(props), rail = withProp(tree, 'data-project-response-rail');
  assert.equal(rail.props.role, 'dialog'); assert.equal(rail.props['aria-modal'], true);
  assert.equal(h.modalCalls.at(-1).open, true); assert.equal(h.modalCalls.at(-1).preventScroll, true);
  assert.equal(detailsContent(rail).props.comments, h.comments);
  h.modalCalls.at(-1).close();
  assert.equal(withProp(h.render(props), 'data-project-response-rail'), undefined);
  assert.equal(h.modalCalls.at(-1).open, false);
});

test('public page bar keeps its measured counter and optional density callbacks through focused reading', () => {
  const changes = [], commits = [];
  const h = harness({ mobile: false, lifecycle: true, mediaKind: 'image' , readOnlyShare: true });
  const props = { projectTitle: 'A project title', pageCount: 3, pagesPerRow: 3,
    onPagesPerRowChange: value => changes.push(value), onPagesPerRowCommit: value => commits.push(value), savingPageLayout: false };
  let tree = h.commitFocusedPage(false, props);
  const bar = withProp(tree, 'data-project-page-bar');
  assert.equal(withProp(bar, 'data-project-page-title').props.children, 'A project title');
  const counter = nodes(bar).find(node => node.type === DesktopProjectPageCounter);
  assert.equal(counter.props.fallbackTotal, 3);
  assert.equal(nodes(tree).filter(node => node.type === DesktopProjectPageCounter).length, 1);
  const slider = withProp(bar, 'data-pages-per-row-slider');
  assert.equal(slider.props['aria-label'], 'Pages per row');
  assert.equal(withProp(bar, 'data-pages-per-row-title').props.children, 'Pages per row');
  assert.equal(withProp(bar, 'data-pages-per-row-value').props.children, 3);
  slider.props.onChange({ currentTarget: { value: '2' }, target: { value: '2' } });
  slider.props.onPointerUp({ currentTarget: { value: '2' } });
  assert.deepEqual(changes, [2]); assert.deepEqual(commits, [2]);
  tree = h.commitFocusedPage(true);
  assert.ok(withProp(tree, 'data-project-page-bar'), 'Focused reading keeps the same page bar mounted');
  assert.equal(nodes(tree).filter(node => node.type === DesktopProjectPageCounter).length, 1);
  assert.equal(withProp(h.render({ ...props, savingPageLayout: true }), 'data-pages-per-row-slider').props.disabled, true);
  const mobile = harness({ mobile: true, mediaKind: 'image' , readOnlyShare: true }).render(props);
  assert.equal(withProp(mobile, 'data-project-page-bar'), undefined);
  assert.equal(withProp(mobile, 'data-pages-per-row-control'), undefined);
  h.unmount();
});

test('desktop Details keeps canonical header actions and full information with the same comments lifecycle', () => {
  const h = harness({ mobile: false, auth: { user: { id: 'viewer' } } });
  const projectSummary = Array.from({ length: 500 }, (_, index) => `word${index}`).join(' ') + '\nA final paragraph.';
  const credits = [{ label: 'Photography', value: 'Creator' }];
  const expanded = { isRailOpen: true, responseRailWidth: { width: 380 }, projectTitle: 'A complete project',
    projectSummary, pageCount: 12, publishedAt: '2026-12-01T00:00:00Z', contentTypefaceStack: 'serif', credits };
  for (const isOwner of [false, true]) {
    const tree = h.render({ ...expanded, isOwner });
    const rail = withProp(tree, 'data-desktop-details-rail');
    const header = withProp(rail, 'data-project-details-header');
    const actions = nodes(header).find(node => node.type === ProjectDetailsActions);
    const content = detailsContent(rail);
    assert.equal(rail.props.style.width, '380px');
    assert.match(rail.props.className, /overflow-hidden/);
    assert.equal(header.props['data-project-control-header'], '');
    assert.equal(withProp(header, 'data-project-details-title').props.children, 'Details');
    assert.equal(withProp(header, 'data-project-details-title').props.className, 'sr-only');
    assert.equal(actions.props.engagement, h.engagement);
    assert.equal(typeof actions.props.onShare, 'function');
    assert.equal(content.props.id, button(header, 'Collapse details').props['aria-controls']);
    assert.equal(content.props.projectId, 'project');
    assert.equal(content.props.projectTitle, expanded.projectTitle);
    assert.equal(content.props.projectSummary, projectSummary, 'The full description reaches the panel without preview truncation.');
    assert.equal(content.props.pageCount, 12);
    assert.equal(content.props.publishedAt, expanded.publishedAt);
    assert.equal(content.props.contentTypefaceStack, 'serif');
    assert.equal(content.props.credits, credits);
    assert.equal(content.props.comments, h.comments);
    assert.equal(content.props.engagement, h.engagement);
    assert.equal(content.type, ProjectDetailsTabs);
    assert.ok(content.props.state, 'The parent owns the private About/Comments state');
    assert.equal(content.key, React.Children.toArray([React.createElement(ProjectDetailsTabs, { key: 'project:viewer' })])[0].key);
    assert.equal(nodes(header).some(node => node.type === EngagementBar || node.type === EngagementFeedback || node.type === CommentThreadView), false);
    assert.equal(nodes(tree).some(node => node.type === 'button' && ['Info', 'Comments'].includes(node.props.children)), false,
      'Private tabs are delegated to the actual tab component rather than legacy disclosure buttons.');
  }
  const collapsed = h.render({ ...expanded, isRailOpen: false });
  assert.equal(withProp(collapsed, 'data-project-response-rail').props.style.width, '64px');
  assert.equal(nodes(collapsed).some(node => node.type === ProjectDetailsActions || node.type === ProjectDetailsContent || node.type === ProjectDetailsTabs), false);
  const mobile = harness({ mobile: true }).render(expanded);
  assert.equal(nodes(mobile).some(node => node.type === ProjectDetailsActions || node.type === ProjectDetailsContent || node.type === ProjectDetailsTabs), false);
});

test('Details content scope remains tied to the active project/account while public narrow-panel Back is preserved', () => {
  const h = harness({ mobile: false, auth: { user: { id: 'viewer' } } });
  const props = { isRailOpen: true, singlePanel: 'response', onTimelineBack: h.onBack };
  const content = tree => detailsContent(tree);
  const original = content(h.render(props));
  assert.equal(original.type, ProjectDetailsTabs);
  const nextProject = content(h.render({ ...props, projectId: 'another-project' }));
  assert.notEqual(nextProject.key, original.key);
  assert.equal(nextProject.props.projectId, 'another-project');
  assert.deepEqual(h.serviceIds.slice(-2), ['another-project', 'another-project']);
  h.auth.user = { id: 'another-viewer' };
  const nextAccount = content(h.render({ ...props, projectId: 'another-project' }));
  assert.notEqual(nextAccount.key, nextProject.key);

  const shared = harness({ mobile: false, readOnlyShare: true });
  const publicContent = content(shared.render({ isRailOpen: true, singlePanel: 'response' }));
  button(publicContent.props.beforeContent, 'Back').props.onClick();
  assert.deepEqual(shared.navigationCalls, ['close']);
  assert.equal(publicContent.props.showComments, false);
});

test('desktop header shares the whole canonical project without page query or fragment state', () => {
  for (const canonicalPortal of [undefined, 'canonical portal']) {
    const h = harness({ mobile: false, search: '?media=second&page=3&view=page&comment=thread', hash: '#page-3' });
    const tree = h.render({ isRailOpen: true, projectTitle: 'Whole work', creator: { id: 'creator', name: 'Creator' }, primaryPortalId: canonicalPortal });
    const actions = nodes(tree).find(node => node.type === ProjectDetailsActions);
    actions.props.onShare();
    assert.equal(h.sharedTargets.length, 1);
    const target = h.sharedTargets[0];
    assert.equal(target.title, 'Whole work');
    assert.equal(target.url, `https://portalinknetworks.com/share/creator/c/${canonicalPortal ? 'canonical%20portal' : 'portal'}/project`);
    const url = new URL(target.url);
    assert.equal(url.search, '');
    assert.equal(url.hash, '');
    assert.deepEqual(h.gates, []);
  }
});

test('Details header Save, Cite and Share remain project-scoped in every one-page mode', () => {
  const { ProjectDetailsActions: HeaderActions } = sourceModule('src/components/media/ProjectDetailsActions.tsx', {
    react: React,
    'lucide-react': { BookmarkIcon: 'bookmark', QuoteIcon: 'quote', SendIcon: 'send' },
    '../ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' },
    './project-details-actions.css': {},
  });
  for (const mode of [
    { name: 'grid', columns: 3, focused: false, attachment: 'first', search: '' },
    { name: 'one page per row', columns: 1, focused: false, attachment: 'first', search: '' },
    { name: 'focused page', columns: 1, focused: true, attachment: 'first', search: '' },
    { name: 'explicit first page', columns: 1, focused: false, attachment: 'first', search: '?media=first&page=1&view=page' },
    { name: 'explicit second page', columns: 1, focused: false, attachment: 'second', search: '?media=second&page=2&view=page' },
  ]) {
    const saves = [];
    const h = harness({ mobile: false, lifecycle: true, mediaKind: 'image', search: mode.search, hash: '#selected-page',
      engagement: { resolveError: null, toggle: kind => saves.push(kind) } });
    const tree = h.commitFocusedPage(mode.focused, {
      isRailOpen: true, projectTitle: 'Whole project', primaryPortalId: 'primary portal',
      creator: { id: 'creator', name: 'Creator' }, pageCount: 2, pagesPerRow: mode.columns,
      onPagesPerRowChange() {}, onPageFocusModeChange() {},
    });
    const header = withProp(tree, 'data-project-details-header');
    const actions = nodes(header).find(node => node.type === ProjectDetailsActions);
    const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    assert.equal(renderer.props.attachment.id, mode.attachment, `${mode.name}: the selected page is real`);
    assert.equal(withProp(tree, 'data-immersive').props['data-immersive'], String(mode.focused));
    assert.equal(actions.props.engagement, h.engagement, `${mode.name}: project engagement owns the header`);
    assert.deepEqual(h.serviceIds.slice(-2), ['project', 'project'], `${mode.name}: no attachment ID is used for project state`);
    const controls = HeaderActions(actions.props);
    button(controls, 'Save project').props.onClick();
    assert.deepEqual(saves, ['save'], `${mode.name}: header Save invokes canonical project Save`);
    const citeTrigger = {};
    button(controls, 'Cite project').props.onClick({ currentTarget: citeTrigger });
    assert.equal(h.citationOpens.length, 1);
    assert.equal(h.citationOpens[0].projectId, 'project', `${mode.name}: header Cite never uses the selected attachment or page`);
    assert.equal(h.citationOpens[0].trigger, citeTrigger);
    assert.ok(h.citationIds.every(id => id === 'project'));
    button(controls, 'Share project').props.onClick();
    assert.equal(h.sharedTargets[0].title, 'Whole project');
    assert.equal(h.sharedTargets[0].url, 'https://portalinknetworks.com/share/creator/c/primary%20portal/project',
      `${mode.name}: header Share excludes selected-page query and fragment`);
    h.unmount();
  }
});

test('project Cite stays outside the read-only Public Catalogue on both presentations', () => {
  for (const [mobile, readOnlyShare] of [[false, true], [true, true]]) {
    const h = harness({ mobile, readOnlyShare }); const tree = h.render({ isRailOpen: true });
    assert.ok(h.citationIds.length > 0); assert.ok(h.citationIds.every(id => id === null));
    assert.equal(nodes(tree).some(node => node.type === ProjectDetailsActions), false);
  }
});

test('mobile overview uses the reading rail and real-page counter, while focused pages and panels own their controls', () => {
  const h = harness();
  let tree = h.render();
  assert.equal(nodes(tree).find(node => node.type === EngagementBar).props.variant, 'viewer');
  const counter = nodes(tree).find(node => node.type === MobileProjectPageCounter);
  assert.equal(counter.props.surfaceRef, withProp(tree, 'data-project-stage').ref);
  assert.equal(counter.props.scope, 'project:first');
  nodes(tree).find(node => node.type === AttachmentRenderer).props.onFocusModeChange(true);
  assert.equal(nodes(h.render()).find(node => node.type === MobileProjectPageCounter).props.showControl, false);
  nodes(tree).find(node => node.type === AttachmentRenderer).props.onFocusModeChange(false);
  h.openIndex();
  tree = h.render();
  assert.equal(nodes(tree).some(node => node.type === MobileProjectPageCounter), false);
  assert.equal(nodes(tree).some(node => node.type === EngagementBar), false);
});

test('mobile previews retain image/rendered/PDF sources and private WEB exposes its real PDF only for comment thumbnails', () => {
  const images = harness({ mediaKind: 'image' });
  images.attachments.forEach((page, index) => { page.sourceUrl = `image-${index + 1}`; });
  const preview = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
  assert.deepEqual(Array.from(preview(images.render()).props.previewSources), ['image-1', 'image-2']);
  const documents = harness({ mediaKind: 'document' });
  documents.attachments.splice(1);
  documents.attachments[0].metadata = { renderedPages: [{ sourceUrl: 'page-1' }, {}, { sourceUrl: 'page-2' }] };
  assert.deepEqual(Array.from(preview(documents.render()).props.previewSources), ['page-1', 'page-2']);
  const pdf = { numPages: 30 };
  nodes(documents.render()).find(node => node.type === AttachmentRenderer).props.onPreviewDocument(pdf);
  assert.equal(preview(documents.render()).props.pdfDocument, pdf);
  nodes(documents.render()).find(node => node.type === AttachmentRenderer).props.onPreviewDocument(null);
  assert.equal(preview(documents.render()).props.pdfDocument, null);
  const web = harness({ mobile: false, mediaKind: 'document' }); web.attachments.splice(1);
  const webProps = { isRailOpen: true };
  nodes(web.render(webProps)).find(node => node.type === AttachmentRenderer).props.onPreviewDocument(pdf);
  assert.equal(detailsContent(web.render(webProps)).props.documentFor('first'), pdf);
  assert.equal(detailsContent(web.render(webProps)).props.documentFor('second'), null, 'A different attachment cannot borrow the loaded handle');
  assert.equal(nodes(harness({ mobile: false, readOnlyShare: true }).render()).find(node => node.type === AttachmentRenderer).props.onPreviewDocument, undefined,
    'Public WEB retains its original preview contract');
});

test('main and public mobile documents use the same progress contract and preserve WEB and focused controls', () => {
  const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
  for (const readOnlyShare of [false, true]) {
    const h = harness({ mediaKind: 'document', readOnlyShare }); h.attachments.splice(1);
    let tree = h.render(), current = counter(tree);
    assert.equal(current.props.readingMode, true); assert.equal(current.props.showProgress, true);
    assert.equal(current.props.segmentedProgress, undefined, 'Presentation cannot select a different progress design');
    if (readOnlyShare) {
      assert.equal(current.props.density.value, 1, 'The public reader retains its existing local density control');
      assert.equal(current.props.density.onCommit, undefined, 'A public reading preference cannot save an authored layout');
    } else assert.equal(current.props.density, undefined, 'The in-app gesture grid omits the old density slider');
    assert.equal(typeof current.props.onSelectPage, 'function', 'Direct document selection survives the shared progress design');
    nodes(tree).find(node => node.type === AttachmentRenderer).props.onFocusModeChange(true);
    tree = h.render(); assert.equal(counter(tree).props.readingMode, false, 'focused zoom retains its own controls');
    assert.equal(counter(tree).props.showProgress, false);
    assert.equal(counter(harness({ mediaKind: 'document', mobile: false, readOnlyShare }).render()), undefined);
  }
});

test('public reader: mobile density updates local image and PDF layouts through thirteen without authoring callbacks or save blocking', () => {
  for (const mediaKind of ['document', 'image']) for (const readOnlyShare of [true]) {
    const h = harness({ mediaKind, readOnlyShare }), drafts = [], commits = [];
    const props = { pagesPerRow: 7, isOwner: !readOnlyShare, onPagesPerRowChange: value => drafts.push(value), onPagesPerRowCommit: value => commits.push(value) };
    const media = tree => nodes(tree).find(node => node.type === AttachmentRenderer) ?? { props: readingParts(tree)[0].renderer };
    const columns = tree => withProp(tree, 'data-project-stage').props.style?.['--ordered-page-columns'] ?? media(tree).props.imageColumns;
    const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
    let tree = h.render(props);
    assert.equal(columns(tree), 1, 'each newly opened mobile project starts at full width');
    assert.equal(media(tree).props.verticalReading, true);
    assert.equal(counter(tree).props.density.value, 1);
    counter(tree).props.density.onChange(2);
    tree = h.render(props);
    assert.equal(columns(tree), 2, 'local layout updates without asking a parent to author a draft');
    assert.equal(counter(tree).props.density.value, 2);
    assert.deepEqual(drafts, []);
    assert.deepEqual(commits, []);
    assert.equal(counter(tree).props.density.onCommit, undefined);
    tree = h.render({ ...props, savingPageLayout: true, pagesPerRow: 9 });
    assert.equal(counter(tree).props.density.saving, false, 'an unrelated shared design save cannot disable local reading preferences');
    assert.equal(columns(tree), 2, 'a saved design refresh does not reset local reading');
    counter(tree).props.density.onChange(100);
    tree = h.render(props);
    assert.equal(columns(tree), 13);
    assert.equal(counter(tree).props.density.value, 13);
    counter(tree).props.density.onChange(-5);
    tree = h.render(props);
    assert.equal(columns(tree), 1);
    counter(tree).props.density.onChange(13);
    tree = h.render(props);
    assert.equal(columns(tree), 13);
    const scope = readOnlyShare ? 'shared' : 'workspace';
    const key = `${scope}:project:project:density:${mediaKind === 'image' ? 'images' : 'first'}`;
    assert.equal(h.viewerMemory.get(key).pagesPerRow, 13, 'the device remembers its own density');
    assert.deepEqual(drafts, [], 'even a creator reader does not modify the authored desktop layout');
    assert.deepEqual(commits, [], 'the mobile range never sends an out-of-range server design write');
  }
});

test('public reader: mobile density live previews can return to their origin without persisting intermediate layouts', () => {
  for (const readOnlyShare of [true]) for (const mediaKind of ['image', 'document']) {
    const h = harness({ mediaKind, readOnlyShare });
    const authored = [];
    const props = { onPagesPerRowChange: value => authored.push(['change', value]), onPagesPerRowCommit: value => authored.push(['commit', value]) };
    const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
    let tree = h.render(props);
    const density = counter(tree).props.density;
    const scope = readOnlyShare ? 'shared' : 'workspace';
    const key = `${scope}:project:project:density:${mediaKind === 'image' ? 'images' : 'first'}`;
    const writes = () => h.memoryWrites.filter(([writtenKey]) => writtenKey === key);
    density.onPreview(7);
    density.onPreview(1);
    tree = h.render(props);
    assert.equal(counter(tree).props.density.value, 1, 'Returning before a parent render must undo the first preview');
    assert.equal(h.viewerMemory.get(key), undefined, 'Previews do not write the persisted viewing preference');
    assert.deepEqual(writes(), []);
    counter(tree).props.density.onPreview(3);
    tree = h.render(props);
    assert.equal(counter(tree).props.density.value, 3, 'Image and PDF layouts update while dragging');
    assert.deepEqual(writes(), []);
    counter(tree).props.density.onChange(3);
    tree = h.render(props);
    assert.equal(counter(tree).props.density.value, 3);
    assert.equal(h.viewerMemory.get(key).pagesPerRow, 3);
    assert.equal(writes().length, 1, 'Release persists the viewing preference once after the final preview');
    assert.deepEqual(authored, [], 'Live and final reader choices cannot change the authored project layout');
  }
});

test('public reader: an urgent viewer render cannot erase a pending density preview before cancellation restores its origin', () => {
  for (const readOnlyShare of [true]) for (const mediaKind of ['image', 'document']) {
    const h = harness({ mediaKind, readOnlyShare });
    const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
    let tree = h.render();
    h.transition(() => counter(tree).props.density.onPreview(7));
    tree = h.render();
    assert.equal(counter(tree).props.density.value, 1, 'An unrelated urgent render still displays the committed density while the preview waits');
    h.transition(() => counter(tree).props.density.onPreview(1));
    h.flushTransitions();
    tree = h.render();
    assert.equal(counter(tree).props.density.value, 1, 'Cancellation must queue the origin after the uncommitted preview despite the urgent render');
    const scope = readOnlyShare ? 'shared' : 'workspace';
    const key = `${scope}:project:project:density:${mediaKind === 'image' ? 'images' : 'first'}`;
    assert.equal(h.viewerMemory.get(key), undefined);
    assert.deepEqual(h.memoryWrites.filter(([writtenKey]) => writtenKey === key), []);
  }
});

test('public reader: mobile density is scoped to the open project and attachment and member changes stay local', () => {
  const h = harness({ mediaKind: 'document' , readOnlyShare: true }), drafts = [];
  h.attachments.push({ id: 'audio', kind: 'audio', displayName: 'Audio' });
  const props = { pagesPerRow: 5, onPagesPerRowChange: value => drafts.push(value) };
  const media = tree => nodes(tree).find(node => node.type === AttachmentRenderer);
  const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
  let tree = h.render(props);
  counter(tree).props.density.onChange(3);
  assert.equal(counter(tree).props.density.onCommit, undefined);
  tree = h.render(props);
  assert.equal(media(tree).props.imageColumns, 3);
  button(tree, 'Document 2, second').props.onClick();
  tree = h.render(props);
  assert.equal(media(tree).props.attachment.id, 'second');
  assert.equal(media(tree).props.imageColumns, 1);
  counter(tree).props.density.onChange(2);
  tree = h.render({ ...props, projectId: 'another-project' });
  assert.equal(counter(tree).props.scope, 'another-project:first');
  assert.equal(media(tree).props.imageColumns, 1);
  assert.deepEqual(drafts, [], 'member reading changes do not alter a parent project-design draft');
  media(tree).props.onFocusModeChange(true);
  tree = h.render({ ...props, projectId: 'another-project' });
  assert.equal(counter(tree).props.showControl, false, 'explicit zoom retains ownership of its controls');
  h.openIndex();
  assert.equal(counter(h.render(props)), undefined, 'the portal popup does not receive the reading pill');
});

test('public readers retain local density without parent callbacks while non-page controls stay unchanged', () => {
  const callbacks = { pagesPerRow: 7, onPagesPerRowChange() { assert.fail('No draft'); }, onPagesPerRowCommit() { assert.fail('No save'); } };
  for (const mediaKind of ['image', 'document']) {
    const shared = harness({ mediaKind, readOnlyShare: true }).render(callbacks);
    assert.equal(nodes(shared).find(node => node.type === MobileProjectPageCounter).props.density.value, 1);
    assert.equal((nodes(shared).find(node => node.type === AttachmentRenderer)?.props ?? readingParts(shared)[0].renderer).imageColumns, 1);
    const web = harness({ mobile: false, mediaKind , readOnlyShare: true }).render(callbacks);
    assert.equal(nodes(web).some(node => node.type === MobileProjectPageCounter), false);
    const webRenderers = readingParts(web).map(({ renderer }) => renderer);
    if (!webRenderers.length) webRenderers.push(nodes(web).find(node => node.type === AttachmentRenderer).props);
    if (mediaKind === 'document') {
      assert.equal(withProp(web, 'data-project-stage').props.style['--ordered-page-columns'], 7);
      assert.ok(webRenderers.every(renderer => renderer.imageColumns === 1), 'The shared packing surface owns desktop PDF columns');
    } else {
      assert.ok(webRenderers.every(renderer => renderer.imageColumns === 7));
    }
  }
  for (const mediaKind of ['video', 'audio', 'model3d']) {
    const tree = harness({ mediaKind , readOnlyShare: true }).render(callbacks);
    assert.equal(nodes(tree).find(node => node.type === MobileProjectPageCounter).props.density, undefined);
    const web = harness({ mediaKind, mobile: false , readOnlyShare: true }).render(callbacks);
    assert.equal(nodes(web).some(node => node.type === DesktopProjectPageCounter), false);
  }
  for (const readOnlyShare of [true]) for (const mediaKind of ['document', 'image']) {
    const h = harness({ mediaKind, readOnlyShare });
    let tree = h.render();
    const density = nodes(tree).find(node => node.type === MobileProjectPageCounter).props.density;
    assert.equal(density.value, 1);
    assert.equal(density.onCommit, undefined);
    assert.doesNotThrow(() => density.onChange(13));
    tree = h.render();
    assert.equal(nodes(tree).find(node => node.type === MobileProjectPageCounter).props.density.value, 13);
  }
  const single = harness({ mediaKind: 'image' , readOnlyShare: true });
  single.attachments.splice(1);
  assert.equal(nodes(single.render(callbacks)).find(node => node.type === MobileProjectPageCounter).props.density, undefined);
});

test('public reader: mixed mobile page density belongs to the shared stage while each attachment retains one-page rendering', () => {
  for (const readOnlyShare of [true]) {
    const h = harness({ mediaKind: 'image', readOnlyShare });
    const attachments = mixedCoverPdf(h.attachments);
    attachments.push({ id: 'appendix', kind: 'image', displayName: 'Appendix', order: 2 });
    let tree = h.render({ attachments });
    const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
    for (const value of [1, 3, 13]) {
      counter(tree).props.density.onChange(value);
      tree = h.render({ attachments });
      assert.equal(withProp(tree, 'data-project-stage').props.style['--ordered-page-columns'], value);
      const parts = readingParts(tree);
      assert.deepEqual(parts.map(part => part.renderer.attachment.id), attachments.map(attachment => attachment.id));
      assert.ok(parts.every(part => part.renderer.imageColumns === 1), 'attachments must not each create another nested density grid');
      assert.ok(parts.every(part => part.renderer.manageReadingScroll === false), 'one continuous reader owns the mixed sequence');
    }
  }
});

test('public WEB retains one-through-nine density while public MOBILE supports thirteen', () => {
  for (const mediaKind of ['document', 'image']) for (const readOnlyShare of [true]) {
    const h = harness({ mobile: false, mediaKind, readOnlyShare });
    for (const [requested, expected] of [[1, 1], [7, 7], [13, 9], [-5, 1]]) {
      const tree = h.render({ pagesPerRow: requested });
      assert.equal(nodes(tree).some(node => node.type === MobileProjectPageCounter), false);
      const parts = readingParts(tree);
      const columns = withProp(tree, 'data-project-stage').props.style?.['--ordered-page-columns']
        ?? nodes(tree).find(node => node.type === AttachmentRenderer)?.props.imageColumns
        ?? parts[0].renderer.imageColumns;
      assert.equal(columns, expected);
    }
  }
});

test('public reader: desktop density sizes standalone media without narrowing a multi-page image grid', () => {
  for (const mediaKind of ['image', 'document', 'video', 'audio', 'model3d', 'unknown']) {
    const h = harness({ mobile: false, mediaKind , readOnlyShare: true });
    h.attachments.splice(1);
    let tree = h.render({ pageCount: 1, pagesPerRow: 1 });
    assert.equal(withProp(tree, 'data-desktop-media-preview').props.style.width, undefined);
    tree = h.render({ pageCount: 1, pagesPerRow: 2, desktopMediaColumns: 2 });
    assert.match(withProp(tree, 'data-desktop-media-preview').props.style.width, /50%/);
  }
  const grid = harness({ mobile: false, mediaKind: 'image' , readOnlyShare: true }).render({ pagesPerRow: 2, desktopMediaColumns: 2 });
  assert.equal(withProp(grid, 'data-desktop-media-preview').props.style.width, undefined);
  assert.equal(nodes(grid).find(node => node.type === AttachmentRenderer).props.imageColumns, 2);
});

test('project workspace handles mobile projects, nested Portals and Back', async t => {
  const compile = (path, require) => {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
    }).outputText, { exports, require, requestAnimationFrame: callback => callback(),
      window: { addEventListener() {}, removeEventListener() {}, setTimeout() {}, clearTimeout() {} },
      document: { addEventListener() {}, removeEventListener() {}, fullscreenElement: null },
    });
    return exports;
  };
  const geometry = compile('../src/utils/projectPanelLayout.ts', () => ({}));
  const hierarchy = compile('../src/features/profile/portalHierarchy.ts', () => ({}));
  const addChoices = 'add-portal-choices', desktopAddMenu = 'desktop-add-menu', subPortalEditor = 'sub-portal-editor', childList = 'child-portals';
  const { MobilePortalProjectToolbar } = compile('../src/components/profile/MobilePortalProjectToolbar.tsx', name => {
    if (name === 'react') return React;
    if (name.endsWith('/pageLayout')) return { MIN_PAGES_PER_ROW: 1, MAX_PAGES_PER_ROW: 6 };
    return new Proxy({}, { get: () => () => null });
  });
  const toolbar = tree => {
    const control = nodes(tree).find(node => node.type === MobilePortalProjectToolbar);
    return control && control.type(control.props);
  };
  let presentation = 'mobile', workspaceWidth = 390, back = 0, portalReturns = 0, ownerProfileReturns = 0, cursor = 0, effectCursor = 0, categoryScreenActive = true;
  let currentRoute = { kind: 'project', profileId: 'owner', categoryId: 'portal', projectId: 'work' };
  const slots = [], effects = [], pendingEffects = [], selections = [], indexVisibility = [], indexModalCalls = [];
  const Viewer = () => null;
  const Index = () => null;
  const IndexPortal = () => null;
  const PageDensity = () => null;
  const CreatorAvatar = () => null;
  const PortalCopy = () => null;
  let arrangementRead = {}, typographyRead = {}, rememberedResponseWidth = 315;
  const reorderWrites = [];
  const react = { ...React, useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useId: () => 'portal-add-menu-test', useMemo: fn => fn(), useCallback: fn => fn, useRef: current => ({ current }),
    useEffect(fn, deps) {
      const i = effectCursor++;
      if (!effects[i] || deps.some((value, j) => !Object.is(value, effects[i][j]))) pendingEffects.push(fn);
      effects[i] = deps;
    } };
  const categoryAuth = { phase: 'authenticated', isAuthenticated: true, isInitializing: false, viewerProfileId: 'owner' };
  const { ProfileCategoryPage } = compile('../src/components/profile/ProfileCategoryPage.tsx', name => {
    if (name.endsWith('/projectPresentationPages')) return projectPresentationPages;
    if (name.endsWith('/projectPortals')) return compile('../src/features/projects/projectPortals.ts', () => ({}));
    if (name.endsWith('/portalHierarchy')) return hierarchy;
    if (name.endsWith('/MobileActionSheet')) return { MobileActionSheet: addChoices };
    if (name.endsWith('/ProfileActionsMenu')) return { ProfileActionsMenu: desktopAddMenu };
    if (name.endsWith('/useMenuFocus')) return { useMenuFocus: () => ({ onTriggerKeyDown() {} }) };
    if (name.endsWith('/useModalFocus')) return { useModalFocus: (open, ref, close, preventScroll) => indexModalCalls.push({ open, ref, close, preventScroll }) };
    if (name.endsWith('/MobileBackNavigation')) return { ScreenBack: 'screen-back', useMobileScreenActive: () => categoryScreenActive };
    if (name.endsWith('/NewCategoryDialog')) return { NewCategoryDialog: subPortalEditor };
    if (name.endsWith('/PortalChildren')) return { PortalChildren: childList };
    if (name.endsWith('/ExportSheet')) return {ExportSheet:'export-sheet'};
    if (name === 'react') return react;
    if (name.endsWith('/contextActions')) return actionMap;
    if (name.endsWith('/useProjectReach')) return { useProjectReach() {} };
    if (name === 'react-router-dom') return { useNavigate: () => () => {} };
    if (name.endsWith('/app/routes')) return { buildPath: (kind, {profileId}) => `${kind}:${profileId}` };
    if (name.endsWith('/AuthContext')) return { useAuth: () => categoryAuth };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/useAppRoute')) return { useAppRoute: () => currentRoute };
    if (name.endsWith('/projectPanelLayout')) return geometry;
    if (name.endsWith('/useElementSize')) return { useElementSize: () => ({ ref: { current: null }, width: workspaceWidth }) };
    if (name.endsWith('/ResizablePanelHandle')) return { ResizablePanelHandle: () => null, useResizablePanelWidth: options => { const width = /response|details/.test(options.id) ? rememberedResponseWidth : 315; return { preferredWidth: width, width }; } };
    if (name.endsWith('/ProjectMediaViewer')) return { ProjectMediaViewer: Viewer };
    if (name.endsWith('/DesktopProjectPageBar')) return { DesktopProjectPageBar, ProjectPanelButton };
    if (name.endsWith('/PublicProjectPanels')) return { usePublicProjectPanels: () => null };
    if (name.endsWith('/ProjectPagesPerRowControl')) return { ProjectPagesPerRowControl: PageDensity };
    if (name.endsWith('/CreatorAvatar')) return { CreatorAvatar };
    if (name.endsWith('/PortalLinkCopyButton')) return { PortalLinkCopyButton: PortalCopy };
    if (name.endsWith('/MobileProjectIndexPortal')) return { MobileProjectIndexPortal: IndexPortal };
    if (name.endsWith('/ProjectIndexList')) return { ProjectIndexList: Index };
    if (name.endsWith('/MobilePortalProjectToolbar')) return { MobilePortalProjectToolbar };
    if (name.endsWith('/portalProjectBrowsing')) return portalBrowsing;
    if (name.endsWith('/viewer')) return { canAuthor: role => role === 'owner' };
    if (name.endsWith('/useProjectArrangement')) return { useProjectArrangement: () => ({
      arrange(projects) {
        const order = reorderWrites.at(-1);
        return Object.freeze(order ? order.map(id => projects.find(project => project.id === id)).filter(Boolean) : projects);
      },
      reorder: ids => reorderWrites.push(Array.from(ids)),
      pinnedIds: [], hiddenIds: [], isLoading: false, isSaving: false, ...arrangementRead,
    }) };
    if (name.endsWith('/useProjectManagement')) return { useProjectManagement: () => ({ deletion: { projectId: null }, editor: {} }) };
    if (name.endsWith('/useProjectTypography')) return { useProjectTypography: () => ({ resolveTypefaceId: () => null, resolvePagesPerRow: () => undefined, ...typographyRead }) };
    if (name.endsWith('/typefaces')) return { getTypefaceStack: () => 'sans-serif' };
    if (name.endsWith('/projectAttachments')) return { resolveProjectAttachments: project => project.attachments ?? [] };
    if (name.endsWith('/pageLayout')) return pageLayout;
    if (name.endsWith('/useAssetProcessing')) return { useAssetProcessing: () => ({ statuses: {} }) };
    if (name.endsWith('/panelLayoutDefaults')) return { panelLayoutDefaults: {} };
    return new Proxy({}, { get: () => () => null });
  });
  const props = { profile: { id: 'owner', name: 'Viewed creator', avatar: 'viewed-creator-avatar.jpg', categories: [{ id: 'portal' }], projects: Object.freeze([
      { id: 'work', categoryId: 'portal', title: 'Alpha', summary: 'Earlier project', publishedAt: '2026-09-10T12:00:00Z', pageCount: 2,
        attachments: [{ id: 'work-image', kind: 'image' }, { id: 'work-video', kind: 'video' }] },
      { id: 'second', categoryId: 'portal', title: 'Zulu', summary: 'Needle in the newer project', publishedAt: '2026-09-14T12:00:00Z', pageCount: 2,
        attachments: [{ id: 'second-video', kind: 'video' }, { id: 'second-audio', kind: 'audio' }] },
    ]) },
    category: { id: 'portal', label: 'Portal', iconName: 'camera' }, viewerRole: 'visitor', activeProjectId: 'work',
    onBack: () => back++, onBackToPortals: () => portalReturns++, onOpenOwnerProfile: () => ownerProfileReturns++, onSelectProject(id, replace) { selections.push([id, replace]); props.activeProjectId = id; },
    isIndexCollapsed: true, isEngagementOpen: false,
    onCreateProject: () => {}, onMobileIndexOpenChange: open => indexVisibility.push(open),
    onIndexCollapsedChange: () => assert.fail('Mobile must not write WEB panel preferences'),
    onEngagementOpenChange: () => assert.fail('Mobile must not write WEB panel preferences') };
  const render = values => {
    cursor = 0; effectCursor = 0;
    const tree = ProfileCategoryPage(values);
    pendingEffects.splice(0).forEach(effect => effect());
    return tree;
  };
  let tree = render(props);
  assert.equal(indexVisibility.at(-1), false);
  assert.equal(withProp(tree, 'data-project-index-panel'), undefined);
  assert.equal(withProp(tree, 'data-project-owner-profile'), undefined, 'MOBILE retains its existing navigation instead of adding a WEB owner shortcut');
  assert.ok(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.creator.name, props.profile.name,
    'A visitor sees the viewed profile creator, independent of their own account identity');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.creator.avatar, props.profile.avatar);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.onBack, props.onBack);
  assert.equal(typeof nodes(tree).find(node => node.type === Viewer).props.onPagesPerRowChange, 'function');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.onPagesPerRowCommit, undefined, 'members cannot persist creator layout');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.onBack, button(tree, 'Go back').props.onClick,
    'Swiping and the existing floating Back button must use the same route callback');
  const videoSequence = () => nodes(tree).find(node => node.type === Viewer).props.videoSequence;
  assert.equal(videoSequence().scope, 'workspace:owner:portal');
  assert.deepEqual(Array.from(videoSequence().entries, entry => entry.attachment.id), ['work-video', 'second-video']);
  assert.deepEqual(Array.from(videoSequence().entries, entry => entry.projectTitle), ['Alpha', 'Zulu']);
  arrangementRead = { arrange: projects => projects.filter(project => project.id !== 'hidden').reverse() };
  tree = render({ ...props, profile: { ...props.profile, projects: [
    { id: 'hidden', categoryId: 'portal', title: 'Hidden work', attachments: [{ id: 'hidden-video', kind: 'video' }] },
    ...props.profile.projects,
    { id: 'elsewhere', categoryId: 'other-portal', title: 'Other portal', attachments: [{ id: 'elsewhere-video', kind: 'video' }] },
  ] } });
  assert.deepEqual(Array.from(videoSequence().entries, entry => `${entry.projectId}:${entry.attachment.id}`),
    ['second:second-video', 'work:work-video'], 'Only videos in the arranged, visibility-filtered current portal reach the sequence');
  videoSequence().onSelectProject('second');
  assert.deepEqual(selections.at(-1), ['second', true], 'Scrolling replaces the canonical project route without adding history entries');
  arrangementRead = {};
  props.activeProjectId = 'work';
  tree = render({ ...props, sharedReadOnly: true });
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.onPagesPerRowChange, undefined, 'public workspaces supply no authored-layout callback');
  assert.equal(videoSequence().scope, 'shared:owner:portal', 'Public browsing has its own sequence identity');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.creator.name, props.profile.name);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.creator.avatar, props.profile.avatar);
  tree = render(props);
  nodes(tree).find(node => node.type === Viewer).props.onPageFocusModeChange(true);
  tree = render(props);
  assert.equal(button(tree, 'Go back'), undefined, 'The project Back button must not overlap focused-page controls');
  assert.equal(button(tree, 'Portal preview'), undefined);
  nodes(tree).find(node => node.type === Viewer).props.onPageFocusModeChange(false);
  tree = render(props);
  button(tree, 'Go back').props.onClick();
  assert.equal(back, 1);
  nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.onOpenIndex();
  tree = render(props);
  assert.equal(indexVisibility.at(-1), true, 'Opening the navigation tells the shared profile header to appear');
  assert.equal(button(tree, 'Go back'), undefined, 'The open project list already has Back to portals beside its title');
  const projectList = nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.index;
  const currentList = () => nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.index;
  await t.test('in-app MOBILE project index registers modal Escape dismissal while public links keep their existing policy', () => {
    assert.equal(indexModalCalls.at(-1).open, true);
    assert.equal(indexModalCalls.at(-1).preventScroll, true);
    assert.equal(currentList().props.role, 'dialog');
    assert.equal(currentList().props['aria-modal'], true);
    assert.equal(currentList().props['data-material'], 'content');
    indexModalCalls.at(-1).close(); tree = render(props);
    assert.equal(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.isIndexOpen, false,
      'The actual modal Escape callback closes local MOBILE index state');
    assert.equal(indexModalCalls.at(-1).open, false);
    nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.onOpenIndex(); tree = render(props);
    assert.equal(indexModalCalls.at(-1).open, true);
    categoryScreenActive = false; tree = render(props);
    assert.equal(indexModalCalls.at(-1).open, false, 'A retained inactive screen cannot keep its modal Escape trap');
    categoryScreenActive = true; tree = render(props);
    assert.equal(indexModalCalls.at(-1).open, true);
    const publicTree = render({ ...props, sharedReadOnly: true });
    const publicIndex = nodes(publicTree).find(node => node.type === Viewer).props.mobileNavigation.index;
    assert.equal(publicIndex.props.role, undefined); assert.equal(publicIndex.props['aria-modal'], undefined);
    assert.equal(publicIndex.props['data-material'], undefined);
    assert.equal(indexModalCalls.at(-1).open, false, 'Public shared links do not opt into the in-app modal policy');
    tree = render(props);
  });
  assert.equal(withProp(projectList, 'data-project-owner-profile'), undefined, 'Opening the MOBILE project list does not introduce the desktop shortcut');
  const index = () => nodes(currentList()).find(node => node.type === Index).props;
  const toolbarProps = () => nodes(currentList()).find(node => node.type === MobilePortalProjectToolbar).props;
  assert.deepEqual(Array.from(index().projects, project => project.id), ['second', 'work']);
  assert.equal(index().isOwner, false, 'Visitors receive a read-only project list');
  index().onReorder([...index().projects].reverse());
  assert.deepEqual(reorderWrites, [], 'Visitors cannot write a project arrangement');
  tree = render(props);
  assert.equal(toolbarProps().sort, 'recent');
  assert.equal(button(toolbar(projectList), 'Add a new project to Portal'), undefined, 'Visitors never receive authoring controls');
  assert.equal(nodes(toolbar(projectList)).some(node => node.props.type === 'range'), false);
  toolbarProps().onSort('title'); tree = render(props);
  assert.deepEqual(Array.from(index().projects, project => project.id), ['work', 'second']);
  assert.equal(index().isOwner, false);
  toolbarProps().onSort('saved'); tree = render(props);
  assert.deepEqual(Array.from(index().projects, project => project.id), ['work', 'second']);
  assert.equal(nodes(toolbar(currentList())).find(node => node.props.type === 'search'), undefined);
  toolbarProps().onLayout('grid'); tree = render(props);
  assert.equal(index().mobileLayout, 'grid');
  assert.deepEqual(props.profile.projects.map(project => project.id), ['work', 'second'], 'Browsing sorts never mutate stored order');
  typographyRead = { savingProjectId: 'work' };
  tree = render({ ...props, viewerRole: 'owner' });
  assert.equal(toolbarProps().onCreate, props.onCreateProject, 'The owner receives the existing creation callback');
  assert.equal(typeof nodes(tree).find(node => node.type === Viewer).props.onPagesPerRowCommit, 'function');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.savingPageLayout, true, 'owner save state reaches the reader control');
  assert.equal(nodes(toolbar(currentList())).some(node => node.props.type === 'range'), false);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.creator.name, props.profile.name,
    'Permission changes must not change the displayed source creator');
  tree = render(props);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.savingPageLayout, false, 'another viewer is not blocked by the owner save state');
  typographyRead = {};
  nodes(projectList).find(node => node.type === Index).props.onSelect('second');
  render(props);
  tree = render(props);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.projectId, 'second');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.isIndexOpen, true);
  assert.equal(indexVisibility.at(-1), true, 'Choosing a project keeps the same navigation and profile context open');
  assert.equal(button(tree, 'Go back'), undefined, 'Selecting another project keeps the duplicate Back hidden');
  nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.onCloseIndex();
  tree = render(props);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.isIndexOpen, false);
  assert.equal(indexVisibility.at(-1), false, 'Dismissing navigation restores the content-only presentation');
  assert.ok(button(tree, 'Go back'), 'Closing the list restores the content viewer Back button');
  assert.ok(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.onOpenIndex);
  button(toolbar(projectList), 'Back to portals').props.onClick();
  assert.equal(button(projectList, 'Collapse document list'), undefined, 'The clean mobile header uses outside dismissal instead of a duplicate collapse control');
  assert.equal(portalReturns, 1);
  currentRoute = { kind: 'category', profileId: 'owner', categoryId: 'portal' };
  const beforeOpeningPortal = selections.length;
  tree = render({ ...props, activeProjectId: null });
  assert.equal(selections.length, beforeOpeningPortal, 'Opening a MOBILE portal must wait for a project choice');
  assert.ok(nodes(tree).find(node => node.type === IndexPortal));
  const portalPanel = nodes(tree).find(node => node.props['data-project-index-panel'] !== undefined);
  assert.equal(portalPanel.props['data-mobile-profile-popup'], '');
  const backBeforeClose = back, returnsBeforeClose = portalReturns;
  button(tree, 'Close portal').props.onClick();
  assert.equal(back, backBeforeClose + 1, 'The explicit close leaves the portal through its existing source-screen action');
  assert.equal(portalReturns, returnsBeforeClose, 'Close does not invoke the hierarchical Back-to-Portals action');
  assert.equal(nodes(tree).find(node => node.type === Viewer), undefined);
  assert.deepEqual(Array.from(nodes(tree).find(node => node.type === Index).props.projects, project => project.id), ['second', 'work'], 'Reopening as a visitor starts in Recent order');
  const child = { id: 'child', parentId: 'portal', label: 'Child', iconName: 'camera' };
  const creations = [], openedChildren = [];
  const portalProps = { ...props, activeProjectId: null, viewerRole: 'owner',
    profile: { ...props.profile, categories: [...props.profile.categories, child] },
    onCreateProject: () => creations.push('project'),
    onSelectSubPortal: id => openedChildren.push(id),
    categoryManagement: { dismissFailure() {}, async createCategory(...args) { creations.push(args); return child; } },
  };
  render(portalProps);
  tree = render(portalProps);
  const portalIndex = () => nodes(tree).find(node => node.type === Index).props;
  const portalToolbar = () => nodes(tree).find(node => node.type === MobilePortalProjectToolbar).props;
  assert.deepEqual(Array.from(portalIndex().projects, project => project.id), ['work', 'second'], 'Owners open the popup in Saved order');
  for (const [sort, before, after] of [
    ['recent', ['second', 'work'], ['work', 'second']],
    ['title', ['work', 'second'], ['second', 'work']],
  ]) {
    portalToolbar().onSort(sort);
    tree = render(portalProps);
    assert.equal(portalToolbar().sort, sort);
    assert.equal(portalIndex().mobileReorderDisabled, false);
    assert.deepEqual(Array.from(portalIndex().projects, project => project.id), before);
    portalIndex().onReorder([...portalIndex().projects].reverse());
    tree = render(portalProps);
    assert.deepEqual(reorderWrites.at(-1), after);
    assert.equal(portalToolbar().sort, 'saved');
    assert.deepEqual(Array.from(portalIndex().projects, project => project.id), after);
  }
  assert.equal(reorderWrites.length, 2);
  tree = render({ ...portalProps, sharedReadOnly: true });
  assert.equal(portalIndex().mobileReorderDisabled, true);
  portalIndex().onReorder([...portalIndex().projects].reverse());
  assert.equal(reorderWrites.length, 2, 'A shared Portal prevents reordering even if the viewer owns its projects');
  reorderWrites.length = 0;
  render(portalProps);
  tree = render(portalProps);
  nodes(tree).find(node => node.type === childList).props.onSelect(child.id);
  assert.deepEqual(openedChildren, [child.id]);
  button(toolbar(tree), 'Add to Portal').props.onClick();
  let chooser = nodes(render(portalProps)).find(node => node.type === addChoices);
  assert.deepEqual(Array.from(chooser.props.model.groups[0], action => action.label), ['New project', 'New sub-portal']);
  chooser.props.onAction(chooser.props.model.groups[0][0]);
  assert.deepEqual(creations, ['project']);
  assert.equal(nodes(render(portalProps)).some(node => node.type === addChoices), false);
  button(toolbar(render(portalProps)), 'Add to Portal').props.onClick();
  chooser = nodes(render(portalProps)).find(node => node.type === addChoices);
  chooser.props.onAction(chooser.props.model.groups[0][1]);
  const editor = nodes(render(portalProps)).find(node => node.type === subPortalEditor);
  assert.equal(editor.props.itemName, 'sub-portal');
  await editor.props.onCreate('Drafts', 'shapes');
  assert.deepEqual(creations, ['project', ['Drafts', 'shapes', 'portal']]);
  assert.equal(nodes(render(portalProps)).some(node => node.type === subPortalEditor), false);
  assert.equal(button(toolbar(render({ ...portalProps, viewerRole: 'visitor' })), 'Add to Portal'), undefined);
  for (const viewerRole of ['owner', 'visitor', 'guest']) {
    for (const sharedReadOnly of [false, true]) {
      tree = render({ ...props, activeProjectId: null, viewerRole, sharedReadOnly,
        profile: { ...props.profile, projects: props.profile.projects.slice(0, 1) } });
      assert.ok(nodes(tree).find(node => node.type === IndexPortal), 'Even one-project portals open the chooser');
      assert.equal(nodes(tree).find(node => node.type === Viewer), undefined);
      assert.equal(selections.length, beforeOpeningPortal);
    }
  }
  tree = render({ ...props, activeProjectId: null });
  nodes(tree).find(node => node.type === Index).props.onSelect('second');
  assert.deepEqual(selections.at(-1), ['second', undefined], 'Only the chosen row opens a project');
  tree = render(props);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.projectId, 'second');
  tree = render({ ...props, activeProjectId: null });
  button(toolbar(tree), 'Back to portals').props.onClick();
  assert.equal(portalReturns, 2);
  assert.equal(back, backBeforeClose + 1, 'Hierarchical Back does not dismiss the portal');
  props.activeProjectId = 'work';
  currentRoute = { kind: 'project', profileId: 'owner', categoryId: 'portal', projectId: 'work' };
  tree = render(props);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.projectId, 'work');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.isIndexOpen, false, 'An explicit project link does not force the index open');
  const selectionCount = selections.length;
  for (const route of [
    { kind: 'profile', profileId: 'owner' },
    { kind: 'portals' },
    { kind: 'category', profileId: 'owner', categoryId: 'another-portal' },
    { kind: 'category', profileId: 'another-owner', categoryId: 'portal' },
  ]) {
    currentRoute = route;
    render({ ...props, activeProjectId: null });
    assert.equal(selections.length, selectionCount, 'An outgoing category snapshot must not redirect the live screen');
  }
  currentRoute = { kind: 'category', profileId: 'owner', categoryId: 'portal' };
  tree = render({ ...props, activeProjectId: null, profile: { ...props.profile, projects: [] } });
  assert.equal(selections.length, selectionCount);
  assert.ok(button(toolbar(tree), 'Back to portals'));
  assert.ok(nodes(tree).find(node => node.type === IndexPortal), 'Empty portals use the same floating frame');
  button(tree, 'Close project list').props.onClick();
  assert.equal(portalReturns, 3);
  tree = render({ ...props, sharedReadOnly: true, activeProjectId: null, profile: { ...props.profile, projects: [] } });
  assert.ok(nodes(tree).find(node => node.type === IndexPortal), 'Public empty portals also use the floating frame');
  assert.equal(withProp(tree, 'data-project-index-panel').props['data-collapsed'], false);
  let retried = 0;
  arrangementRead = { loadError: 'Connection unavailable', reload: () => retried++ };
  tree = render({ ...props, sharedReadOnly: true, activeProjectId: null, profile: { ...props.profile, projects: [] } });
  const failedIndex = nodes(tree).find(node => node.type === IndexPortal);
  nodes(failedIndex).find(node => node.props.title === 'Projects could not be loaded').props.onRetry();
  assert.equal(retried, 1, 'Public portal retry stays inside the floating popup');
  assert.equal(nodes(tree).find(node => node.props['aria-label'] === 'Loading project'), undefined);
  arrangementRead = { isLoading: true };
  tree = render({ ...props, sharedReadOnly: true, activeProjectId: null, profile: { ...props.profile, projects: [] } });
  assert.ok(nodes(nodes(tree).find(node => node.type === IndexPortal)).find(node => node.props.label === 'Loading projects…'));
  arrangementRead = {};
  tree = render({ ...props, activeProjectId: 'missing' });
  assert.equal(selections.length, selectionCount);
  assert.equal(tree.props['data-mobile-project-view'], undefined);
  assert.equal(withProp(tree, 'data-project-index-panel').props.style.width, '52px');
  assert.ok(nodes(tree).find(node => node.props['aria-label'] === 'Project not found'));
  nodes(projectList).find(node => node.type === MobilePortalProjectToolbar).props.onSort('recent');
  presentation = 'web'; workspaceWidth = 1200;
  tree = render({ ...props, isIndexCollapsed: false });
  assert.ok(withProp(tree, 'data-project-index-panel'));
  assert.equal(nodes(tree).find(node => node.type === IndexPortal), undefined, 'WEB retains its inline index');
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.mobileNavigation, undefined);
  assert.equal(nodes(tree).find(node => node.type === Viewer).props.videoSequence, undefined, 'WEB does not receive a video sequence');
  assert.equal(button(tree, 'Go back'), undefined);
  assert.equal(button(tree, 'Back to portals').props.onClick, props.onBackToPortals);
  assert.equal(toolbar(tree), undefined, 'WEB uses its desktop Portal header');
  const webIndex = nodes(tree).find(node => node.type === Index).props;
  assert.deepEqual(Array.from(webIndex.projects, project => project.id), ['work', 'second']);
  assert.equal(webIndex.mobileReorderDisabled, false);
  const webProps = { ...props, isIndexCollapsed: false };
  await t.test('desktop removes the old project-list avatar while owner creation and MOBILE stay separate', () => {
    const previousProfileReturns = ownerProfileReturns;
    for (const viewerRole of ['visitor', 'guest']) for (const sharedReadOnly of [false, true]) {
      const otherWork = render({ ...webProps, viewerRole, sharedReadOnly });
      assert.equal(withProp(otherWork, 'data-project-owner-profile'), undefined);
      assert.equal(button(otherWork, 'Add to Portal'), undefined);
      assert.equal(button(otherWork, 'Add a new project to Portal'), undefined);
    }
    assert.equal(ownerProfileReturns, previousProfileReturns, 'Rendering the new header cannot navigate through the old avatar callback');
    const ownWork = render({ ...webProps, viewerRole: 'owner' });
    assert.equal(withProp(ownWork, 'data-project-owner-profile'), undefined);
    assert.equal(button(ownWork, 'Add a new project to Portal').props.onClick, props.onCreateProject, 'Owners retain their existing creation action');
    tree = render(webProps);
  });
  const viewer = () => nodes(tree).find(node => node.type === Viewer);
  typographyRead = { savingProjectId: 'work', setPagesPerRow: () => assert.fail('A viewer cannot save the creator layout') };
  tree = render(webProps);
  assert.equal(viewer().props.pagesPerRow, 3);
  assert.equal(viewer().props.onPagesPerRowCommit, undefined);
  assert.equal(viewer().props.savingPageLayout, false);
  viewer().props.onPagesPerRowChange(5);
  tree = render(webProps);
  assert.equal(viewer().props.pagesPerRow, 5);
  assert.equal(viewer().props.onPagesPerRowCommit, undefined);

  tree = render({ ...webProps, viewerRole: 'owner' });
  assert.equal(typeof viewer().props.onPagesPerRowCommit, 'function');
  assert.equal(viewer().props.savingPageLayout, true);
  tree = render({ ...webProps, sharedReadOnly: true });
  assert.equal(typeof viewer().props.onPagesPerRowChange, 'function', 'The shared desktop bar permits local density changes');
  assert.equal(viewer().props.onPagesPerRowCommit, undefined, 'Public readers never persist creator settings');
  typographyRead = {};
  const singlePageProps = { ...webProps, profile: { ...props.profile, projects: [
    { ...props.profile.projects[0], pageCount: 1 }, props.profile.projects[1],
  ] } };
  tree = render(singlePageProps);
  tree = render(singlePageProps);
  assert.equal(viewer().props.pagesPerRow, 1, 'Single-page work starts at full width');
  viewer().props.onPagesPerRowChange(2);
  tree = render(singlePageProps);
  assert.equal(viewer().props.desktopMediaColumns, 2);

  currentRoute = { kind: 'category', profileId: 'owner', categoryId: 'portal' };
  tree = render({ ...props, activeProjectId: null, isIndexCollapsed: false });
  assert.deepEqual(selections.at(-1), ['work', true], 'WEB retains its saved-order first-project selection');
  assert.equal(selections.length, selectionCount + 1);
  currentRoute = { kind: 'project', profileId: 'owner', categoryId: 'portal', projectId: 'work' };
  tree = render({ ...props, isIndexCollapsed: false });
  tree = render({ ...props, isIndexCollapsed: false, readerLoading: true });
  assert.ok(withProp(tree, 'data-project-index-panel'), 'Uncached WEB media keeps its project index mounted');
  assert.ok(withProp(tree, 'data-project-reader-loading'));
  assert.equal(withProp(tree, 'data-project-reader-loading').props.role, 'status');
  assert.ok(nodes(withProp(tree, 'data-project-reader-loading')).some(node => node.props.className === 'premium-media-loading-mark'), 'Only the existing system loading glyph appears inside the pending reader');
  assert.equal(nodes(tree).find(node => node.type === Viewer), undefined, 'Pending WEB media never shows a previous project');
  presentation = 'mobile';
  tree = render({ ...props, isIndexCollapsed: false, readerLoading: true });
  assert.equal(withProp(tree, 'data-project-reader-loading'), undefined, 'The WEB pending-reader contract cannot change MOBILE');
  assert.ok(nodes(tree).find(node => node.type === Viewer));
  presentation = 'web';
  tree = render({ ...props, isIndexCollapsed: false });
  assert.ok(nodes(tree).find(node => node.type === Viewer), 'Resolved WEB media returns in the existing workspace');
  // A WEB query must never become an invisible MOBILE filter after resizing.
  for (const query of ['needle', 'no-matching-project']) {
    const search = nodes(tree).find(node => node.props.type === 'search');
    search.props.onChange({ target: { value: query } });
    tree = render({ ...props, isIndexCollapsed: false });
    const expected = query === 'needle' ? ['second'] : [];
    assert.deepEqual(Array.from(nodes(tree).find(node => node.type === Index).props.projects, project => project.id), expected);
    presentation = 'mobile'; workspaceWidth = 390;
    tree = render(props);
    nodes(tree).find(node => node.type === Viewer).props.mobileNavigation.onOpenIndex();
    tree = render(props);
    toolbarProps().onSort('saved'); tree = render(props);
    assert.deepEqual(Array.from(index().projects, project => project.id), ['work', 'second']);
    assert.equal(index().mobileReorderDisabled, false);
    assert.equal(nodes(tree).find(node => node.props.type === 'search'), undefined);
    assert.equal(nodes(tree).find(node => node.type === 'p' && React.Children.toArray(node.props.children).some(child => typeof child === 'string' && child.includes('matches'))), undefined);
    presentation = 'web'; workspaceWidth = 1200;
    tree = render({ ...props, isIndexCollapsed: false });
    assert.equal(nodes(tree).find(node => node.props.type === 'search').props.value, query);
    assert.deepEqual(Array.from(nodes(tree).find(node => node.type === Index).props.projects, project => project.id), expected);
  }

  await t.test('empty WEB portals retain their existing project-list opener outside the new viewer layout', () => {
    const writes = [];
    const desktopPanels = { overlay: true, activePanel: null, sidebarOpen: false, onSidebarToggle() {}, onPanelChange: panel => writes.push(['overlay', panel]) };
    let collapsed = true;
    const emptyProps = { ...props, profile: { ...props.profile, projects: [] }, activeProjectId: null,
      desktopPanels, onIndexCollapsedChange: value => { collapsed = value; writes.push(['index', value]); } };
    let emptyTree = render({ ...emptyProps, isIndexCollapsed: collapsed });
    assert.equal(emptyTree.props['data-project-workspace'], undefined);
    assert.equal(withProp(emptyTree, 'data-project-index-panel').props.style.width, '64px');
    assert.equal(nodes(emptyTree).some(node => node.type === Viewer), false);
    button(emptyTree, 'Expand project list').props.onClick();
    emptyTree = render({ ...emptyProps, isIndexCollapsed: collapsed });
    assert.equal(withProp(emptyTree, 'data-project-index-panel').props['data-collapsed'], false);
    assert.equal(withProp(emptyTree, 'data-project-index-panel').props.style.width, '315px');
    assert.deepEqual(writes, [['index', false]], 'The legacy opener changes the saved index choice, without an overlay');
    const publicTree = render({ ...props, desktopPanels, sharedReadOnly: true, isIndexCollapsed: true });
    assert.equal(publicTree.props['data-project-workspace'], undefined);
    assert.equal(nodes(publicTree).find(node => node.type === Viewer).props.desktopWorkspaceControls, undefined);
    assert.ok(button(publicTree, 'Expand project list'), 'Public readers preserve their existing index opener');
  });

  await t.test('pending WEB viewer keeps a visible disabled details control until media is ready', () => {
    const panels = { overlay: true, activePanel: null, sidebarOpen: false, onSidebarToggle() {}, onPanelChange() { assert.fail('Pending media must not open an unmounted details modal'); } };
    const pendingProps = { ...props, isIndexCollapsed: true, readerLoading: true, desktopPanels: panels };
    const pending = render(pendingProps), loading = withProp(pending, 'data-project-reader-loading');
    const bar = nodes(loading).find(node => node.type.name === 'DesktopProjectPageBar' || node.props.workspaceControls && node.props.title === 'Alpha');
    assert.ok(bar, 'Loading preserves the project reading header');
    assert.equal(bar.props.title, 'Alpha');
    const details = nodes(bar.props.detailsControl).find(node => node.type === 'button');
    assert.equal(details.type, 'button'); assert.equal(details.props.disabled, true);
    assert.equal(details.props['aria-label'], 'Show details'); assert.equal(details.props.title, 'Show details');
    assert.equal(details.props['aria-expanded'], false);
    assert.equal(withProp(pending, 'data-workspace-panel-backdrop'), undefined);
    assert.equal(indexModalCalls.at(-1).open, false);
    const ready = render({ ...pendingProps, readerLoading: false });
    assert.equal(withProp(ready, 'data-project-reader-loading'), undefined);
    const media = nodes(ready).find(node => node.type === Viewer);
    assert.ok(media); assert.equal(typeof media.props.desktopWorkspaceControls.onProjectsToggle, 'function');
    const publicPending = render({ ...pendingProps, sharedReadOnly: true });
    const publicBar = nodes(withProp(publicPending, 'data-project-reader-loading')).find(node => node.props.title === 'Alpha');
    assert.equal(publicBar.props.workspaceControls, undefined);
    assert.equal(publicBar.props.detailsControl, undefined, 'The loading control belongs only to the in-app header');
    tree = render(webProps);
  });

  await t.test('desktop Add opens an anchored menu with the permitted portal actions', async () => {
    const owner = { ...portalProps, activeProjectId: 'work', isIndexCollapsed: false };
    const addButton = tree => button(tree, 'Add to Portal');
    const addMenu = tree => nodes(tree).find(node => node.type === desktopAddMenu);
    const previousCount = creations.length;
    const openMenu = () => {
      const trigger = addButton(render(owner));
      assert.equal(trigger.props['aria-haspopup'], 'menu');
      assert.equal(trigger.props['aria-expanded'], false);
      trigger.props.onClick();
      const opened = render(owner);
      const menu = addMenu(opened);
      assert.ok(menu);
      assert.equal(addButton(opened).props['aria-controls'], menu.props.id);
      assert.equal(addButton(opened).props['aria-expanded'], true);
      assert.equal(addButton(opened).ref, menu.props.triggerRef);
      assert.equal(nodes(opened).some(node => node.type === addChoices), false);
      return menu;
    };
    openMenu();
    addButton(render(owner)).props.onClick();
    assert.equal(addMenu(render(owner)), undefined);
    const menu = openMenu();
    const choices = menu.props.model.groups[0];
    assert.deepEqual(Array.from(choices, action => action.label), ['New project', 'New sub-portal']);
    menu.props.onAction(choices[0]);
    assert.equal(addMenu(render(owner)), undefined);
    const reopened = openMenu();
    reopened.props.onAction(reopened.props.model.groups[0][1]);
    const editing = render(owner);
    assert.equal(addMenu(editing), undefined);
    await nodes(editing).find(node => node.type === subPortalEditor).props.onCreate('Print', 'shapes');
    assert.deepEqual(creations.slice(previousCount), ['project', ['Print', 'shapes', 'portal']]);
    assert.equal(addButton(render({ ...owner, viewerRole: 'visitor' })), undefined);
    const direct = button(render({ ...owner, categoryManagement: undefined }), 'Add a new project to Portal');
    assert.equal(direct.props['aria-haspopup'], undefined);
    direct.props.onClick();
    assert.equal(creations.at(-1), 'project');
  });
  await t.test('collapsed project panels retain the remembered details width for opened-page comments without reserving overview space', () => {
    presentation = 'web'; workspaceWidth = 1536;
    const desktopPanels = { overlay: false, sidebarOpen: false, activePanel: null, onSidebarToggle() {}, onPanelChange() {} };
    for (const remembered of [304, 410]) {
      rememberedResponseWidth = remembered;
      const closed = render({ ...props, activeProjectId: 'work', isIndexCollapsed: true, isEngagementOpen: false, desktopPanels });
      const pageViewer = nodes(closed).find(node => node.type === Viewer);
      assert.equal(pageViewer.props.isRailOpen, false);
      assert.equal(withProp(closed, 'data-project-index-panel').props.style.width, '0px', 'Closed navigation consumes no page width');
      assert.equal(pageViewer.props.responseRailWidth.width, remembered,
        'A separately opened page-comment panel receives its usable stored width even when the project details allocation is zero');
    }
    rememberedResponseWidth = 315;
  });
  await t.test('left owner controls require the current confirmed session and public navigation stays view-only', () => {
    presentation = 'web';
    const ownerProps = { ...props, viewerRole: 'owner', isIndexCollapsed: false, canShareCategory: true };
    for (const state of [
      { phase: 'initializing', isInitializing: true, viewerProfileId: 'owner' },
      { phase: 'authenticated', isInitializing: false, viewerProfileId: 'another-owner' },
      { phase: 'unauthenticated', isInitializing: false, isAuthenticated: false, viewerProfileId: null },
      { phase: 'signing-out', isInitializing: false, isAuthenticated: true, viewerProfileId: 'owner' },
    ]) {
      Object.assign(categoryAuth, { phase: 'authenticated', isAuthenticated: true, isInitializing: false, viewerProfileId: 'owner' }, state);
      const tree = render(ownerProps), index = nodes(tree).find(node => node.type === Index);
      assert.equal(index.props.isOwner, false); assert.equal(index.props.onEdit, undefined); assert.equal(index.props.onDelete, undefined);
      assert.equal(button(tree, 'Add to Portal'), undefined);
      assert.equal(nodes(tree).some(node => node.type === PortalCopy), false);
    }
    Object.assign(categoryAuth, { phase: 'authenticated', isAuthenticated: true, isInitializing: false, viewerProfileId: 'owner' });
    const ownerTree = render(ownerProps);
    assert.equal(nodes(ownerTree).find(node => node.type === Index).props.isOwner, true);
    assert.equal(nodes(ownerTree).some(node => node.type === PortalCopy), true);
    const publicTree = render({ ...ownerProps, sharedReadOnly: true });
    const publicIndex = nodes(publicTree).find(node => node.type === Index);
    assert.equal(publicIndex.props.isOwner, false); assert.equal(publicIndex.props.onEdit, undefined);
    assert.equal(nodes(publicTree).some(node => node.type === PortalCopy), true, 'Public copy control retains its existing caller contract');
    assert.equal(nodes(publicTree).find(node => node.type === Viewer)?.props.isOwner, false);
  });
});

test('direct public-project Back remains public; existing browser history takes priority', () => {
  const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const fn = source.match(/function returnFromPortal\(\) \{[\s\S]*?\n  \}/)[0];
  for (const idx of [0, 2]) {
    const calls = [];
    const back = vm.runInNewContext(`(${fn})`, { window: { history: { state: { idx } } },
      isSharedRoute: true, viewedProfileId: 'creator', isOwnerMode: false, activeCategory: null,
      nav: { back: () => calls.push('back'), to: (...args) => calls.push(args) },
      buildPath: (kind, values) => `${kind}/${values?.profileId ?? ''}` });
    back();
    assert.deepEqual(calls, idx === 2 ? ['back'] : [['sharedProfile/creator', true]]);
  }
});


test('Back to portals targets the viewed creator collection rather than previous projects', () => {
  const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const fn = source.match(/function returnToPortalCollection\(\) \{[\s\S]*?\n  \}/)[0];
  for (const [isSharedRoute, isOwnerMode, expected] of [
    [false, true, 'portals/'], [false, false, 'profile/creator?view=portals'], [true, false, 'sharedProfile/creator'],
  ]) {
    const calls = [];
    const go = vm.runInNewContext(`(${fn})`, { presentation: 'mobile', activeCategoryId: 'art', activeCategory: null, returnToMobilePortalCollection: () => false,
      isSharedRoute, isOwnerMode, viewedProfileId: 'creator',
      nav: { to: (...args) => calls.push(args), back: () => assert.fail('Must not revisit a project') },
      buildPath: (kind, values) => `${kind}/${values?.profileId ?? ''}` });
    go();
    assert.deepEqual(calls, [[expected, true]]);
  }
});


test('main and public mobile image progress follow the same page context while WEB remains unchanged', () => {
  const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
  const media = tree => nodes(tree).find(node => node.type === AttachmentRenderer);
  for (const readOnlyShare of [false, true]) {
    const h = harness({ mediaKind: 'image', readOnlyShare }); let tree = h.render();
    assert.equal(counter(tree).props.readingMode, false); assert.equal(counter(tree).props.showProgress, true);
    assert.equal(counter(tree).props.segmentedProgress, undefined);
    assert.equal(counter(tree).props.onSelectPage, undefined, 'image previews keep their existing scroll handler');
    for (const current of [1, 2, 1]) {
      counter(tree).props.onPositionChange({ scope: counter(tree).props.scope, current, total: 2 });
      tree = h.render();
      const context = nodes(tree).find(node => node.type === 'mobile-page-context').props.value;
      assert.equal(context.attachmentId, h.attachments[current - 1].id); assert.equal(context.pageIndex, current - 1);
    }
    media(tree).props.onFocusModeChange(true); assert.equal(counter(h.render()).props.showProgress, false);
    media(tree).props.onFocusModeChange(false); assert.equal(counter(h.render()).props.showProgress, true);
    assert.equal(counter(harness({ mediaKind: 'image', mobile: false, readOnlyShare }).render()), undefined);
  }
  for (const mediaKind of ['video', 'audio']) assert.equal(counter(harness({ mediaKind, readOnlyShare: true }).render())?.props.readingMode ?? false, false);
});


test('mobile content bar retains portal, information and creator navigation for ordinary and shared readers', () => {
  for (const readOnlyShare of [false, true]) for (const signedIn of [true, false]) {
    const h = harness({readOnlyShare,signedIn});
    const tree = h.render({creator:{id:'creator-id',name:'Creator',avatar:''}});
    const bar = nodes(tree).find(node => node.props.className === 'mobile-content-action-bar');
    const controls = React.Children.toArray(bar.props.children);
    assert.equal(controls[0].props['aria-label'], 'Open portal');
    assert.equal(controls.length, 3);
    assert.equal(controls[1].props['aria-label'], 'Show project information');
    assert.equal(controls[1].props['aria-expanded'], false); assert.equal(controls[1].props['aria-controls'], 'mobile-project-popup');
    const glyph = React.Children.toArray(controls[1].props.children).find(child => child.props?.className === 'reader-info-glyph');
    assert.equal(glyph.props.children, 'i');
    assert.equal(glyph.props['aria-hidden'], 'true');
    assert.equal(controls[2].props['aria-label'], 'View Creator profile');
    controls[0].props.onClick();
    assert.equal(withProp(h.render(), 'data-mobile-combined-rail').props['data-mobile-combined-rail'], '');
    controls[2].props.onClick();
    assert.equal(h.navigationCalls.at(-1), `${readOnlyShare ? 'sharedProfile' : 'profile'}:creator-id`);
  }
});

test('public reader: mobile reader restores density independently for each project and document', () => {
  const h = harness({ mediaKind: 'document' , readOnlyShare: true });
  h.viewerMemory.set('shared:project:project:density:first', { pagesPerRow: 13 });
  h.viewerMemory.set('shared:project:other:density:first', { pagesPerRow: 2 });
  const counter = tree => nodes(tree).find(node => node.type === MobileProjectPageCounter);
  const render = overrides => h.render({ onPagesPerRowChange() {}, ...overrides });
  assert.equal(counter(render()).props.density.value, 13, 'the mobile range restores its maximum instead of clamping to the desktop maximum');
  counter(render()).props.density.onChange(12);
  assert.equal(h.viewerMemory.get('shared:project:project:density:first').pagesPerRow, 12);
  assert.equal(counter(render({ projectId: 'other' })).props.density.value, 2);
  assert.equal(counter(render()).props.density.value, 12);
});

test('project information opens directly and dismissal preserves the selected attachment without an options handoff', () => {
 const h=harness();
 button(h.render(),'second, Video').props.onClick();
 button(h.render(),'Show project description').props.onClick();
 nodes(h.render()).find(node=>node.type===FollowContentInfoPopup).props.onClose();
 assert.equal(h.optionCalls.length,0);
 assert.equal(nodes(h.render()).some(node=>node.type===FollowContentInfoPopup),false);
 h.screenActions.at(-1).onOpen();
 const info=nodes(h.render()).find(node=>node.type===FollowContentInfoPopup);
 assert.ok(info);assert.equal(info.props.onOptions,undefined,'The information card cannot open the retired generic options screen');
 info.props.onClose();
 const tree=h.render();
 assert.equal(nodes(tree).some(node=>node.type===FollowContentInfoPopup),false);
 assert.equal(h.optionCalls.length,0);
 assert.equal(nodes(tree).find(node=>node.type===AttachmentRenderer).props.attachment.id,'second');
});

test('owner and visitor readers retain portal, information and creator actions', () => {
 const h=harness({mediaKind:'image',auth:{viewerProfileId:'creator-id'}});
 const props={isOwner:true,creator:{id:'creator-id',name:'Creator',avatar:''}};
 let tree=h.render(props);
 const controls=nodes(tree).find(n=>n.props.className==='mobile-content-action-bar'); assert.ok(controls); assert.equal(nodes(controls).filter(n=>n.type==='button').length,3);
 const screen=h.screenActions.at(-1); assert.equal(typeof screen.onOpen,'function');
 const actions=[...screen.model.primary,...screen.model.groups.flat()];
 for(const id of ['list','projectInfo','viewProfile'])assert.ok(actions.some(a=>a.id===id));
 actions.find(a=>a.id==='list').run();assert.ok(withProp(h.render(props),'data-project-index-panel'));
 const info=harness({mediaKind:'image',auth:{viewerProfileId:'creator-id'}});info.render(props);info.screenActions.at(-1).model.groups.flat().find(a=>a.id==='projectInfo').run();
 assert.ok(nodes(info.render(props)).some(n=>n.type===FollowContentInfoPopup));
 actions.find(a=>a.id==='viewProfile').run();assert.equal(h.navigationCalls.at(-1),'profile:creator-id');
 const visitor=harness({mediaKind:'image',readOnlyShare:true});const publicTree=visitor.render(props);
 assert.ok(nodes(publicTree).some(n=>n.props.className==='mobile-content-action-bar'));
 assert.equal(typeof visitor.screenActions.at(-1).onOpen,'function');
});

test('owner information preserves editing, reading, presentation, export and deletion through canonical actions',()=>{
 for(const command of ['edit','delete']){
  const calls=[],h=harness({mediaKind:'image',auth:{viewerProfileId:'creator-id'}}),props={isOwner:true,creator:{id:'creator-id',name:'Creator',avatar:''},
   descriptionEditor:{open:id=>calls.push(['edit',id])},onDeleteProject:()=>calls.push(['delete'])};
  h.render(props);h.screenActions.at(-1).onOpen();
  const info=nodes(h.render(props)).find(node=>node.type===FollowContentInfoPopup);
  assert.ok(info);assert.equal(info.props.onOptions,undefined);
  assert.equal(info.props.optionsContent.type,ProjectPopupOwnerActions);
  const controls=info.props.optionsContent.props;
  assert.equal(controls.onOptions,undefined);
  const buttons=nodes(ProjectPopupOwnerActions(controls)).filter(node=>node.type==='button');
  assert.deepEqual(buttons.map(node=>node.props.children),['Edit project','Reads','Start here','Then / Now','Export project','Delete project']);
  assert.equal(buttons[0].props['data-destructive'],undefined);assert.equal(buttons.at(-1).props['data-destructive'],true);
  const label=command==='edit'?'Edit project':'Delete project';
  buttons.find(node=>node.props.children===label).props.onClick();
  assert.deepEqual(calls,command==='edit'?[['edit','project']]:[['delete']]);
  assert.equal(nodes(h.render(props)).some(node=>node.type===FollowContentInfoPopup),command==='edit', 'Editing keeps Details mounted for return; deletion dismisses before confirmation');
  assert.equal(h.optionCalls.length,0);
 }
 const visitor=harness({readOnlyShare:true,mediaKind:'image'});
 visitor.render({isOwner:false,descriptionEditor:{open(){assert.fail('Visitor cannot edit');}},onDeleteProject(){assert.fail('Visitor cannot delete');}});
 visitor.screenActions.at(-1).onOpen();
 const popup=nodes(visitor.render()).find(node=>node.type===FollowContentInfoPopup);
 assert.equal(popup.props.onOptions,undefined);assert.equal(popup.props.optionsContent,undefined);
});

test('in-app page readers use temporary grid columns without sliders or authored-layout writes', () => {
  for (const mobile of [false, true]) for (const mediaKind of ['image', 'document']) {
    const h = harness({ mobile, mediaKind, lifecycle: true });
    const authored = [];
    h.viewerMemory.set('workspace:project:project:density:images', { pagesPerRow: 13 });
    h.viewerMemory.set('workspace:project:project:density:first', { pagesPerRow: 12 });
    const props = { pageCount: 80, pagesPerRow: 9, desktopMediaColumns: 9, isOwner: true,
      onPagesPerRowChange: value => authored.push(['draft', value]),
      onPagesPerRowCommit: value => authored.push(['save', value]) };
    let tree = h.commitFocusedPage(false, props);
    let stage = withProp(tree, 'data-project-stage');
    assert.equal(stage.props['data-in-app-page-grid'], '');
    assert.equal(stage.props.role, 'region'); assert.equal(stage.props.tabIndex, 0);
    assert.ok(stage.props['aria-describedby'], 'Grid gestures have a keyboard-readable instruction');
    assert.match(nodes(stage).find(node => node.props.className === 'sr-only').props.children, /plus or minus/);
    assert.equal(withProp(tree, 'data-pages-per-row-slider'), undefined);
    assert.equal(nodes(tree).find(node => node.type === MobileProjectPageCounter)?.props.density, undefined);
    assert.equal(h.inAppGridCalls.at(-1).enabled, true);
    assert.equal(h.inAppGridCalls.at(-1).projectId, 'project');
    assert.equal(h.inAppGridCalls.at(-1).surfaceRef, stage.ref);
    assert.equal(stage.props.style['--in-app-page-columns'], h.inAppGridState.columns,
      'Authored nine-column design cannot replace the temporary reader grid');
    const renderers = readingParts(tree).map(part => part.renderer);
    if (!renderers.length) renderers.push(nodes(tree).find(node => node.type === AttachmentRenderer).props);
    assert.ok(renderers.every(renderer => renderer.inAppPageGrid === true));
    h.inAppGridState.columns = 2;
    tree = h.commitFocusedPage(false, props);
    assert.equal(withProp(tree, 'data-project-stage').props.style['--in-app-page-columns'], 2);
    assert.deepEqual(authored, [], 'A view reflow must not draft or persist the creator design');
    assert.deepEqual(h.memoryWrites.filter(([key]) => key.includes(':density:')), [], 'The temporary grid must not write the legacy persisted density');
    tree = h.commitFocusedPage(true, props);
    assert.equal(h.inAppGridCalls.at(-1).focused, true);
    assert.equal(withProp(tree, 'data-project-stage').props['data-in-app-page-grid'], undefined, 'Focused page zoom owns the surface');
    h.unmount();
  }
});

test('the page grid stays private while direct links retain the intended private and public readers', () => {
  for (const mobile of [false, true]) {
    const shared = harness({ mobile, mediaKind: 'image', readOnlyShare: true });
    shared.inAppGridState.columns = 6;
    const tree = shared.render({ pagesPerRow: 4, onPagesPerRowChange() {} });
    assert.equal(shared.inAppGridCalls.at(-1).enabled, false);
    assert.equal(withProp(tree, 'data-project-stage').props['data-in-app-page-grid'], undefined);
    const renderers = readingParts(tree).map(part => part.renderer);
    if (!renderers.length) renderers.push(nodes(tree).find(node => node.type === AttachmentRenderer).props);
    assert.ok(renderers.every(renderer => renderer.inAppPageGrid === false));
    if (mobile) assert.equal(nodes(tree).find(node => node.type === MobileProjectPageCounter).props.density.value, 1);
    else assert.equal(withProp(tree, 'data-pages-per-row-slider').props.value, 4, 'The public page bar retains its existing density control');
    for (const mediaKind of ['audio', 'video', 'model3d']) {
      const media = harness({ mobile, mediaKind });
      assert.equal(withProp(media.render(), 'data-project-stage').props['data-in-app-page-grid'], undefined);
      assert.equal(media.inAppGridCalls.at(-1).enabled, false);
    }
    const linked = harness({ mobile, mediaKind: 'image', search: '?media=first&page=2&view=page' });
    assert.equal(withProp(linked.render(), 'data-project-stage').props['data-in-app-page-grid'], '');
    assert.equal(linked.inAppGridCalls.at(-1).enabled, true, 'Private direct-page links use the shared grid and opened-page controller');
    const publicLink = harness({ mobile, readOnlyShare: true, mediaKind: 'image', search: '?media=first&page=2&view=page' });
    assert.equal(withProp(publicLink.render(), 'data-project-stage').props['data-in-app-page-grid'], undefined);
    assert.equal(publicLink.inAppGridCalls.at(-1).enabled, false, 'Public single-page citation links retain their existing renderer');
  }
});

test('legacy desktop density callbacks are unreachable from an enabled in-app grid', () => {
  const source = readFileSync(new URL('../src/components/media/ProjectMediaViewer.tsx', import.meta.url), 'utf8');
  const file = ts.createSourceFile('ProjectMediaViewer.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let densityEffect;
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect'
      && node.arguments[0]?.getText(file).includes('const handleDensityWheel')) densityEffect = node.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(file); assert.ok(densityEffect);
  const guard = densityEffect.body.statements.find(node => ts.isIfStatement(node));
  assert.ok(guard); assert.match(guard.thenStatement.getText(file), /return undefined/);
  const state = { surface: {}, hasPageLayout: true, onPagesPerRowChange() {}, isImmersive: false, isVerticalReading: false };
  const guarded = grid => vm.runInNewContext(guard.expression.getText(file), { ...state, inAppPageGrid: grid });
  assert.equal(guarded(true), true, 'The in-app grid cannot install the old authoring gesture handler');
  assert.equal(guarded(false), false, 'The public/legacy path remains reachable');
});

test('in-app PDFs use a resolved single-page total even when attachment metadata is missing', () => {
  for (const mobile of [false, true]) for (const metadata of [undefined, { pageCount: 1 }]) {
    const h = harness({ mobile, mediaKind: 'document' });
    const attachment = { ...h.attachments[0], metadata };
    const tree = h.render({ attachments: [attachment], pageCount: 1, pagesPerRow: 3, desktopMediaColumns: 3,
      resolvedDocumentPageCounts: { [attachment.id]: 1 } });
    assert.equal(h.inAppGridCalls.at(-1).enabled, false, 'One resolved PDF page does not enable multi-page density');
    assert.equal(withProp(tree, 'data-project-stage').props.style['--in-app-page-columns'], 1);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.imageColumns, 1);
    assert.equal(nodes(tree).find(node => node.type === MobileProjectPageCounter)?.props.density, undefined);
    if (!mobile) assert.equal(withProp(tree, 'data-desktop-media-preview').props.style.width, undefined,
      'The old authored-density preview clamp cannot shrink the in-app PDF');
  }
});

test('a single in-app image fills its overview independently of a previous authored desktop density', () => {
  const h = harness({ mobile: false, mediaKind: 'image' });
  const attachment = h.attachments[0];
  for (const density of [2, 3, 9]) {
    const tree = h.render({ attachments: [attachment], pageCount: 1, pagesPerRow: density, desktopMediaColumns: density });
    assert.equal(h.inAppGridCalls.at(-1).enabled, false);
    assert.equal(withProp(tree, 'data-project-stage').props.style['--in-app-page-columns'], 1);
    assert.equal(withProp(tree, 'data-desktop-media-preview').props.style.width, undefined);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.imageColumns, 1);
    assert.equal(withProp(tree, 'data-pages-per-row-slider'), undefined);
  }
});

test('public single-page previews preserve legacy density markers and width clamps after a PDF total resolves', () => {
  for (const mediaKind of ['image', 'document']) {
    const h = harness({ mobile: false, mediaKind, readOnlyShare: true });
    const attachment = h.attachments[0];
    const props = { attachments: [attachment], pageCount: 1, pagesPerRow: 3, desktopMediaColumns: 2, onPagesPerRowChange() {} };
    const before = h.render(props);
    const after = h.render({ ...props, resolvedDocumentPageCounts: { [attachment.id]: 1 } });
    for (const tree of [before, after]) {
      assert.equal(h.inAppGridCalls.at(-1).enabled, false);
      const stage = withProp(tree, 'data-project-stage');
      assert.equal(stage.props['data-in-app-page-grid'], undefined);
      assert.equal(stage.props['data-desktop-page-density'], mediaKind === 'document' ? 3 : undefined,
        'Resolving the total does not alter the public reader density contract');
      assert.match(withProp(tree, 'data-desktop-media-preview').props.style.width, /50%/);
      assert.equal(withProp(tree, 'data-pages-per-row-slider').props.value, 3);
    }
  }
});

test('in-app continuous projects and image groups retain one overview scroll-memory scope', () => {
  for (const mobile of [false, true]) {
    const projectScopes = [];
    for (const selected of ['first', 'second']) {
      const h = harness({ mobile, mediaKind: 'image' });
      const attachments = mixedCoverPdf(h.attachments);
      h.viewerMemory.set('workspace:project:project', { activeAttachmentId: selected });
      let tree = h.render({ attachments });
      assert.equal(readingParts(tree).length, 2);
      const call = h.readingScroll.at(-1);
      assert.equal(call[0], true);
      projectScopes.push(call[2]);
      h.inAppGridState.columns = 2;
      tree = h.render({ attachments });
      assert.equal(h.readingScroll.at(-1)[2], call[2], 'A density change retains the continuous project position');
      assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
    }
    assert.equal(projectScopes[0], projectScopes[1], 'The selected image or PDF cannot split one ordered project into separate positions');
    assert.match(projectScopes[0], /:grid:ordered$/);
    const imageScopes = [];
    for (const selected of ['first', 'second']) {
      const h = harness({ mobile, mediaKind: 'image' });
      h.attachments.push({ id: 'audio', kind: 'audio', displayName: 'Track', typeLabel: 'Audio' });
      h.viewerMemory.set('workspace:project:project', { activeAttachmentId: selected });
      const tree = h.render();
      assert.equal(readingParts(tree).length, 0);
      const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
      assert.equal(renderer.props.attachment.id, selected);
      assert.equal(renderer.props.imagePages.length, 2);
      assert.equal(h.readingScroll.at(-1)[0], true);
      imageScopes.push(h.readingScroll.at(-1)[2]);
    }
    assert.equal(imageScopes[0], imageScopes[1], 'Images form one shared group even when a non-page file keeps the file switcher');
    assert.match(imageScopes[0], /:grid:images$/);
    assert.notEqual(imageScopes[0], projectScopes[0]);
  }
});

test('individually switched PDFs keep distinct overview positions inside a project with non-page files', () => {
  for (const mobile of [false, true]) {
    const h = harness({ mobile, mediaKind: 'document' });
    const attachments = [
      { id: 'report-a', kind: 'document', displayName: 'Report A', typeLabel: 'PDF', order: 0, metadata: { pageCount: 80 } },
      { id: 'report-b', kind: 'document', displayName: 'Report B', typeLabel: 'PDF', order: 1, metadata: { pageCount: 120 } },
      { id: 'audio', kind: 'audio', displayName: 'Track', typeLabel: 'Audio', order: 2 },
    ];
    const props = { attachments };
    const selected = tree => nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id;
    const selectFile = (tree, index) => nodes(withProp(tree, 'data-project-file-strip')).filter(node => node.type === 'button')[index].props.onClick();
    let tree = h.render(props);
    assert.equal(selected(tree), 'report-a'); assert.equal(h.readingScroll.at(-1)[0], true);
    const first = h.readingScroll.at(-1)[2];
    selectFile(tree, 1); tree = h.render(props);
    assert.equal(selected(tree), 'report-b'); assert.equal(h.readingScroll.at(-1)[0], true);
    const second = h.readingScroll.at(-1)[2];
    assert.notEqual(second, first, 'Returning from one PDF cannot read the other PDF overview position');
    selectFile(tree, 2); tree = h.render(props);
    assert.equal(selected(tree), 'audio'); assert.equal(h.readingScroll.at(-1)[0], false, 'The audio renderer does not own a page-grid position');
    selectFile(tree, 0); tree = h.render(props);
    assert.equal(selected(tree), 'report-a'); assert.equal(h.readingScroll.at(-1)[2], first);
    tree = h.render({ ...props, projectId: 'another-project' });
    assert.equal(selected(tree), 'report-a');
    assert.notEqual(h.readingScroll.at(-1)[2], first, 'The same attachment label in another project remains isolated');
  }
});

test('private Details receive exact aggregate comments only when project and page totals are resolved', () => {
  const h = harness({ mobile: false, comments: { phase: 'ready', totalCount: 5 }, pageComments: { totalCount: 3 } });
  const props = { isRailOpen: true };
  const content = () => detailsContent(h.render(props));
  let tabs = content();
  assert.equal(tabs.type, ProjectDetailsTabs); assert.equal(tabs.props.commentCount, 8);
  assert.equal(tabs.props.comments, h.comments); assert.equal(tabs.props.countPending, false);
  h.pageComments.totalCount = null; h.pageComments.phase = 'loading';
  tabs = content(); assert.equal(tabs.props.commentCount, null); assert.equal(tabs.props.countPending, true);
  h.pageComments.phase = 'error'; h.pageComments.error = 'Fictional page conversation failure';
  tabs = content(); assert.equal(tabs.props.commentCount, null);
  assert.equal(tabs.props.pageComments, h.pageComments);
  assert.equal(tabs.props.pageComments.error, 'Fictional page conversation failure');
  tabs.props.pageComments.reload(); assert.deepEqual(h.pageCommentReloads, ['reload']);
  h.pageComments.error = null; h.pageComments.phase = 'ready'; h.pageComments.totalCount = 3; h.comments.phase = 'loading';
  tabs = content(); assert.equal(tabs.props.commentCount, null); assert.equal(tabs.props.countPending, true);
  h.comments.phase = 'error'; tabs = content(); assert.equal(tabs.props.commentCount, null);
  h.comments.phase = 'ready'; h.comments.totalCount = 0; h.pageComments.totalCount = 0;
  assert.equal(content().props.commentCount, 0, 'Known zero is distinct from an unknown/error total');
});

test('private Details keep parent tab state while closed and discard it across project or inactive-screen scope', () => {
  const h = harness({ mobile: false, lifecycle: true, mediaKind: 'image', comments: { phase: 'ready', totalCount: 2 } });
  h.pageCommentStates.set('project', { ...h.pageComments, totalCount: 7 });
  const props = { isRailOpen: true, desktopWorkspaceControls: { sidebarOpen: true, projectsOpen: true, onSidebarToggle() {}, onProjectsToggle() {} } };
  let tree = h.commitFocusedPage(false, props), tabs = detailsContent(tree);
  assert.equal(tabs.props.commentCount, 9); assert.equal(tabs.props.state.tab, 'about');
  tabs.props.state.select('comments'); tabs.props.state.positions.current.comments = 320; tabs.props.state.positions.current.about = 95;
  tree = h.commitFocusedPage(false, { ...props, isRailOpen: false });
  assert.equal(detailsContent(tree), undefined);
  tabs = detailsContent(h.commitFocusedPage(false, props));
  assert.equal(tabs.props.state.tab, 'comments'); assert.equal(tabs.props.state.positions.current.comments, 320);
  h.pageCommentStates.set('other-project', { ...h.pageComments, totalCount: null, phase: 'loading' });
  tabs = detailsContent(h.commitFocusedPage(false, { ...props, projectId: 'other-project' }));
  assert.equal(tabs.props.projectId, 'other-project'); assert.equal(tabs.props.commentCount, null);
  assert.equal(tabs.props.state.tab, 'about');
  assert.deepEqual(JSON.parse(JSON.stringify(tabs.props.state.positions.current)), { about: 0, comments: 0 });
  assert.equal(h.pageCommentCalls.at(-1), 'other-project');
  tabs.props.state.select('comments'); tabs.props.state.positions.current.comments = 90;
  h.setScreenActive(false); tabs = detailsContent(h.commitFocusedPage(false, { ...props, projectId: 'other-project' }));
  assert.equal(h.pageCommentCalls.at(-1), null, 'An outgoing screen must not keep the private page-conversation subscription');
  assert.equal(h.detailsTabCalls.at(-1).active, false); assert.equal(tabs.props.state.tab, 'about');
  assert.equal(tabs.props.state.positions.current.comments, 0);
  h.unmount();
});

test('Public Catalogue retains legacy information and never subscribes to the private page conversation', () => {
  for (const mobile of [false, true]) {
    const h = harness({ mobile, readOnlyShare: true, comments: { phase: 'ready', totalCount: 5 }, pageComments: { totalCount: 9 } });
    let tree = h.render({ isRailOpen: true });
    assert.equal(h.pageCommentCalls.at(-1), null);
    assert.ok(h.citationIds.every(id => id === null));
    assert.equal(nodes(tree).some(node => node.type === ProjectDetailsTabs), false);
    if (mobile) {
      button(tree, 'Show project information').props.onClick(); tree = h.render();
      const popup = nodes(tree).find(node => node.type === FollowContentInfoPopup);
      assert.equal(popup.props.detailsHeader, undefined); assert.equal(popup.props.detailsContent, undefined);
    } else assert.equal(detailsContent(tree).type, ProjectDetailsContent);
  }
});

test('private WEB and phone comment links target the saved image identity and consume only their own page request', () => {
  for (const mobile of [false, true]) {
    const h = harness({ mobile, mediaKind: 'image', comments: { phase: 'ready', totalCount: 0,
      composer: { body: 'Keep my unsent draft', isSubmitting: false } } });
    const attachments = h.attachments.map((attachment, order) => ({ ...attachment, order, sourceUrl: `/${attachment.id}.png` }));
    const props = { attachments, isRailOpen: true };
    if (mobile) button(h.render(props), 'Show project information').props.onClick();
    let tree = h.render(props);
    const tabs = mobile ? nodes(tree).find(node => node.type === FollowContentInfoPopup).props.detailsContent : detailsContent(tree);
    const reference = { attachmentId: 'second', pageIndex: 0 };
    assert.equal(tabs.props.resolvePage(reference).number, 2);
    tabs.props.onOpenPage({ attachmentId: 'deleted-file', pageIndex: 0 });
    assert.equal(nodes(h.render(props)).find(node => node.type === AttachmentRenderer).props.readerPageRequest, null);
    tabs.props.onOpenPage(reference); tree = h.render(props);
    assert.equal(h.pageHistoryActions.at(-1).action, 'open', 'Comment context opens through the same transient history owner');
    let renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    assert.equal(renderer.props.attachment.id, 'second');
    assert.deepEqual(JSON.parse(JSON.stringify(renderer.props.readerPageRequest)), { projectId: 'project', attachmentId: 'second', page: 2, sequence: 1 });
    if (mobile) assert.equal(nodes(tree).some(node => node.type === FollowContentInfoPopup), false, 'A phone page link dismisses its Details sheet');
    renderer.props.onReaderRequestHandled(999); tree = h.render(props);
    renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    assert.equal(renderer.props.readerPageRequest.sequence, 1, 'An older renderer cannot consume a different request');
    renderer.props.onReaderRequestHandled(1);
    assert.equal(nodes(h.render(props)).find(node => node.type === AttachmentRenderer).props.readerPageRequest, null);
    assert.equal(h.comments.composer.body, 'Keep my unsent draft');
  }
});

test('ordered comment page links show the combined ordinal but request the matching document-local page', () => {
  const h = harness({ mobile: false, mediaKind: 'image' });
  const attachments = mixedCoverPdf(h.attachments).map((attachment, order) => ({ ...attachment, order,
    metadata: attachment.kind === 'document' ? { pageCount: 5 } : undefined }));
  const props = { attachments, isRailOpen: true };
  const tabs = detailsContent(h.render(props)), reference = { attachmentId: 'second', pageIndex: 2 };
  assert.equal(tabs.props.resolvePage(reference).number, 4, 'The preceding cover participates in the visible page number');
  assert.equal(tabs.props.resolvePage(reference).requestPage, 3);
  assert.equal(tabs.props.documentFor('second'), null, 'No PDF handle is invented before its real preview reports readiness');
  tabs.props.onOpenPage(reference);
  assert.equal(h.pageHistoryActions.at(-1).target.page, 3);
  const part = nodes(h.render(props)).find(node => node.props.renderer?.attachment.id === 'second');
  assert.equal(part.props.renderer.readerPageRequest.page, 3); assert.equal(part.props.renderer.readerPageRequest.attachmentId, 'second');
  assert.equal(part.props.renderer.readerPageRequest.projectId, 'project');
});

test('private default renderers receive the shared frame while provider-free legacy public readers retain their existing opt-out', () => {
  for (const mobile of [false, true]) for (const readOnlyShare of [false, true]) {
    const h = harness({ mobile, readOnlyShare, mediaKind: 'image' });
    const tree = h.render({ projectTitle: 'Whole project' });
    const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
    const provider = nodes(tree).find(node => node.type === 'in-app-opened-page-context');
    assert.equal(renderer.props.openedPageTitle, readOnlyShare ? undefined : 'Whole project');
    assert.equal(provider.props.value === null, readOnlyShare);
    assert.equal(h.pageHistoryCalls.at(-1).enabled, !readOnlyShare);
    assert.equal(h.pageHistoryCalls.at(-1).active, true);
    assert.deepEqual(h.pageHistoryActions, [], 'Rendering the project itself does not create a page-history entry');
  }
});

test('the private controller uses canonical attachment indices while keeping combined page labels and file-local document requests', () => {
  const h = harness({ mobile: false, mediaKind: 'image' });
  const attachments = mixedCoverPdf(h.attachments).map((attachment, order) => ({ ...attachment, order,
    metadata: attachment.kind === 'document' ? { pageCount: 5 } : undefined }));
  attachments.push({ id: 'last-image', kind: 'image', sourceUrl: '/last.png', displayName: 'Last image', order: 2 });
  const props = { attachments };
  let tree = h.render(props), controller = nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
  const image = controller.target('last-image', 1), document = controller.target('second', 3);
  assert.deepEqual(JSON.parse(JSON.stringify(image)), { projectId: 'project', attachmentId: 'last-image', pageIndex: 1, label: 'Page 7', pageKind: 'image' });
  assert.deepEqual(JSON.parse(JSON.stringify(document)), { projectId: 'project', attachmentId: 'second', pageIndex: 2, label: 'Page 4', pageKind: 'document' });
  controller.report({}, { attachmentId: 'last-image', page: 1, onExit() {} }); h.render(props);
  assert.deepEqual(JSON.parse(JSON.stringify(h.pageHistoryCalls.at(-1).target)), { attachmentId: 'last-image', page: 2 });
  h.pageHistoryCalls.at(-1).onRequestOpen({ attachmentId: 'second', page: 3 }); tree = h.render(props);
  const requested = nodes(tree).find(node => node.props.renderer?.attachment.id === 'second').props.renderer.readerPageRequest;
  assert.equal(requested.attachmentId, 'second'); assert.equal(requested.page, 3);
  controller = nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
  assert.equal(controller.close, nodes(h.render(props)).find(node => node.type === 'in-app-opened-page-context').props.value.close,
    'Renderer transitions retain the project-level close owner');
});


const openedControllerOf = tree => nodes(tree).find(node => node.type === 'in-app-opened-page-context')?.props.value;

test('the private page-comment controller binds exact-page lifecycle, combined page label and canonical viewer on WEB and phone', () => {
  for (const mobile of [false, true]) {
    const h = harness({ mobile, mediaKind: 'image', auth: { viewerProfileId: 'viewer-profile', user: { id: 'account', displayName: 'Account fallback' } } });
    const attachments = mixedCoverPdf(h.attachments).map((attachment, order) => ({ ...attachment, order,
      metadata: attachment.kind === 'document' ? { pageCount: 5 } : undefined }));
    const page = { ...h.openedPageComments, totalCount: 137, composer: { body: 'Unsent page draft', isSubmitting: false },
      items: [{ id: 'exact-page-comment', body: 'Exact local page' }] };
    h.openedPageCommentStates.set('second:2', page);
    const props = { attachments, responseRailWidth: { width: 410 } };
    let tree = h.render(props), owner = openedControllerOf(tree);
    assert.equal(h.openedPageCommentCalls.at(-1).enabled, false, 'Overview does not request a page thread');
    owner.report({}, { attachmentId: 'second', page: 3, onExit() {} });
    tree = h.render(props); owner = openedControllerOf(tree);
    const target = owner.target('second', 3);
    assert.deepEqual(JSON.parse(JSON.stringify(h.openedPageCommentCalls.at(-1))), {
      projectId: 'project', target: { projectId: 'project', attachmentId: 'second', pageIndex: 2, label: 'Page 4', pageKind: 'document' }, enabled: true,
    });
    assert.equal(owner.comments.width, 410); assert.equal(owner.comments.open, false);
    assert.equal(owner.comments.count(target), 137);
    assert.equal(owner.comments.count(owner.target('first', 1)), null, 'A neighbouring target never receives the current count');
    const mismatched = owner.comments.render(owner.target('first', 1));
    assert.equal(mismatched.props.lifecycle, null, 'An outgoing frame never displays another page’s comments');
    owner.comments.show(); tree = h.render(props); owner = openedControllerOf(tree);
    const panel = owner.comments.render(target);
    assert.equal(panel.type, OpenedPageCommentsPanel); assert.equal(panel.props.lifecycle, page);
    assert.equal(panel.props.pageNumber, 4, 'Display numbering remains project-wide while writes stay document-local');
    assert.deepEqual(JSON.parse(JSON.stringify(panel.props.viewer)), { name: 'Canonical viewer', avatar: '/viewer.png' });
    assert.equal(owner.comments.open, true);
    panel.props.onClose(); tree = h.render(props); owner = openedControllerOf(tree);
    assert.equal(owner.comments.open, false); assert.equal(owner.generation, 0);
    assert.equal(h.pageHistoryCalls.at(-1).target.attachmentId, 'second', 'Closing comments keeps the page open');
    assert.equal(page.composer.body, 'Unsent page draft');
    owner.comments.toggle(); tree = h.render(props); owner = openedControllerOf(tree);
    assert.equal(owner.comments.open, true);
    owner.close(); tree = h.render(props); owner = openedControllerOf(tree);
    assert.equal(owner.comments.open, false); assert.equal(owner.generation, 1);
    assert.equal(h.pageHistoryCalls.at(-1).target, null, 'Closing the page also closes its comments');
    assert.equal(h.openedPageCommentCalls.at(-1).enabled, false);
  }
});

test('a guest comment deep link opens the exact page panel and retains its route and row intent through sign-in', () => {
  for (const mobile of [false, true]) {
    const h = harness({ mobile, lifecycle: true, signedIn: false, mediaKind: 'image',
      search: '?media=second&page=2&view=page&comments=1&comment=opaque%2Frow&via=notification',
      historyInitialTarget: { attachmentId: 'second', page: 2 } });
    let tree = h.commitFocusedPage(null), owner = openedControllerOf(tree);
    owner.report({}, { attachmentId: 'second', page: 2, onExit() {} });
    tree = h.commitFocusedPage(null); owner = openedControllerOf(tree);
    const panel = owner.comments.render(owner.target('second', 2));
    assert.equal(owner.comments.open, true); assert.equal(panel.props.highlightCommentId, 'opaque/row');
    assert.equal(panel.props.lifecycle.canWrite, false); assert.equal(panel.props.pageNumber, 2);
    assert.equal(owner.comments.render(owner.target('first', 1)).props.highlightCommentId, undefined);
    panel.props.onSignIn();
    const intent = h.gates.at(-1).intent;
    assert.equal(intent.kind, 'route'); assert.equal(intent.label, 'comment on page 2');
    const destination = new URL(intent.path, 'https://portalink.test');
    assert.equal(destination.pathname, '/p/creator/c/portal/project');
    assert.equal(destination.searchParams.get('media'), 'second'); assert.equal(destination.searchParams.get('page'), '2');
    assert.equal(destination.searchParams.get('comments'), '1'); assert.equal(destination.searchParams.get('comment'), 'opaque/row');
    assert.equal(destination.searchParams.get('via'), 'notification');
    assert.equal(h.openedPageCommentCalls.at(-1).enabled, true, 'Readable guest comments use the existing private page transport');
  }
});

test('project-thread page tags open and highlight only their stored page comment while page navigation keeps the shared panel state', () => {
  const h = harness({ mobile: false, mediaKind: 'image' });
  const props = { isRailOpen: true };
  detailsContent(h.render(props)).props.onOpenPage({ attachmentId: 'second', pageIndex: 17, commentId: 'stored-history-row' });
  let tree = h.render(props), owner = openedControllerOf(tree);
  owner.report({}, { attachmentId: 'second', page: 2, onExit() {} });
  tree = h.render(props); owner = openedControllerOf(tree);
  assert.equal(owner.comments.open, true);
  assert.equal(owner.comments.render(owner.target('second', 2)).props.highlightCommentId, 'stored-history-row');
  assert.equal(h.pageHistoryActions.at(-1).target.page, 2, 'Historical image ordinals resolve to current image identity');
  owner.report({}, { attachmentId: 'first', page: 1, onExit() {} });
  tree = h.render(props); owner = openedControllerOf(tree);
  assert.equal(owner.comments.open, true, 'Previous/next page registration retains the open panel');
  assert.equal(owner.comments.render(owner.target('first', 1)).props.highlightCommentId, undefined);
  assert.equal(h.openedPageCommentCalls.at(-1).target.attachmentId, 'first');
});

test('private page-comment scope is disabled for public sharing and cleared across project or screen changes', () => {
  for (const mobile of [false, true]) {
    const visitor = harness({ mobile, readOnlyShare: true, mediaKind: 'image', search: '?media=second&page=2&comments=1&comment=row&view=page' });
    const publicTree = visitor.render();
    assert.equal(openedControllerOf(publicTree), null);
    assert.equal(visitor.openedPageCommentCalls.at(-1).projectId, null); assert.equal(visitor.openedPageCommentCalls.at(-1).enabled, false);
    assert.equal(nodes(publicTree).some(node => node.type === OpenedPageCommentsPanel), false);
    const h = harness({ mobile, lifecycle: true, mediaKind: 'image' }), exits = [];
    let tree = h.commitFocusedPage(null), owner = openedControllerOf(tree);
    owner.report({}, { attachmentId: 'second', page: 2, onExit: () => exits.push('scope exit') });
    tree = h.commitFocusedPage(null); openedControllerOf(tree).comments.show();
    tree = h.commitFocusedPage(null); assert.equal(openedControllerOf(tree).comments.open, true);
    h.setScreenActive(false); tree = h.commitFocusedPage(null);
    assert.equal(openedControllerOf(tree).comments.open, false); assert.equal(h.openedPageCommentCalls.at(-1).projectId, null);
    assert.equal(h.openedPageCommentCalls.at(-1).enabled, false); assert.deepEqual(exits, ['scope exit']);
    h.setScreenActive(true); tree = h.commitFocusedPage(null);
    assert.equal(openedControllerOf(tree).comments.open, false); assert.equal(h.openedPageCommentCalls.at(-1).enabled, false);
    openedControllerOf(tree).report({}, { attachmentId: 'first', page: 1, onExit() {} });
    tree = h.commitFocusedPage(null); openedControllerOf(tree).comments.show();
    tree = h.commitFocusedPage(null, { projectId: 'other-project' });
    assert.equal(openedControllerOf(tree).comments.open, false); assert.equal(h.openedPageCommentCalls.at(-1).target, null);
    assert.equal(h.openedPageCommentCalls.at(-1).enabled, false); assert.equal(h.pageHistoryCalls.at(-1).target, null);
    assert.deepEqual(h.pageHistoryActions, [], 'Scope disposal never creates or navigates browser history');
  }
});

test('pending private page navigation rejects outgoing reports and native-close clears its request with a fresh close generation', () => {
  const h = harness({ mobile: false, mediaKind: 'image', comments: { composer: { body: 'Unsent project draft' } } });
  const attachments = mixedCoverPdf(h.attachments).map((attachment, order) => ({ ...attachment, order,
    metadata: attachment.kind === 'document' ? { pageCount: 5 } : undefined }));
  const props = { attachments, isRailOpen: true }, exits = [];
  const controller = tree => nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
  let tree = h.render(props); assert.equal(controller(tree).generation, 0);
  h.pageHistoryCalls.at(-1).onRequestOpen({ attachmentId: 'second', page: 4 }); tree = h.render(props);
  controller(tree).report({}, { attachmentId: 'first', page: 1, onExit: () => exits.push('outgoing') });
  tree = h.render(props);
  assert.equal(h.pageHistoryCalls.at(-1).target, null, 'An outgoing image cannot replace an incoming PDF target');
  assert.equal(nodes(tree).find(node => node.props.renderer?.attachment.id === 'second').props.renderer.readerPageRequest.page, 4);
  controller(tree).report({}, { attachmentId: 'second', page: 4, onExit: () => exits.push('current') });
  tree = h.render(props); assert.equal(h.pageHistoryCalls.at(-1).target.page, 4);
  h.pageHistoryCalls.at(-1).onRequestClose(); tree = h.render(props);
  assert.deepEqual(exits, ['current']); assert.equal(controller(tree).generation, 1);
  assert.equal(h.pageHistoryCalls.at(-1).target, null);
  assert.equal(nodes(tree).find(node => node.props.renderer?.attachment.id === 'second').props.renderer.readerPageRequest, null);
  assert.equal(detailsContent(tree).props.comments.composer.body, 'Unsent project draft');
});

test('a managed first-page-open URL preserves its existing image renderer and focus while unmanaged direct links still select their attachment', () => {
  for (const mobile of [false, true]) {
    const h = harness({ mobile, lifecycle: true, mediaKind: 'image' }), exits = [];
    let tree = h.commitFocusedPage(false);
    const initial = nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id;
    tree = h.commitFocusedPage(true);
    nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value.report({},
      { attachmentId: 'second', page: 2, onExit: () => exits.push('closed') });
    tree = h.commitFocusedPage(true);
    const marker = { [openedProjectPageHistory.OPENED_PROJECT_PAGE_HISTORY_MARKER]: {
      version: 1, projectId: 'project', token: 'first-open', baseHref: '/p/creator/c/portal/project', baseIndex: 0,
    } };
    h.setBrowserRoute('?media=second&page=2&view=page', marker, '#page-2');
    tree = h.commitFocusedPage(true);
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.attachment.id, initial,
      'A page-history query must not replace the image-sequence renderer that just opened the page');
    assert.equal(withProp(tree, 'data-premium-project-viewer').props['data-immersive'], 'true');
    assert.deepEqual(exits, []); assert.equal(h.pageHistoryCalls.at(-1).target.attachmentId, 'second');
    assert.equal(h.pageHistoryCalls.at(-1).target.page, 2);
    const direct = harness({ mobile, lifecycle: true, mediaKind: 'image' }); direct.commitFocusedPage(false);
    direct.setBrowserRoute('?media=second&page=2&view=page', null, '#page-2');
    assert.equal(nodes(direct.commitFocusedPage(false)).find(node => node.type === AttachmentRenderer).props.attachment.id, 'second',
      'An unmanaged citation/direct-page navigation retains its existing attachment selection');
    h.unmount(); direct.unmount();
  }
});

test('a private document direct-open request survives initial history layout adoption and retained-screen activation', () => {
  for (const mobile of [false, true]) for (const initiallyInactive of [false, true]) {
    const h = harness({ mobile, lifecycle: true, mediaKind: 'document', search: '?media=second&page=3&view=page',
      historyInitialTarget: { attachmentId: 'second', page: 3 } });
    h.attachments.forEach((attachment, order) => { attachment.order = order; attachment.metadata = { pageCount: 5 }; });
    h.setScreenActive(!initiallyInactive);
    let tree = h.commitFocusedPage(null);
    const request = value => readingParts(value).find(part => part.renderer.attachment.id === 'second').renderer.readerPageRequest;
    if (initiallyInactive) {
      assert.equal(request(tree), null); h.setScreenActive(true); tree = h.commitFocusedPage(null);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(request(tree))), { projectId: 'project', attachmentId: 'second', page: 3, sequence: 1 },
      'The parent mount/activation reset must precede the history hook that creates the incoming request');
    h.setScreenActive(false); tree = h.commitFocusedPage(null); assert.equal(request(tree), null);
    h.setScreenActive(true); tree = h.commitFocusedPage(null);
    assert.equal(request(tree).page, 3); assert.equal(request(tree).sequence, 2);
    h.pageHistoryCalls.at(-1).onRequestClose(); tree = h.commitFocusedPage(null); assert.equal(request(tree), null);
    h.unmount();
  }
});

test('private direct PDF links retain the shared page layout while public links preserve their legacy single-page presentation', () => {
  for (const mobile of [false, true]) for (const readOnlyShare of [false, true]) {
    const h = harness({ mobile, readOnlyShare, mediaKind: 'image', search: '?media=second&page=3&view=page' });
    const attachments = mixedCoverPdf(h.attachments).map((attachment, order) => ({ ...attachment, order,
      metadata: attachment.kind === 'document' ? { pageCount: 5 } : undefined }));
    const tree = h.render({ attachments }), parts = readingParts(tree);
    assert.equal(parts.length, readOnlyShare ? 0 : 2);
    assert.equal(withProp(tree, 'data-project-stage').props['data-in-app-combined-grid'], readOnlyShare ? undefined : '');
    assert.equal(h.inAppGridCalls.at(-1).enabled, !readOnlyShare);
    if (readOnlyShare) {
      const renderer = nodes(tree).find(node => node.type === AttachmentRenderer);
      assert.equal(renderer.props.attachment.id, 'second'); assert.equal(renderer.props.inAppPageGrid, false);
      assert.equal(renderer.props.openedPageTitle, undefined); assert.ok(withProp(tree, 'data-project-file-strip'));
    } else {
      assert.ok(parts.every(part => part.renderer.inAppPageGrid && part.renderer.openedPageTitle === 'Work'));
      assert.equal(withProp(tree, 'data-project-file-strip'), undefined);
    }
  }
});

test('a private opened image or PDF is handed to the incoming presentation without reopening its history entry', () => {
  for (const mediaKind of ['image', 'document']) {
    const h = harness({ mobile: false, lifecycle: true, mediaKind }), exits = [];
    if (mediaKind === 'document') { h.attachments.splice(1); h.attachments[0].metadata = { pageCount: 5 }; }
    const target = { attachmentId: mediaKind === 'image' ? 'second' : 'first', page: mediaKind === 'image' ? 2 : 3 };
    const controller = tree => nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
    const renderer = tree => nodes(tree).find(node => node.type === AttachmentRenderer);
    let tree = h.commitFocusedPage(true);
    controller(tree).report({}, { ...target, onExit: () => exits.push('closed') }); tree = h.commitFocusedPage(true);
    const generation = controller(tree).generation, historyActions = h.pageHistoryActions.length;
    const phone = { mobileNavigation: { index: null, isIndexOpen: false, onOpenIndex() {}, onCloseIndex() {}, onBack: h.onBack } };
    tree = h.commitFocusedPage(null, phone);
    let request = renderer(tree).props.readerPageRequest;
    assert.equal(request.attachmentId, target.attachmentId); assert.equal(request.page, target.page);
    assert.equal(controller(tree).generation, generation); assert.deepEqual(exits, []);
    assert.equal(h.pageHistoryCalls.at(-1).target.attachmentId, target.attachmentId);
    renderer(tree).props.onReaderRequestHandled(request.sequence);
    controller(tree).report({}, { ...target, onExit: () => exits.push('closed') });
    tree = h.commitFocusedPage(true, phone);
    tree = h.commitFocusedPage(null, { mobileNavigation: undefined });
    request = renderer(tree).props.readerPageRequest;
    assert.equal(request.attachmentId, target.attachmentId); assert.equal(request.page, target.page); assert.equal(request.sequence, 2);
    assert.equal(controller(tree).generation, generation); assert.deepEqual(exits, []);
    assert.equal(h.pageHistoryActions.length, historyActions, 'Presentation handoff reissues the reader request directly');
    h.unmount();
  }
});

test('project changes and outgoing retained screens clear private frame ownership without navigating history', () => {
  for (const leave of ['project', 'inactive']) {
    const h = harness({ mobile: false, lifecycle: true, mediaKind: 'image' }), exits = [];
    const controller = tree => nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
    let tree = h.commitFocusedPage(true);
    controller(tree).report({}, { attachmentId: 'second', page: 2, onExit: () => exits.push('closed') });
    tree = h.commitFocusedPage(true); assert.equal(h.pageHistoryCalls.at(-1).target.page, 2);
    if (leave === 'inactive') h.setScreenActive(false);
    tree = h.commitFocusedPage(null, leave === 'project' ? { projectId: 'different-project' } : {});
    assert.deepEqual(exits, ['closed']); assert.equal(controller(tree).generation, 1);
    assert.equal(h.pageHistoryCalls.at(-1).target, null);
    assert.deepEqual(h.pageHistoryActions, [], 'Scope cleanup does not invoke open, replace or close navigation');
    assert.equal(nodes(tree).find(node => node.type === AttachmentRenderer).props.readerPageRequest, null);
    h.unmount();
  }
});

test('a presentation handoff gives an unpainted incoming image or PDF request priority over the outgoing registered page', () => {
  for (const mediaKind of ['image', 'document']) {
    const h = harness({ mobile: false, lifecycle: true, mediaKind });
    if (mediaKind === 'document') { h.attachments.splice(1); h.attachments[0].metadata = { pageCount: 5 }; }
    const controller = tree => nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
    const renderer = tree => nodes(tree).find(node => node.type === AttachmentRenderer);
    let tree = h.commitFocusedPage(true);
    controller(tree).report({}, { attachmentId: 'first', page: 1, onExit() {} }); tree = h.commitFocusedPage(true);
    const incoming = { attachmentId: mediaKind === 'image' ? 'second' : 'first', page: mediaKind === 'image' ? 2 : 4 };
    h.pageHistoryCalls.at(-1).onRequestOpen(incoming); tree = h.commitFocusedPage(null);
    assert.equal(renderer(tree).props.readerPageRequest.page, incoming.page);
    assert.equal(h.pageHistoryCalls.at(-1).target.page, 1, 'The outgoing child is deliberately still registered');
    tree = h.commitFocusedPage(null, { mobileNavigation: { index: null, isIndexOpen: false,
      onOpenIndex() {}, onCloseIndex() {}, onBack: h.onBack } });
    const request = renderer(tree).props.readerPageRequest;
    assert.equal(request.attachmentId, incoming.attachmentId); assert.equal(request.page, incoming.page);
    assert.equal(request.sequence, 2); assert.deepEqual(h.pageHistoryActions, []);
    h.unmount();
  }
});

test('closing an opened page adopts its final overview position after the jump and before restoring tile focus', () => {
  const h = harness({ mobile: false, mediaKind: 'image' });
  let tree = h.render();
  const controller = nodes(tree).find(node => node.type === 'in-app-opened-page-context').props.value;
  controller.report({}, { attachmentId: 'second', page: 2, onExit() {} }); tree = h.render();
  const cell = { dataset: { reachAttachment: 'second', projectPageNumber: '2' },
    focus(options) { assert.equal(options.preventScroll, true); h.overviewReturnEvents.push('focus'); } };
  h.inAppGridCalls.at(-1).surfaceRef.current = { querySelectorAll: () => [cell] };
  h.pageHistoryCalls.at(-1).onRequestClose(); h.render(); h.inspectOpeningFrame();
  assert.deepEqual(h.overviewReturnEvents, ['jump:2', 'adopt'], 'The return position settles before focus can resume.');
  h.inspectOpeningFrame(); h.inspectOpeningFrame();
  assert.deepEqual(h.overviewReturnEvents, ['jump:2', 'adopt', 'jump:2', 'adopt', 'jump:2', 'adopt', 'focus']);
  h.inspectOpeningFrame();
  assert.equal(h.overviewReturnEvents.filter(event => event === 'focus').length, 1, 'Settling cannot restore tile focus twice.');
});

test('private phone information keeps whole-project Save/Cite/Share and tabs', () => {
  const { ProjectDetailsActions: HeaderActions } = sourceModule('src/components/media/ProjectDetailsActions.tsx', {
    react: React, 'lucide-react': new Proxy({}, { get: (_, key) => key }),
    '../ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' }, './project-details-actions.css': {},
  });
  const saves = [], dismissed = [];
  const h = harness({ mobile: true, mediaKind: 'document', search: '?media=second&page=3&view=page', hash: '#page-3',
    comments: { phase: 'ready', totalCount: 4 }, pageComments: { totalCount: 2 }, engagement: { toggle: kind => saves.push(kind) } });
  const props = { creator: { id: 'creator', name: 'Creator' }, primaryPortalId: 'primary portal', projectTitle: 'Whole phone project' };
  button(h.render(props), 'Show project information').props.onClick();
  const popup = nodes(h.render(props)).find(node => node.type === FollowContentInfoPopup);
  const tabs = popup.props.detailsContent;
  assert.equal(tabs.type, ProjectDetailsTabs); assert.equal(tabs.props.commentCount, 6);
  assert.equal(tabs.props.comments, h.comments); assert.equal(tabs.props.engagement, h.engagement);
  assert.equal(tabs.props.mobileComments, undefined, 'Phone Details uses the shared conversation and composer');
  assert.equal(tabs.props.pageComments, h.pageComments);
  for (const key of ['resolvePage', 'onOpenPage', 'documentFor']) assert.equal(typeof tabs.props[key], 'function');
  const header = popup.props.detailsHeader(() => { dismissed.push('dismiss'); popup.props.onClose(); });
  const actions = nodes(header).find(node => node.type === ProjectDetailsActions);
  assert.equal(actions.props.engagement, h.engagement);
  const controls = HeaderActions(actions.props);
  assert.deepEqual(nodes(controls).filter(node => node.type === 'button').map(node => node.props['aria-label']), ['Save project', 'Cite project', 'Share project']);
  button(controls, 'Save project').props.onClick(); assert.deepEqual(saves, ['save']);
  const trigger = {}; button(controls, 'Cite project').props.onClick({ currentTarget: trigger });
  assert.equal(h.citationOpens.at(-1).projectId, 'project'); assert.equal(h.citationOpens.at(-1).trigger, trigger);
  assert.equal(h.citationIds.at(-1), 'project');
  button(controls, 'Share project').props.onClick();
  assert.equal(h.sharedTargets.at(-1).url, 'https://portalinknetworks.com/share/creator/c/primary%20portal/project');
  button(header, 'Hide details').props.onClick();
  assert.deepEqual(dismissed, ['dismiss']);
  assert.equal(nodes(h.render(props)).some(node => node.type === FollowContentInfoPopup), false);
});

test('phone header Save uses the actual canonical guest gate without issuing a service mutation', () => {
  const gates = [], kinds = sourceModule('src/types/engagement.ts');
  const react = { ...React, useEffect() {}, useMemo: factory => factory(), useCallback: callback => callback,
    useRef: initial => ({ current: initial }), useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}] };
  const { EngagementProvider } = sourceModule('src/contexts/EngagementContext.tsx', {
    react, './ServicesContext': { useServices: () => ({ engagement: { setEngagement() { assert.fail('Guest cannot mutate engagement'); } } }) },
    './AuthContext': { useAuth: () => ({ user: null, isAuthenticated: false, requestAuthenticatedDestination: intent => gates.push(intent) }) },
    '../types/engagement': kinds, '../features/auth/interactionIntent': { interactionIntent: label => ({ kind: 'interaction', label }) },
  });
  const store = EngagementProvider({ children: null }).props.value;
  const { useProjectEngagement } = sourceModule('src/features/engagement/useProjectEngagement.ts', {
    react, '../../contexts/EngagementContext': { useEngagementStore: () => store }, '../../types/engagement': kinds,
    './capabilities': { likesCapability: false },
  });
  const lifecycle = useProjectEngagement('project');
  const { ProjectDetailsActions: HeaderActions } = sourceModule('src/components/media/ProjectDetailsActions.tsx', {
    react: React, 'lucide-react': new Proxy({}, { get: (_, key) => key }),
    '../ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' }, './project-details-actions.css': {},
  });
  const h = harness({ mobile: true, signedIn: false, engagement: lifecycle });
  button(h.render(), 'Show project information').props.onClick();
  const popup = nodes(h.render()).find(node => node.type === FollowContentInfoPopup);
  const header = popup.props.detailsHeader(() => {}), actions = nodes(header).find(node => node.type === ProjectDetailsActions);
  assert.equal(actions.props.engagement.toggle, lifecycle.toggle);
  button(HeaderActions(actions.props), 'Save project').props.onClick();
  assert.equal(gates.length, 1); assert.equal(gates[0].label, 'save this project');
  assert.equal(lifecycle.isEngaged('save'), false, 'Gating does not present a saved project');
});


test('private project header edits require the confirmed creator and phone Save/Cancel return to the same details tab and position', () => {
  for (const mobile of [false, true]) {
    const events = [], editor = { projectId: null, phase: 'idle', open: id => { editor.projectId = id; editor.phase = 'editing'; events.push(['open', id]); }, close: async () => { editor.projectId = null; editor.phase = 'idle'; events.push(['close']); return true; } };
    const auth = { phase: 'authenticated', isInitializing: false, isAuthenticated: true, viewerProfileId: 'creator' };
    const h = harness({ mobile, lifecycle: true, mediaKind: 'document', auth, comments: { phase: 'ready', totalCount: 2 } });
    const props = { isOwner: true, descriptionEditor: editor, isRailOpen: true };
    const commit = () => h.commitFocusedPage(null, { ...props, descriptionEditor: { ...editor } });
    let tree = commit();
    if (mobile) { button(tree, 'Show project information').props.onClick(); tree = commit(); }
    const panel = tree => mobile ? nodes(tree).find(node => node.type === FollowContentInfoPopup)?.props : null;
    const tabs = tree => mobile ? panel(tree)?.detailsContent : detailsContent(tree);
    const actions = tree => mobile ? nodes(panel(tree).detailsHeader(() => {})).find(node => node.type === ProjectDetailsActions) : nodes(tree).find(node => node.type === ProjectDetailsActions);
    tabs(tree).props.state.select('comments'); tabs(tree).props.state.positions.current.comments = 287;
    tree = commit(); const edit = actions(tree);
    assert.equal(edit.props.owner, true); assert.equal(edit.props.ownershipReady, true);
    edit.props.onEdit(); tree = commit();
    assert.equal(editor.projectId, 'project'); assert.deepEqual(events, [['open', 'project']]);
    assert.ok(tabs(tree)); assert.equal(tabs(tree).props.state.tab, 'comments'); assert.equal(tabs(tree).props.state.positions.current.comments, 287);
    editor.close(); tree = commit();
    assert.equal(tabs(tree).props.state.tab, 'comments'); assert.equal(tabs(tree).props.state.positions.current.comments, 287);
    actions(tree).props.onEdit(); editor.phase = 'saved'; tree = commit();
    assert.equal(editor.projectId, null, 'A confirmed saved phase closes through the canonical editor lifecycle');
    assert.equal(tabs(tree).props.state.tab, 'comments'); assert.equal(tabs(tree).props.state.positions.current.comments, 287);
    for (const state of [{ phase: 'initializing', isInitializing: true }, { phase: 'signing-out' }, { viewerProfileId: 'other' }, { isAuthenticated: false }]) {
      Object.assign(auth, { phase: 'authenticated', isInitializing: false, isAuthenticated: true, viewerProfileId: 'creator' }, state);
      tree = commit();
      assert.equal(actions(tree).props.owner, false); assert.equal(actions(tree).props.onEdit, undefined);
      assert.equal(tabs(tree).props.onAddDescription, undefined);
    }
  }
});
