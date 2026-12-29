import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';
const { publicOpenedPageTargetStatus: status, publicOpenedPageUrl: link } = sourceModule('src/components/media/publicOpenedProjectPage.ts');
const files = [{ id: 'image-a', kind: 'image' }, { id: 'image-b', kind: 'image' },
  { id: 'document', kind: 'document', metadata: { pageCount: 8 } }, { id: 'video', kind: 'video' }];
test('public page targets reject missing attachments, unsupported files and nonexistent page numbers', () => {
  for (const target of [{ attachmentId: 'missing', page: 1 }, { attachmentId: 'video', page: 1 },
    { attachmentId: 'image-a', page: 99 }, { attachmentId: 'document', page: 9 },
    ...[0, -1, 1.5, NaN, Infinity].map(page => ({ attachmentId: 'document', page }))]) assert.equal(status(target, files), 'invalid');
  assert.equal(status({ attachmentId: 'image-a', page: 2 }, files), 'valid', 'Stable image identity permits a historical ordinal within the project');
  assert.equal(status({ attachmentId: 'document', page: 8 }, files), 'valid');
});
test('live PDF targets wait for counts and use the resolved original count ahead of stored metadata', () => {
  const pending = [{ id: 'pdf', kind: 'document' }];
  assert.equal(status({ attachmentId: 'pdf', page: 12 }, pending), 'pending');
  assert.equal(status({ attachmentId: 'pdf', page: 12 }, pending, { pdf: 12 }), 'valid');
  assert.equal(status({ attachmentId: 'document', page: 8 }, files, { document: 7 }), 'invalid');
  assert.equal(status({ attachmentId: 'pdf', page: 3 }, [{ id: 'pdf', kind: 'document', metadata: { renderedPages: [{}, {}, {}] } }]), 'pending');
});
test('partial rendered PDF manifests accept only pages the selected renderer can open', () => {
  const partial = [{ id: 'pdf', kind: 'document', metadata: { pageCount: 6,
    renderedPages: [{ sourceUrl: '/page-1.png' }, {}, { sourceUrl: '/page-2.png' }] } }];
  assert.equal(status({ attachmentId: 'pdf', page: 2 }, partial, { pdf: 6 }), 'valid');
  assert.equal(status({ attachmentId: 'pdf', page: 3 }, partial, { pdf: 6 }), 'invalid');
});
test('a public page URL preserves its existing public project route and stable identity', () => {
  const base = 'https://portalinknetworks.com/share/profile/c/portal/project';
  const url = new URL(link(base, { attachmentId: 'image-b', page: 2 }));
  assert.equal(url.origin, 'https://portalinknetworks.com'); assert.equal(url.pathname, '/share/profile/c/portal/project');
  assert.equal(url.searchParams.get('media'), 'image-b'); assert.equal(url.searchParams.get('page'), '2');
  assert.equal(url.searchParams.get('view'), 'page'); assert.equal(url.searchParams.has('comments'), false);
});
