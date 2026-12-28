import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const registry = sourceModule('src/features/publishing/assetTypes.ts');
const presentation = sourceModule('src/features/publishing/projectPresentation.ts', { './assetTypes': registry });
const { validateCardSummary } = sourceModule('src/domain/projects/cardSummary.ts');
const { createPresentationPlan, suggestedPresentationType, allowedFileRoles, suggestPresentationRoles, validateProjectPresentation, applyProjectPresentation, readProjectPresentation, readPresentationPlan, normalizeProjectResourcePath } = presentation;
const { attachmentsFromPersistedMedia } = sourceModule('src/features/media/persistedMediaAttachments.ts', { '../publishing/assetTypes': registry });
const plain = value => JSON.parse(JSON.stringify(value));
const file = (id, fileName, metadata = {}) => ({ id, fileName, ...registry.detectAsset({ name: fileName, type: '' }), metadata });
function assign(plan, assets) {
  const roles = suggestPresentationRoles(plan, assets);
  return assets.map(asset => ({ ...asset, metadata: { ...asset.metadata, projectRole: roles[asset.id] } }));
}
function confirmed(type, assets) {
  const plan = { ...createPresentationPlan(type, assets), artworkConfirmed: true, soundtrackConfirmed: true, modelResourcesConfirmed: true };
  return { plan, assets: applyProjectPresentation(plan, assign(plan, assets)) };
}

test('legacy files never acquire a presentation from detected kinds or cover flags', () => {
  const legacy = [file('audio', 'track.wav'), { ...file('visual', 'cover.mov'), isCover: true }];
  assert.equal(readProjectPresentation(legacy), null);
  assert.equal(readProjectPresentation([]), null);
  assert.equal(readProjectPresentation([{ ...legacy[0], metadata: { projectRole: 'audio' } }]), null);
  assert.equal(legacy[1].metadata.projectPresentation, undefined);
});

test('seven project types produce explicit roles for the reviewed combinations', () => {
  const cases = [
    ['images', [file('image', 'photo.jpg')], ['image']],
    ['images', [file('a', 'one.jpg'), file('b', 'two.webp')], ['image', 'image']],
    ['reader', [file('pdf', 'portfolio.pdf'), file('image', 'detail.png')], ['page', 'page']],
    ['audio', [file('wav', 'track.wav'), file('mov', 'artwork.mov')], ['audio', 'visual']],
    ['audio', [file('a', 'track.mp3'), file('b', 'artwork.png')], ['audio', 'artwork']],
    ['audio', [file('a', 'one.wav'), file('b', 'two.mp3')], ['track', 'track']],
    ['video', [file('video', 'film.mp4', { durationSeconds: 130 }), file('audio', 'sound.wav', { durationSeconds: 190 })], ['video', 'soundtrack']],
    ['model', [file('model', 'scene.glb', { modelResourceUris: [] }), file('notes', 'notes.pdf')], ['model', 'support']],
    ['package', [file('dwg', 'design.dwg'), file('zip', 'source.zip'), file('pdf', 'overview.pdf')], ['source', 'source', 'preview']],
    ['case-study', [file('jpg', 'image.jpg'), file('pdf', 'report.pdf'), file('mov', 'film.mp4'), file('wav', 'commentary.wav'), file('zip', 'source.zip')], ['section', 'section', 'section', 'section', 'support']],
  ];
  for (const [type, uploads, expected] of cases) {
    const { plan, assets } = confirmed(type, uploads);
    assert.deepEqual(assets.map(asset => asset.metadata.projectRole), expected, type);
    assert.deepEqual(plain(validateProjectPresentation(plan, assets)), [], type);
    assert.deepEqual(plain(readProjectPresentation(assets)), plain(plan), type);
  }
  assert.equal(suggestedPresentationType(cases[3][1]), 'audio');
  assert.equal(suggestedPresentationType(cases.at(-1)[1]), 'case-study');
  assert.equal(suggestedPresentationType([file('source', 'project.zip')]), 'package');
});

