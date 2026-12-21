import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const load = (path, require = () => ({})) => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText, { exports, require, URL: { createObjectURL: file => `blob:original-${file.name}`, revokeObjectURL() {} }, document: { getElementById: () => ({ focus() {} }) } });
  return exports;
};
const assetTypes = load('../src/features/publishing/assetTypes.ts');
const helpers = load('../src/features/publishing/projectPresentation.ts', name => name === './assetTypes' ? assetTypes : {});
const previewHelpers = load('../src/features/publishing/unifiedUploadPreview.ts', name => name === './assetTypes' ? assetTypes : {});
const nodes = tree => !React.isValidElement(tree) ? [] : [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)];
const text = tree => typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree) ? tree.map(text).join('') : React.isValidElement(tree) ? text(tree.props.children) : '';
const button = (tree, label) => nodes(tree).find(node => (node.type === 'button' || node.type === 'Button') && text(node) === label);
const component = (tree, name) => nodes(tree).find(node => node.type === name);
const tick = () => new Promise(resolve => setImmediate(resolve));
const audio = { id: 'wav', file: { name: 'mix.wav' }, fileName: 'mix.wav', displayTitle: 'Mix', family: 'audio', capability: 'native', sizeBytes: 1000, mimeType: 'audio/wav', typeLabel: 'Audio', previewUrl: 'blob:audio', order: 0, processingState: 'ready', isCover: false, metadata: { projectRole: 'audio', durationSeconds: 180 } };
const artwork = { id: 'mov', file: { name: 'art.mov' }, fileName: 'art.mov', displayTitle: 'Artwork', family: 'video', capability: 'converted', sizeBytes: 400, mimeType: 'video/quicktime', typeLabel: 'Video', previewUrl: 'blob:artwork', order: 1, processingState: 'ready', isCover: true, metadata: { projectRole: 'visual', durationSeconds: 20 } };

function harness(overrides = {}, presentation = 'mobile') {
  let cursor = 0, effects = [];
  const slots = [], calls = [], flow = {
    draft: { id: 'draft-one' }, unifiedStage: 'files', step: 'metadata', state: 'editing', isSavingDraft: false, isDiscarding: false, hasCommittedProject: false, metadata: { title: 'World Above', summary: 'One audio experience.', accessLevel: 'public' }, fieldErrors: {}, location: '', inferredRelevance: {},
    media: { items: [structuredClone(audio), structuredClone(artwork)], isComplete: true, state: 'ready', reorder: (...args) => calls.push(['reorder', ...args]), rename: (...args) => calls.push(['rename', ...args]), setPageCount() {} },
    presentation: null, presentationIssues: [], upload: { phase: 'idle', dismissFailure: () => calls.push('dismiss'), cancel: async () => calls.push('cancel') },
    publish: { reset: () => calls.push('reset'), run: async () => calls.push('publish') }, canPublish: true,
    setUnifiedStage(stage) { flow.unifiedStage = stage; flow.step = 'metadata'; calls.push(['stage', stage]); },
    setProjectType(type) { flow.presentation = helpers.createPresentationPlan(type, flow.media.items); calls.push(['type', type]); },
    setPresentationMode: mode => calls.push(['mode', mode]), setFileRole: (id, role) => calls.push(['role', id, role]),
    setResourcePath: (id, path) => calls.push(['path', id, path]), setPresentationSetting: (...args) => calls.push(['setting', ...args]),
    setField: (key, value) => { flow.metadata[key] = value; }, setLocation(value) { flow.location = value; }, setCitationFields() {},
    dismissSaveDraftError() {}, goToPreview: async () => { calls.push('save'); flow.step = 'preview'; }, ...overrides,
  };
  const exports = load('../src/features/publishing/UnifiedPublishFlow.tsx', name => {
    if (name === 'react') return { ...React,
      useRef: value => slots[cursor++] ??= { current: value },
      useMemo: fn => fn(),
      useState(value) { const index = cursor++; slots[index] ??= typeof value === 'function' ? value() : value; return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }]; },
      useEffect(fn, deps) { const index = cursor++, previous = slots[index]; if (!previous || deps.some((value, at) => !Object.is(value, previous[at]))) { slots[index] = deps; effects.push(fn); } },
    };
    if (name === './projectPresentation') return helpers;
    if (name === './unifiedUploadPreview') return previewHelpers;
    if (name === './assetTypes') return assetTypes;
    if (name === './mediaRules') return { formatFileSize: bytes => `${bytes} bytes` };
    if (name === './validation') return { TITLE_MAX_LENGTH: 80 };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    return new Proxy({}, { get: (_, key) => key });
  });
  const render = props => { cursor = 0; effects = []; const tree = exports.UnifiedPublishFlow({ flow, categoryLabel: 'ModeShapes', notices: React.createElement('aside', null, 'Transport notice'), ...props }); effects.forEach(fn => fn()); return tree; };
  const submit = async tree => { tree.props.onSubmit({ preventDefault() {} }); await tick(); };
  return { flow, calls, render, submit, exports };
}

