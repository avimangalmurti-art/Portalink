import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const assetTypes = sourceModule('src/features/publishing/assetTypes.ts');
const cardSummary = sourceModule('src/domain/projects/cardSummary.ts');
const projectPresentation = sourceModule('src/features/publishing/projectPresentation.ts', { './assetTypes': assetTypes });
const persistedMediaAttachments = sourceModule('src/features/media/persistedMediaAttachments.ts', { '../publishing/assetTypes': assetTypes });

const text = readFileSync(new URL('../src/features/publishing/usePublishProject.ts', import.meta.url), 'utf8');
const source = ts.createSourceFile('usePublishProject.ts', text, ts.ScriptTarget.Latest, true);
assert.equal(source.parseDiagnostics.length, 0);
function find(predicate) {
  let result;
  const visit = node => { if (result) return; if (predicate(node)) result = node; else ts.forEachChild(node, visit); };
  visit(source); assert.ok(result, 'Expected actual publishing callback'); return result;
}
const callback = name => find(node => ts.isVariableDeclaration(node) && node.name.getText(source) === name).initializer.arguments[0].getText(source);
const initialization = find(node => ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect' && node.arguments[0]?.getText(source).includes('const requestKey =')).arguments[0].getText(source);
const evaluate = (expression, context) => {
  vm.runInContext(ts.transpileModule(`result = (${expression});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return context.result;
};
const tick = () => new Promise(setImmediate);
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

function database() {
  const stores = new Map();
  const indexedDB = { open() {
    const request = {};
    setImmediate(() => {
      request.result = { createObjectStore: name => stores.set(name, new Map()), close() {}, transaction() {
        let pending = 0, ended = false;
        const tx = { abort() { ended = true; tx.onabort?.(); }, objectStore(name) {
          const store = stores.get(name);
          const run = action => { pending++; const req = {}; setImmediate(() => { if (ended) return; req.result = action(); req.onsuccess?.(); pending--; if (!pending) setImmediate(() => { if (!pending && !ended) { ended = true; tx.oncomplete?.(); } }); }); return req; };
          return { get: key => run(() => store.get(key)), getAll: () => run(() => [...store.values()]), put: (value, key) => run(() => store.set(key, value)), delete: key => run(() => store.delete(key)) };
        } }; return tx;
      } };
      if (!stores.size) request.onupgradeneeded?.(); request.onsuccess?.();
    }); return request;
  } };
  return sourceModule('src/features/publishing/firstProjectDraft.ts', {}, { indexedDB, File, Blob });
}
const record = (overrides = {}) => ({
  version: 1, accountId: 'account', profileId: 'profile', updatedAt: '2026-10-19T10:00:00Z',
  draft: { id: 'draft', profileId: 'profile', categoryId: 'portal', createdAt: '2026-10-19T09:00:00Z', metadata: { title: '', summary: '' } },
  metadata: { title: 'A project', summary: 'The work behind it.', accessLevel: 'private' }, location: 'London', stage: 'review',
  media: [{ id: 'file', file: new File(['art'], 'work.png', { type: 'image/png', lastModified: 123 }), fileName: 'work.png', order: 0, family: 'image', isCover: true, previewUrl: 'blob:temporary', metadata: { coverCrop: { x: 0.2, y: 0.3, zoom: 1.5 } } }],
  persisted: [], attachments: [], ...overrides,
});

function operationHarness(overrides = {}) {
  const calls = [], states = {};
  const opening = { active: true, isOpen: true, accountId: 'account', profileId: 'profile', categoryId: 'portal', resumeId: 'draft' };
  const saved = record();
  const context = vm.createContext({
    Error, result: undefined, isOpen: true, profileId: 'profile', categoryId: 'portal', isOwner: true,
    auth: { user: { id: 'account' }, loginSession: {} }, firstProject: false, persistWorkspace: true, resumeId: 'draft',
    initialTitle: undefined, initialSummary: undefined, initialCardSummary: undefined, presetMadeIn: '', activation: false, draftAttempt: 0,
    workspace: { persist: true }, deferPortalSelection: false, isChangingPortal: false,
    changingPortal: { current: null }, pendingLocalRetirement: { current: null },
    opening, currentOpening: { current: opening }, draftRequestRef: { current: null }, draftCompleted: { current: false },
    initializedOpening: { current: { opening, draftId: saved.draft.id } }, remoteDiscarded: { current: false },
    checkpointSignature: { current: null }, checkpointRevision: { current: 0 }, committedPublish: { current: undefined },
    latestWorkspace: { current: { draft: saved.draft, metadata: saved.metadata, location: saved.location, stage: saved.stage, media: saved.media, restoringDraft: false, opening } },
    upload: { getCheckpoint: () => ({ persisted: [], attachments: [] }) },
    projectService: { getDraft: async () => saved.draft, createDraft: async () => { calls.push('unexpected-create'); return saved.draft; }, updateDraft: async () => calls.push('remote-save') },
    readFirstProjectDraft: async () => saved,
    saveFirstProjectDraft: async value => calls.push(['checkpoint', value]),
    draftWorkspaceFingerprint: database().draftWorkspaceFingerprint,
    readSetupDraft: () => null, clearSetupDraft: () => calls.push('clear-setup'),
    restoreMedia: media => calls.push(['restore-media', media]), restoreUpload: (value, media) => calls.push(['restore-upload', value, media]),
    ...overrides,
  });
  context.getUploadCheckpoint = () => context.upload.getCheckpoint();
  for (const name of ['DraftError', 'RestoringDraft', 'Draft', 'Metadata', 'HasChosenLocation', 'IgnoreInferredLocation', 'FirstProjectStage', 'Step', 'HasCommittedProject', 'HasDiscardedDraft', 'CheckpointStatus', 'LocalDraftError', 'DiscardError', 'IsDiscarding', 'Result']) context[`set${name}`] = value => { states[name] = value; calls.push([name, value]); };
  context.updateLocation = value => { states.location = value; };
  return { context, calls, states, initialize: () => evaluate(initialization, context)(), save: (...args) => evaluate(callback('saveLocalDraft'), context)(...args) };
}

function dialogHarness(presentation, changes = {}) {
  const calls = [], hookCalls = [];
  const slots = []; let cursor = 0;
  const react = { ...React, useEffect() {}, useRef: current => { const i = cursor++; return slots[i] ??= { current }; }, useState: initial => { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; } };
  const flow = {
    step: 'metadata', state: 'editing', firstProjectStage: 'files', unifiedStage: 'files', isOwner: true, isDirty: true,
    draft: { id: 'draft' }, metadata: { title: 'Project', summary: '' }, fieldErrors: {}, media: { items: [{}], state: 'ready' },
    upload: {}, publish: {}, inferredRelevance: {}, discard: async () => { calls.push('discard'); return true; },
    saveLocalDraft: async () => calls.push('save'), ...changes,
  };
  const { PublishProjectDialog } = sourceModule('src/features/publishing/PublishProjectDialog.tsx', new Proxy({
    react,
    './usePublishProject': { usePublishProject: (...args) => { hookCalls.push(args); return flow; } },
    './validation': { TITLE_MAX_LENGTH: 80 },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
  }, { has: () => true, get(target, key) { return target[key] ?? new Proxy({}, { get: (_, property) => property }); } }));
  const resumeDraft = record().draft;
  const render = () => { cursor = 0; return PublishProjectDialog({ isOpen: true, profileId: 'profile', categoryId: 'portal', categoryLabel: 'Work', resumeDraft, onClose: () => calls.push('close'), onPublished() {} }); };
  return { calls, hookCalls, tree: render(), render, resumeDraft };
}

test('MOBILE and WEB close await durable saving, retain work on failure and never discard authored work implicitly', async () => {
  for (const presentation of ['mobile', 'web']) {
    const pending = deferred(), h = dialogHarness(presentation, { saveLocalDraft: () => { h.calls.push('save'); return pending.promise; } });
    const close = h.tree.props.onClose(), repeated = h.tree.props.onClose(); await tick(); assert.deepEqual(h.calls, ['save']);
    pending.resolve(); await Promise.all([close, repeated]); assert.deepEqual(h.calls, ['save', 'close']);
    const failed = dialogHarness(presentation, { saveLocalDraft: async () => { throw Error('Local quota'); } });
    await failed.tree.props.onClose(); assert.deepEqual(failed.calls, []);
    const committed = dialogHarness(presentation, { isDirty: false, hasCommittedProject: true });
    await committed.tree.props.onClose(); assert.deepEqual(committed.calls, ['save', 'close']);
    const stale = dialogHarness(presentation, { isOpeningCurrent: () => false });
    await stale.tree.props.onClose(); assert.deepEqual(stale.calls, ['save']);
    const empty = dialogHarness(presentation, { isDirty: false });
    await empty.tree.props.onClose(); assert.deepEqual(empty.calls, ['discard', 'close']);
  }
});

test('actual dialog forwards durable recovery on both platforms while preserving their frame, location and profile behavior', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = dialogHarness(presentation), args = h.hookCalls[0];
    assert.equal(h.tree.type, presentation === 'mobile' ? 'ProjectFormScreen' : 'ProjectFormDialog');
    assert.equal(h.tree.props.mobileFlow, presentation === 'mobile');
    assert.equal(args[4], presentation === 'mobile');
    assert.equal(args[5], false);
    assert.equal(args[7].persist, true);
    assert.equal(args[7].resume, h.resumeDraft);
    assert.equal(args[7].awaitProfile, presentation === 'mobile');
  }
});

test('an ordinary WEB draft restored at review keeps the desktop frame around the shared upload process', async () => {
  const h = dialogHarness('web', { step: 'preview', canPublish: true });
  assert.equal(h.tree.type, 'ProjectFormDialog');
  assert.equal(h.tree.props.mobileFlow, false);
  assert.equal(elements(h.tree, node => node.type === 'MobilePublishFlow').length, 0);
  assert.equal(elements(h.tree, node => node.type === 'UnifiedPublishFlow').length, 1);
  await h.tree.props.onClose(); assert.deepEqual(h.calls, ['save', 'close']);
});

function elements(tree, predicate) {
  const result = [];
  const visit = value => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (React.isValidElement(value)) {
      if (predicate(value)) result.push(value);
      visit(value.props.children); visit(value.props.notices); visit(value.props.confirmation);
    }
  };
  visit(tree); return result;
}

test('neither presentation can close while selected files are still being prepared', async () => {
  for (const presentation of ['mobile', 'web']) {
    const h = dialogHarness(presentation, { media: { items: [{}], state: 'selecting' } });
    assert.equal(h.tree.props.closeDisabled, true);
    await h.tree.props.onClose(); assert.deepEqual(h.calls, []);
  }
});

test('mobile Files omits routine save status and discard but retains failed-save recovery', async () => {
  for (const localDraftStatus of ['saving', 'saved']) {
    const h = dialogHarness('mobile', { localDraftStatus });
    assert.equal(elements(h.tree, node => 'data-upload-draft-status' in node.props).length, 0);
    assert.equal(elements(h.tree, node => node.props.children === 'Discard draft').length, 0);
  }
  const h = dialogHarness('mobile', { localDraftStatus: 'error' });
  const status = elements(h.tree, node => 'data-upload-draft-status' in node.props)[0];
  assert.equal(elements(status, node => node.props.role === 'status')[0].props.children, 'Not saved on this device');
  assert.equal(elements(h.tree, node => node.props.children === 'Discard draft').length, 0);
  elements(status, node => node.props.children === 'Retry save')[0].props.onClick();
  await tick();
  assert.deepEqual(h.calls, ['save']);
});

test('mobile Details and Review and desktop retain failed-save retry and explicit discard on failed cleanup', async () => {
  for (const [presentation, stage] of [
    ['mobile', { unifiedStage: 'details' }],
    ['mobile', { step: 'preview' }],
    ['web', {}],
  ]) {
    let canDiscard = false;
    const h = dialogHarness(presentation, { ...stage, localDraftStatus: 'error', discard: async () => { h.calls.push('discard'); return canDiscard; } });
    const status = elements(h.tree, node => 'data-upload-draft-status' in node.props)[0];
    assert.equal(status.props['data-presentation'], presentation);
    assert.equal(elements(status, node => node.props.role === 'status')[0].props.children, 'Not saved on this device');
    elements(status, node => node.props.children === 'Retry save')[0].props.onClick(); await tick();
    assert.deepEqual(h.calls, ['save']);
    elements(status, node => node.props.children === 'Discard draft')[0].props.onClick();
    let tree = h.render(); assert.equal(tree.props.confirmation.props.title, 'Discard this draft?');
    await tree.props.confirmation.props.onDiscard(); assert.deepEqual(h.calls, ['save', 'discard']);
    tree = h.render(); assert.ok(tree.props.confirmation);
    canDiscard = true; await tree.props.confirmation.props.onDiscard();
    assert.deepEqual(h.calls, ['save', 'discard', 'discard', 'close']);
  }
});

test('a missing resumed draft offers removal of only its saved copy on WEB as well as MOBILE', async () => {
  for (const presentation of ['mobile', 'web']) {
    const h = dialogHarness(presentation, { draft: undefined, draftError: 'No longer available', removeLocalDraft: async () => { h.calls.push('remove-local'); return true; } });
    const remove = elements(h.tree, node => node.props.children === 'Remove saved copy')[0];
    assert.ok(remove); remove.props.onClick();
    const confirmation = h.render().props.confirmation;
    assert.equal(confirmation.props.title, 'Remove saved copy?');
    await confirmation.props.onDiscard();
    assert.deepEqual(h.calls, ['remove-local', 'close']);
  }
});

function durablePublishingHarness(store, services, initial = {}) {
  const slots = [], effects = [], uploadOptions = []; let cursor = 0, presentation = initial.presentation ?? 'web';
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const slot = initialize => { const index = cursor++; return slots[index] ??= initialize(); };
  const memo = (fn, deps) => { const state = slot(() => ({})); if (!same(state.deps, deps)) { state.value = fn(); state.deps = deps; } return state.value; };
  const react = {
    useRef: value => slot(() => ({ current: value })), useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps),
    useState: initial => { const state = slot(() => ({ value: typeof initial === 'function' ? initial() : initial })); return [state.value, next => { state.value = typeof next === 'function' ? next(state.value) : next; }]; },
    useEffect: (fn, deps) => { const state = slot(() => ({})); if (!same(state.deps, deps)) effects.push(() => { state.cleanup?.(); state.cleanup = fn(); state.deps = deps; }); },
  };
  const media = { items: [], get isComplete() { return this.items.length > 0; }, capability: { isAvailable: true }, restore: items => { media.items = items; }, clear: () => { media.items = []; }, releaseOwnership() {},
    assignPresentation: (plan, roles) => { media.items = media.items.map(item => ({ ...item, metadata: { ...item.metadata, projectPresentation: plan, projectRole: roles?.[item.id] ?? item.metadata?.projectRole ?? 'unassigned' } })); },
    setPresentationMetadata: (id, patch) => { media.items = media.items.map(item => item.id === id ? { ...item, metadata: { ...item.metadata, ...patch } } : item); },
  };
  const upload = { persisted: [], attachments: [], phase: 'idle', isBusy: false,
    reset: () => { upload.persisted = []; upload.attachments = []; },
    restore: saved => { upload.persisted = saved.persisted; upload.attachments = saved.attachments; },
    getCheckpoint: () => ({ persisted: upload.persisted, attachments: upload.attachments }),
  };
  const { usePublishProject } = sourceModule('src/features/publishing/usePublishProject.ts', {
    react, './firstProject': { EMPTY_CREATION: {}, composeProjectDescription: () => '' }, './firstProjectDraft': store,
    './setupDraft': { readSetupDraft: () => null, clearSetupDraft() {} },
    '../../contexts/ServicesContext': { useServices: () => services }, '../../contexts/ProfileDataContext': { useProfileData: () => ({ invalidateProfiles() {}, cacheProfile() {} }) },
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 'account' }, viewerProfileId: 'profile' }) },
    '../../hooks/useAsyncAction': { useAsyncAction: run => ({ run, status: 'idle', isLoading: false }) },
    './useMediaPreparation': { useMediaPreparation: () => media }, './useMediaUpload': { useMediaUpload: (_capability, options) => { uploadOptions.push(options); return upload; } },
    './validation': { validateTitle: () => null }, '../../domain/discovery/ranking': { deriveProjectRelevance: () => initial.relevance ?? {} },
    '../../domain/projects/cardSummary': cardSummary,
    './projectPresentation': projectPresentation,
    '../media/persistedMediaAttachments': persistedMediaAttachments,
  }, { structuredClone, window: { addEventListener() {}, removeEventListener() {} }, document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} } });
  const h = { media, upload, uploadOptions, render(nextPresentation = presentation) {
    presentation = nextPresentation; cursor = 0;
    h.output = usePublishProject('profile', 'portal', true, 'Work', presentation === 'mobile', false, '', { persist: true, resume: initial.resume, awaitProfile: presentation === 'mobile', initialMetadata: initial.initialMetadata });
    effects.splice(0).forEach(run => run()); return h.output;
  }, async settle() { for (let i = 0; i < 6; i++) { await tick(); h.render(); } return h.output; }, dispose() { slots.forEach(state => state.cleanup?.()); } };
  h.render(); return h;
}

test('actual WEB publishing hook checkpoints and reloads exact files, Private details and upload ledger, retaining one draft through both resize directions', async () => {
  const store = database(), saved = record(); let creates = 0, reads = 0;
  const services = { projects: {
    createDraft: async () => { creates++; return saved.draft; },
    getDraft: async id => { assert.equal(id, saved.draft.id); reads++; return saved.draft; },
    updateDraft: async () => saved.draft,
  }, profiles: {} };
  const first = durablePublishingHarness(store, services); let output = await first.settle();
  first.media.items = saved.media;
  output.setField('title', saved.metadata.title); output.setField('summary', saved.metadata.summary);
  output.setCitationFields({ accessLevel: 'private', madeOn: '2026-10-20' }); output.setLocation(saved.location); output.setStep('preview');
  first.upload.persisted = [{ objectId: 'stored', storagePath: 'profile/draft/stored', preparedId: saved.media[0].id }];
  output = first.render(); await output.saveLocalDraft();
  assert.equal(creates, 1); assert.equal(first.uploadOptions.at(-1).enabled, true); first.dispose();

  const reloaded = durablePublishingHarness(store, services, { resume: saved.draft }); output = await reloaded.settle();
  assert.equal(creates, 1); assert.equal(reads, 1); assert.equal(output.draft.id, saved.draft.id);
  assert.equal(output.metadata.title, saved.metadata.title); assert.equal(output.metadata.summary, saved.metadata.summary);
  assert.equal(output.metadata.accessLevel, 'private'); assert.equal(output.metadata.madeOn, '2026-10-20');
  assert.equal(output.location, saved.location); assert.equal(output.step, 'metadata');
  assert.equal(output.unifiedStage, 'type', 'An older review needs its first explicit project type choice');
  assert.equal(reloaded.media.items[0].id, saved.media[0].id); assert.equal(await reloaded.media.items[0].file.text(), 'art');
  assert.equal(reloaded.media.items[0].file.lastModified, 123); assert.equal(reloaded.media.items[0].isCover, true);
  assert.deepEqual(reloaded.media.items[0].metadata.coverCrop, saved.media[0].metadata.coverCrop);
  assert.equal(reloaded.upload.persisted[0].objectId, 'stored');
  for (const presentation of ['mobile', 'web']) {
    output = reloaded.render(presentation); await reloaded.settle(); output = reloaded.output;
    assert.equal(output.draft.id, saved.draft.id); assert.equal(output.isOpeningCurrent(), true);
    assert.equal(reloaded.uploadOptions.at(-1).enabled, true); assert.equal(creates, 1); assert.equal(reads, 1);
  }
  output.setField('title', 'Saved again after resizing'); output = reloaded.render(); await output.saveLocalDraft();
  assert.equal((await store.readFirstProjectDraft('account', 'profile', 'draft')).metadata.title, 'Saved again after resizing');
  reloaded.dispose();
});

test('Card summary survives setup handoff, normalizes authored input and checkpoints without other details', async () => {
  const store = database(), saved = record();
  const services = { projects: { createDraft: async () => saved.draft, getDraft: async () => saved.draft, updateDraft: async () => saved.draft }, profiles: {} };
  const first = durablePublishingHarness(store, services, { initialMetadata: { title: '', summary: '', cardSummary: 'Short setup summary' } });
  let output = await first.settle();
  assert.equal(output.metadata.cardSummary, 'Short setup summary');
  assert.equal(output.isDirty, true);
  output.setField('cardSummary', `A\r\nnew\u2028line ${'🌍'.repeat(100)}`);
  output = first.render();
  assert.equal(cardSummary.cardSummaryLength(output.metadata.cardSummary), 80);
  assert.doesNotMatch(output.metadata.cardSummary, /[\r\n\u2028\u2029]/u);
  const expected = output.metadata.cardSummary;
  await output.saveLocalDraft();
  const snapshot = await store.readFirstProjectDraft('account', 'profile', 'draft');
  assert.equal(snapshot.metadata.cardSummary, expected);
  assert.equal(snapshot.metadata.title, '');
  assert.equal(snapshot.metadata.summary, '');
  first.dispose();
  const reopened = durablePublishingHarness(store, services, { resume: saved.draft });
  output = await reopened.settle();
  assert.equal(output.metadata.cardSummary, expected);
  assert.equal(output.isDirty, true);
  reopened.dispose();
});

test('malformed recovered Card summaries block publishing and focus the field without losing the draft', async () => {
  for (const invalid of ['x'.repeat(81), 'Two\nlines']) {
    const store = database(), saved = record();
    saved.metadata.cardSummary = invalid;
    await store.saveFirstProjectDraft(saved, 'draft');
    let remoteSaves = 0;
    const services = { projects: { getDraft: async () => saved.draft, updateDraft: async () => { remoteSaves++; return saved.draft; } }, profiles: {} };
    const h = durablePublishingHarness(store, services, { resume: saved.draft });
    let output = await h.settle();
    assert.equal(output.metadata.cardSummary, invalid);
    assert.equal(output.canPublish, false);
    assert.equal(output.blockingReason, cardSummary.validateCardSummary(invalid));
    await output.goToPreview(); output = h.render();
    assert.equal(output.invalidField, 'cardSummary');
    assert.equal(output.fieldErrors.cardSummary, cardSummary.validateCardSummary(invalid));
    assert.equal(remoteSaves, 0);
    assert.equal(output.metadata.cardSummary, invalid);
    h.dispose();
  }
});

test('WEB publication retains inferred geography, explicit opt-out and explicit location choices before and after reload', async () => {
  for (const choice of ['inferred', 'ignored', 'manual']) {
    const store = database(), saved = record({ location: '' }), publications = [];
    const relevance = { topicKeys: ['architecture'], contentGeography: { label: 'London' }, geographicScope: 'place_specific', geographyConfidence: 0.8 };
    const services = { projects: {
      createDraft: async () => saved.draft, getDraft: async () => saved.draft, updateDraft: async () => saved.draft,
      publishProject: async input => { publications.push(input); throw Error('Stopped at publication boundary'); },
    }, profiles: {} };
    const first = durablePublishingHarness(store, services, { relevance }); let output = await first.settle();
    first.media.items = saved.media; first.upload.attachments = [{ id: 'stored', storagePath: 'profile/draft/stored' }];
    output.setField('title', 'An idea about London'); output.setCitationFields({ accessLevel: 'private' });
    if (choice === 'ignored') output.setIgnoreInferredLocation(true);
    if (choice === 'manual') output.setLocation('Paris');
    first.render(); output = await first.settle();
    await assert.rejects(output.publish.run(), /Stopped at publication boundary/);
    const checkpoint = await store.readFirstProjectDraft('account', 'profile', 'draft');
    assert.equal(checkpoint.hasChosenLocation, choice === 'manual');
    assert.equal(checkpoint.ignoreInferredLocation, choice === 'ignored'); first.dispose();

    const reopened = durablePublishingHarness(store, services, { resume: saved.draft, relevance }); output = await reopened.settle();
    await assert.rejects(output.publish.run(), /Stopped at publication boundary/);
    assert.equal(publications.length, 2);
    for (const input of publications) {
      assert.equal(Object.hasOwn(input, 'location'), choice === 'manual');
      if (choice === 'manual') assert.equal(input.location, 'Paris');
      assert.equal(input.relevance.contentGeography?.label ?? null, choice === 'ignored' ? null : 'London');
      assert.equal(input.relevance.geographicScope, choice === 'ignored' ? 'location_independent' : 'place_specific');
    }
    assert.equal(output.ignoreInferredLocation, choice === 'ignored'); reopened.dispose();
  }
});

test('legacy MOBILE checkpoints retain their manual location behavior and acquire durable choice flags without losing files', async () => {
  for (const location of ['', 'London']) {
    const store = database(), saved = record({ location }), publications = [];
    saved.attachments = [{ id: 'stored', storagePath: 'profile/draft/stored' }];
    await store.saveFirstProjectDraft(saved, saved.draft.id);
    const services = { projects: { getDraft: async () => saved.draft, updateDraft: async () => saved.draft,
      createDraft: async () => assert.fail('A legacy checkpoint must keep its existing draft'),
      publishProject: async input => { publications.push(input); throw Error('Stopped at publication boundary'); },
    }, profiles: {} };
    const h = durablePublishingHarness(store, services, { resume: saved.draft, presentation: 'mobile' }); let output = await h.settle();
    await assert.rejects(output.publish.run(), /Stopped at publication boundary/);
    assert.equal(publications[0].location, location); assert.equal(output.ignoreInferredLocation, false);
    const upgraded = await store.readFirstProjectDraft('account', 'profile', 'draft');
    assert.equal(upgraded.hasChosenLocation, true); assert.equal(upgraded.ignoreInferredLocation, false);
    assert.equal(await upgraded.media[0].file.text(), 'art');
    output = h.render('web'); await h.settle(); output = h.output;
    await assert.rejects(output.publish.run(), /Stopped at publication boundary/);
    assert.equal(publications[1].location, location); h.dispose();
  }
});

test('missing remote draft fails closed without recreating it or losing the local checkpoint', async () => {
  const saved = record(), h = operationHarness({ readFirstProjectDraft: async () => saved, projectService: { getDraft: async () => null, createDraft: async () => assert.fail('Must not recreate possibly published work') } });
  h.initialize(); await tick(); await tick();
  assert.match(h.states.DraftError, /no longer available/);
  assert.equal(h.states.Draft, undefined);
  assert.equal(h.calls.some(([name]) => name === 'restore-media'), false);
  assert.equal(saved.media[0].file.name, 'work.png');
});

test('late restore from an old opening never replaces the current opening fields or files', async () => {
  for (const cleanup of [true, false]) {
    const read = deferred(), h = operationHarness({ projectService: { getDraft: () => read.promise } });
    const stop = h.initialize(); await tick();
    if (cleanup) stop(); else { h.context.opening.active = false; h.context.currentOpening.current = { active: true }; }
    read.resolve(record().draft); await tick(); await tick();
    assert.equal(h.states.Metadata, undefined); assert.equal(h.states.Draft, undefined);
    assert.equal(h.calls.some(([name]) => name === 'restore-media'), false);
  }
});

test('checkpoint uses confirmed upload output before React rerenders and does not acknowledge an old opening', async () => {
  const confirmed = { persisted: [{ objectId: 'stored', storagePath: 'path' }], attachments: [{ id: 'stored', storagePath: 'path' }] };
  const h = operationHarness({ upload: { attachments: [], persisted: [], getCheckpoint: () => confirmed } });
  await h.save();
  const checkpoint = h.calls.find(([name]) => name === 'checkpoint')[1];
  assert.equal(checkpoint.attachments, confirmed.attachments); assert.equal(checkpoint.persisted, confirmed.persisted);
  const pending = deferred(), old = operationHarness({ saveFirstProjectDraft: () => pending.promise });
  const save = old.save(); old.context.currentOpening.current = { active: true }; pending.resolve(); await save;
  assert.equal(old.context.checkpointSignature.current, null);
  assert.notEqual(old.states.CheckpointStatus, 'saved');
});

test('an uninitialized new opening cannot checkpoint its predecessor’s draft', async () => {
  const h = operationHarness(); h.context.initializedOpening.current = null;
  await assert.rejects(h.save(), /still opening/);
  assert.equal(h.calls.some(([name]) => name === 'checkpoint'), false);
  h.context.initializedOpening.current = { opening: h.context.opening, draftId: 'draft' };
  h.context.latestWorkspace.current.draft = { ...record().draft, profileId: 'other-profile' };
  await assert.rejects(h.save(), /still opening/);
  assert.equal(h.calls.some(([name]) => name === 'checkpoint'), false);
});

test('removing every field and file overwrites an older checkpoint with the actual empty state', async () => {
  const h = operationHarness(); h.context.checkpointSignature.current = 'previous-content';
  Object.assign(h.context.latestWorkspace.current, { metadata: { title: '', summary: '' }, location: '', media: [], stage: 'files' });
  await h.save();
  const saved = h.calls.find(([name]) => name === 'checkpoint')[1];
  assert.equal(saved.metadata.title, ''); assert.equal(saved.metadata.summary, ''); assert.equal(saved.media.length, 0);
});

test('effect replay shares one draft request while only its current subscriber restores work', async () => {
  const read = deferred(); let count = 0;
  const h = operationHarness({ projectService: { getDraft: () => { count++; return read.promise; } } });
  const stop = h.initialize(); stop(); h.initialize(); await tick();
  read.resolve(record().draft); await tick(); await tick();
  assert.equal(count, 1);
  assert.equal(h.calls.filter(([name]) => name === 'restore-media').length, 1);
  assert.equal(h.states.Draft.id, 'draft');
});

test('failed local checkpoint reports failure without clearing the setup copy', async () => {
  const h = operationHarness({ initialTitle: 'A project', initialSummary: 'The work behind it.', readSetupDraft: () => ({ portal: 'portal', title: 'A project', summary: 'The work behind it.' }), saveFirstProjectDraft: async () => { throw Error('Device storage full'); } });
  await assert.rejects(h.save(), /storage full/);
  assert.match(h.states.LocalDraftError, /storage full/);
  assert.equal(h.calls.includes('clear-setup'), false);
  assert.equal(h.context.checkpointSignature.current, null);
});

test('matching setup is cleared only after a durable checkpoint; another setup stays intact', async () => {
  for (const title of ['A project', 'A different project']) {
    const pending = deferred();
    const h = operationHarness({ initialTitle: 'A project', initialSummary: 'The work behind it.', readSetupDraft: () => ({ portal: 'portal', title, summary: 'The work behind it.' }), saveFirstProjectDraft: () => pending.promise });
    const save = h.save(); assert.equal(h.calls.includes('clear-setup'), false);
    pending.resolve(); await save;
    assert.equal(h.calls.includes('clear-setup'), title === 'A project');
  }
});

test('a newer setup Card summary cannot be cleared by an older upload checkpoint', async () => {
  for (const cardSummary of ['Original card summary', 'Newer card summary']) {
    const h = operationHarness({ initialTitle: 'A project', initialSummary: 'The work behind it.', initialCardSummary: 'Original card summary',
      readSetupDraft: () => ({ portal: 'portal', title: 'A project', summary: 'The work behind it.', cardSummary }) });
    await h.save();
    assert.equal(h.calls.includes('clear-setup'), cardSummary === 'Original card summary');
  }
});

test('terminal cleanup wins over queued saves and cannot resurrect files or the legacy alias', async () => {
  const db = database(), saved = record();
  await db.saveFirstProjectDraft(saved);
  const pending = db.saveFirstProjectDraft(saved, 'draft');
  const clear = db.clearDraftWorkspace('account', 'profile', 'draft');
  const late = db.saveFirstProjectDraft({ ...saved, metadata: { ...saved.metadata, title: 'Late edit' } }, 'draft');
  await Promise.all([pending, clear, late]);
  assert.equal(await db.readFirstProjectDraft('account', 'profile', 'draft'), null);
  assert.equal(await db.readFirstProjectDraft('account', 'profile'), null);
  await db.saveFirstProjectDraft(saved, 'draft');
  assert.equal(await db.readFirstProjectDraft('account', 'profile', 'draft'), null);
  assert.equal((await db.listDeviceDrafts('account', 'profile', true)).length, 0);
});

test('recovery selection includes unfinished committed handoffs and leaves unavailable portals untouched', async () => {
  const db = database(), earlier = record(), committed = record({
    draft: { ...record().draft, id: 'published-draft' }, updatedAt: '2026-10-19T08:00:00Z', committed: { projectId: 'published' },
  });
  await db.saveFirstProjectDraft(earlier, earlier.draft.id);
  await db.saveFirstProjectDraft(committed, committed.draft.id);
  assert.equal((await db.listDeviceDrafts('account', 'profile')).length, 1);
  const all = await db.listDeviceDrafts('account', 'profile', true);
  assert.equal(all.length, 2); assert.equal(db.latestDeviceDraft(all, ['portal']).draft.id, 'published-draft');
  assert.equal(db.latestDeviceDraft(all, ['another-portal']), null);
  assert.equal((await db.readFirstProjectDraft('account', 'profile', earlier.draft.id)).media[0].file.name, 'work.png');
  assert.equal((await db.listDeviceDrafts('other-account', 'profile', true)).length, 0);
});

test('unavailable saved-copy removal clears only this device checkpoint and preserves work on failure', async () => {
  const h = operationHarness({ draft: null, draftError: 'This draft is no longer available.' });
  const clear = [];
  h.context.clearDraftWorkspace = async (...args) => { clear.push(args); };
  h.context.projectService = new Proxy({}, { get: () => () => assert.fail('Local removal must not call a remote project service') });
  h.context.upload = new Proxy({}, { get: () => () => assert.fail('Local removal must not call upload cleanup') });
  assert.equal(await evaluate(callback('removeLocalDraft'), h.context)(), true);
  assert.deepEqual(clear, [['account', 'profile', 'draft']]);
  assert.equal(h.states.IsDiscarding, false);
  h.context.clearDraftWorkspace = async () => { throw Error('Device unavailable'); };
  assert.equal(await evaluate(callback('removeLocalDraft'), h.context)(), false);
  assert.match(h.states.DiscardError, /could not be removed from this device/);
  assert.equal(h.states.IsDiscarding, false);
});

test('saved-copy removal refuses active drafts and missing recovery/account/error scope', async () => {
  for (const overrides of [
    { draft: record().draft }, { draftError: null }, { resumeId: undefined }, { auth: { user: null } }, { profileId: null },
  ]) {
    const h = operationHarness({ draft: null, draftError: 'Unavailable', ...overrides, clearDraftWorkspace: async () => assert.fail('Guarded state must not clear local work') });
    assert.equal(await evaluate(callback('removeLocalDraft'), h.context)(), false);
  }
});

test('initialization errors require explicit confirmation before removing only the saved copy on either presentation', async () => {
  for (const presentation of ['mobile', 'web']) {
    let removals = 0, allow = false;
    const changes = { draft: null, draftError: 'This draft is no longer available.', removeLocalDraft: async () => { removals++; return allow; }, dismissDiscardError() {} };
    const h = dialogHarness(presentation, changes);
    const action = elements(h.tree, node => node.props.children === 'Remove saved copy')[0];
    assert.ok(action); assert.equal(removals, 0); action.props.onClick();
    let confirmation = h.render().props.confirmation;
    assert.equal(confirmation.props.title, 'Remove saved copy?');
    assert.match(confirmation.props.description, /Published work and uploaded files remain/);
    await confirmation.props.onDiscard(); assert.equal(removals, 1); assert.deepEqual(h.calls, []);
    assert.ok(h.render().props.confirmation);
    allow = true; confirmation = h.render().props.confirmation;
    await confirmation.props.onDiscard(); assert.equal(removals, 2); assert.deepEqual(h.calls, ['close']);
  }
});

test('uploaded and committed checkpoints restore the exact local files and transport state', async () => {
  const react = { useEffect() {}, useCallback: fn => fn, useMemo: fn => fn(), useRef: current => ({ current }), useState: initial => [initial, () => {}] };
  const { useMediaUpload } = sourceModule('src/features/publishing/useMediaUpload.ts', {
    react, '../../contexts/ServicesContext': { useServices: () => ({ media: {} }) },
    '../media/persistedMediaAttachments': { attachmentsFromPersistedMedia: () => assert.fail('Restore must not re-upload') },
    '../../types/publishing': { UploadServiceError: class extends Error {} },
  });
  for (const committed of [undefined, { projectId: 'published', mediaPersisted: true }]) {
    const transport = useMediaUpload({ isAvailable: true });
    const saved = record({ persisted: [{ objectId: 'stored', storagePath: 'path' }], attachments: [{ id: 'stored', storagePath: 'path' }], committed });
    let remoteReads = 0;
    const h = operationHarness({ readFirstProjectDraft: async () => saved, restoreUpload: transport.restore, projectService: { getDraft: async () => { remoteReads++; return saved.draft; }, createDraft: async () => assert.fail('Recovered work must not create another draft') } });
    h.initialize(); await tick(); await tick();
    assert.equal(h.states.Draft, saved.draft);
    assert.equal(h.states.Metadata.title, saved.metadata.title); assert.equal(h.states.Metadata.summary, saved.metadata.summary);
    assert.equal(h.states.Metadata.accessLevel, saved.metadata.accessLevel);
    assert.equal(h.states.Step, committed ? 'preview' : 'metadata');
    if (!committed) assert.equal(h.states.Metadata.unifiedStage, 'type');
    assert.equal(transport.getCheckpoint().attachments, saved.attachments);
    assert.equal(transport.getCheckpoint().persisted, saved.persisted);
    assert.equal(h.context.committedPublish.current, committed);
    assert.equal(remoteReads, committed ? 0 : 1);
    assert.equal(h.calls.find(([name]) => name === 'restore-media')[1][0].file, saved.media[0].file);
  }
});

test('an uncommitted legacy review returns to project type selection while preserving its originals and upload ledger', async () => {
  for (const media of [record().media, []]) {
    const saved = record({ media, attachments: [{ id: 'stored', storagePath: 'path' }], persisted: [{ objectId: 'stored', storagePath: 'path' }] });
    const h = operationHarness({ readFirstProjectDraft: async () => saved });
    h.initialize(); await tick(); await tick();
    assert.equal(h.states.Step, 'metadata');
    assert.equal(h.states.Metadata.unifiedStage, media.length ? 'type' : 'files');
    assert.equal(h.states.Metadata.presentation, undefined, 'No intent is inferred for older work');
    assert.equal(h.states.Metadata.title, saved.metadata.title);
    assert.equal(h.states.Metadata.summary, saved.metadata.summary);
    const restoredMedia = h.calls.find(([name]) => name === 'restore-media')[1];
    assert.equal(restoredMedia, media);
    assert.equal(h.calls.find(([name]) => name === 'restore-upload')[1].attachments, saved.attachments);
    if (media.length) assert.equal(await restoredMedia[0].file.text(), 'art');
  }
});

test('previewing an untyped draft requests project intent and cannot skip directly to publication', async () => {
  const store = database(), saved = record(), remoteSaves = [];
  const services = { projects: { createDraft: async () => saved.draft, updateDraft: async (...args) => { remoteSaves.push(args); return saved.draft; } }, profiles: {} };
  const h = durablePublishingHarness(store, services); let output = await h.settle();
  h.media.items = saved.media;
  output.setField('title', saved.metadata.title);
  output = h.render();
  assert.equal(output.canPublish, false);
  await output.goToPreview();
  output = h.render();
  assert.equal(output.unifiedStage, 'type');
  assert.equal(output.step, 'metadata');
  assert.match(output.presentationIssues.join(' '), /project type/);
  assert.equal(remoteSaves.length, 0, 'A type choice precedes saving a review');
  assert.equal(output.metadata.title, saved.metadata.title);
  assert.equal(h.media.items[0].file, saved.media[0].file);
  h.dispose();
});

test('a committed legacy checkpoint with cleared local media can finish details without choosing a type or publishing again', async () => {
  const store = database(), saved = record({ media: [], committed: { projectId: 'published', mediaPersisted: true, creationDetailsPending: true },
    metadata: { title: 'Already published', summary: 'Keep this description', creationDetails: { madeIn: '2026-10', field: 'Design', answers: { what: '', did: '', learned: 'A detail still to save' } } },
  }), details = [];
  await store.saveFirstProjectDraft(saved, saved.draft.id);
  const services = { projects: {
    createDraft: async () => assert.fail('Committed recovery must not create a draft'),
    getDraft: async () => assert.fail('Committed recovery must not read a consumed remote draft'),
    updateDraft: async () => assert.fail('Committed recovery must not save the consumed draft'),
    publishProject: async () => assert.fail('Committed recovery must not create another project'),
    updateProjectCreationDetails: async (id, value) => details.push([id, value]),
  }, profiles: { getProfile: async () => ({ id: 'profile', projects: [{ id: 'published' }] }) } };
  const h = durablePublishingHarness(store, services, { resume: saved.draft, presentation: 'mobile' }); let output = await h.settle();
  assert.equal(output.hasCommittedProject, true);
  assert.equal(output.unifiedStage, 'review');
  assert.equal(output.presentation, null);
  assert.equal(output.media.items.length, 0);
  assert.equal(output.canPublish, true, 'The final action is a details retry, not a new publication');
  await output.publish.run(); output = h.render();
  assert.equal(details.length, 1); assert.equal(details[0][0], 'published');
  assert.equal(details[0][1].answers.learned, 'A detail still to save');
  assert.equal(output.result.projectId, 'published'); assert.equal(output.step, 'done');
  assert.equal(await store.readFirstProjectDraft('account', 'profile', saved.draft.id), null);
  h.dispose();
});

function publishingHarness(committed = false) {
  const h = operationHarness(), saved = record(), stored = { id: 'stored', storagePath: 'path' };
  Object.assign(h.context, {
    draft: saved.draft, metadata: saved.metadata, manualLocation: true, hasChosenLocation: true, location: saved.location,
    ignoreInferredLocation: false, inferredRelevance: {}, isPublishingRef: { current: false }, validate: () => true,
    waitForProfile: true,
    media: { items: saved.media, capability: { isAvailable: true }, clear: () => h.calls.push('clear-media'), releaseOwnership: () => assert.fail('Durable files must not become session-only') },
    upload: { attachments: [stored], getCheckpoint: () => ({ attachments: [stored], persisted: [{ objectId: 'stored', storagePath: 'path' }] }), upload: async () => assert.fail('Recovered uploads must not transfer again') },
    projectService: {
      updateDraft: async () => h.calls.push('remote-save'),
      publishProject: async input => { h.calls.push('publish'); const result = { projectId: 'published', mediaPersisted: true }; await input.onCommitted(result); return result; },
    },
    profileService: { getProfile: async () => ({ id: 'profile', projects: [{ id: 'published' }] }) },
    cacheProfile: () => h.calls.push('cache-profile'), invalidateProfiles: () => h.calls.push('invalidate'),
    clearDraftWorkspace: async () => h.calls.push('clear-checkpoint'),
  });
  h.context.saveLocalDraft = () => h.save();
  if (committed) h.context.committedPublish.current = { projectId: 'published', mediaPersisted: true };
  return { ...h, publish: () => evaluate(callback('publish'), h.context)() };
}

test('uploaded recovery publishes once without transfer; committed recovery only completes its profile handoff', async () => {
  for (const committed of [false, true]) {
    const h = publishingHarness(committed); await h.publish();
    assert.equal(h.calls.filter(call => call === 'publish').length, committed ? 0 : 1);
    assert.equal(h.calls.filter(call => call === 'remote-save').length, committed ? 0 : 1);
    assert.equal(h.states.Result.projectId, 'published'); assert.equal(h.states.Step, 'done');
    assert.ok(h.calls.indexOf('cache-profile') < h.calls.indexOf('clear-checkpoint'));
  }
});

test('changing opening during a pending checkpoint stops backend publication', async () => {
  const h = publishingHarness(), pending = deferred();
  h.context.saveFirstProjectDraft = () => pending.promise;
  const publishing = h.publish(); h.context.opening.active = false; pending.resolve();
  await assert.rejects(publishing, /session has changed/);
  assert.equal(h.calls.includes('remote-save'), false); assert.equal(h.calls.includes('publish'), false);
});

test('failed local cleanup after remote discard retries only local removal and cannot resume editing', async () => {
  const h = operationHarness(); let clearAttempts = 0;
  Object.assign(h.context, {
    draft: record().draft,
    media: { clear: () => h.calls.push('clear-media') },
    upload: { persisted: [], reset: () => h.calls.push('reset-upload') },
    projectService: { discardDraft: async () => h.calls.push('remote-discard') },
    clearDraftWorkspace: async () => { if (++clearAttempts === 1) throw Error('Device unavailable'); },
  });
  const discard = evaluate(callback('discard'), h.context);
  assert.equal(await discard(), false);
  assert.equal(h.context.remoteDiscarded.current, true); assert.equal(h.states.HasDiscardedDraft, true);
  assert.equal(h.context.draftCompleted.current, true);
  assert.equal(await discard(), true);
  assert.equal(clearAttempts, 2); assert.equal(h.calls.filter(call => call === 'remote-discard').length, 1);
});
