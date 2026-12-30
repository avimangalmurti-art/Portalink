import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const actual = sourceModule('src/components/media/projectCommentPage.ts');
const resolveCommentPage = (...args) => JSON.parse(JSON.stringify(actual.resolveCommentPage(...args)));
const image = (id, order) => ({ id, order, kind: 'image', sourceUrl: `/${id}.png` });
const document = (id, order, count) => ({ id, order, kind: 'document', metadata: { pageCount: count,
  renderedPages: [{ withinDocumentIndex: 3, sourceUrl: '/page3.png' }] } });

test('an image comment follows its saved attachment through reordering instead of its old ordinal', () => {
  const a = image('a', 0), b = image('b', 1), c = image('c', 2);
  const saved = { attachmentId: 'b', pageIndex: 1 };
  assert.deepEqual(resolveCommentPage(saved, [a, b, c]), { number: 2, requestPage: 2, source: '/b.png' });
  assert.deepEqual(resolveCommentPage(saved, [b, c, a]), { number: 1, requestPage: 1, source: '/b.png' });
});
test('document comments keep their local page and thumbnail while preceding files change', () => {
  const files = [image('a', 0), document('pdf', 1, 8)];
  assert.deepEqual(resolveCommentPage({ attachmentId: 'pdf', pageIndex: 2 }, files, {}, true),
    { number: 4, requestPage: 3, source: '/page3.png' });
  files[0].order = 2;
  assert.equal(resolveCommentPage({ attachmentId: 'pdf', pageIndex: 2 }, files, {}, true).number, 3);
});
test('removed, non-page and invalid document targets never open another page', () => {
  const files = [document('pdf', 0, 4), { id: 'audio', kind: 'audio' }];
  for (const saved of [{ attachmentId: 'missing', pageIndex: 0 }, { attachmentId: 'audio', pageIndex: 0 },
    { attachmentId: 'pdf', pageIndex: -1 }, { attachmentId: 'pdf', pageIndex: 0.5 }, { attachmentId: 'pdf', pageIndex: 4 }]) {
    assert.equal(resolveCommentPage(saved, files), null);
  }
});
test('unknown preceding PDF totals do not invent a global page number; resolved counts update it', () => {
  const files = [document('pending', 0, 0), image('b', 1)];
  files[0].metadata.renderedPages = [];
  const saved = { attachmentId: 'b', pageIndex: 1 };
  assert.deepEqual(resolveCommentPage(saved, files, {}, true), { number: null, requestPage: 1, source: '/b.png' });
  assert.equal(resolveCommentPage(saved, files, { pending: 7 }, true).number, 8);
});
