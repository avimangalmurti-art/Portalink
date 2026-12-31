import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const rowModel = sourceModule('src/components/profile/projectCardRows.ts');
const { packProjectCardRows, positionImageWallRows } = rowModel;
const layout = sourceModule('src/components/profile/ImageWallLayout.tsx', { react: React, './projectCardRows': rowModel });
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const items = Array.from({ length: 26 }, (_, index) => ({ key: `project-${index}`, ratio: [.6, 1.4, .9, 1.1][index % 4], content: React.createElement('artwork', { project: index }) }));
const indices = new Map(items.map((item, index) => [item.key, index]));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < .0001, `${actual} versus ${expected}`);

function hookRuntime() {
  const slots = [], layouts = [], effects = []; let cursor = 0, changed = false, updates = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const schedule = queue => (run, deps) => {
    const index = cursor++, before = slots[index]; if (same(before?.deps, deps)) return;
    const slot = slots[index] = { deps }; queue.push(() => { before?.cleanup?.(); slot.cleanup = run(); });
  };
  const react = { useRef: initial => slots[cursor++] ??= { current: initial },
    useState(initial) { const index = cursor++; slots[index] ??= { value: initial };
      return [slots[index].value, next => { const value = typeof next === 'function' ? next(slots[index].value) : next;
        if (!Object.is(value, slots[index].value)) { slots[index].value = value; changed = true; updates++; } }]; },
    useMemo(create, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: create() }; return slots[index].value; },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); }, useLayoutEffect: schedule(layouts), useEffect: schedule(effects),
  };
  return { react, get updates() { return updates; }, render(run, assign = () => {}) {
    for (let pass = 0; pass < 20; pass++) { cursor = 0; changed = false; const value = run(); assign(value); layouts.splice(0).forEach(effect => effect()); effects.splice(0).forEach(effect => effect()); if (!changed) return value; }
    assert.fail('Hook did not settle');
  }, dispose() { slots.forEach(slot => slot?.cleanup?.()); } };
}