test('real preview capability determines available roles while originals remain supported', () => {
  const plan = createPresentationPlan('reader', []);
  for (const name of ['layout.docx', 'photo.tiff', 'model.obj', 'data.csv', 'art.psd']) {
    assert.deepEqual(plain(allowedFileRoles(file(name, name), plan)), ['unassigned', 'support'], name);
  }
  const modelPlan = createPresentationPlan('model', []);
  assert.equal(allowedFileRoles(file('obj', 'model.obj'), modelPlan).includes('model'), false);
  assert.equal(allowedFileRoles(file('gltf', 'model.gltf'), modelPlan).includes('model'), true);
  const packagePlan = createPresentationPlan('package', []);
  assert.ok(allowedFileRoles(file('dwg', 'project.dwg'), packagePlan).includes('source'));
});

test('soundtrack role is unavailable with original video sound and duration is measured', () => {
  const uploads = [file('video', 'film.mp4', { durationSeconds: 130 }), file('audio', 'sound.wav', { durationSeconds: 190 })];
  const { plan, assets } = confirmed('video', uploads);
  assert.deepEqual(plain(validateProjectPresentation({ ...plan, soundtrackStartSeconds: 60 }, assets)), []);
  assert.match(validateProjectPresentation({ ...plan, soundtrackStartSeconds: 61 }, assets).join(' '), /shorter/);
  assert.match(validateProjectPresentation({ ...plan, soundtrackConfirmed: false }, assets).join(' '), /Confirm/);
  const unknownDuration = assets.map(asset => ({ ...asset, metadata: { ...asset.metadata, durationSeconds: undefined } }));
  assert.match(validateProjectPresentation(plan, unknownDuration).join(' '), /duration could not be read/);
  assert.equal(allowedFileRoles(uploads[1], { ...plan, mode: 'video' }).includes('soundtrack'), false);
  assert.match(validateProjectPresentation({ ...plan, mode: 'video' }, assets).join(' '), /roles/);
});

test('animated artwork requires explicit confirmation and never uses the catalogue cover as a role', () => {
  const uploads = [file('audio', 'track.wav'), file('video', 'loop.mov'), { ...file('poster', 'catalogue.jpg'), isCover: true }];
  const plan = createPresentationPlan('audio', uploads), assigned = assign(plan, uploads);
  assert.equal(assigned[2].metadata.projectRole, 'support');
  assert.match(validateProjectPresentation(plan, assigned).join(' '), /muted artwork/);
  assert.deepEqual(plain(validateProjectPresentation({ ...plan, artworkConfirmed: true }, assigned)), []);
  const stamped = applyProjectPresentation({ ...plan, artworkConfirmed: true }, assigned);
  assert.equal(stamped[2].isCover, true);
  assert.equal(stamped[1].metadata.projectRole, 'visual');
  assert.equal(uploads[0].metadata.projectPresentation, undefined);
});

test('model resources resolve relative uploaded paths and reject missing or ambiguous bindings', () => {
  const uploads = [
    file('model', 'scene.gltf', { relativePath: 'models/scene.gltf', modelResourceUris: ['scene.bin', 'textures/base.png'] }),
    file('buffer', 'scene.bin', { relativePath: 'models/scene.bin' }),
    file('texture', 'base.png', { relativePath: 'models/textures/base.png' }),
    file('notes', 'notes.pdf'),
  ];
  const { plan, assets } = confirmed('model', uploads);
  assert.deepEqual(assets.map(asset => asset.metadata.projectRole), ['model', 'dependency', 'dependency', 'support']);
  assert.deepEqual(plain(validateProjectPresentation(plan, assets)), []);
  assert.match(validateProjectPresentation(plan, assets.filter(asset => asset.id !== 'buffer')).join(' '), /required model resource/);
  const duplicate = { ...assets[1], id: 'duplicate' };
  assert.match(validateProjectPresentation(plan, [...assets, duplicate]).join(' '), /ambiguous/);
  const unread = confirmed('model', [file('gltf', 'unread.gltf')]);
  assert.match(validateProjectPresentation(unread.plan, unread.assets).join(' '), /Read the model/);
  assert.equal(normalizeProjectResourcePath('textures/base%20color.png'), 'textures/base color.png');
  const encoded = confirmed('model', [file('model', 'scene.gltf', { modelResourceUris: ['textures/base%20color.png'] }), file('texture', 'base color.png', { relativePath: 'textures/base color.png' })]);
  assert.deepEqual(plain(validateProjectPresentation(encoded.plan, encoded.assets)), []);
  for (const path of ['../secret.bin', '/absolute.bin', 'https://example.test/model.bin', 'file:secret', '%2e%2e/secret', 'textures/../../secret', 'a.png?token=secret', 'name%00.bin', 'name%1f.bin']) assert.equal(normalizeProjectResourcePath(path), null, path);
});

