import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const { isValidBannerPosition, readBannerPosition } = sourceModule('src/features/profile/bannerFraming.ts');
const plain = value => JSON.parse(JSON.stringify(value));
const sourceUrl = 'https://configured.example/storage/v1/object/public/avatars/account/banner.gif';

test('banner framing permits only finite bounded image coordinates with exactly three position keys', () => {
  for (const position of [{ x: 0, y: 0, zoom: 1 }, { x: 1, y: 1, zoom: 3 }, { x: 0.1, y: 0.9, zoom: 1.7 }]) {
    assert.equal(isValidBannerPosition(position), true);
    assert.deepEqual(plain(readBannerPosition({ sourceUrl, ...position }, sourceUrl)), position);
  }
  for (const position of [null, undefined, [], true, 'crop', {}, { x: 0, y: 0 },
    { x: -0.1, y: 0, zoom: 1 }, { x: 1.1, y: 0, zoom: 1 }, { x: 0, y: -1, zoom: 1 }, { x: 0, y: 2, zoom: 1 },
    { x: 0, y: 0, zoom: 0.9 }, { x: 0, y: 0, zoom: 3.1 }, { x: '0', y: 0, zoom: 1 },
    { x: NaN, y: 0, zoom: 1 }, { x: 0, y: Infinity, zoom: 1 }, { x: 0, y: 0, zoom: Infinity },
    { x: 0, y: 0, zoom: 1, privateFutureKey: true }]) assert.equal(isValidBannerPosition(position), false);
});

test('obsolete, unbound, empty and malformed banner metadata fall back to centered cover', () => {
  const valid = { sourceUrl, x: 0.25, y: 0.75, zoom: 2 };
  for (const source of [undefined, null, '', 'https://configured.example/another-image']) assert.equal(readBannerPosition(valid, source), null);
  for (const framing of [undefined, null, [], true, {}, { x: 0.5, y: 0.5, zoom: 1 },
    { ...valid, sourceUrl: null }, { ...valid, zoom: 4 }, { ...valid, x: NaN }, { ...valid, privateDraft: 'excluded' }]) {
    assert.equal(readBannerPosition(framing, sourceUrl), null);
  }
  const read = readBannerPosition(valid, sourceUrl);
  read.x = 0;
  assert.equal(valid.x, 0.25);
});