function previewLeafFixture(kind, initial = {}) {
  const runtime = hookRuntime(), observers = [], frames = new Map(), fonts = new Set(), ready = []; let frameId = 0, candidate = '', measureWidth = 0, tree;
  const state = { host: true, preview: false, width: 180, height: 240, reads: 0, writes: 0, fontSubscriptions: 0, loads: 0, coverPaints: 0, engagementWrites: 0, ...initial }, host = {};
  const closest = selector => selector === '.catalogue-project-grid' ? state.host ? host : null
    : selector === '.catalogue-project-grid[data-catalogue-zoom-preview]' && state.host && state.preview ? host : null;
  const image = { closest, getBoundingClientRect() { state.reads++; return { width: state.width, height: state.height, top: 30, bottom: 30 + state.height, left: 10, right: 10 + state.width }; } };
  const row = { closest, getBoundingClientRect() { state.reads++; return { width: state.width }; } }, button = { getBoundingClientRect() { state.reads++; return { width: 34 }; } };
  const measure = { style: { set width(value) { state.writes++; measureWidth = parseFloat(value); } },
    set textContent(value) { state.writes++; candidate = value; }, get scrollHeight() { state.reads++; return Math.ceil(candidate.length * 7 / Math.max(1, measureWidth)) * 18; },
    get scrollWidth() { state.reads++; return Math.min(candidate.length * 7, measureWidth); } };
  const Observer = class { constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(node, options) { this.targets.push({ node, options }); } disconnect() { this.closed = true; } };
  const globals = { window: { innerWidth: 1200, innerHeight: 900,
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame: id => frames.delete(id) },
    ResizeObserver: Observer, MutationObserver: Observer, document: { fonts: { ready: { then(callback) { ready.push(callback); } },
      addEventListener(_name, callback) { state.fontSubscriptions++; fonts.add(callback); }, removeEventListener(_name, callback) { fonts.delete(callback); } } } };
  const react = { ...React, ...runtime.react };
  const imports = kind === 'image' ? { react, '../../features/media/publicMediaUrl': { publicMediaUrl: value => value },
    '../../features/performance/rum': { rumViewToken: () => 17, markRumCover: token => { assert.equal(token, 17); state.coverPaints++; } } }
    : { react, 'lucide-react': { BookmarkIcon: 'bookmark' }, '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, './explore-card-overlay.css': {},
      './exploreCardPreview': sourceModule('src/components/home/exploreCardPreview.ts'),
      '../../features/engagement/useProjectEngagement': { useProjectEngagement: () => ({ isEngaged: () => false, count: () => 1, canEngage: true,
        isPending: () => false, isResolving: false, resolveError: null, failure: null, toggle() { state.engagementWrites++; } }) } };
  const component = kind === 'image' ? sourceModule('src/components/ui/ResponsiveImage.tsx', imports, globals).ResponsiveImage
    : sourceModule('src/components/home/ExploreCardOverlay.tsx', imports, globals).ExploreCardOverlay;
  let props = kind === 'image' ? { src: '/thumb-800.webp', srcSet: '/thumb-200.webp 200w, /thumb-800.webp 800w', alt: 'Project artwork', measureWidth: true,
    priority: 'viewport', trackCoverPaint: true, sources: [{ type: 'image/avif', srcSet: '/thumb.avif 800w' }], onLoad: () => state.loads++ }
    : { project: { id: 'project-a', title: 'Artwork', summary: 'A previously hovered project describes a growing collection of printed artwork and studies with several useful details.' }, measureText: true };
  const render = changes => { props = { ...props, ...changes }; tree = runtime.render(() => component(props), value => {
    for (const node of nodes(value)) {
      const ref = Object.getOwnPropertyDescriptor(node, 'ref')?.value ?? Object.getOwnPropertyDescriptor(node.props, 'ref')?.value;
      if (ref && typeof ref === 'object') ref.current = kind === 'image' ? image : node.props.className === 'explore-card-overlay-row' ? row : node.props['data-explore-save'] !== undefined ? button : measure;
    }
  }); return tree; };
  const text = () => nodes(tree).find(node => node.props.className === 'explore-card-preview')?.props.children;
  const imageElement = () => nodes(tree).find(node => node.type === 'img');
  const notify = marker => observers.filter(observer => !observer.closed && observer.targets.some(target => marker ? target.node === host : target.node !== host))
    .forEach(observer => observer.callback([{ attributeName: 'data-catalogue-zoom-preview' }]));
  render();
  return { state, runtime, observers, frames, fonts, ready, render, text, imageElement, get tree() { return tree; },
    resize: () => notify(false), marker: () => notify(true), font() { [...ready, ...fonts].forEach(callback => callback()); },
    paint() { const batch = [...frames.values()]; frames.clear(); batch.forEach(run => run()); return render(); }, dispose: () => runtime.dispose() };
}

test('measured thumbnail keeps its painted sources and priority while preview suspends geometry, then measures final width once', () => {
  const h = previewLeafFixture('image'); let image = h.imageElement();
  assert.equal(image.props.sizes, '180px'); assert.equal(image.props.src, '/thumb-800.webp'); assert.equal(image.props.fetchpriority, 'high');
  const source = nodes(h.tree).find(node => node.type === 'source').props.srcSet, updates = h.runtime.updates;
  h.state.preview = true; h.state.width = 340.2; h.state.reads = 0;
  for (let frame = 0; frame < 12; frame++) h.resize(); h.marker(); h.render();
  assert.equal(h.state.reads, 0); assert.equal(h.runtime.updates, updates); assert.equal(h.frames.size, 0);
  image = h.imageElement(); assert.equal(image.props.sizes, '180px'); assert.equal(image.props.srcSet, '/thumb-200.webp 200w, /thumb-800.webp 800w');
  assert.equal(nodes(h.tree).find(node => node.type === 'source').props.srcSet, source);
  image.props.onLoad({ currentTarget: { naturalWidth: 800 } }); assert.equal(h.state.loads, 1); assert.equal(h.state.coverPaints, 1);
  h.state.preview = false; h.marker(); h.marker(); h.marker(); assert.equal(h.frames.size, 1); assert.equal(h.state.reads, 0);
  h.paint(); assert.equal(h.imageElement().props.sizes, '341px'); assert.equal(h.state.reads, 1); assert.equal(h.imageElement().props.src, '/thumb-800.webp');
  h.marker(); h.dispose(); assert.equal(h.frames.size, 0); assert.ok(h.observers.every(observer => observer.closed));
});

