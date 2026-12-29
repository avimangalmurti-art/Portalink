import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const source = readFileSync(new URL('../src/components/media/ProjectMediaViewer.tsx', import.meta.url), 'utf8');
const ownerBlock = source.slice(source.indexOf('  const ownershipReady ='), source.indexOf('  useMobileScreenActions(projectActionModel'));
const optionsBlock = source.slice(source.indexOf('  const mobileOwnerOptions ='), source.indexOf('  const commentCountPending ='));
assert.ok(ownerBlock.startsWith('  const ownershipReady =')); assert.ok(optionsBlock.startsWith('  const mobileOwnerOptions ='));
const nodes = value => React.isValidElement(value) ? [value, ...React.Children.toArray(value.props.children).flatMap(nodes)] : [];
const action = (tree, name) => nodes(tree).find(node => node.props['data-opened-page-action'] === name);
const find = (tree, type) => nodes(tree).find(node => node.type === type);

function viewer(initial = {}) {
  const calls = [], effects = [], slots = [], frames = [], portalQueries = [];
  let cursor = 0, closeResult = Promise.resolve(true), portalEdit = null;
  const document = { body: {}, activeElement: null, querySelector: selector => { portalQueries.push(selector); return portalEdit; } }; document.activeElement = document.body;
  const editButton = { focus: options => { assert.equal(options.preventScroll, true); document.activeElement = editButton; calls.push(['focusEdit']); } };
  const portalEditButton = { focus: options => { assert.equal(options.preventScroll, true); document.activeElement = portalEditButton; calls.push(['focusPortalEdit']); } };
  const viewerRootRef = { current: { querySelector: selector => { assert.equal(selector, '[aria-label="Edit project"]'); return editButton; } } };
  const editor = { projectId: 'project', phase: 'editing', open: (...args) => calls.push(['edit', ...args]), close: () => { calls.push(['close']); return closeResult; } };
  const input = { journeyAuth: { isInitializing: false, phase: 'authenticated', isAuthenticated: true, viewerProfileId: 'creator', user: { id: 'account' } },
    isOwner: true, creator: { id: 'creator' }, readOnlyShare: false, descriptionEditor: editor, projectId: 'project', projectTitle: 'Project',
    screenActive: true, engagement: { canEngage: true, isResolving: false, isPending: () => false, resolveError: null, isEngaged: () => true,
      toggle: kind => calls.push(['engage', kind]) }, mobileNavigation: { onOpenIndex: () => calls.push(['index']) },
    onDeleteProject: () => calls.push(['delete']), isImmersive: true, pageAttachment: null, currentPage: null,
    isMobileViewer: true, publicUrl: '/share/project', ...initial };
  const compiled = ts.transpileModule(`function evaluate(input) {
    const { journeyAuth,isOwner,creator,readOnlyShare,descriptionEditor,projectId,projectTitle,screenActive,engagement,mobileNavigation,
      onDeleteProject,isImmersive,pageAttachment,currentPage,isMobileViewer,publicUrl } = input;
    const showEngagement = !readOnlyShare;
    const closeMobilePopup = () => calls.push(['closePopup']);
    const setMobilePopup = value => calls.push(['popup',value]);
    const journeyNavigate = path => calls.push(['navigate',path]);
    const buildPath = (_kind,args) => '/p/'+args.profileId;
    const shareProject = () => calls.push(['share']);
    const copyPublicLink = path => calls.push(['copy',path]);
    const setExportOpen = open => calls.push(['export',open]);
    ${ownerBlock}
    ${optionsBlock}
    return { ownershipReady,ownerReader,openOwnerEditor,addOwnerDescription,portalProject,projectActionModel,mobileOwnerOptions };
  }`, { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  const evaluate = vm.runInNewContext(`${compiled};evaluate`, { React, calls, document, viewerRootRef,
    requestAnimationFrame: run => frames.push(run), useRef: value => slots[cursor++] ??= { current: value },
    useEffect(run, deps) { const index = cursor++, previous = slots[index];
      if (previous && deps.length === previous.length && deps.every((value, i) => Object.is(value, previous[i]))) return;
      slots[index] = deps; effects.push(run);
    },
    ProjectPopupOwnerActions: 'owner-options', contextActions: (kind, actor, target) => ({ kind, actor, target }) });
  return { input, editor, calls, document, editButton, viewerRootRef, portalQueries, portalEditButton,
    setPortalEditAvailable: available => { portalEdit = available ? portalEditButton : null; },
    setCloseResult: value => { closeResult = value; },
    async flushClose() { await Promise.resolve(); await Promise.resolve(); frames.splice(0).forEach(run => run()); },
    render(patch) { if (patch) Object.assign(input, patch); cursor = 0; const result = evaluate(input); effects.splice(0).forEach(run => run()); return result; } };
}

function pill({ mobile = false, controller = true, owner = false, ready = true, ...initial } = {}) {
  const slots = [], effects = [], calls = [], models = []; let cursor = 0, dirty = false, tree;
  const pageContext = {}, mobileContext = {}, scope = { ownership: { ready, owner: owner && ready }, comments: { open: false, count: () => 3,
    show: () => calls.push(['comments']), toggle: () => calls.push(['comments']), close: () => calls.push(['closeComments']) } };
  const auth = { isAuthenticated: true, isInitializing: false, phase: 'authenticated', user: { id: 'account' }, viewerProfileId: 'creator' };
  const props = { target: { projectId: 'project', attachmentId: 'attachment', pageIndex: 2, label: 'Page 3' },
    isOwner: owner, openedPage: true, placement: 'focused', ...initial };
  const activity = { record: { engaged: { save: true }, counts: { save: 1 }, comments: [] }, isResolvingEngagement: false,
    pendingKind: null, failure: null, isLoading: false, commentResumeToken: 0, shareState: 'idle',
    toggle: kind => { calls.push(['toggle', kind]); activity.record.engaged[kind] = !activity.record.engaged[kind]; },
    share: () => calls.push(['share']), dismissFailure: () => calls.push(['dismissFailure']),
    saveWithCreator: () => { calls.push(['save']); return Promise.resolve(true); } };
  let citationRead = Promise.resolve('Canonical citation');
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const effect = (run, deps) => { const index = cursor++, previous = slots[index]; if (!same(previous?.deps, deps)) {
    const slot = slots[index] = { deps }; effects.push(() => { previous?.cleanup?.(); slot.cleanup = run(); });
  } };
  const react = { ...React, useRef: value => slots[cursor++] ??= { current: value }, useId: () => 'page-comments',
    useContext: context => context === pageContext ? controller ? scope : null : context === mobileContext ? props.target : null,
    useState(value) { const index = cursor++; if (!(index in slots)) slots[index] = { value: typeof value === 'function' ? value() : value };
      return [slots[index].value, update => { const next = typeof update === 'function' ? update(slots[index].value) : update;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; } }]; },
    useMemo(make, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: make() }; return slots[index].value; },
    useCallback(make, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: make }; return slots[index].value; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const { MediaInteractionBar } = sourceModule('src/features/media-interactions/MediaInteractionBar.tsx', {
    react, '../references/ownCitation': { ownPageCitation: (...args) => { calls.push(['ownCitation', ...args]); return citationRead; } },
    '../citations/useCiteTarget': { useCiteTarget: () => ({ surface: null, citedIn: null, open: () => calls.push(['cite']) }) },
    '../../components/ui/ConfirmationDialog': { ConfirmationDialog: 'confirmation' }, '../auth/registration': { readSharedReturnPath: () => undefined },
    '../../contexts/AuthContext': { useAuth: () => auth }, './MobilePageContext': { MobilePageContext: mobileContext }, './ProjectSharePathContext': { ProjectSharePathContext: {} },
    '../../components/media/InAppOpenedPageContext': { InAppOpenedPageContext: pageContext },
    '../../presentation/mobile/MobileContextActions': { useMobileScreenActions: model => models.push(model) },
    '../../presentation/mobile/contextActions': { contextActions: (_kind, actor, target) => ({ actor, ...target }) },
    'lucide-react': new Proxy({}, { get: (_, key) => key }), '../../components/ui/InterfaceIcon': { InterfaceIcon: 'icon' },
    './useMediaInteractions': { useMediaInteractions: () => activity }, './mediaToolbarLayout': { mediaToolbarLayout: () => ({ width: 200, unit: 1 }), mobileFocusedMediaToolbarLayout: () => ({ width: 200, unit: 1 }) },
    '../../presentation/usePresentation': { usePresentation: () => mobile ? 'mobile' : 'web' },
    './useMediaPageSize': { useMediaPageSize: () => ({ ref: { current: null }, pageWidth: 0, hostWidth: 0, isVisible: false }) },
    './MediaCommentsPopover': { MediaCommentsPopover: 'popover' }, './OpenedPageOwnerMenu': { OpenedPageOwnerMenu: 'owner-menu' }, '../media/publicMediaUrl': { publicMediaUrl: value => value },
  }, { window: { location: { search: '', pathname: '/item/project' } }, navigator: { clipboard: { writeText: async text => { calls.push(['clipboard', text]); } } },
    setTimeout: () => 1, clearTimeout: () => undefined });
  const render = patch => { if (patch) Object.assign(props, patch); for (let count = 0; count < 15; count++) {
    cursor = 0; dirty = false; tree = MediaInteractionBar(props); effects.splice(0).forEach(run => run()); if (!dirty) return tree;
  } assert.fail('Owner page actions did not settle'); };
  return { render, props, scope, auth, activity, calls, models, setCitationRead: value => { citationRead = value; },
    dispose: () => slots.forEach(slot => slot?.cleanup?.()) };
}

const { ProjectDetailsActions } = sourceModule('src/components/media/ProjectDetailsActions.tsx', {
  react: React, 'lucide-react': new Proxy({}, { get: (_, key) => key }), '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, './project-details-actions.css': {},
});

test('only a resolved matching authenticated creator receives owner controls; unknown access cannot fall back to Save', () => {
  for (const phase of ['initializing', 'authenticating', 'signing-out', 'failed']) {
    const h = viewer(); h.input.journeyAuth.phase = phase;
    const result = h.render(); assert.equal(result.ownershipReady, false, phase); assert.equal(result.ownerReader, false);
    assert.equal(result.openOwnerEditor, undefined); assert.equal(result.mobileOwnerOptions, undefined); assert.equal(result.projectActionModel.target.handlers.saveProject, undefined);
  }
  for (const creator of [undefined, { id: 'other' }]) {
    const h = viewer({ creator }); const result = h.render(); assert.equal(result.ownershipReady, false); assert.equal(result.ownerReader, false);
  }
  const h = viewer(); let result = h.render(); assert.equal(result.ownerReader, true); assert.equal(result.ownershipReady, true);
  result.openOwnerEditor(); result.addOwnerDescription(); assert.deepEqual(h.calls, [['edit', 'project'], ['edit', 'project', 'story']]);
  result = h.render({ isOwner: false }); assert.equal(result.ownerReader, false); assert.equal(result.ownershipReady, true);
  assert.equal(typeof result.projectActionModel.target.handlers.saveProject, 'function');
  result = h.render({ readOnlyShare: true, isOwner: true }); assert.equal(result.ownerReader, false); assert.equal(result.openOwnerEditor, undefined);
});

test('project headers replace Save with the canonical editor and withhold both choices until ownership resolves', () => {
  const h = viewer(), engagement = { ...h.input.engagement, isResolving: false };
  for (const [owner, ownershipReady, expected] of [[false, false, ['Cite project', 'Share project']], [true, true, ['Edit project', 'Cite project', 'Share project']], [false, true, ['Remove from saved', 'Cite project', 'Share project']]]) {
    const tree = ProjectDetailsActions({ engagement, owner, ownershipReady, onEdit: () => h.calls.push(['editHeader']), onCite: () => h.calls.push(['cite']), onShare: () => h.calls.push(['share']) });
    const buttons = nodes(tree).filter(node => node.type === 'button'); assert.deepEqual(buttons.map(node => node.props['aria-label']), expected);
    if (owner && ownershipReady) buttons[0].props.onClick();
  }
  assert.deepEqual(h.calls, [['editHeader']]);
});

test('confirmed editor saves close only their matching active private owner viewer, preserving unrelated editor sessions', () => {
  const h = viewer(); h.editor.phase = 'saved'; h.render(); assert.deepEqual(h.calls, [['close']]);
  for (const patch of [{ screenActive: false }, { projectId: 'another' }, { isOwner: false }, { readOnlyShare: true }]) {
    const other = viewer(patch); other.editor.phase = 'saved'; other.render(); assert.deepEqual(other.calls, [], JSON.stringify(patch));
  }
  for (const phase of ['loading', 'editing', 'saving', 'load-failed']) {
    const other = viewer(); other.editor.phase = phase; other.render(); assert.deepEqual(other.calls, [], phase);
  }
});

test('successful matching editor closure restores a disappearing description opener to Edit only after confirmation', async () => {
  let resolve; const h = viewer(); h.setCloseResult(new Promise(done => { resolve = done; }));
  h.editor.phase = 'saved'; h.render(); await h.flushClose(); assert.deepEqual(h.calls, [['close']]);
  resolve(true); await h.flushClose(); assert.deepEqual(h.calls, [['close'], ['focusEdit']]);
  assert.equal(h.document.activeElement, h.editButton);
  h.render(); await h.flushClose(); assert.deepEqual(h.calls, [['close'], ['focusEdit']], 'Unchanged saved state does not repeat its close effect');
});

test('editor return never steals restored focus or focuses when cleanup refused to close', async () => {
  const focusKept = viewer(); focusKept.editor.phase = 'saved'; focusKept.document.activeElement = { existingOpener: true };
  focusKept.render(); await focusKept.flushClose(); assert.deepEqual(focusKept.calls, [['close']]);
  const failed = viewer(); failed.editor.phase = 'saved'; failed.setCloseResult(Promise.resolve(false));
  failed.render(); await failed.flushClose(); assert.deepEqual(failed.calls, [['close']]); assert.equal(failed.document.activeElement, failed.document.body);
  const removed = viewer(); removed.editor.phase = 'saved'; removed.render(); removed.viewerRootRef.current = null;
  await removed.flushClose(); assert.deepEqual(removed.calls, [['close']], 'An unmounted viewer has no fallback target');
});

test('phone editor return finds its portalled details header while WEB never searches a global popup', async () => {
  const phone = viewer(); phone.viewerRootRef.current.querySelector = () => null; phone.setPortalEditAvailable(true);
  phone.editor.phase = 'saved'; phone.render(); await phone.flushClose();
  assert.deepEqual(phone.calls, [['close'], ['focusPortalEdit']]); assert.equal(phone.document.activeElement, phone.portalEditButton);
  assert.deepEqual(phone.portalQueries, ['#mobile-project-popup [aria-label="Edit project"]']);
  const web = viewer({ isMobileViewer: false }); web.viewerRootRef.current.querySelector = () => null; web.setPortalEditAvailable(true);
  web.editor.phase = 'saved'; web.render(); await web.flushClose(); assert.deepEqual(web.calls, [['close']]); assert.deepEqual(web.portalQueries, []);
  const inline = viewer(); inline.setPortalEditAvailable(true); inline.editor.phase = 'saved'; inline.render(); await inline.flushClose();
  assert.deepEqual(inline.calls, [['close'], ['focusEdit']]); assert.deepEqual(inline.portalQueries, [], 'A live inline Edit takes precedence over a phone portal');
});

test('an unmounted phone viewer cannot focus a later project popup after its pending editor closure', async () => {
  let resolve; const h = viewer(); h.setPortalEditAvailable(true); h.editor.phase = 'saved';
  h.setCloseResult(new Promise(done => { resolve = done; })); h.render(); h.viewerRootRef.current = null;
  resolve(true); await h.flushClose(); assert.deepEqual(h.calls, [['close']]); assert.deepEqual(h.portalQueries, []);
});

test('pending editor return ignores later account/project/owner/retained-screen changes before focus restoration', async () => {
  for (const patch of [{ screenActive: false }, { projectId: 'another' }, { isOwner: false }, { readOnlyShare: true },
    { journeyAuth: { phase: 'authenticated', isInitializing: false, isAuthenticated: true, viewerProfileId: 'creator', user: { id: 'another-account' } } },
    { journeyAuth: { phase: 'signing-out', isInitializing: false, isAuthenticated: false, viewerProfileId: 'creator', user: { id: 'account' } } }]) {
    let resolve; const h = viewer(); h.editor.phase = 'saved'; h.setCloseResult(new Promise(done => { resolve = done; }));
    h.render(); h.render(patch); resolve(true); await h.flushClose(); assert.deepEqual(h.calls, [['close']], JSON.stringify(patch));
  }
});

test('owner edit/delete/Portals and Reads/Start here/Then Now/Export remain reachable through their existing handlers', () => {
  const h = viewer(), result = h.render(), options = result.mobileOwnerOptions;
  assert.equal(options.type, 'owner-options'); assert.equal(options.props.onDelete, h.input.onDeleteProject);
  assert.equal(options.props.portalProject.id, 'project'); assert.equal(options.props.portalProject.profileId, 'creator');
  assert.deepEqual(Array.from(options.props.additionalActions, item => item.id), ['reads', 'start-here', 'then-now', 'export']);
  options.props.onEditTitle(); options.props.onDelete(); options.props.additionalActions.forEach(item => item.onAction());
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [['popup', 'description'], ['edit', 'project'], ['delete'], ['navigate', '/insights?project=project'],
    ['navigate', '/p/creator?startHere=project'], ['navigate', '/p/creator?journeyPair=project'], ['export', true]]);
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} private pills distinguish unknown/owner/visitor and preserve historical self-saves and public controls`, () => {
  const h = pill({ mobile, owner: true, ready: false }); let tree = h.render();
  assert.equal(action(tree, 'save'), undefined); assert.equal(find(tree, 'owner-menu'), undefined);
  for (const name of ['comment', 'cite', 'share']) assert.ok(action(tree, name), name);
  h.scope.ownership = { ready: true, owner: true }; tree = h.render(); assert.equal(action(tree, 'save'), undefined); assert.ok(find(tree, 'owner-menu'));
  assert.equal(h.activity.record.engaged.save, true); assert.equal(h.calls.length, 0, 'Hiding self-save never deletes or rewrites its record');
  h.scope.ownership.owner = false; tree = h.render({ isOwner: false }); assert.ok(action(tree, 'save')); assert.equal(find(tree, 'owner-menu'), undefined);
  assert.equal(action(tree, 'save').props['aria-pressed'], true); action(tree, 'save').props.onClick(); assert.deepEqual(h.calls, [['toggle', 'save']]);
  const publicReader = pill({ mobile, controller: false, owner: true, ready: false }); tree = publicReader.render({ openedPage: false });
  assert.ok(nodes(tree).some(node => node.type === 'button' && node.props['aria-label']?.startsWith('Remove save')));
  assert.equal(find(tree, 'owner-menu'), undefined); assert.equal(publicReader.activity.record.engaged.save, true);
  h.dispose(); publicReader.dispose();
});

test('More and the retained context action reuse canonical page citation identity and reject late clipboard writes from an old account', async () => {
  const h = pill({ owner: true }); let tree = h.render(), more = find(tree, 'owner-menu');
  assert.deepEqual(Array.from(more.props.actions, item => [item.id, item.label]), [['copy-citation', 'Copy citation']]);
  assert.equal(h.models.at(-1).handlers.copyCitation, more.props.actions[0].onAction);
  await more.props.actions[0].onAction(); assert.deepEqual(h.calls, [['ownCitation', 'creator', 'project', 'attachment', 2], ['clipboard', 'Canonical citation']]);
  let settle; h.setCitationRead(new Promise(resolve => { settle = resolve; }));
  tree = h.render(); const pending = find(tree, 'owner-menu').props.actions[0].onAction();
  h.auth.user = { id: 'another' }; h.auth.viewerProfileId = 'other'; h.auth.phase = 'signing-out'; h.scope.ownership = { ready: false, owner: false }; h.render();
  settle('Old account citation'); await pending;
  assert.equal(h.calls.filter(call => call[0] === 'clipboard').length, 1); assert.equal(find(h.render(), 'owner-menu'), undefined); h.dispose();
});

test('Save confirmation and context callbacks disappear when ownership becomes unknown or resolves to owner without writing', () => {
  const h = pill(); h.activity.record.engaged.save = false; let tree = h.render(); action(tree, 'save').props.onClick(); tree = h.render();
  assert.ok(find(tree, 'confirmation'));
  for (const ownership of [{ ready: false, owner: false }, { ready: true, owner: true }]) {
    h.scope.ownership = ownership; tree = h.render(); assert.equal(find(tree, 'confirmation'), undefined);
    assert.equal(h.models.at(-1).handlers.savePage, undefined);
  }
  assert.equal(h.calls.some(call => ['toggle', 'save'].includes(call[0])), false); assert.equal(h.activity.record.engaged.save, false); h.dispose();
});

test('public readers share the frame context while excluding private owner/comment capabilities and retaining editor boundaries', () => {
  assert.match(source, /InAppOpenedPageContext\.Provider value=\{showEngagement \|\| publicLayout \? openedController : null\}/);
  assert.match(source, /ownership: publicLayout \? undefined : \{ ready: ownershipReady, owner: ownerReader \}/);
  assert.match(source, /comments: publicLayout \? undefined : openedCommentsController/);
  const visitor = readFileSync(new URL('../src/visitor/VisitorProjectPage.tsx', import.meta.url), 'utf8'); assert.match(visitor, /isOwner=\{false\} readOnlyShare/);
  const workspace = readFileSync(new URL('../src/components/profile/ProfileCategoryPage.tsx', import.meta.url), 'utf8');
  assert.match(workspace, /onChangeCover=\{showsOwnerTools \?/); assert.match(workspace, /onEdit=\{showsOwnerTools \? management\.editor\.open/);
  assert.match(workspace, /onDelete=\{showsOwnerTools \? management\.deletion\.request/);
  assert.match(workspace, /<ProjectEditorDialog management=\{management\} viewerLayer=\{Boolean\(activeProject\)\}/);
});
