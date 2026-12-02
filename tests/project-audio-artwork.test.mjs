import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const sources = sourceModule('src/features/media/coverThumbnailSources.ts', { './publicMediaUrl': { publicMediaUrl: source => source } });
const { projectAudioArtwork } = sourceModule('src/features/media/projectAudioArtwork.ts', { './coverThumbnailSources': sources });
const project = (patch = {}) => ({ cover: '/chosen-cover.jpg', coverAlt: 'Selected project cover', ...patch });

test('the existing largest valid cover bitmap supplies artwork even when the project cover is a video or PDF', () => {
  for (const coverKind of ['video', 'document']) {
    const record = project({ cover: '/original-file', coverKind, coverThumbnail: { variants: [
      { sourceUrl: '/small.webp', width: 200, height: 120 },
      { sourceUrl: '/chosen.webp', width: 800, height: 480 },
      { sourceUrl: '/invalid.webp', width: 0, height: 480 },
    ] } });
    const before = JSON.stringify(record);
    assert.equal(projectAudioArtwork(record).url, '/chosen.webp');
    assert.equal(projectAudioArtwork(record).alt, 'Selected project cover');
    assert.equal(JSON.stringify(record), before, 'Resolving artwork never rewrites cover selection or attachment data');
  }
});

test('typed image covers retain signed and local preview URLs, while legacy image covers preserve their own URL', () => {
  for (const source of ['blob:local-image', 'https://storage.example/signed/original?token=private']) {
    assert.equal(projectAudioArtwork(project({ cover: source, attachments: [{ kind: 'image', sourceUrl: source }] })).url, source);
  }
  for (const source of ['/cover.webp', 'https://images.example/cover.JPG?width=800', 'data:image/png;base64,AA==']) {
    assert.equal(projectAudioArtwork(project({ cover: source })).url, source);
  }
});

test('document fallback uses only the existing selected rendered page and never the original PDF', () => {
  const record = project({ cover: '/original.pdf', coverKind: 'document', coverPageNumber: 2, attachments: [{
    id: 'document', kind: 'document', sourceUrl: '/original.pdf', metadata: { renderedPages: [
      { attachmentId: 'document', withinDocumentIndex: 1, sourceUrl: '/first.webp' },
      { attachmentId: 'different-document', withinDocumentIndex: 2, sourceUrl: '/wrong.webp' },
      { attachmentId: 'document', withinDocumentIndex: 2, sourceUrl: '/selected.webp' },
    ] },
  }] });
  assert.equal(projectAudioArtwork(record).url, '/selected.webp');
  assert.equal(projectAudioArtwork({ ...record, coverPageNumber: 3 }), undefined);
});

test('missing artwork and video, audio, document or unknown originals never become image artwork', () => {
  for (const record of [undefined, project({ cover: '' }), project({ cover: '/original.mp4', coverKind: 'video' }),
    project({ cover: '/original.pdf', coverKind: 'document' }), project({ cover: '/original.mp4?poster=cover.webp' }),
    project({ cover: '/unknown-endpoint' }), ...['audio', 'video', 'document', 'unknown'].map(kind =>
      project({ attachments: [{ kind, sourceUrl: '/chosen-cover.jpg' }] })),
  ]) assert.equal(projectAudioArtwork(record), undefined);
});
