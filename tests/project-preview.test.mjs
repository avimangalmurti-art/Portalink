import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
function execute(source, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, ...globals });
  return exports;
}
const { normalizeProjectCoverFrame } = execute(read('../src/utils/coverFrame.ts'));
const hook = ts.createSourceFile('management.ts', read('../src/features/projects/useProjectManagement.ts'), ts.ScriptTarget.Latest, true);
let saveCallback, moveCallback;
function visit(node) {
  if (ts.isVariableDeclaration(node)) {
    const name = node.name.getText(hook);
    if (name === 'save') saveCallback = node.initializer.arguments[0].getText(hook);
    if (name === 'moveAttachment') moveCallback = node.initializer.arguments[0].getText(hook);
  }
  ts.forEachChild(node, visit);
}
visit(hook);

function saveHarness(fail = false, uploaded = [], addedCover, cardSummary = 'A short introduction') {
  const calls = [], events = [];
  const original = [
    { id: 'cover', displayName: 'Cover', order: 0, isCover: true, coverFrame: { x: .5, y: .5, zoom: 1 } },
    { id: 'second', displayName: 'Second page', order: 1, isCover: false }
  ];
  const { save } = execute(`exports.save = ${saveCallback}`, {
    editorMode: 'cover', editingProjectId: 'project', profileId: 'owner', isSavingRef: { current: false }, isMountedRef: { current: true },
    validate: () => null, attachmentEdits: original, normalizeProjectCoverFrame,
    metadata: { title: 'Existing title', summary: 'Existing description', cardSummary },
    originalMetadata: { cardSummary: 'A short introduction' },
    addedCover, addedMedia: { items: uploaded, clear: () => events.push('clear'), releaseOwnership() {} },
    isTransportAvailable: true,
    upload: { isBusy: false, hasPersistedMedia: uploaded.length > 0, attachments: uploaded, reset: () => events.push('reset'), upload: () => { throw Error('Unexpected upload'); } },
    setEditorPhase: (phase) => events.push(phase), setSaveFailure: (failure) => { if (failure) events.push('failure'); }, setSaveResult() {},
    projectService: { updateProject: async (input) => { calls.push(input); if (fail) throw Error('Network failed'); return { project: { id: 'project' } }; } },
    invalidateProfiles: () => events.push('invalidate'), hydrate: () => events.push('hydrate'),
    failureFrom: (error) => ({ code: 'network', message: error.message }), isRetryable: () => true,
  });
  return { save, calls, events, original };
}

test('direct preview Save persists the new crop on its first request without a state rerender', async () => {
  const harness = saveHarness();
  const frame = { x: .2, y: .8, zoom: 2, aspectRatio: 16 / 9, crop: { x: .1, y: .4, width: .5, height: .5, zoom: 2 } };
  assert.equal(await harness.save({ attachmentId: 'cover', frame }), null);
  assert.equal(harness.calls.length, 1);
  const input = harness.calls[0];
  assert.equal(input.attachments[0].coverFrame.zoom, 2);
  assert.equal(input.attachments[0].coverFrame.aspectRatio, 16 / 9);
  assert.equal(input.attachments[0].coverFrame.crop.x, .1);
  assert.equal(input.attachments[1], harness.original[1]);
  assert.equal(harness.original[0].coverFrame.zoom, 1);
  assert.equal(input.metadata.title, 'Existing title');
  assert.equal(input.metadata.summary, 'Existing description');
  assert.equal(input.metadata.cardSummary, undefined, 'A cover-only save preserves the canonical card summary without rewriting it');
  assert.equal(input.addedAttachments, undefined);
  assert.ok(harness.events.includes('invalidate') && harness.events.includes('hydrate'));
});

test('a rejected save never reports success or refreshes the project as saved', async () => {
  const harness = saveHarness(true);
  assert.equal(await harness.save({ attachmentId: 'cover', frame: { x: .2, y: .8, zoom: 2 } }), 'failed');
  assert.ok(harness.events.includes('failure') && harness.events.includes('editing'));
  assert.ok(!harness.events.includes('saved') && !harness.events.includes('invalidate') && !harness.events.includes('hydrate'));
  assert.equal(harness.original[0].coverFrame.zoom, 1);
});

test('editing or clearing card text is explicit while the description stays separate', async () => {
  for (const cardSummary of ['Updated card text', '']) {
    const harness = saveHarness(false, [], undefined, cardSummary);
    assert.equal(await harness.save(), null);
    assert.equal(harness.calls[0].metadata.cardSummary, cardSummary);
    assert.equal(harness.calls[0].metadata.summary, 'Existing description');
  }
});

test('a stale cover selection cannot apply a crop to another attachment', async () => {
  const harness = saveHarness();
  await assert.rejects(harness.save({ attachmentId: 'second', frame: { x: 0, y: 0, zoom: 2 } }), /preview has changed/);
  assert.equal(harness.calls.length, 0);
});

test('photo moves swap image slots without shifting PDFs or losing the chosen cover', () => {
  const originalAttachments = [
    { id: 'first', kind: 'image' }, { id: 'pdf', kind: 'document' }, { id: 'last', kind: 'image' }
  ];
  let edits = originalAttachments.map(({ id }, order) => ({ id, order, isCover: id === 'first' }));
  const { move } = execute(`exports.move = ${moveCallback}`, {
    originalAttachments, setAttachmentEdits: update => { edits = update(edits); },
  });
  move('pdf', 1, true);
  assert.deepEqual(Array.from(edits, edit => edit.id), ['first', 'pdf', 'last']);
  move('last', -1, true);
  assert.deepEqual(Array.from(edits, edit => edit.id), ['last', 'pdf', 'first']);
  assert.deepEqual(Array.from(edits, edit => edit.order), [0, 1, 2]);
  assert.equal(edits.find(edit => edit.isCover).id, 'first');
  move('pdf', -1);
  assert.deepEqual(Array.from(edits, edit => edit.id), ['pdf', 'last', 'first'], 'Web keeps its existing attachment controls.');
});