test('previously hovered catalogue overlay freezes binary text fitting and state work until marker removal', () => {
  const h = previewLeafFixture('overlay', { width: 240 }), original = h.text(); assert.ok(original);
  const updates = h.runtime.updates; h.state.preview = true; h.state.width = 440; h.state.reads = 0; h.state.writes = 0;
  for (let frame = 0; frame < 12; frame++) { h.resize(); h.font(); } h.marker(); h.render();
  assert.equal(h.state.reads, 0); assert.equal(h.state.writes, 0); assert.equal(h.runtime.updates, updates); assert.equal(h.text(), original);
  h.state.preview = false; h.marker(); h.marker(); h.marker(); assert.equal(h.frames.size, 1); assert.equal(h.state.reads, 0);
  h.paint(); assert.ok(h.state.reads > 0 && h.state.writes > 0); assert.ok(h.text().length > original.length); assert.equal(h.state.engagementWrites, 0);
  h.marker(); h.dispose(); assert.equal(h.frames.size, 0); assert.equal(h.fonts.size, 0); assert.ok(h.observers.every(observer => observer.closed));
});

test('leaf guards require the actual catalogue preview ancestor and preserve deferred/default behavior elsewhere', () => {
  const image = previewLeafFixture('image', { host: false, preview: true }); image.state.width = 260; image.state.reads = 0; image.resize(); image.render();
  assert.ok(image.state.reads > 0); assert.equal(image.imageElement().props.sizes, '260px'); assert.ok(image.observers.every(observer => observer.targets.every(target => !target.options?.attributeFilter))); image.dispose();
  const overlay = previewLeafFixture('overlay', { host: false, preview: true, width: 240 }); const before = overlay.text(); overlay.state.width = 440; overlay.state.reads = 0; overlay.resize(); overlay.render();
  assert.ok(overlay.state.reads > 0); assert.ok(overlay.text().length > before.length); overlay.dispose();
  const hidden = previewLeafFixture('overlay', { host: false }); hidden.render({ measureText: false }); const reads = hidden.state.reads, fonts = hidden.state.fontSubscriptions;
  hidden.resize(); hidden.font(); hidden.render(); assert.equal(hidden.state.reads, reads); assert.equal(hidden.state.fontSubscriptions, fonts); assert.equal(hidden.text(), ''); hidden.dispose();
});

test('width-only observer ignores preview height frames and restores default measurement on the current ref after mode changes', () => {
  const runtime = hookRuntime(), observers = [], firstNode = {}, secondNode = {};
  const { useElementSize } = sourceModule('src/hooks/useElementSize.ts', { react: runtime.react }, {
    ResizeObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe(node) { this.node = node; } disconnect() { this.closed = true; } },
  });
  let widthOnly, node = firstNode;
  const render = () => runtime.render(() => useElementSize(widthOnly === undefined ? undefined : { widthOnly }), value => { value.ref.current = node; });
  let result = render(); const ref = result.ref;
  observers.at(-1).callback([{ contentRect: { width: 800, height: 400 } }]); result = render();
  assert.equal(result.width, 800); assert.equal(result.height, 400);
  observers.at(-1).callback([{ contentRect: { width: 800, height: 500 } }]); result = render(); assert.equal(result.height, 500);
  const oldObserver = observers.at(-1); widthOnly = true; node = secondNode; result = render();
  assert.equal(result.ref, ref); assert.equal(oldObserver.closed, true); assert.equal(observers.at(-1).node, secondNode);
  const updates = runtime.updates;
  for (const height of [600, 700, 800, 900]) { observers.at(-1).callback([{ contentRect: { width: 800, height } }]); render(); }
  assert.equal(runtime.updates, updates, 'Imperative preview heights cannot trigger React state updates');
  observers.at(-1).callback([{ contentRect: { width: 900, height: 1000 } }]); result = render(); assert.equal(result.width, 900); assert.equal(result.height, 500);
  widthOnly = false; result = render(); observers.at(-1).callback([{ contentRect: { width: 900, height: 1000 } }]); result = render();
  assert.equal(result.ref, ref); assert.equal(result.height, 1000); assert.equal(observers.at(-1).node, secondNode);
  runtime.dispose(); assert.ok(observers.every(observer => observer.closed));
});

