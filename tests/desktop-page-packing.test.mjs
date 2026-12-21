import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const { packDesktopPages } = sourceModule('src/components/media/useDesktopPagePacking.ts', { react: {} });
const pack = (heights, columns, gap) => JSON.parse(JSON.stringify(packDesktopPages(
  heights.map(height => ({ height: Math.abs(height), fullWidth: height < 0 })), columns,
  gap,
)));

test('portrait and landscape pages share columns without leaving holes under the shorter pages', () => {
  const result = pack([480, 220, 220, 220, 220, 220, 220], 3);
  assert.deepEqual(result.positions, [
    { column: 0, top: 0 }, { column: 1, top: 0 }, { column: 2, top: 0 },
    { column: 1, top: 222 }, { column: 2, top: 222 },
    { column: 1, top: 444 }, { column: 2, top: 444 },
  ]);
  assert.equal(result.height, 664);
});

test('full-width loading or retry notices clear the columns and preserve page order', () => {
  assert.deepEqual(pack([100, 80, -50, 80, 80], 2), {
    positions: [
      { column: 0, top: 0 }, { column: 1, top: 0 }, { column: 0, top: 102 },
      { column: 0, top: 154 }, { column: 1, top: 154 },
    ],
    height: 234,
  });
  assert.deepEqual(pack([], 3), { positions: [], height: 0 });
});

test('a zero-gap mobile wall joins mixed-height pages without changing the desktop default', () => {
  const heights = [480, 220, 220, 220, 220, 220, 220];
  assert.deepEqual(pack(heights, 3, 0), {
    positions: [
      { column: 0, top: 0 }, { column: 1, top: 0 }, { column: 2, top: 0 },
      { column: 1, top: 220 }, { column: 2, top: 220 },
      { column: 1, top: 440 }, { column: 2, top: 440 },
    ],
    height: 660,
  });
  assert.equal(pack(heights, 3).positions[3].top, 222);
  assert.equal(pack(heights, 3).height, 664);
  assert.deepEqual(pack([100, 80, -50, 80, 80], 2, 0), {
    positions: [
      { column: 0, top: 0 }, { column: 1, top: 0 }, { column: 0, top: 100 },
      { column: 0, top: 150 }, { column: 1, top: 150 },
    ],
    height: 230,
  });
});

test('the mobile page selector packs original nodes, recomputes on resize and clears its observers and positions', () => {
  const selector = '[data-project-page-number][data-project-page-total]';
  const frames = new Map(), windowListeners = new Map(), hostListeners = new Map(), queries = [];
  const observers = [];
  let effect, frameId = 0;
  const style = () => {
    const values = new Map();
    return { getPropertyValue: name => values.get(name) ?? '', setProperty: (name, value) => values.set(name, value),
      removeProperty: name => values.delete(name) };
  };
  const attributes = initial => {
    const values = new Map(Object.entries(initial));
    return { hasAttribute: name => values.has(name), getAttribute: name => values.get(name),
      setAttribute: (name, value) => values.set(name, value), removeAttribute: name => values.delete(name) };
  };
  const pages = [300, 100, 120, 80].map((height, index) => ({
    ...attributes({ 'data-project-page-number': String(index + 1), 'data-project-page-total': '4' }),
    style: style(), height, matches: value => value === selector,
  }));
  const originalPages = [...pages];
  const host = { ...attributes({}), clientWidth: 420, style: style(), parentElement: { scrollTop: 700 },
    querySelectorAll: query => { queries.push(query); return pages; },
    addEventListener: (name, callback) => hostListeners.set(name, callback), removeEventListener: name => hostListeners.delete(name) };
  class Observer {
    observed = new Set(); disconnected = false;
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(element) { this.observed.add(element); }
    unobserve(element) { this.observed.delete(element); }
    disconnect() { this.disconnected = true; this.observed.clear(); }
  }
  const { useDesktopPagePacking } = sourceModule('src/components/media/useDesktopPagePacking.ts', {
    react: { useLayoutEffect: callback => { effect = callback; } },
  }, {
    window: { addEventListener: (name, callback) => windowListeners.set(name, callback),
      removeEventListener: name => windowListeners.delete(name) },
    ResizeObserver: Observer, MutationObserver: Observer,
    getComputedStyle: page => ({ blockSize: `${page.height}px` }),
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); };
  useDesktopPagePacking({ current: host }, true, 2, 0, selector);
  const cleanup = effect();
  assert.ok(queries[0].startsWith(selector + ', '));
  assert.equal(host.style.getPropertyValue('--packed-page-width'), '210px');
  assert.equal(host.style.getPropertyValue('--packed-page-height'), '300px');
  assert.deepEqual(pages.map(page => page.style.getPropertyValue('--packed-page-top')), ['0px', '0px', '100px', '220px']);
  assert.deepEqual(pages.map(page => page.style.getPropertyValue('--packed-page-left')), ['0px', '210px', '210px', '210px']);
  assert.ok(pages.every(page => page.getAttribute('data-packed-page') === 'cell'));
  assert.equal(host.parentElement.scrollTop, 700);

  host.clientWidth = 390; pages[1].height = 50;
  windowListeners.get('resize')(); flush();
  assert.equal(host.style.getPropertyValue('--packed-page-width'), '195px');
  assert.equal(pages[2].style.getPropertyValue('--packed-page-top'), '50px');
  assert.equal(pages[2].style.getPropertyValue('--packed-page-left'), '195px');
  assert.ok(pages.every((page, index) => page === originalPages[index]), 'resize does not replace a page or its identity');
  assert.deepEqual(pages.map(page => page.getAttribute('data-project-page-number')), ['1', '2', '3', '4']);

  const removed = pages.pop();
  observers[1].callback(); flush();
  assert.equal(removed.getAttribute('data-packed-page'), undefined);
  assert.equal(removed.style.getPropertyValue('--packed-page-top'), '');
  assert.equal(observers[0].observed.has(removed), false);
  hostListeners.get('load')();
  assert.equal(frames.size, 1);
  cleanup();
  assert.equal(frames.size, 0);
  assert.ok(observers.every(observer => observer.disconnected));
  assert.equal(windowListeners.size, 0); assert.equal(hostListeners.size, 0);
  assert.equal(host.hasAttribute('data-page-packing-ready'), false);
  assert.equal(host.style.getPropertyValue('--packed-page-width'), '');
  assert.equal(host.style.getPropertyValue('--packed-page-height'), '');
  assert.ok(pages.every(page => page.getAttribute('data-packed-page') === undefined && page.style.getPropertyValue('--packed-page-left') === ''));
});
