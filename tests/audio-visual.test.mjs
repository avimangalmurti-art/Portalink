import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import * as mediaCore from '../public/portalink-media-core.js';
import { sourceModule } from './helpers/source-module.mjs';

const playback = sourceModule('src/features/media/videoPlayback.ts', {
  '../../../public/portalink-media-core.js': mediaCore,
});
const { getAudioVisual } = sourceModule('src/features/media/audioVisual.ts', {
  './videoPlayback': playback,
});
const file = (id, kind, overrides = {}) => ({
  id, kind, fileName: `${id}.${kind === 'audio' ? 'mp3' : 'mp4'}`, displayName: id,
  extension: kind === 'audio' ? 'mp3' : 'mp4', mimeType: `${kind}/mpeg`, sizeBytes: 1024,
  typeLabel: kind, sourceUrl: `/${id}`, storagePath: `creator/project/${id}`,
  status: 'ready', isCover: false, order: 0, ...overrides,
});
const audio = file('track', 'audio');

test('the real MOBILE Play pressed cascade preserves its resting center and 60px box in either stylesheet order', () => {
  const sheet = path => postcss.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
  const pick = (css, selector) => {
    const rules = []; css.walkRules(rule => { if (rule.selector === selector) rules.push(rule); });
    assert.equal(rules.length, 1, `One actual rule owns ${selector}`); assert.equal(rules[0].parent.type, 'root'); return rules[0];
  };
  const component = sheet('src/components/media/project-audio-video.css'), shared = sheet('src/index.css');
  const scope = "[data-project-audio-video-player][data-presentation='mobile']";
  const rest = pick(component, `${scope} .project-audio-video-toggle`);
  const pressed = pick(component, `${scope} button.project-audio-video-toggle:active:not(:disabled)`);
  const generic = pick(shared, '[data-premium-project-viewer] button:active:not(:disabled):not([data-viewer-page-control])');
  // Only this regression's simple selectors are supported; this is not a DOM matcher.
  const specificity = selector => {
    const score = [0, 0, 0], parsed = selectorParser().astSync(selector);
    assert.equal(parsed.nodes.length, 1);
    const count = nodes => { for (const node of nodes) {
      if (node.type === 'id') score[0]++;
      else if (['class', 'attribute'].includes(node.type)) score[1]++;
      else if (node.type === 'tag') score[2]++;
      else if (node.type === 'pseudo' && node.value === ':not') { assert.equal(node.nodes.length, 1); count(node.nodes[0].nodes); }
      else if (node.type === 'pseudo' && [':active', ':disabled'].includes(node.value)) score[1]++;
      else assert.equal(node.type, 'combinator', `Unexpected selector syntax ${node.type}`);
    } };
    count(parsed.nodes[0].nodes); return score;
  };
  const compare = (left, right) => left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
  const declaration = (rule, property) => rule.nodes.filter(node => node.type === 'decl' && node.prop === property).at(-1);
  const winner = (rules, property) => rules.map((rule, order) => ({ rule, order, declaration: declaration(rule, property), specificity: specificity(rule.selector) }))
    .filter(item => item.declaration).sort((left, right) => Number(Boolean(left.declaration.important)) - Number(Boolean(right.declaration.important))
      || compare(left.specificity, right.specificity) || left.order - right.order).at(-1);
  assert.ok(compare(specificity(generic.selector), specificity(rest.selector)) > 0, 'The shared press rule would replace the old centering transform');
  assert.ok(compare(specificity(pressed.selector), specificity(generic.selector)) > 0);
  assert.match(declaration(generic, 'transform').value, /^scale\([\d.]+\)$/);
  const restingTransform = declaration(rest, 'transform').value;
  assert.equal(restingTransform, 'translate(-50%, -50%)');
  for (const order of [[rest, pressed, generic], [generic, rest, pressed]]) {
    const activeTransform = winner(order, 'transform');
    assert.equal(activeTransform.rule, pressed); assert.equal(activeTransform.declaration.value, restingTransform);
    for (const property of ['width', 'height', 'min-width', 'min-height']) assert.equal(winner(order, property).declaration.value, '60px');
    for (const property of ['top', 'left']) assert.equal(winner(order, property).declaration.value, '50%');
  }
  const attributes = []; selectorParser(selectors => selectors.walkAttributes(node => attributes.push([node.attribute, node.value]))).processSync(pressed.selector);
  assert.deepEqual(attributes, [['data-project-audio-video-player', undefined], ['data-presentation', 'mobile']]);
  assert.match(pressed.selector, /button\.project-audio-video-toggle:active:not\(:disabled\)$/,
    'Only the enabled MOBILE paired-artwork Play/Pause control opts out of the shared pressed scale');
});