test('one common journey requires an explicit type and role review before visitor preview and final publication', async () => {
  const h = harness();
  let tree = h.render();
  assert.equal(component(tree, 'MediaPicker').props.media, h.flow.media);
  assert.equal(component(tree, 'CoverFilmstrip'), undefined, 'The catalogue cover is chosen after roles.');
  await h.submit(tree); tree = h.render();
  assert.equal(h.flow.unifiedStage, 'type');
  assert.equal(nodes(tree).filter(node => node.type === 'input' && node.props.type === 'radio').length, 7);
  assert.equal(button(tree, 'Continue').props.disabled, true);
  await h.submit(tree); assert.equal(h.flow.unifiedStage, 'type');
  nodes(tree).find(node => node.type === 'input' && node.props.value === 'audio').props.onChange();
  await h.submit(h.render()); assert.equal(h.flow.unifiedStage, 'roles');
  h.flow.presentationIssues = ['Confirm muted artwork.']; tree = h.render();
  assert.equal(button(tree, 'Continue').props.disabled, true);
  await h.submit(tree); assert.equal(h.flow.unifiedStage, 'roles');
  h.flow.presentationIssues = []; await h.submit(h.render());
  assert.equal(h.flow.unifiedStage, 'details');
  tree = h.render(); assert.ok(component(tree, 'CoverFilmstrip')); assert.equal(component(tree, 'CoverFilmstrip').props.roleBasedPresentation, true); assert.ok(component(tree, 'ProjectCitationFields'));
  await h.submit(tree); tree = h.render();
  const preview = component(tree, 'UnifiedProjectContent');
  assert.equal(preview.props.projectId, 'draft-one'); assert.equal(preview.props.preview, true); assert.equal(preview.props.showMediaInteractions, false);
  assert.equal(preview.props.attachments.length, 2); assert.equal(preview.props.plan, h.flow.presentation);
  assert.equal(h.calls.includes('publish'), false);
  await h.submit(tree); assert.equal(h.calls.filter(call => call === 'publish').length, 1);
});

test('source-executing preview mapping preserves roles and independent cover identity without storage claims', () => {
  const h = harness(), plan = helpers.createPresentationPlan('audio', [audio, artwork]);
  const attachments = previewHelpers.preparedPreviewAttachments([audio, artwork], plan);
  assert.equal(attachments[0].sourceUrl, 'blob:audio'); assert.equal(attachments[0].storagePath, null);
  assert.equal(attachments[0].metadata.projectRole, 'audio'); assert.equal(attachments[1].metadata.projectRole, 'visual');
  assert.equal(attachments[0].isCover, false); assert.equal(attachments[1].isCover, true);
  assert.equal(attachments[0].metadata.projectPresentation, plan);
  const source = { ...audio, id: 'zip', fileName: 'source.zip', family: 'archive', capability: 'source-only', previewUrl: null };
  const original = previewHelpers.preparedPreviewAttachments([source], plan, { zip: 'blob:source-original' })[0];
  assert.equal(original.kind, 'unknown'); assert.equal(original.sourceUrl, 'blob:source-original'); assert.equal(original.storagePath, null);
});

test('back/edit actions preserve the draft and files while rejecting stale transport snapshots', () => {
  const h = harness({ step: 'preview', presentation: helpers.createPresentationPlan('audio', [audio, artwork]) });
  const files = h.flow.media.items;
  button(h.render(), 'Edit file roles').props.onClick();
  assert.equal(h.flow.unifiedStage, 'roles'); assert.equal(h.flow.media.items, files);
  assert.equal(h.flow.metadata.title, 'World Above'); assert.equal(h.flow.draft.id, 'draft-one');
  assert.deepEqual(h.calls.slice(0, 3), ['dismiss', 'reset', ['stage', 'roles']]);
});

test('busy lifecycle states block navigation and duplicate async saves/publications', async () => {
  for (const override of [{ state: 'publishing' }, { isSavingDraft: true }, { isDiscarding: true }, { upload: { phase: 'uploading', isBusy: true } }]) {
    const h = harness({ step: 'preview', ...override }), tree = h.render();
    assert.equal(button(tree, 'Publish project').props.disabled, true); await h.submit(tree); assert.equal(h.calls.includes('publish'), false);
  }
  let finish;
  const h = harness({ unifiedStage: 'details' });
  h.flow.goToPreview = () => { h.calls.push('save'); return new Promise(resolve => { finish = resolve; }); };
  const tree = h.render(); await h.submit(tree); await h.submit(tree);
  assert.deepEqual(h.calls, ['save']); h.flow.saveDraftError = 'Save refused'; finish(); await tick();
  assert.equal(h.flow.unifiedStage, 'details'); assert.ok(nodes(h.render()).some(node => node.props.role === 'alert' && text(node).includes('Save refused')));
});

test('stored uploads lock file/type/role edits but retain retryable final metadata workflow', () => {
  const h = harness({ step: 'preview', presentation: helpers.createPresentationPlan('audio', [audio, artwork]) });
  h.flow.upload.phase = 'uploaded';
  const tree = h.render(); assert.equal(button(tree, 'Edit file roles').props.disabled, true); assert.equal(button(tree, 'Edit details & cover').props.disabled, false);
  button(tree, 'Edit details & cover').props.onClick();
  const details = h.render(); assert.equal(component(details, 'CoverFilmstrip').props.disabled, true);
  assert.equal(button(details, 'Back').props.disabled, true);
});

test('platform is selected from the existing presentation context and new geometry is scoped', () => {
  assert.equal(harness().render().props['data-presentation'], 'mobile');
  assert.equal(harness({}, 'web').render().props['data-presentation'], 'web');
  const css = readFileSync(new URL('../src/features/publishing/unified-publish-flow.css', import.meta.url), 'utf8');
  assert.match(css, /unified-publish-flow\[data-presentation='web'\].unified-upload-progress|unified-publish-flow\[data-presentation='web'\] \.unified-upload-progress/);
  assert.match(css, /unified-publish-flow\[data-presentation='mobile'\]/);
  const dialog = readFileSync(new URL('../src/features/publishing/PublishProjectDialog.tsx', import.meta.url), 'utf8');
  assert.match(dialog, /<UnifiedPublishFlow flow=\{publishFlow\}/); assert.doesNotMatch(dialog, /<MobilePublishFlow/);
});
