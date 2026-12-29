import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const grid = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
  react: React, './JustifiedImageWall': { JustifiedImageWall: 'wall' },
});
const fitColumns = grid.CatalogueProjectGrid({ items: [], label: 'Projects' }).props.children.props.fitColumns;
const rowModel = sourceModule('src/components/profile/projectCardRows.ts');
const density = sourceModule('src/utils/projectGridDensity.ts');
const pinch = sourceModule('src/utils/pinchGesture.ts');
const nodes = tree => !React.isValidElement(tree) ? [] : [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)];
const items = Array.from({ length: 12 }, (_, index) => ({
  key: 'project-' + index, ratio: [.7, 1.3, 1, .72, 1.5][index % 5],
  content: React.createElement('artwork', { id: index }),
}));

test('both catalogues use five desktop cards without density controls or persistence callbacks', () => {
  const tree = grid.CatalogueProjectGrid({ items, label: 'Creator projects' });
  const wall = tree.props.children;
  assert.equal(wall.type, 'wall');
  assert.equal(wall.props.items, items);
  assert.equal(wall.props.label, 'Creator projects');
  assert.equal(wall.props.columns, 5);
  assert.equal(wall.props.allowZoom, false);
  assert.equal(wall.props.allowLayoutControls, false);
  assert.equal(wall.props.showDensityControl, false);
  assert.equal(wall.props.onColumnsChange, undefined);
  assert.equal(wall.props.fitColumns, fitColumns);
  assert.equal(nodes(tree).some(node => node.props.role === 'slider' || node.type === 'input'), false);
});

test('responsive fitting ignores former zoom values and refits from one through five cards', () => {
  for (const formerColumns of [1, 4, 7, 13]) {
    for (const [width, expected] of [[1600, 5], [878, 5], [800, 5], [799, 4], [640, 4], [639, 3], [480, 3], [479, 2], [280, 2], [279, 1], [0, 1]]) {
      assert.equal(fitColumns(formerColumns, width), expected);
    }
  }
});

// Exercise the real fixed wall and zoom hook with measurement/text seams only.
function wallHarness() {
  let width = 1200;
  const effects = [], listeners = [], callbacks = [];
  const react = { ...React,
    useMemo: fn => fn(), useCallback: fn => fn,
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: initial => ({ current: initial }), useEffect: fn => effects.push(fn),
    lazy: () => 'reorder-wall',
  };
  const contentZoom = sourceModule('src/hooks/useContentZoom.ts', {
    react, '../utils/pinchGesture': pinch, '../utils/projectGridDensity': density,
    '../presentation/usePresentation': { usePresentation: () => 'web' },
  }, { window: { setTimeout() { assert.fail('Fixed catalogue cannot schedule a zoom timer.'); }, clearTimeout() {} } });
  const { JustifiedImageWall } = sourceModule('src/components/profile/JustifiedImageWall.tsx', {
    react,
    '../../hooks/useElementSize': { useElementSize: () => ({ width, ref: { current: null } }) },
    '../../hooks/useContentZoom': { useContentZoom: (...args) => { callbacks.push(args); return contentZoom.useContentZoom(...args); } },
    '../ui/ZoomReadout': { ZoomReadout: 'zoom-readout' },
    '../../presentation/usePresentation': { usePresentation: () => 'web' },
    '../../presentation/web/WebGalleryControls': { WebGalleryControls: 'gallery-controls' },
    './ImageWallLayout': { ImageWallRows: 'wall-rows', WALL_GAP: 4 },
    './ProjectPageBrowsingContext': { ProjectPageBrowsingProvider: 'page-browsing' },
    './projectCardRows': rowModel,
    './useProjectCardMetadata': { useProjectCardMetadata: () => ({ heights: {}, compactKeys: new Set() }) },
  });
  return { listeners, callbacks,
    render(nextWidth = width, reorderMode) {
      width = nextWidth;
      const props = grid.CatalogueProjectGrid({ items, label: 'Projects', reorderMode }).props.children.props;
      const tree = JustifiedImageWall(props);
      tree.ref.current = { addEventListener: name => listeners.push(name), removeEventListener() {} };
      for (const effect of effects.splice(0)) effect();
      const list = nodes(tree).find(node => node.props['data-profile-wall-columns'] !== undefined);
      const rows = nodes(tree).find(node => ['wall-rows', 'reorder-wall'].includes(node.type));
      return { tree, list, ...rows.props };
    },
  };
}

function verifyPacking(view, width, expectedColumns) {
  assert.equal(view.list.props['data-profile-wall-columns'], expectedColumns);
  assert.equal(nodes(view.tree).find(node => node.type === 'page-browsing').props.columns, expectedColumns);
  assert.deepEqual(Array.from(view.rows).flatMap(row => Array.from(row.items, item => item.key)), items.map(item => item.key));
  for (const row of view.rows) {
    const occupied = row.items.reduce((sum, item) => sum + item.width, 4 * (row.items.length - 1));
    assert.ok(occupied <= width + .001);
    if (row.items.length === expectedColumns) assert.ok(Math.abs(occupied - width) < .001);
    for (const item of row.items) {
      assert.ok(Math.abs(item.width / item.height - item.ratio) < .0001, 'Original artwork ratios are retained.');
      assert.equal(item.content, items.find(original => original.key === item.key).content);
    }
  }
}

test('real wall refits below the desktop gesture minimum while retaining natural packing and card identity', () => {
  const h = wallHarness();
  for (const [width, columns] of [[1200, 5], [878, 5], [700, 4], [600, 3], [420, 2], [260, 1], [1200, 5]]) {
    verifyPacking(h.render(width), width, columns);
  }
  assert.deepEqual(h.listeners, [], 'Fixed catalogues leave scrolling, pinch and keyboard input to the browser.');
  assert.ok(h.callbacks.every(([, enabled, , onChange]) => enabled === false && onChange === undefined));
});

test('reorder reuses the same fixed responsive wall and retains its existing callbacks', () => {
  const h = wallHarness(), moved = [];
  const reorderMode = { enabled: true, onMove: (...args) => moved.push(args), onMoveByOffset() {}, onFinish() {} };
  const normal = h.render(800), reordered = h.render(800, reorderMode);
  assert.deepEqual(reordered.rows, normal.rows);
  assert.equal(reordered.reorderMode, reorderMode);
  reordered.reorderMode.onMove('project-0', 'project-4');
  assert.deepEqual(moved, [['project-0', 'project-4']]);
  verifyPacking(h.render(800), 800, 5);
  assert.deepEqual(h.listeners, []);
});