test('an audio project uses only its explicitly selected video cover and retains its exact attachment', () => {
  const unchosen = file('other-video', 'video', { order: -1 });
  const cover = file('visual', 'video', { isCover: true, order: 8 });
  const before = [audio, unchosen, cover];
  const originalOrder = before.map(item => item.id);
  const originalData = JSON.stringify(before);
  before.forEach(Object.freeze);
  Object.freeze(before);
  assert.equal(getAudioVisual(before), cover);
  assert.deepEqual(before.map(item => item.id), originalOrder);
  assert.equal(JSON.stringify(before), originalData, 'Resolving artwork must not reorder, annotate or replace project attachments');
});

test('audio visuals do not invent a cover for absent, nonaudio, image-cover or unavailable projects', () => {
  const selectedVideo = file('visual', 'video', { isCover: true });
  const image = file('image', 'image', { isCover: true, sourceUrl: '/image.jpg' });
  for (const [name, attachments] of [
    ['missing attachments', undefined],
    ['empty project', []],
    ['audio only', [audio]],
    ['video without audio', [selectedVideo]],
    ['unchosen video', [audio, file('video', 'video')]],
    ['selected image with an unchosen video', [audio, image, file('video', 'video')]],
    ['video with no source', [audio, { ...selectedVideo, sourceUrl: null }]],
    ['video with an empty source', [audio, { ...selectedVideo, sourceUrl: '' }]],
    ['video with whitespace-only sources', [audio, { ...selectedVideo, sourceUrl: ' ', metadata: { playbackVideo: { sourceUrl: '\t' } } }]],
    ['truthy nonboolean cover flag', [audio, { ...selectedVideo, isCover: 1 }]],
  ]) assert.equal(getAudioVisual(attachments), undefined, name);
});

test('converted playback and original video sources both support the selected visual without rewriting the source', () => {
  for (const [sourceUrl, converted] of [
    [null, 'https://media.test/signed-playback.mp4?token=fixture'],
    ['/original.mov', null],
    ['/original.mov', ''],
    ['blob:local-video', undefined],
    ['', '/relative-playback.mp4'],
  ]) {
    const cover = file('visual', 'video', { isCover: true, sourceUrl,
      metadata: converted === undefined ? undefined : { playbackVideo: { sourceUrl: converted } } });
    const original = JSON.stringify(cover);
    assert.equal(getAudioVisual([cover, audio]), cover);
    assert.equal(JSON.stringify(cover), original);
  }
});

test('multiple selected video covers remain ambiguous even when only one is playable', () => {
  const playable = file('first', 'video', { isCover: true });
  const unavailable = file('second', 'video', { isCover: true, sourceUrl: null });
  for (const attachments of [
    [audio, playable, { ...unavailable, sourceUrl: '/second.mp4' }],
    [audio, unavailable, playable],
    [playable, audio, unavailable],
  ]) assert.equal(getAudioVisual(attachments), undefined, 'Array order and playback availability cannot choose between conflicting cover selections');
});