test('metadata reads pause before layout in direct preview and resume through a bounded catalogue-host observer', () => {
  const runtime = hookRuntime(), observers = [], frames = new Map(); let frameId = 0;
  const state = { preview: false, height: 50, reads: 0, footerReads: 0 }, host = {};
  const footer = { closest: () => ({ card: true }), getBoundingClientRect: () => { state.footerReads++; return { height: state.height }; } };
  const root = { closest: selector => selector === '.catalogue-project-grid' || selector === '[data-catalogue-zoom-preview]' && state.preview ? host : null,
    getBoundingClientRect: () => { state.reads++; return { width: 1200 }; },
    querySelectorAll: selector => selector === '[data-project-card-key]' ? [{ dataset: { projectCardKey: 'project-a' }, querySelector: () => footer }] : [footer] };
  const Observer = class {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(node, options) { this.targets.push({ node, options }); } disconnect() { this.closed = true; }
  };
  const { useProjectCardMetadata } = sourceModule('src/components/profile/useProjectCardMetadata.ts', { react: runtime.react }, {
    getComputedStyle: () => ({ marginTop: '6px', scale: 'none' }), performance: { now: () => 1000 },
    window: { requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame: id => frames.delete(id) }, ResizeObserver: Observer, MutationObserver: Observer,
  });
  const ref = { current: root }, metadataItems = [{ key: 'project-a', ratio: 1, content: null }];
  const render = () => runtime.render(() => useProjectCardMetadata(ref, metadataItems, 'web:5:project-a'));
  const paint = () => { const batch = [...frames.values()]; frames.clear(); batch.forEach(run => run()); return render(); };
  const notify = node => observers.filter(observer => !observer.closed && observer.targets.some(target => target.node === node)).forEach(observer => observer.callback([{ attributeName: 'data-catalogue-zoom-preview' }]));
  let result = render(); assert.equal(result.heights['project-a'], 56);
  const watch = observers.find(observer => observer.targets.some(target => target.node === host)).targets[0];
  assert.equal(watch.options.attributes, true); assert.deepEqual(Array.from(watch.options.attributeFilter), ['data-catalogue-zoom-preview']); assert.equal(watch.options.subtree, undefined);
  state.preview = true; state.height = 80; state.reads = 0; state.footerReads = 0;
  render(); notify(root); notify(host); result = paint();
  assert.equal(state.reads, 0); assert.equal(state.footerReads, 0); assert.equal(result.heights['project-a'], 56);
  const pending = frames.size; state.preview = false; notify(host); notify(host); notify(host);
  assert.ok(frames.size <= pending + 1); result = paint(); assert.equal(result.heights['project-a'], 86); assert.ok(state.reads > 0 && state.footerReads > 0);
  notify(host); runtime.dispose(); assert.equal(frames.size, 0); assert.ok(observers.every(observer => observer.closed));
});

test('desktop densities preserve source order, original artwork ratios, packed width and keyed card ancestry', () => {
  const metadata = Object.fromEntries(items.map((item, index) => [item.key, index % 2 ? 52 : 40]));
  let originalCards;
  for (const columns of [5, 4, 13, 3, 6, 7, 8, 9, 10, 11, 12, 5]) {
    const rows = packProjectCardRows(items, 1200, columns, 1200 / columns / .82, metadata).map((row, index) => ({ ...row, compact: index % 2 === 0, condensed: index % 3 === 0 }));
    const positioned = positionImageWallRows(rows), tree = layout.ImageWallRows({ rows, items, itemIndexByKey: indices, stableCards: true });
    assert.deepEqual(Array.from(positioned.cells, cell => cell.item.key), items.map(item => item.key));
    assert.equal(tree.type, 'div'); assert.equal(tree.props['data-stable-catalogue-wall'], ''); assert.equal(tree.props.style.height, positioned.height);
    const cards = tree.props.children; originalCards ??= cards;
    assert.equal(cards.length, items.length);
    cards.forEach((card, index) => {
      assert.equal(card.key, items[index].key); assert.equal(card.type, originalCards[index].type); assert.equal(card.props.item.content, items[index].content);
      const cell = card.type(card.props), position = positioned.cells[index];
      assert.equal(cell.props.role, 'listitem'); assert.equal(cell.props['data-project-preview-cell'], ''); assert.equal(cell.props['data-project-card-key'], items[index].key);
      assert.equal(cell.props['data-stable-catalogue-ratio'], items[index].ratio); assert.equal(cell.props['data-project-row-compact'], position.compact || undefined); assert.equal(cell.props['data-project-row-condensed'], position.condensed || undefined);
      assert.equal(cell.props.style.position, 'absolute'); assert.equal(cell.props.style.left, position.x); assert.equal(cell.props.style.top, position.y); assert.equal(cell.props.style.width, position.item.width);
      assert.equal(cell.props.style['--project-cover-height'], `${position.item.height}px`); assert.ok(nodes(cell).includes(items[index].content));
      close(position.item.width / position.item.height, items[index].ratio);
    });
    let y = 0;
    for (const row of rows) {
      const cells = Array.from(positioned.cells).filter(cell => cell.y === y); assert.equal(cells.length, row.items.length);
      let x = 0;
      for (const cell of cells) { close(cell.x, x); assert.ok(cell.x + cell.item.width <= 1200 + .0001); x += cell.item.width + 4; }
      if (row.justified) close(x - 4, 1200); y += row.height + 4;
    }
    close(positioned.height, y - 4);
  }
});

