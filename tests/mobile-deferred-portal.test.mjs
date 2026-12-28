import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const source = ts.createSourceFile('usePublishProject.ts', readFileSync(new URL('../src/features/publishing/usePublishProject.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
assert.equal(source.parseDiagnostics.length, 0);
function find(predicate, root = source) {
  let found;
  const visit = node => { if (found) return; if (predicate(node)) found = node; else ts.forEachChild(node, visit); };
  visit(root); assert.ok(found); return found;
}
const callback = name => find(node => ts.isVariableDeclaration(node) && node.name.getText(source) === name).initializer.arguments[0].getText(source);
const initialize = find(node => ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect' && node.arguments[0]?.getText(source).includes('const requestKey =')).arguments[0].getText(source);
const evaluate = (text, context) => vm.runInContext(ts.transpileModule(`(${text})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
const tick = () => new Promise(setImmediate);
const storage = sourceModule('src/features/publishing/firstProjectDraft.ts');
const file = { id: 'image', fileName: 'Work.png', file: new File(['original'], 'Work.png', { type: 'image/png', lastModified: 123 }), previewUrl: 'blob:preview', order: 0, family: 'image', metadata: { projectRole: 'gallery' } };
const pending = () => ({ id: 'local-draft', profileId: 'profile', categoryId: '', localOnly: true, metadata: { title: '', summary: '' }, createdAt: '2026-12-23' });
const real = (id = 'server-draft', categoryId = 'portal-b') => ({ id, profileId: 'profile', categoryId, metadata: { title: '', summary: '' }, createdAt: '2026-12-23' });

function harness(changes = {}) {
  const calls = [], records = new Map(), states = {};
  const draft = changes.draft ?? pending();
  const opening = { active: true, isOpen: true, accountId: 'account', profileId: 'profile', categoryId: null, resumeId: undefined };
  const metadata = { title: 'The work', summary: 'Across formats', unifiedStage: 'details', presentation: { type: 'images', mode: 'gallery' } };
  const context = vm.createContext({
    Error, Date, Promise, crypto: { randomUUID: () => 'new-local-draft' }, EMPTY_METADATA: { title: '', summary: '', accessLevel: 'public' },
    isOpen: true, profileId: 'profile', categoryId: null, isOwner: true, auth: { user: { id: 'account' } }, deferPortalSelection: true,
    firstProject: false, persistWorkspace: true, resumeId: undefined, workspace: {}, draftAttempt: 0, activation: false,
    initialTitle: undefined, initialSummary: undefined, initialCardSummary: undefined, sourceSetup: undefined, presetMadeIn: '',
    opening, currentOpening: { current: opening }, initializedOpening: { current: { opening, draftId: draft.id } },
    draftRequestRef: { current: null }, draftCompleted: { current: false }, remoteDiscarded: { current: false },
    checkpointSignature: { current: null }, checkpointRevision: { current: 0 }, committedPublish: { current: undefined },
    changingPortal: { current: null }, pendingLocalRetirement: { current: null },
    draft, metadata, hasCommittedProject: false, isSavingDraft: false, isDiscarding: false, isChangingPortal: false,
    latestWorkspace: { current: { draft, metadata, location: '', hasChosenLocation: false, ignoreInferredLocation: false, stage: 'files', media: [file], restoringDraft: false } },
    media: { state: 'ready', items: [file], isComplete: true, clear: () => calls.push('clear-media') },
    upload: { phase: 'idle', persisted: [], attachments: [], isBusy: false, isCleaningUp: false, hasPersistedMedia: false, reset: () => calls.push('reset-upload') },
    projectService: {
      createDraft: async (...args) => { calls.push(['create', ...args]); return real(); },
      setDraftCategory: async (id, profile, category) => { calls.push(['move', id, profile, category]); return real(id, category); },
      getDraft: async id => { calls.push(['get', id]); return real(id, 'portal-a'); },
      updateDraft: async (...args) => { calls.push(['update', ...args]); return real(); },
      discardDraft: async id => calls.push(['discard', id]),
    },
    readFirstProjectDraft: async () => null,
    saveFirstProjectDraft: async value => { calls.push(['checkpoint', value.draft.id, value.draft.categoryId]); records.set(value.draft.id, value); },
    clearDraftWorkspace: async (_account, _profile, id) => { calls.push(['retire', id]); records.delete(id); },
    clearFirstProjectDraft: async () => calls.push('clear-alias'),
    draftWorkspaceFingerprint: storage.draftWorkspaceFingerprint,
    readSetupDraft: () => null, clearSetupDraft() {},
    restoreMedia: value => calls.push(['restore-media', value]), restoreUpload: value => calls.push(['restore-upload', value]),
    validate: () => true, validateProjectPresentation: () => [],
    ...changes,
  });
  context.getUploadCheckpoint = () => ({ persisted: context.upload.persisted, attachments: context.upload.attachments });
  for (const name of ['DraftError', 'RestoringDraft', 'Draft', 'Metadata', 'HasChosenLocation', 'IgnoreInferredLocation', 'FirstProjectStage', 'Step', 'HasCommittedProject', 'HasDiscardedDraft', 'CheckpointStatus', 'LocalDraftError', 'DiscardError', 'IsDiscarding', 'Result', 'IsChangingPortal', 'PortalError', 'SelectedPortalLabel', 'IsSavingDraft', 'SaveDraftError', 'IsMediaMissing']) {
    context[`set${name}`] = value => {
      const property = name[0].toLowerCase() + name.slice(1);
      const previous = property === 'metadata' ? context.metadata : context[property];
      const next = typeof value === 'function' ? value(previous) : value;
      states[property] = next; context[property] = next;
      if (['draft', 'metadata', 'restoringDraft'].includes(property)) context.latestWorkspace.current[property] = next;
    };
  }
  context.updateLocation = value => { context.latestWorkspace.current.location = value; };
  context.saveLocalDraft = evaluate(callback('saveLocalDraft'), context);
  return { context, calls, records, states, initialize: () => evaluate(initialize, context)(), choose: (...args) => evaluate(callback('setPortal'), context)(...args), preview: () => evaluate(callback('goToPreview'), context)(), publish: () => evaluate(callback('publish'), context)(), discard: () => evaluate(callback('discard'), context)() };
}

test('content-first opening creates an explicit device draft and never sends a missing Portal to the backend', async () => {
  const h = harness(); h.initialize(); await tick();
  assert.equal(h.states.draft.localOnly, true); assert.equal(h.states.draft.categoryId, '');
  assert.equal(h.states.draft.id, 'new-local-draft'); assert.deepEqual(h.calls, []);
  assert.equal(h.states.restoringDraft, false);
  const web = harness({ deferPortalSelection: false }); web.initialize(); await tick();
  assert.deepEqual(web.calls, []); assert.equal(web.states.draft, undefined);
  const assigned = harness({ deferPortalSelection: false, categoryId: 'portal-b' }); assigned.initialize(); await tick();
  assert.deepEqual(assigned.calls, [['create', 'profile', 'portal-b']]);
});

test('pending recovery reads only its account-scoped local files, while corrupted pending transport is retained as an error', async () => {
  const record = { version: 1, draft: pending(), metadata: { title: 'Restored', summary: '', presentation: { type: 'images', mode: 'gallery' } }, location: '', stage: 'details', media: [file], persisted: [], attachments: [] };
  const h = harness({ resumeId: 'local-draft', workspace: { resume: pending() }, readFirstProjectDraft: async () => record });
  h.initialize(); await tick();
  assert.equal(h.states.draft.localOnly, true); assert.equal(h.states.metadata.title, 'Restored');
  assert.equal(h.calls.some(call => ['get', 'create'].includes(call[0])), false);
  assert.equal(h.calls.find(call => call[0] === 'restore-media')[1], record.media);
  const bad = harness({ resumeId: 'local-draft', workspace: { resume: pending() }, readFirstProjectDraft: async () => ({ ...record, persisted: [{ storagePath: 'stored' }] }) });
  bad.initialize(); await tick(); assert.match(bad.states.draftError, /saved preparation/); assert.deepEqual(bad.calls, []);
});

test('first Portal selection preserves files and metadata and commits the real checkpoint before retiring its local predecessor', async () => {
  const h = harness(), contents = h.context.latestWorkspace.current;
  assert.equal(await h.choose('portal-b', 'Poster Art'), true);
  assert.deepEqual(h.calls.filter(call => Array.isArray(call) && ['create', 'checkpoint', 'retire'].includes(call[0])), [
    ['checkpoint', 'local-draft', ''], ['create', 'profile', 'portal-b'], ['checkpoint', 'server-draft', 'portal-b'], ['retire', 'local-draft'],
  ]);
  assert.equal(h.context.draft.id, 'server-draft'); assert.equal(h.context.draft.localOnly, undefined);
  assert.equal(h.records.get('server-draft').media, contents.media); assert.equal(h.records.get('server-draft').metadata, contents.metadata);
  assert.equal(h.context.opening.categoryId, null); assert.equal(h.states.selectedPortalLabel, 'Poster Art');
  assert.equal(h.context.pendingLocalRetirement.current, null);
});

test('moving an assigned unpublished draft keeps its id, files, roles and metadata and forces a category checkpoint', async () => {
  const draft = real('existing', 'portal-a'), h = harness({ draft });
  await h.context.saveLocalDraft(); h.calls.length = 0;
  assert.equal(await h.choose('portal-b'), true);
  assert.equal(h.context.draft.id, 'existing'); assert.equal(h.context.draft.categoryId, 'portal-b');
  assert.deepEqual(h.calls.filter(call => ['move', 'create', 'checkpoint', 'retire'].includes(call[0])), [['move', 'existing', 'profile', 'portal-b'], ['checkpoint', 'existing', 'portal-b']]);
  assert.equal(h.records.get('existing').media[0].metadata.projectRole, 'gallery');
});

test('backend failures retain the chosen originals; a post-creation storage failure retries the same real draft without duplication', async () => {
  const denied = harness(); denied.context.projectService.createDraft = async () => { throw Error('Portal unavailable'); };
  assert.equal(await denied.choose('portal-b'), false); assert.equal(denied.context.draft.localOnly, true);
  assert.equal(denied.context.latestWorkspace.current.media[0], file); assert.match(denied.states.portalError, /unavailable/);
  const h = harness(), originalSave = h.context.saveFirstProjectDraft; let fail = true;
  h.context.saveFirstProjectDraft = async value => { if (value.draft.id === 'server-draft' && fail) throw Error('Local quota'); return originalSave(value); };
  assert.equal(await h.choose('portal-b'), false); assert.equal(h.context.draft.id, 'server-draft');
  assert.ok(h.records.has('local-draft')); assert.equal(h.calls.some(call => call[0] === 'retire'), false);
  fail = false; assert.equal(await h.choose('portal-b'), true);
  assert.equal(h.calls.filter(call => call[0] === 'create').length, 1); assert.ok(h.records.has('server-draft')); assert.equal(h.records.has('local-draft'), false);
});

test('Portal edits cannot race preparation, storage transport, metadata saving, discard or a confirmed publication', async () => {
  for (const change of [{ hasCommittedProject: true }, { isSavingDraft: true }, { isDiscarding: true }, { media: { state: 'selecting' } }, { upload: { phase: 'uploaded', persisted: [] } }, { upload: { isBusy: true, persisted: [] } }, { upload: { persisted: [{}] } }]) {
    const h = harness(change); assert.equal(await h.choose('portal-b'), false); assert.deepEqual(h.calls, []);
  }
  const h = harness(); assert.equal(await h.choose(''), false); assert.deepEqual(h.calls, []);
});

test('stale account/opening responses cannot replace current files or retire their saved preparation', async () => {
  let finish; const h = harness();
  h.context.projectService.createDraft = () => new Promise(resolve => { finish = resolve; });
  const selecting = h.choose('portal-b'); await tick();
  assert.equal(await h.choose('portal-b'), false);
  h.context.opening.active = false; h.context.currentOpening.current = { active: true, accountId: 'other' };
  finish(real()); assert.equal(await selecting, false); assert.equal(h.context.draft.localOnly, true);
  assert.equal(h.calls.some(call => call[0] === 'retire'), false);
});

test('review and publish reject a local-only preparation; discarding it never calls remote draft or Storage mutation', async () => {
  const h = harness(); await h.preview(); assert.match(h.states.portalError, /Choose a Portal/);
  assert.equal(h.states.metadata.unifiedStage, 'details'); assert.equal(h.calls.some(call => call[0] === 'update'), false);
  await assert.rejects(h.publish(), /No draft to publish/);
  await h.context.saveLocalDraft(); assert.equal(await h.discard(), true);
  assert.equal(h.calls.some(call => call[0] === 'discard'), false); assert.equal(h.records.has('local-draft'), false);
});

test('a failed device-only discard retains editable originals and never claims a remote account deletion', async () => {
  const h = harness(); let args;
  h.context.clearDraftWorkspace = async (...values) => { args = values; throw Error('Device unavailable'); };
  assert.equal(await h.discard(), false);
  assert.equal(args[3], true, 'Only a device-only discard rolls back its retirement guard on failure.');
  assert.equal(h.context.draftCompleted.current, false); assert.equal(h.context.remoteDiscarded.current, false);
  assert.equal(h.context.latestWorkspace.current.media[0], file);
  assert.match(h.states.discardError, /this device/); assert.doesNotMatch(h.states.discardError, /account/);
  assert.equal(h.calls.includes('clear-media'), false); assert.equal(h.calls.some(call => call[0] === 'discard'), false);
});

test('device-only removal failure releases the stale-save retirement guard while remote-deleted work keeps it', async () => {
  const draftSource = ts.createSourceFile('firstProjectDraft.ts', readFileSync(new URL('../src/features/publishing/firstProjectDraft.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = find(node => ts.isFunctionDeclaration(node) && node.name?.getText(draftSource) === 'clearDraftWorkspace', draftSource);
  const retiredDrafts = new Set();
  const context = vm.createContext({ retiredDrafts, keyFor: (...args) => args.join(':'), clearFirstProjectDraft: async () => { throw Error('Device unavailable'); }, readFirstProjectDraft: async () => null });
  const remove = evaluate(`async (${declaration.parameters.map(parameter => parameter.getText(draftSource)).join(',')}) => ${declaration.body.getText(draftSource)}`, context);
  await assert.rejects(remove('account', 'profile', 'local', true), /Device unavailable/);
  assert.equal(retiredDrafts.has('account:profile:local'), false);
  await assert.rejects(remove('account', 'profile', 'remote'), /Device unavailable/);
  assert.equal(retiredDrafts.has('account:profile:remote'), true);
});

test('only an explicit mobile recovery opt-in returns an unassigned device workspace; category identity participates in its fingerprint', () => {
  const rows = [{ draft: real('assigned', 'portal-a'), updatedAt: '2026-12-21' }, { draft: pending(), updatedAt: '2026-12-23' }];
  assert.equal(storage.latestDeviceDraft(rows, ['portal-a']).draft.id, 'assigned');
  assert.equal(storage.latestDeviceDraft(rows, ['portal-a'], true).draft.id, 'local-draft');
  assert.equal(storage.latestDeviceDraft([{ ...rows[1], committed: { projectId: 'published' } }], [], true), null);
  const content = { metadata: {}, media: [file], draft: real('id', 'portal-a') };
  assert.notEqual(storage.draftWorkspaceFingerprint(content), storage.draftWorkspaceFingerprint({ ...content, draft: real('id', 'portal-b') }));
  assert.equal(storage.draftWorkspaceFingerprint(content), storage.draftWorkspaceFingerprint({ ...content, media: [{ ...file, previewUrl: null }] }));
  assert.equal(storage.draftWorkspaceFingerprint({ draft: content.draft, metadata: content.metadata, media: content.media }), storage.draftWorkspaceFingerprint({ metadata: content.metadata, media: content.media, draft: content.draft }), 'Saving and restoring use the same fingerprint regardless of draft property insertion order.');
});

test('deferred setup import retires only its exact captured snapshot after the replacement checkpoint is durable', async () => {
  const sourceSetup = { title: 'Imported work', summary: 'A saved description', portal: 'new', name: 'New Portal', iconName: 'lucide:orbit', creatingPortal: true };
  const h = harness({ initialTitle: sourceSetup.title, initialSummary: sourceSetup.summary, sourceSetup, readSetupDraft: () => ({ ...sourceSetup }) });
  h.context.clearSetupDraft = (...args) => h.calls.push(['clear-setup', ...args]);
  await h.context.saveLocalDraft();
  assert.deepEqual(h.calls.map(call => call[0]), ['checkpoint', 'clear-setup']);
  assert.deepEqual(h.calls.at(-1), ['clear-setup', 'account', 'profile']);
  const failed = harness({ initialTitle: sourceSetup.title, initialSummary: sourceSetup.summary, sourceSetup, readSetupDraft: () => ({ ...sourceSetup }), saveFirstProjectDraft: async () => { throw Error('Local quota'); } });
  failed.context.clearSetupDraft = () => assert.fail('The import must remain until checkpoint success.');
  await assert.rejects(failed.context.saveLocalDraft(), /Local quota/);
});

test('deferred setup retirement preserves another tab edits to every captured field and never guesses without a source snapshot', async () => {
  const sourceSetup = { title: 'Imported work', summary: 'A saved description', portal: 'portal-a', name: 'Original', iconName: 'lucide:orbit', creatingPortal: true };
  for (const changed of [
    { ...sourceSetup, title: 'Edited title' }, { ...sourceSetup, summary: 'Edited description' },
    { ...sourceSetup, portal: 'portal-b' }, { ...sourceSetup, name: 'Different Portal' },
    { ...sourceSetup, iconName: 'lucide:star' }, { ...sourceSetup, creatingPortal: undefined },
  ]) {
    const h = harness({ initialTitle: sourceSetup.title, initialSummary: sourceSetup.summary, sourceSetup, readSetupDraft: () => changed });
    h.context.clearSetupDraft = () => assert.fail('Changed source setup belongs to the other tab.');
    await h.context.saveLocalDraft();
  }
  const h = harness({ categoryId: 'portal-a', initialTitle: sourceSetup.title, initialSummary: sourceSetup.summary, readSetupDraft: () => ({ ...sourceSetup }) });
  h.context.clearSetupDraft = () => assert.fail('No source snapshot was captured for this deferred opening.');
  await h.context.saveLocalDraft();
});

test('ordinary WEB setup retirement retains its established Portal/title/summary matching', async () => {
  const draft = real('web-draft', 'portal-a');
  const h = harness({ draft, deferPortalSelection: false, categoryId: 'portal-a', initialTitle: 'Imported work', initialSummary: 'Description', readSetupDraft: () => ({ title: ' Imported work ', summary: 'Description ', portal: 'portal-a', name: 'Unchanged legacy behavior' }) });
  h.context.clearSetupDraft = (...args) => h.calls.push(['clear-setup', ...args]);
  await h.context.saveLocalDraft();
  assert.equal(h.calls.at(-1)[0], 'clear-setup');
});

test('actual destination service filters draft and profile and refuses empty destinations before querying', async () => {
  const serviceSource = ts.createSourceFile('contentServices.ts', readFileSync(new URL('../src/services/supabase/contentServices.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const method = find(node => ts.isMethodDeclaration(node) && node.name.getText(serviceSource) === 'setDraftCategory', serviceSource);
  const expression = `async (${method.parameters.map(parameter => parameter.getText(serviceSource)).join(',')}) => ${method.body.getText(serviceSource)}`;
  const calls = []; const row = { id: 'draft', profile_id: 'profile', category_id: 'portal-b' };
  const chain = { update: value => { calls.push(['update', value]); return chain; }, eq: (...args) => { calls.push(['eq', ...args]); return chain; }, select: () => chain, single: async () => ({ data: row, error: null }) };
  class ServiceError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const context = vm.createContext({ requireSupabase: () => ({ from: name => { calls.push(['from', name]); return chain; } }), PublishServiceError: ServiceError, draftFromRow: value => value });
  const change = evaluate(expression, context);
  await assert.rejects(change('draft', 'profile', ''), error => error.code === 'category_not_found'); assert.deepEqual(calls, []);
  assert.equal(await change('draft', 'profile', 'portal-b'), row);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['from', 'project_drafts'], ['update', { category_id: 'portal-b' }], ['eq', 'id', 'draft'], ['eq', 'profile_id', 'profile']]);
  chain.single = async () => ({ error: { code: '42501', message: 'Denied' } });
  await assert.rejects(change('draft', 'profile', 'portal-b'), error => error.code === 'not_owner');
});