function rendererFixture() {
  const eager = Object.fromEntries(['MediaFrame', 'ImageAttachment', 'GenericFileCard', 'ProcessingNotice', 'ErrorState', 'LoadingSkeleton'].map(name => [name, () => null]));
  const deferred = Object.fromEntries(['AudioAttachment', 'AudioPlayer', 'DocumentAttachment', 'PdfViewer', 'VideoAttachment', 'ModelAttachment'].map(name => [name, () => null]));
  const paths = { './AudioAttachment': 'AudioAttachment', '../profile/AudioPlayer': 'AudioPlayer',
    './DocumentAttachment': 'DocumentAttachment', '../profile/PdfViewer': 'PdfViewer',
    './VideoAttachment': 'VideoAttachment', './ModelAttachment': 'ModelAttachment' };
  const imports = {
    react: { ...React, lazy: load => Object.assign(() => null, { load }) }, './in-app-page-grid.css': {},
    './MediaFrame': { MediaFrame: eager.MediaFrame }, './ImageAttachment': { ImageAttachment: eager.ImageAttachment },
    './GenericFileCard': { GenericFileCard: eager.GenericFileCard }, './ProcessingNotice': { ProcessingNotice: eager.ProcessingNotice },
    '../ui/StateViews': { ErrorState: eager.ErrorState, LoadingSkeleton: eager.LoadingSkeleton },
    ...Object.fromEntries(Object.entries(paths).map(([path, name]) => [path, { [name]: deferred[name] }])),
  };
  const { AttachmentRenderer } = sourceModule('src/components/media/AttachmentRenderer.tsx', imports);
  const close = () => {};
  return { eager, deferred, close,
    render: (attachment, options = {}) => AttachmentRenderer({ projectId: 'project', projectTitle: 'Audio study', attachment, onClose: close, ...options }),
  };
}
const boundary = tree => tree.type === React.Suspense ? tree : tree.props.children;

test('the real renderer forwards a visual only to native audio while preserving its activity contract', async () => {
  const h = rendererFixture(), visual = file('visual', 'video', { isCover: true });
  for (const active of [true, false, undefined]) {
    const tree = h.render(audio, { audioVisual: visual, videoActive: active });
    assert.equal(tree.type, h.eager.MediaFrame);
    const renderer = boundary(tree).props.children;
    assert.equal((await renderer.type.load()).default, h.deferred.AudioAttachment);
    assert.equal(renderer.props.attachment, audio);
    assert.equal(renderer.props.audioVisual, visual);
    assert.equal(renderer.props.active, active);
  }
  const ordinary = boundary(h.render(audio)).props.children;
  assert.equal(ordinary.props.audioVisual, undefined, 'Audio without a selected visual retains its existing player path');
});

test('seeded audio and ordinary video keep their existing inputs and video playback policy', async () => {
  const h = rendererFixture(), visual = file('visual', 'video', { isCover: true });
  const seeded = { ...audio, sourceUrl: null, storagePath: null, metadata: { durationSeconds: 87 } };
  const seededRenderer = boundary(h.render(seeded, { audioVisual: visual, artwork: { url: '/still.webp', alt: 'Still artwork' } })).props.children;
  assert.equal((await seededRenderer.type.load()).default, h.deferred.AudioPlayer);
  assert.equal(seededRenderer.props.fileName, 'track');
  assert.equal(seededRenderer.props.duration, 87);
  assert.equal(seededRenderer.props.artworkUrl, '/still.webp');
  assert.equal(seededRenderer.props.artworkAlt, 'Still artwork');
  assert.equal(seededRenderer.props.onClose, h.close);
  assert.equal(seededRenderer.props.audioVisual, undefined);
  const video = file('ordinary', 'video');
  const videoRenderer = boundary(h.render(video, { audioVisual: visual, videoActive: false, inlinePreview: true, mobileProjectReader: true })).props.children;
  assert.equal((await videoRenderer.type.load()).default, h.deferred.VideoAttachment);
  assert.equal(videoRenderer.props.attachment, video);
  assert.equal(videoRenderer.props.active, false);
  assert.equal(videoRenderer.props.inlinePreview, true);
  assert.equal(videoRenderer.props.mobileProjectReader, true);
  assert.equal(videoRenderer.props.audioVisual, undefined);
  assert.equal(videoRenderer.props.muted, undefined);
  assert.equal(videoRenderer.props.loop, undefined);
});

