import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function harness({ enabled = true, viewportHeight = 900, frameHeight = 600, rootPresent = true, framePresent = true, open = [false, false] } = {}) {
  const dimensions = { viewportHeight, frameHeight }, observers = [], listeners = new Map(), values = new Map(), writes = [];
  let pending, previousDeps, cleanup, reads = 0;
  const details = open.map((_, index) => ({
    get open() { return open[index]; },
    set open(_) { assert.fail('Centering must not change native disclosure state'); },
  }));
  const frame = {
    getBoundingClientRect() { reads++; return { height: dimensions.frameHeight }; },
  };
  const root = {
    get clientHeight() { return dimensions.viewportHeight; },
    get scrollTop() { return 123; },
    set scrollTop(_) { assert.fail('Centering must not move the scroll position'); },
    focus() { assert.fail('Centering must not move focus'); },
    style: {
      setProperty(name, value) { writes.push([name, value]); values.set(name, value); },
      removeProperty(name) { values.delete(name); },
    },
    querySelector(selector) {
      reads++;
      if (selector === '.professional-entry-frame') return framePresent ? frame : null;
      if (selector === 'details[open]') return details.find(detail => detail.open) ?? null;
      assert.fail(`Unexpected entry selector: ${selector}`);
    },
    addEventListener(name, callback, capture) { listeners.set(`${name}:${capture}`, callback); },
    removeEventListener(name, callback, capture) {
      const key = `${name}:${capture}`;
      if (listeners.get(key) === callback) listeners.delete(key);
    },
  };
  const ref = { current: rootPresent ? root : null };
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
    fire() { this.callback([]); }
  }
  const { useEntryCentering } = sourceModule('src/components/auth/useEntryCentering.ts', {
    react: { useLayoutEffect(callback, deps) { pending = { callback, deps }; } },
  }, { ResizeObserver });
  const render = (nextEnabled = enabled) => {
    enabled = nextEnabled;
    useEntryCentering(ref, enabled);
    if (!previousDeps || pending.deps.some((value, index) => !Object.is(value, previousDeps[index]))) {
      cleanup?.();
      previousDeps = pending.deps;
      cleanup = pending.callback();
    }
  };
  const unmount = () => { cleanup?.(); cleanup = undefined; previousDeps = undefined; };
  render();
  return {
    root, frame, ref, dimensions, observers, listeners, writes, render, unmount,
    get offset() { return values.get('--entry-resting-top'); },
    get reads() { return reads; },
    resize() { observers.at(-1)?.fire(); },
    setOpen(index, value) { open[index] = value; listeners.get('toggle:true')?.({ target: details[index] }); },
  };
}

test('the closed entry centers its measured frame, observes both boxes and clamps tall content to the top', () => {
  const h = harness();
  assert.equal(h.offset, '150px');
  assert.deepEqual(h.observers[0].targets, [h.root, h.frame]);
  assert.equal(h.listeners.size, 1);
  h.dimensions.frameHeight = 600.5; h.resize();
  assert.equal(h.offset, '149.75px', 'Fractional layout measurements retain their exact center');
  h.dimensions.viewportHeight = 500; h.resize();
  assert.equal(h.offset, '0px', 'A frame taller than its viewport remains reachable from the top');
  h.dimensions.viewportHeight = h.dimensions.frameHeight; h.resize();
  assert.equal(h.offset, '0px');
  h.unmount();
});

test('any open disclosure preserves the resting origin through expansion, partial collapse and resize', () => {
  const h = harness();
  h.setOpen(0, true);
  h.dimensions.frameHeight = 1400; h.resize();
  h.setOpen(1, true);
  h.dimensions.viewportHeight = 1000; h.resize();
  h.setOpen(0, false);
  assert.equal(h.offset, '150px');
  assert.equal(h.writes.length, 1, 'Expanded content never replaces the collapsed baseline');
  assert.equal(h.root.scrollTop, 123);
  h.dimensions.frameHeight = 640; h.setOpen(1, false);
  assert.equal(h.offset, '180px', 'Closing the final disclosure centers the current resting layout');
  h.unmount();
});

test('the final native toggle recalculates even when disclosure changes did not resize the frame', () => {
  const h = harness();
  h.setOpen(0, true);
  h.dimensions.viewportHeight = 1000; h.resize();
  assert.equal(h.offset, '150px');
  h.setOpen(0, false);
  assert.equal(h.offset, '200px', 'The non-bubbling toggle is captured without waiting for another ResizeObserver delivery');
  h.unmount();
});

test('closed viewport and font changes recenter, while hidden zero-sized measurements preserve the last valid origin', () => {
  const h = harness();
  h.dimensions.viewportHeight = 1000; h.resize(); assert.equal(h.offset, '200px');
  h.dimensions.frameHeight = 660; h.resize(); assert.equal(h.offset, '170px');
  h.dimensions.viewportHeight = 0; h.resize(); assert.equal(h.offset, '170px');
  h.dimensions.viewportHeight = 1000; h.dimensions.frameHeight = 0; h.resize(); assert.equal(h.offset, '170px');
  h.dimensions.frameHeight = 700; h.resize(); assert.equal(h.offset, '150px');
  h.unmount();
});

test('an initially hidden or expanded entry waits for a visible closed layout', () => {
  const hidden = harness({ viewportHeight: 0, frameHeight: 0 });
  assert.equal(hidden.offset, undefined); assert.equal(hidden.observers.length, 1);
  hidden.dimensions.viewportHeight = 900; hidden.dimensions.frameHeight = 600; hidden.resize();
  assert.equal(hidden.offset, '150px'); hidden.unmount();
  const expanded = harness({ open: [true, false] });
  assert.equal(expanded.offset, undefined);
  expanded.setOpen(0, false); assert.equal(expanded.offset, '150px'); expanded.unmount();
});

test('disabled MOBILE or embedded scopes and absent roots or frames have no layout side effects', () => {
  for (const options of [{ enabled: false }, { rootPresent: false }, { framePresent: false }]) {
    const h = harness(options);
    assert.equal(h.offset, undefined); assert.equal(h.observers.length, 0); assert.equal(h.listeners.size, 0);
    assert.deepEqual(h.writes, []);
    if (options.enabled === false) assert.equal(h.reads, 0);
    h.unmount();
  }
});

test('disabling or unmounting clears observers, capture listeners and the offset, and stale callbacks stay inert', () => {
  const h = harness(), observer = h.observers[0], toggle = h.listeners.get('toggle:true');
  h.render(false);
  assert.equal(h.offset, undefined); assert.equal(observer.disconnected, true); assert.equal(h.listeners.size, 0);
  const writes = h.writes.length;
  h.dimensions.viewportHeight = 1200; observer.fire(); toggle();
  assert.equal(h.offset, undefined); assert.equal(h.writes.length, writes);
  h.render(true);
  assert.equal(h.offset, '300px'); assert.equal(h.observers.length, 2); assert.equal(h.listeners.size, 1);
  const current = h.observers[1]; h.unmount();
  assert.equal(current.disconnected, true); assert.equal(h.offset, undefined); assert.equal(h.listeners.size, 0);
  current.fire(); assert.equal(h.offset, undefined);
  h.render(true);
  assert.equal(h.offset, '300px', 'An effect remount obtains a fresh closed measurement');
  h.unmount();
});
