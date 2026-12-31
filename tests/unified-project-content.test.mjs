import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const domain = sourceModule('src/features/publishing/projectPresentation.ts', { './assetTypes': sourceModule('src/features/publishing/assetTypes.ts') });
const file = (id, kind, role, order = 0, metadata = {}) => ({ id, kind, order, fileName: `${id}.${({ image: 'jpg', audio: 'wav', video: 'mp4', document: 'pdf', unknown: 'zip' })[kind]}`,
  displayName: id, typeLabel: kind, sourceUrl: `blob:${id}`, sizeBytes: 100, metadata: { ...metadata, projectRole: role } });
const nodes = node => {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!React.isValidElement(node)) return [];
  return [node, ...nodes(node.props.children)];
};
function fixture(presentation = 'mobile') {
  const hostMedia = [{ pauses: 0, pause() { this.pauses++; } }, { pauses: 0, pause() { this.pauses++; } }];
  const host = { querySelectorAll: () => hostMedia }, slots = [];
  let cursor = 0, lazyIndex = 0;
  const types = [];
  const react = { ...React, useEffect() {}, useRef: () => ({ current: host }), useState(initial) {
    const index = cursor++; if (!(index in slots)) slots[index] = initial;
    return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
  }, lazy() { const type = () => null; type.displayName = ['AudioAttachment', 'ModelAttachment'][lazyIndex++]; types.push(type); return type; } };
  const module = sourceModule('src/components/media/UnifiedProjectContent.tsx', {
    react, '../../features/publishing/projectPresentation': domain, '../../features/publishing/mediaRules': { formatFileSize: bytes => `${bytes} bytes` },
    '../../presentation/usePresentation': { usePresentation: () => presentation }, '../text/FormattedText': { FormattedText: 'formatted-text' },
    './AttachmentRenderer': { AttachmentRenderer: 'attachment-renderer' }, './UnifiedVideoPlayer': { UnifiedVideoPlayer: 'unified-video-player' },
    './unified-project-content.css': {},
  });
  const render = props => { cursor = 0; const tree = module.UnifiedProjectContent({ projectId: 'work', attachments: [], ...props }); return { tree, nodes: nodes(tree) }; };
  const renderFiles = props => { cursor = 0; const tree = module.UnifiedProjectFiles(props); return { tree, nodes: nodes(tree) }; };
  return { ...module, render, renderFiles, types, hostMedia };
}

test('missing role metadata never opts a legacy project into the new host', () => {
  const h = fixture(); assert.equal(h.render({ attachments: [file('image', 'image', undefined)] }).tree, null);
});

test('tooltip defaults and explicit opt-out reach role-based audio, reader sections and original documents', () => {
  for (const showTextTooltips of [undefined, false]) {
    const expected = showTextTooltips !== false;
    const h = fixture('web'), audio = file('track', 'audio', 'audio');
    const audioResult = h.render({ plan: domain.createPresentationPlan('audio', []), attachments: [audio], showTextTooltips });
    assert.equal(audioResult.nodes.find(node => node.type === h.types[0]).props.showTextTooltips, expected);
    assert.equal(audioResult.nodes.find(node => node.type === h.UnifiedProjectFiles).props.showTextTooltips, expected);
    const study = h.render({ plan: domain.createPresentationPlan('case-study', []), showTextTooltips,
      attachments: [file('section-audio', 'audio', 'section'), file('section-pdf', 'document', 'section', 1)] });
    assert.equal(study.nodes.find(node => node.type === h.types[0]).props.showTextTooltips, expected);
    assert.equal(study.nodes.find(node => node.type === 'attachment-renderer').props.showTextTooltips, expected);
    const originals = fixture('web'), document = { ...file('source-pdf', 'document', 'source'), sourceUrl: null, openPdfRanges: async () => ({}) };
    const props = { attachments: [document], showTextTooltips };
    originals.renderFiles(props).nodes.find(node => node.type === 'button').props.onClick();
    const opened = originals.renderFiles(props).nodes.find(node => node.type === 'attachment-renderer');
    assert.equal(opened.props.showTextTooltips, expected);
    assert.equal(opened.props.attachment, document);
    assert.equal(opened.props.usePdfRanges, true);
  }
});