function sourceExpression(path, find) {
  const source = ts.createSourceFile(path, readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let result;
  const visit = node => { if (find(node)) result = node; else ts.forEachChild(node, visit); };
  visit(source);
  assert.ok(result, `The executed caller boundary exists in ${path}`);
  return result.getText(source);
}
function evaluate(expression, globals) {
  const context = { exports: {}, React, ...globals };
  vm.runInNewContext(ts.transpileModule(`exports.run = ${expression};`, {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  return context.exports.run;
}

test('the actual inline page forwards its own project visual only while the audio page is current', () => {
  const expression = sourceExpression('src/components/profile/InlineProjectPages.tsx', node => ts.isFunctionDeclaration(node) && node.name?.text === 'InlineAttachmentPage');
  const visual = file('visual', 'video', { isCover: true }), project = { id: 'project', title: 'Work', attachments: [audio, visual] };
  for (const presentation of ['web', 'mobile']) {
    const render = evaluate(expression, { usePresentation: () => presentation, getAudioVisual, AttachmentRenderer: 'renderer', ErrorState: 'error', noAction() {} });
    for (const active of [true, false]) {
      const tree = render({ project, slide: { attachment: audio }, current: true, active, onCount() {} });
      assert.equal(tree.type, 'renderer');
      assert.equal(tree.props.attachment, audio); assert.equal(tree.props.audioVisual, visual);
      assert.equal(tree.props.videoActive, active); assert.equal(tree.props.inlinePreview, true);
    }
    assert.equal(render({ project, slide: { attachment: audio }, current: false, active: false, onCount() {} }), null);
    const unavailable = render({ project, slide: { attachment: { ...audio, sourceUrl: null } }, current: true, active: true, onCount() {} });
    assert.equal(unavailable.props.children.type, 'error', 'A visual cannot manufacture playback for audio without a source');
  }
});

test('the actual reader derives the visual from its own attachment set without changing processing or reader inputs', () => {
  const expression = sourceExpression('src/components/media/ProjectMediaViewer.tsx', node => ts.isVariableDeclaration(node) && node.name.getText() === 'rendererProps').replace(/^rendererProps\s*=\s*/, '');
  const visual = file('visual', 'video', { isCover: true }), retries = [];
  for (const isMobileViewer of [false, true]) for (const { readOnlyShare, publicLayout } of [
    { readOnlyShare: false, publicLayout: false },
    { readOnlyShare: true, publicLayout: false },
    { readOnlyShare: true, publicLayout: true },
  ]) for (const showTextTooltips of publicLayout ? [true, false] : [true]) {
    const render = evaluate(expression, { projectId: 'project', projectTitle: 'Work', artwork: undefined, attachments: [audio, visual], getAudioVisual,
      inAppPageGrid: !readOnlyShare || publicLayout, publicLayout, commentPageRequest: null, handleCommentPageRequest() {},
      onClose() {}, onDocumentPageCountResolved() {}, processing: { resolveState: () => 'ready', resolveMessage: () => null, canRetry: () => true, retrying: [], retry: id => retries.push(id) },
      areControlsVisible: true, showEngagement: !readOnlyShare, ownerReader: false, viewerMemoryScope: readOnlyShare ? 'shared' : 'workspace',
      viewerMemoryKey: `${readOnlyShare ? 'shared' : 'workspace'}:project:project`, readViewerMemory: () => ({}), updateViewerMemory() {}, isMobileViewer, readOnlyShare, showTextTooltips });
    const props = render(audio);
    assert.equal(props.attachment, audio); assert.equal(props.audioVisual, visual);
    assert.equal(props.projectId, 'project'); assert.equal(props.projectTitle, 'Work');
    assert.equal(props.processing.state, 'ready'); assert.equal(props.processing.canRetry, true);
    assert.equal(props.usePdfRanges, isMobileViewer && readOnlyShare); assert.equal(props.mobileProjectReader, isMobileViewer);
    assert.equal(props.showMediaInteractions, !readOnlyShare);
    assert.equal(props.showTextTooltips, isMobileViewer || showTextTooltips);
    assert.equal(props.openedPageTitle, !readOnlyShare || publicLayout ? 'Work' : undefined);
    props.processing.onRetry(); assert.equal(retries.at(-1), audio.id);
  }
});