test('mobile saves place uploaded files after kept files and retain an explicit cover', async () => {
  const uploaded = [{ id: 'photo', order: 0, isCover: true }, { id: 'pdf', order: 1, isCover: false }];
  const mobile = saveHarness(false, uploaded);
  assert.equal(await mobile.save(undefined, true), null);
  const saved = mobile.calls[0].addedAttachments;
  assert.deepEqual(Array.from(saved, item => [item.id, item.order, item.isCover]), [['photo', 2, false], ['pdf', 3, false]]);
  assert.equal(mobile.calls[0].attachments[0].isCover, true);
  const web = saveHarness(false, uploaded);
  assert.equal(await web.save(), null);
  assert.equal(web.calls[0].addedAttachments, uploaded);
});

test('an uploaded replacement and its crop survive retry without sending the files again', async () => {
  const frame = { x: .5, y: .25, zoom: 2, aspectRatio: 1 };
  const uploaded = [{ id: 'new-image', order: 0, isCover: true, metadata: { coverFrame: frame } }];
  const harness = saveHarness(true, uploaded, { id: 'prepared-image' });
  assert.equal(await harness.save(undefined, true), 'failed');
  assert.equal(await harness.save(undefined, true), 'failed');
  assert.equal(harness.calls.length, 2);
  for (const input of harness.calls) {
    assert.deepEqual(Array.from(input.attachments, item => item.isCover), [false, false]);
    assert.equal(input.addedAttachments[0].isCover, true);
    assert.equal(input.addedAttachments[0].metadata.coverFrame, frame);
  }
  assert.equal(harness.original[0].isCover, true);
});

function sourceHarness({ hold = false, failRender = false } = {}) {
  let requestedPage, renderOptions, destroyed = 0, renderComplete;
  const canvas = { width: 0, height: 0, toBlob: (done) => done(new Blob(['preview'], { type: 'image/png' })) };
  const renderPromise = hold ? new Promise((resolve) => { renderComplete = resolve; }) : failRender ? Promise.reject(Error('Unreadable page')) : Promise.resolve();
  const page = { getViewport: ({ scale }) => ({ width: 600 * scale, height: 900 * scale }), render: (options) => { renderOptions = options; return { promise: renderPromise }; } };
  const task = { promise: Promise.resolve({ numPages: 8, getPage: async (number) => { requestedPage = number; return page; } }), destroy: async () => { destroyed++; } };
  const { projectPreviewSource } = execute(read('../src/components/media/projectPreviewSource.ts'), {
    Blob, DOMException, document: { createElement: () => canvas },
    require: (name) => { assert.equal(name, './PdfPage'); return { loadPdfJs: async () => ({ getDocument: () => task }), pdfSourceOptions: (source) => ({ url: source }) }; }
  });
  return { projectPreviewSource, canvas, get requestedPage() { return requestedPage; }, get renderOptions() { return renderOptions; }, get destroyed() { return destroyed; }, finish: () => renderComplete?.() };
}

test('PDF cover preparation renders the selected page at its original proportions and releases the document', async () => {
  const harness = sourceHarness();
  const blob = await harness.projectPreviewSource('cover.pdf', 'document', 5, new AbortController().signal);
  assert.equal(harness.requestedPage, 5);
  assert.equal(harness.canvas.width, 1280);
  assert.equal(harness.canvas.height, 1920);
  assert.equal(harness.renderOptions.background, '#ffffff');
  assert.equal(blob.type, 'image/png');
  assert.equal(harness.destroyed, 1);
});

test('cancelling PDF preparation rejects stale results and releases its worker', async () => {
  const harness = sourceHarness({ hold: true }), abort = new AbortController();
  const result = harness.projectPreviewSource('cover.pdf', 'document', 5, abort.signal);
  for (let i = 0; i < 8; i++) await Promise.resolve();
  abort.abort(); harness.finish();
  await assert.rejects(result, { name: 'AbortError' });
  assert.ok(harness.destroyed >= 1);
});

test('an unreadable PDF reports failure and releases its worker', async () => {
  const harness = sourceHarness({ failRender: true });
  await assert.rejects(harness.projectPreviewSource('cover.pdf', 'document', 100, new AbortController().signal), /Unreadable page/);
  assert.equal(harness.requestedPage, 8);
  assert.equal(harness.destroyed, 1);
});

test('video preview preparation exports a proportional frame and releases the media resource', async () => {
  let drawn = false, released = false;
  const video = { videoWidth: 3840, videoHeight: 2160, src: '', load() { if (this.src) queueMicrotask(() => this.onloadeddata?.()); }, removeAttribute() { this.src = ''; released = true; } };
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: (input) => { assert.equal(input, video); drawn = true; } }), toBlob: (done) => done(new Blob(['frame'])) };
  const { projectPreviewSource } = execute(read('../src/components/media/projectPreviewSource.ts'), {
    Blob, DOMException, window: { setTimeout, clearTimeout }, document: { createElement: (tag) => tag === 'video' ? video : canvas }, require: () => ({})
  });
  await projectPreviewSource('movie.mp4', 'video', 1, new AbortController().signal);
  assert.equal(canvas.width, 1920); assert.equal(canvas.height, 1080); assert.ok(drawn && released);
});
