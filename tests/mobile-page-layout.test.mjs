import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const layout = sourceModule('src/features/projects/pageLayout.ts');

test('mobile reader density reaches thirteen while authored and WEB layouts retain nine', () => {
  assert.equal(layout.MAX_PAGES_PER_ROW, 9);
  assert.equal(layout.MOBILE_MAX_PAGES_PER_ROW, 13);
  for (const value of [10, 11, 12, 13]) {
    assert.equal(layout.normalizeMobilePagesPerRow(value), value);
    assert.equal(layout.normalizePagesPerRow(value), 9);
  }
  for (const [value, expected] of [[0, 1], [-1, 1], [1, 1], [13, 13], [14, 13], [Infinity, 1], [NaN, 1], [12.6, 13]]) {
    assert.equal(layout.normalizeMobilePagesPerRow(value), expected);
  }
  assert.equal(layout.normalizePagesPerRow(NaN), 3);
  assert.equal(layout.defaultDesktopPagesPerRow(20, [{ kind: 'document' }]), 3);
});