test('audio playback binds role artwork independently from a different catalogue cover', () => {
  const h = fixture(), plan = { ...domain.createPresentationPlan('audio', []), mode: 'audio-animated', artworkConfirmed: true, loopArtwork: false };
  const track = file('track', 'audio', 'audio'), visual = file('motion', 'video', 'visual', 1);
  const cover = { ...file('catalogue-cover', 'image', 'support', 2), isCover: true };
  const result = h.render({ plan, attachments: [track, visual, cover] });
  const audio = result.nodes.find(node => node.type === h.types[0]);
  assert.equal(audio.props.attachment, track); assert.equal(audio.props.audioVisual, visual);
  assert.equal(audio.props.artwork, undefined); assert.equal(audio.props.loopArtwork, false);
  assert.equal(result.nodes.filter(node => node.type === 'unified-video-player').length, 0);
});

test('audio collections keep one actual player and selecting a track changes only its source', () => {
  const h = fixture(), plan = { ...domain.createPresentationPlan('audio', []), mode: 'audio-collection' };
  const attachments = [file('first', 'audio', 'track'), file('second', 'audio', 'track', 1)];
  let result = h.render({ plan, attachments });
  assert.equal(result.nodes.filter(node => node.type === h.types[0]).length, 1);
  result.nodes.find(node => node.type === 'button' && node.props.children === 'second').props.onClick();
  result = h.render({ plan, attachments });
  assert.equal(result.nodes.find(node => node.type === h.types[0]).props.attachment.id, 'second');
});

test('source-only packages render an overview and expose all authorized original files', () => {
  const h = fixture('web'), plan = domain.createPresentationPlan('package', []), attachments = [file('sources', 'unknown', 'source')];
  const result = h.render({ plan, attachments });
  assert.equal(result.tree.props['data-unified-layout'], 'web');
  assert.ok(result.nodes.some(node => node.type === 'p' && node.props.children === 'Original project files'));
  const files = result.nodes.find(node => node.type === h.UnifiedProjectFiles);
  assert.equal(files.props.all, true); assert.equal(files.props.attachments[0], attachments[0]);
  const originals = nodes(h.UnifiedProjectFiles(files.props));
  assert.equal(originals.find(node => node.type === 'a').props.href, attachments[0].sourceUrl);
});

test('case-study sections retain narrative order and a new playback pauses the other section', () => {
  const h = fixture(), plan = domain.createPresentationPlan('case-study', []);
  const attachments = [file('document', 'document', 'section', 2), file('photo', 'image', 'section'), file('clip', 'video', 'section', 1), file('notes', 'unknown', 'support', 3)];
  const result = h.render({ plan, attachments });
  assert.deepEqual(result.nodes.filter(node => node.type === 'h3').map(node => node.props.children), ['photo', 'clip', 'document']);
  result.tree.props.onPlayCapture({ target: h.hostMedia[1] });
  assert.equal(h.hostMedia[0].pauses, 1); assert.equal(h.hostMedia[1].pauses, 0);
});

test('PDF preview and original-file access use existing authorized range readers', () => {
  const h = fixture(), plan = domain.createPresentationPlan('package', []);
  const preview = { ...file('overview', 'document', 'preview'), sourceUrl: null, openPdfRanges: async () => ({}) };
  const result = h.render({ plan, attachments: [preview, file('source', 'unknown', 'source', 1)] });
  assert.equal(result.nodes.find(node => node.type === 'attachment-renderer').props.usePdfRanges, true);
  const originals = nodes(h.UnifiedProjectFiles({ attachments: [preview], all: true }));
  assert.ok(originals.some(node => node.type === 'button' && node.props.children === 'Read original'));
  assert.equal(originals.some(node => node.type === 'span' && node.props.children === 'Currently unavailable'), false);
});

test('replacement soundtrack selects the exact picture, uploaded audio and chosen segment', () => {
  const h = fixture(), plan = { ...domain.createPresentationPlan('video', []), mode: 'video-soundtrack', soundtrackStartSeconds: 30, soundtrackConfirmed: true };
  const video = file('picture', 'video', 'video'), audio = file('sound', 'audio', 'soundtrack', 1);
  const result = h.render({ plan, attachments: [audio, video] });
  const player = result.nodes.find(node => node.type === 'unified-video-player');
  assert.equal(player.props.video, video); assert.equal(player.props.soundtrack, audio); assert.equal(player.props.start, 30);
});
