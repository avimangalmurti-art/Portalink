import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const assetTypes = sourceModule('src/features/publishing/assetTypes.ts');
const plans = sourceModule('src/features/publishing/projectPresentation.ts', { './assetTypes': assetTypes });
const persisted = sourceModule('src/features/media/persistedMediaAttachments.ts', { '../publishing/assetTypes': assetTypes });
const source = ts.createSourceFile('usePublishProject.ts', readFileSync(new URL('../src/features/publishing/usePublishProject.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const callbacks = {};
const names = ['updatePresentation', 'setProjectType', 'setPresentationMode', 'setPresentationSetting', 'setFileRole', 'setResourcePath', 'publish'];
function visit(node) {
  if (ts.isVariableDeclaration(node) && names.includes(node.name.getText(source))) callbacks[node.name.getText(source)] = node.initializer.arguments[0].getText(source);
  ts.forEachChild(node, visit);
}
visit(source);
function compile(name, context) {
  vm.runInContext(ts.transpileModule(`result = (${callbacks[name]});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return context.result;
}
const mediaFile = (id, fileName, family, durationSeconds, extra = {}) => ({ id, fileName, family, mimeType: family === 'audio' ? 'audio/wav' : 'video/mp4', capability: family === 'audio' ? 'native' : 'converted', order: id === 'audio' ? 0 : 1, isCover: family === 'video', displayTitle: fileName, sizeBytes: 10, typeLabel: family, previewUrl: `blob:${id}`, metadata: { durationSeconds, relativePath: fileName }, ...extra });
const files = () => [mediaFile('audio', 'sound.wav', 'audio', 190), mediaFile('video', 'film.mov', 'video', 130)];

function authoring() {
  const context = vm.createContext({ ...plans, result: null, metadata: { title: 'My project', summary: 'My description', accessLevel: 'private' }, presentation: null,
    hasCommittedProject: false, upload: { isBusy: false }, isSavingDraft: false, setSaveDraftError() {},
  });
  context.media = {
    items: files(),
    assignPresentation(plan, roles) { this.items = this.items.map(item => ({ ...item, metadata: { ...item.metadata, projectPresentation: plan, projectRole: roles?.[item.id] ?? item.metadata.projectRole ?? 'unassigned' } })); },
    setPresentationMetadata(id, patch) { this.items = this.items.map(item => item.id === id ? { ...item, metadata: { ...item.metadata, ...patch } } : item); },
  };
  context.setMetadata = update => { context.metadata = update(context.metadata); context.presentation = context.metadata.presentation ?? null; };
  for (const name of names.filter(value => value !== 'publish')) context[name] = compile(name, context);
  return context;
}

test('type selection suggests roles once; changing type preserves uploads, details, cover and order', () => {
  const h = authoring(), original = h.media.items.map(({ metadata, ...item }) => item);
  h.setProjectType('audio');
  assert.equal(h.metadata.presentation.mode, 'audio-animated');
  assert.deepEqual(h.media.items.map(item => item.metadata.projectRole), ['audio', 'visual']);
  h.setProjectType('video');
  assert.equal(h.metadata.presentation.mode, 'video-soundtrack');
  assert.deepEqual(h.media.items.map(item => item.metadata.projectRole), ['unassigned', 'unassigned']);
  assert.deepEqual(h.media.items.map(({ metadata, ...item }) => item), original);
  assert.equal(h.metadata.title, 'My project');
  assert.equal(h.metadata.summary, 'My description');
  assert.equal(h.metadata.accessLevel, 'private');
});

test('returning to original video sound flags the former replacement soundtrack for reassignment', () => {
  const h = authoring(); h.setProjectType('video');
  assert.equal(h.media.items[0].metadata.projectRole, 'soundtrack');
  h.setPresentationMode('video');
  assert.equal(h.media.items[0].metadata.projectRole, 'unassigned');
  h.setFileRole('audio', 'support');
  assert.equal(h.media.items[0].metadata.projectRole, 'support');
  h.setFileRole('audio', 'soundtrack');
  assert.equal(h.media.items[0].metadata.projectRole, 'support', 'An invalid hidden soundtrack cannot be assigned');
});

test('changing soundtrack segment and file roles requires explicit consent again', () => {
  const h = authoring(); h.setProjectType('video'); h.setPresentationSetting('soundtrackConfirmed', true);
  h.setPresentationSetting('soundtrackStartSeconds', 30);
  assert.equal(h.metadata.presentation.soundtrackStartSeconds, 30);
  assert.equal(h.metadata.presentation.soundtrackConfirmed, false);
  h.setPresentationSetting('soundtrackConfirmed', true);
  h.setFileRole('audio', 'soundtrack');
  assert.equal(h.metadata.presentation.soundtrackConfirmed, false);
  assert.equal(h.media.items[0].metadata.durationSeconds, 190);
});

function publishing({ valid = true, checkpointComplete = true, committed = false } = {}) {
  const selected = files(), plan = { ...plans.createPresentationPlan('video', selected), soundtrackConfirmed: valid, soundtrackStartSeconds: 30 };
  const roles = plans.suggestPresentationRoles(plan, selected);
  for (const item of selected) item.metadata.projectRole = roles[item.id];
  const stored = selected.map(item => ({ preparedId: item.id, objectId: `private/${item.id}`, storagePath: `private/${item.id}`, sourceUrl: `https://files.example/${item.id}`, fileName: item.fileName, mimeType: item.mimeType, sizeBytes: item.sizeBytes, processingState: 'ready' }));
  const calls = [], opening = { active: true };
  const context = vm.createContext({ ...plans, ...persisted, result: null, opening, currentOpening: { current: opening },
    deferPortalSelection: false, isChangingPortal: false, changingPortal: { current: null }, pendingLocalRetirement: { current: null },
    draft: { id: 'draft', categoryId: 'portal' }, profileId: 'owner', categoryId: 'portal', isPublishingRef: { current: false }, validate: () => true,
    metadata: { title: 'My project', summary: 'Description', presentation: plan },
    committedPublish: { current: committed ? { projectId: 'confirmed-project' } : undefined }, setHasCommittedProject() {},
    saveLocalDraft: async () => {}, draftCompleted: { current: false }, firstProject: false, persistWorkspace: false, auth: {},
    manualLocation: false, hasChosenLocation: false, ignoreInferredLocation: false, inferredRelevance: {}, waitForProfile: false,
    media: { items: selected, capability: { isAvailable: true }, clear: () => calls.push('clear'), releaseOwnership() {} },
    upload: { attachments: [{ id: 'stale-upload' }], upload: async () => assert.fail('Confirmed uploads must be reused') },
    getUploadCheckpoint: () => ({ persisted: checkpointComplete ? stored : stored.slice(0, 1) }),
    projectService: { updateDraft: async () => calls.push('save'), publishProject: async input => { calls.push(input); return { projectId: 'project', mediaPersisted: true, sessionOnly: false }; } },
    invalidateProfiles() {}, setResult: value => calls.push(value), setStep: value => calls.push(value),
  });
  return { context, calls, run: compile('publish', context), stored, selected };
}

test('publish-only retry maps current roles onto confirmed stored IDs with no extra transfer', async () => {
  const h = publishing(); await h.run();
  const request = h.calls.find(value => value?.attachments);
  assert.ok(request);
  assert.deepEqual(Array.from(request.attachments, item => item.id), ['private/audio', 'private/video']);
  assert.deepEqual(Array.from(request.attachments, item => item.metadata.projectRole), ['soundtrack', 'video']);
  assert.ok(request.attachments.every(item => item.metadata.projectPresentation.soundtrackStartSeconds === 30));
  assert.ok(request.attachments.every(item => !item.sourceUrl.startsWith('blob:')));
  assert.equal(h.calls.filter(value => value?.attachments).length, 1);
});

test('invalid presentation is rejected before draft, upload or publication requests', async () => {
  const h = publishing({ valid: false }); await assert.rejects(h.run(), /Confirm.*soundtrack/);
  assert.equal(h.calls.length, 0);
});

test('incomplete transport checkpoint cannot publish partial files or re-upload confirmed assets', async () => {
  const h = publishing({ checkpointComplete: false }); await assert.rejects(h.run(), /files are not ready/);
  assert.equal(h.calls.some(value => value?.attachments), false);
  assert.equal(h.context.isPublishingRef.current, false);
});

test('committed publication finishes its existing lifecycle without another presentation or file write', async () => {
  const h = publishing({ committed: true, checkpointComplete: false, valid: false }); await h.run();
  assert.equal(h.calls.includes('save'), false);
  assert.equal(h.calls.some(value => value?.attachments), false);
  assert.ok(h.calls.some(value => value?.projectId === 'confirmed-project'));
});
