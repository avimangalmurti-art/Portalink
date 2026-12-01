import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const { packProjectCardRows } = sourceModule('src/components/profile/projectCardRows.ts');
const { getProjectAspectRatio } = sourceModule('src/utils/projectPresentation.ts');
const cards = ratios => ratios.map((ratio, index) => ({ key: String(index), ratio, content: { index } }));
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < .0001, `${message}: ${actual} versus ${expected}`);
const width = row => row.items.reduce((sum, item) => sum + item.width, 4 * (row.items.length - 1));

test('complete card rows keep their bases aligned by resizing artwork, without changing metadata height or image ratio', () => {
  const items = cards([1.4, 1.2, .6]), metadata = { 0: 60, 1: 74, 2: 74 };
  const [row] = packProjectCardRows(items, 388, 3, 150, metadata);
  close(row.height, 186.625, 'Common complete-card height');
  close(width(row), 388, 'Row width');
  assert.equal(row.condensed, false);
  row.items.forEach((item, index) => {
    close(item.height + metadata[item.key], row.height, 'Card base');
    close(item.width / item.height, items[index].ratio, 'Real artwork ratio');
    assert.equal(item.content, items[index].content, 'Card identity is preserved');
  });
  assert.ok(row.items[0].height > row.items[1].height, 'Shorter metadata receives more artwork, not footer padding');
});

test('zero-metadata layouts retain exact count-based artwork geometry at every density', () => {
  const items = cards(Array.from({ length: 30 }, (_, index) => .6 + index % 4 * .4));
  for (const containerWidth of [224, 390, 1280]) for (let columns = 1; columns <= 13; columns++) {
    const rows = packProjectCardRows(items, containerWidth, columns, containerWidth / columns / .82);
    assert.deepEqual(Array.from(rows).flatMap(row => Array.from(row.items, item => item.key)), items.map(item => item.key));
    for (const row of rows) {
      if (row.justified) { assert.equal(row.items.length, columns); close(width(row), containerWidth, 'Full row'); }
      else assert.ok(width(row) <= containerWidth + .0001);
      row.items.forEach(item => {
        close(item.height, row.height, 'No extra metadata');
        close(item.width / item.height, item.ratio, 'Ratio');
      });
    }
  }
});

test('a trailing row inherits complete-card height and expands artwork for a shorter natural footer', () => {
  const items = cards([1, 1, 1, 1]), metadata = { 0: 60, 1: 74, 2: 74, 3: 44 };
  const rows = packProjectCardRows(items, 388, 3, 150, metadata);
  close(rows[1].height, rows[0].height, 'Inherited total card height');
  close(rows[1].items[0].height + 44, rows[0].height, 'Natural trailing footer');
  assert.ok(rows[1].items[0].height > rows[0].items[1].height);
  assert.ok(width(rows[1]) < 388);
});

test('wide trailing art is capped before overflow while its natural footer still shares the card base', () => {
  const items = cards([.5, .5, 8, 1]), metadata = { 0: 44, 1: 44, 2: 74, 3: 44 };
  const rows = packProjectCardRows(items, 388, 2, 150, metadata);
  close(width(rows[1]), 388, 'Fitting trailing row');
  rows[1].items.forEach(item => close(item.height + metadata[item.key], rows[1].height, 'Base'));
});

test('infeasible footer heights request condensed presentation while keeping positive, bounded artwork', () => {
  const items = cards([1, 1, 1]), metadata = { 0: 200, 1: 20, 2: 20 };
  const [pending] = packProjectCardRows(items, 100, 3, 100, metadata);
  assert.equal(pending.condensed, true);
  close(width(pending), 100, 'Pending compact row width');
  pending.items.forEach(item => {
    assert.ok(Number.isFinite(item.height) && item.height > 0);
    close(item.width / item.height, item.ratio, 'Pending ratio');
    assert.ok(item.height + metadata[item.key] <= pending.height);
  });
  const [settled] = packProjectCardRows(items, 100, 3, 100, { 0: 34, 1: 34, 2: 34 });
  assert.equal(settled.condensed, false);
  settled.items.forEach(item => close(item.height + 34, settled.height, 'Compact natural footer base'));
});

test('real wide covers with dated and undated cards settle at equal bases through one natural metadata line', () => {
  const thumbnailRatio = getProjectAspectRatio({ coverThumbnail: { variants: [{ size: 800, width: 1600, height: 200 }] } });
  const customRatio = getProjectAspectRatio({ coverFrame: { aspectRatio: 4 } });
  const videoRatio = getProjectAspectRatio({ coverAspectRatio: 16 / 9 });
  assert.equal(thumbnailRatio, 8, 'Source presentation does not clamp valid panoramic thumbnails');
  assert.equal(customRatio, 4, 'The production custom cover shape can reach four to one');
  const cases = [
    { width: 1232, ratios: [.5, ...Array(12).fill(thumbnailRatio)], dated: 49.2, undated: 30, condensed: 31.2 },
    { width: 592, ratios: [.25, ...Array(12).fill(customRatio)], dated: 49.2, undated: 30, condensed: 31.2 },
    { width: 592, ratios: [2 / 3, ...Array(12).fill(videoRatio)], dated: 80.4, undated: 45, condensed: 47.4 },
  ];
  for (const sample of cases) {
    const items = cards(sample.ratios), footers = Object.fromEntries(items.map((item, i) => [item.key, i ? sample.undated : sample.dated]));
    const [pending] = packProjectCardRows(items, sample.width, 13, 100, footers);
    assert.equal(pending.condensed, true, 'One-line titles alone still cannot fit the differing natural secondary heights');
    close(width(pending), sample.width, 'Pending row remains bounded');
    // A title, optional secondary and menu share one line with the same font
    // metrics. Missing dates add no placeholder, padding or minimum height.
    const natural = Object.fromEntries(items.map(item => [item.key, sample.condensed]));
    const [settled] = packProjectCardRows(items, sample.width, 13, 100, natural);
    assert.equal(settled.condensed, false, 'The natural single-line measurements make the ratio equation feasible');
    assert.equal(settled.items.length, 13);
    close(width(settled), sample.width, 'Settled row keeps the selected density and exact width');
    settled.items.forEach(item => {
      assert.ok(item.height > 0);
      close(item.height + natural[item.key], settled.height, 'Complete-card base');
      close(item.width / item.height, item.ratio, 'Original artwork ratio');
    });
  }
});

test('single-column cards keep their artwork dimensions and clear empty collections', () => {
  const [row] = packProjectCardRows(cards([1.5]), 390, 1, 100, { 0: 74 });
  close(row.items[0].width, 390, 'Single card width');
  close(row.items[0].height, 260, 'Single artwork height');
  close(row.height, 334, 'Single card total');
  assert.equal(packProjectCardRows([], 390, 3, 100).length, 0);
});