test('malformed, inconsistent and partially stamped plans retain legacy presentation', () => {
  const { plan, assets } = confirmed('images', [file('a', 'one.jpg'), file('b', 'two.jpg')]);
  for (const patch of [{ version: 2 }, { type: '__proto__' }, { mode: 'audio-only' }, { loopArtwork: 'yes' }, { soundtrackStartSeconds: Infinity }, { soundtrackStartSeconds: -1 }]) assert.equal(readPresentationPlan({ ...plan, ...patch }), null);
  assert.equal(readProjectPresentation([assets[0], { ...assets[1], metadata: {} }]), null);
  assert.equal(readProjectPresentation([assets[0], { ...assets[1], metadata: { ...assets[1].metadata, projectPresentation: { ...plan, loopArtwork: false } } }]), null);
  assert.equal(readProjectPresentation([{ ...assets[0], metadata: { ...assets[0].metadata, projectRole: 'unassigned' } }]), null);
});

test('persisted identities and retries keep roles without relying on prepared IDs', () => {
  const uploads = [
    { ...file('local-audio', 'track.wav'), displayTitle: 'Track', sizeBytes: 20, isCover: false, order: 0 },
    { ...file('local-art', 'loop.mov'), displayTitle: 'Artwork', sizeBytes: 30, isCover: true, order: 1 },
  ];
  const { plan, assets } = confirmed('audio', uploads);
  const persisted = uploads.map((asset, i) => ({ preparedId: asset.id, objectId: `profile/draft/object-${i}`, storagePath: `profile/draft/object-${i}`, sourceUrl: `signed-${i}`, fileName: asset.fileName, sizeBytes: asset.sizeBytes, mimeType: '', processingState: 'ready', metadata: { durationSeconds: 60, projectRole: 'support', projectPresentation: { ...plan, loopArtwork: false }, relativePath: 'old/filename', modelResourceUris: ['old.bin'] } }));
  const attachments = attachmentsFromPersistedMedia(assets, persisted);
  assert.deepEqual(Array.from(attachments, asset => asset.id), ['profile/draft/object-0', 'profile/draft/object-1']);
  assert.deepEqual(Array.from(attachments, asset => asset.metadata.projectRole), ['audio', 'visual']);
  assert.deepEqual(plain(readProjectPresentation(applyProjectPresentation(plan, attachments))), plain(plan));
  assert.deepEqual(plain(applyProjectPresentation(plan, applyProjectPresentation(plan, attachments))), plain(applyProjectPresentation(plan, attachments)));
  assert.equal(attachments[1].isCover, true);
});