function wallFixture({ mobile = false, stableCards = false, reorderMode } = {}) {
  const measurements = [], react = { ...React, useMemo: create => create(), useRef: current => ({ current }), lazy: () => 'reorder-wall' };
  const { JustifiedImageWall } = sourceModule('src/components/profile/JustifiedImageWall.tsx', {
    react, '../../hooks/useElementSize': { useElementSize: options => { measurements.push(options); return { ref: { current: null }, width: 1200 }; } },
    '../../hooks/useContentZoom': { useContentZoom: columns => ({ columns, ref: { current: null }, chooseColumns() {} }) },
    '../../presentation/usePresentation': { usePresentation: () => mobile ? 'mobile' : 'web' }, '../ui/ZoomReadout': { ZoomReadout: 'readout' },
    '../../presentation/web/WebGalleryControls': { WebGalleryControls: 'controls' }, './ImageWallLayout': layout,
    './ProjectPageBrowsingContext': { ProjectPageBrowsingProvider: 'page-browsing' }, './projectCardRows': { packProjectCardRows },
    './useProjectCardMetadata': { useProjectCardMetadata: () => ({ heights: {}, compactKeys: new Set() }) },
  });
  const tree = JustifiedImageWall({ items, columns: 5, label: 'Creator projects', stableCards, reorderMode });
  return { rows: nodes(tree).find(node => node.props['data-profile-wall-columns'] !== undefined).props.children, measurements };
}

test('stable layout and width-only measurement require WEB opt-in; MOBILE/default/reorder retain row rendering', () => {
  const stable = wallFixture({ stableCards: true }); assert.equal(stable.rows.props.stableCards, true); assert.equal(stable.measurements[0].widthOnly, true);
  assert.equal(stable.rows.type(stable.rows.props).props['data-stable-catalogue-wall'], '');
  for (const options of [{}, { mobile: true, stableCards: true }]) {
    const normal = wallFixture(options); assert.equal(normal.measurements[0].widthOnly, false); assert.equal(normal.rows.props.stableCards, false); assert.equal(normal.rows.type(normal.rows.props).type, React.Fragment);
  }
  for (const reorderMode of [{ enabled: true }, { enabled: false, onStart() {} }]) {
    const reorder = wallFixture({ stableCards: true, reorderMode }); assert.equal(reorder.measurements[0].widthOnly, false); assert.equal(reorder.rows.type, React.Suspense);
    assert.equal(reorder.rows.props.fallback.type(reorder.rows.props.fallback.props).type, React.Fragment);
  }
});

test('stable positions include complete-card heights and one gutter between rows only', () => {
  const first = { ...items[0], width: 40, height: 80 }, second = { ...items[1], width: 70, height: 100 }, third = { ...items[2], width: 30, height: 50 };
  const rows = [{ items: [first, second], height: 120, justified: true, compact: true }, { items: [third], height: 70, justified: false, condensed: true }];
  const positioned = positionImageWallRows(rows);
  assert.equal(positioned.height, 194);
  assert.deepEqual(Array.from(positioned.cells, cell => [cell.item.key, cell.x, cell.y, cell.justified]), [[first.key, 0, 0, true], [second.key, 44, 0, true], [third.key, 0, 124, false]]);
  assert.equal(positioned.cells[0].item, first); assert.equal(positioned.cells[0].compact, true); assert.equal(positioned.cells[2].condensed, true);
  assert.equal(positionImageWallRows(rows, 0).height, 190); assert.equal(positionImageWallRows([]).height, 0); assert.equal(positionImageWallRows([]).cells.length, 0);
});