test('a stale transport checkpoint cannot overwrite reviewed role and resource metadata', () => {
  const original = file('prepared', 'scene.glb', { relativePath: 'models/scene.glb', modelResourceUris: [] });
  const { plan, assets } = confirmed('model', [original]);
  const persisted = [{ preparedId: 'prepared', objectId: 'owner/draft/model', storagePath: 'owner/draft/model', fileName: 'scene.glb', mimeType: '', sizeBytes: 10, processingState: 'ready', metadata: { projectRole: 'support', projectPresentation: { ...plan, modelResourcesConfirmed: false }, relativePath: 'stale/scene.glb', modelResourceUris: ['stale.bin'] } }];
  const [attachment] = attachmentsFromPersistedMedia(assets, persisted);
  assert.equal(attachment.metadata.projectRole, 'model');
  assert.equal(attachment.metadata.relativePath, 'models/scene.glb');
  assert.deepEqual(plain(attachment.metadata.modelResourceUris), []);
  assert.deepEqual(plain(attachment.metadata.projectPresentation), plain(plan));
});

const readersSource = ts.createSourceFile('contentReaders.ts', readFileSync(new URL('../src/services/supabase/contentReaders.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const asMetadataSource = readersSource.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'asMetadata').getText(readersSource);
const readerContext = { exports: {}, ...presentation, readMultipartSpec: value => value, normalizeProjectCoverFrame: value => value };
vm.runInNewContext(ts.transpileModule(`${asMetadataSource}\nexports.read = asMetadata;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, readerContext);

test('hydration preserves validated presentation fields without trusting arbitrary metadata', () => {
  const { plan, assets } = confirmed('audio', [file('track', 'track.wav')]);
  const read = readerContext.exports.read;
  const metadata = read({ ...assets[0].metadata, relativePath: './audio/track.wav', unrelated: 'ignored' }, new Map());
  assert.deepEqual(plain(metadata.projectPresentation), plain(plan));
  assert.equal(metadata.projectRole, 'audio');
  assert.equal(metadata.relativePath, 'audio/track.wav');
  assert.equal(metadata.unrelated, undefined);
  const resourceMetadata = read({ modelResourceUris: ['textures/base%20color.png'] }, new Map());
  assert.deepEqual(plain(resourceMetadata.modelResourceUris), ['textures/base%20color.png'], 'Keep the spelling that GLTFLoader requests after hydration');
  const invalid = read({ projectPresentation: { version: 999 }, projectRole: '__proto__', relativePath: '../secret', modelResourceUris: ['https://untrusted.test/texture.png'] }, new Map());
  assert.equal(invalid, undefined);
  assert.equal(read({ pageCount: 12 }, new Map()).projectPresentation, undefined);
});

const servicesSource = ts.createSourceFile('contentServices.ts', readFileSync(new URL('../src/services/supabase/contentServices.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
let publishSource;
function visit(node) { if (ts.isMethodDeclaration(node) && node.name.getText(servicesSource) === 'publishProject') publishSource = node.getText(servicesSource); ts.forEachChild(node, visit); }
visit(servicesSource);
function serviceHarness() {
  const calls = [], chain = { select: () => chain, eq: () => chain, single: async () => ({ data: { label: 'Art' } }) };
  const context = { exports: {}, ...presentation, validateCardSummary, PublishServiceError: class extends Error { constructor(code, message) { super(message); this.code = code; } }, withProjectLocation: () => ({ topicKeys: [] }), projectRelevanceForPersistence: () => ({}), refreshProjectCoverThumbnail: async () => undefined, requireSupabase: () => ({ from: () => chain, rpc: async (name, input) => { calls.push({ name, input }); return { data: 'published-project', error: null }; } }) };
  vm.runInNewContext(ts.transpileModule(`exports.service = { ${publishSource} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return { service: context.exports.service, calls };
}

test('production publication carries the complete plan atomically and refuses incomplete new roles', async () => {
  const { plan, assets } = confirmed('audio', [file('track', 'track.wav')]);
  const input = { draftId: 'draft', profileId: 'owner', categoryId: 'portal', metadata: { title: 'Track', summary: '', presentation: plan }, attachments: assets };
  const valid = serviceHarness();
  await valid.service.publishProject(input);
  assert.equal(valid.calls.length, 1);
  assert.deepEqual(plain(valid.calls[0].input.p_attachments[0].metadata.projectPresentation), plain(plan));
  const invalid = serviceHarness();
  await assert.rejects(invalid.service.publishProject({ ...input, attachments: [file('track', 'track.wav')] }), /role/);
  assert.equal(invalid.calls.length, 0);
  const legacy = serviceHarness();
  await legacy.service.publishProject({ ...input, metadata: { title: 'Legacy', summary: '' }, attachments: [file('legacy', 'track.wav')] });
  assert.equal(legacy.calls.length, 1, 'Existing non-unified callers remain compatible');
});

let updateSource;
function findUpdate(node) { if (ts.isMethodDeclaration(node) && node.name.getText(servicesSource) === 'updateProject') updateSource = node.getText(servicesSource); ts.forEachChild(node, findUpdate); }
findUpdate(servicesSource);
function updateHarness(project) {
  const calls = [], context = {
    exports: {}, ...presentation, validateCardSummary,
    ProjectMutationError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    removeStoredMedia: async paths => calls.push(['cleanup', paths]),
    refreshProjectCoverThumbnail: async () => undefined,
    requireSupabase: () => ({ rpc: async (name, input) => { calls.push(['rpc', input]); return { data: {}, error: null }; } }),
  };
  vm.runInNewContext(ts.transpileModule(`exports.service = { ${updateSource} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  context.exports.service.getProject = async () => project;
  return { service: context.exports.service, calls };
}
const editsFor = assets => assets.map((asset, order) => ({ id: asset.id, displayName: asset.fileName, order, isCover: order === 0 }));

test('existing composed projects cannot lose their main content through ordinary file editing', async () => {
  const { assets } = confirmed('audio', [file('audio', 'track.wav'), file('visual', 'art.mov')]);
  const { service, calls } = updateHarness({ id: 'project', attachments: assets });
  await assert.rejects(service.updateProject({ projectId: 'project', profileId: 'owner', metadata: { title: 'Changed title', summary: '' }, attachments: editsFor(assets.filter(asset => asset.id !== 'audio')) }), /main audio track/);
  assert.equal(calls.length, 0, 'No write or cleanup precedes validation');
  await assert.rejects(service.updateProject({ projectId: 'project', profileId: 'owner', metadata: { title: 'Changed title', summary: '' }, attachments: [...editsFor(assets), { id: 'foreign' }] }), /no longer match/);
  assert.equal(calls.length, 0);
});

test('ordinary edits preserve composed roles and append new originals as supporting files', async () => {
  const { plan, assets } = confirmed('audio', [file('audio', 'track.wav'), file('visual', 'art.mov')]);
  const h = updateHarness({ id: 'project', attachments: assets });
  await h.service.updateProject({ projectId: 'project', profileId: 'owner', metadata: { title: 'Changed title', summary: 'Updated' }, attachments: editsFor(assets), addedAttachments: [{ ...file('notes', 'notes.pdf'), storagePath: 'owner/draft/notes.pdf' }] });
  const rpc = h.calls.find(call => call[0] === 'rpc')[1];
  assert.deepEqual(plain(rpc.p_kept), editsFor(assets));
  assert.equal(rpc.p_added[0].metadata.projectRole, 'support');
  assert.deepEqual(plain(rpc.p_added[0].metadata.projectPresentation), plain(plan));
  assert.equal(rpc.p_added[0].storagePath, 'owner/draft/notes.pdf');
  assert.deepEqual(plain(readProjectPresentation([...assets, ...rpc.p_added])), plain(plan));
  const legacy = updateHarness({ id: 'legacy', attachments: [file('original', 'old.pdf')] });
  await legacy.service.updateProject({ projectId: 'legacy', profileId: 'owner', metadata: { title: 'Legacy title', summary: '' }, attachments: [], addedAttachments: [file('added', 'new.jpg')] });
  const legacyRpc = legacy.calls.find(call => call[0] === 'rpc')[1];
  assert.equal(legacyRpc.p_added[0].metadata.projectPresentation, undefined);
});
