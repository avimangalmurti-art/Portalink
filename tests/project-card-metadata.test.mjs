import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const plain = value => JSON.parse(JSON.stringify(value));
function fixture() {
  const slots = [], layouts = [], effects = [], observers = [], mutations = [], frames = new Map();
  const boxes = new Map([['a', { height: 50, margin: 6 }], ['b', { height: 64, margin: 6 }]]);
  const state = { width: 388, hidden: false, scope: 'mobile:3:388', items: ['a', 'b'].map(key => ({ key, ratio: 1, content: key })) };
  let cursor = 0, frameId = 0, dirty = false, result;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (queue, callback, deps) => {
    const index = cursor++, before = slots[index];
    if (same(before?.deps, deps)) return;
    const slot = slots[index] = { deps };
    queue.push(() => { before?.cleanup?.(); slot.cleanup = callback(); });
  };
  const serial = value => JSON.stringify(value, (_key, part) => Object.prototype.toString.call(part) === '[object Set]' ? Array.from(part) : part);
  const react = { ...React,
    useState(initial) {
      const index = cursor++; slots[index] ??= { value: initial };
      return [slots[index].value, update => {
        const before = slots[index].value;
        const first = typeof update === 'function' ? update(before) : update;
        const second = typeof update === 'function' ? update(before) : update;
        assert.equal(serial(first), serial(second), 'State updaters must remain pure when React invokes them twice');
        if (!Object.is(before, second)) { slots[index].value = second; dirty = true; }
      }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useMemo(factory, deps) { const index = cursor++, before = slots[index]; if (!same(before?.deps, deps)) slots[index] = { deps, value: factory() }; return slots[index].value; },
    useCallback(callback, deps) { return this.useMemo(() => callback, deps); },
    useLayoutEffect(callback, deps) { effect(layouts, callback, deps); },
    useEffect(callback, deps) { effect(effects, callback, deps); },
  };
  // Named hook imports do not bind `this`.
  react.useCallback = (callback, deps) => react.useMemo(() => callback, deps);
  const root = {
    getBoundingClientRect: () => { state.onRead?.(); return { width: state.width, height: 900 }; },
    closest: () => state.hidden ? {} : null,
    querySelectorAll(selector) {
      if (selector === '[data-project-card-key]') return state.items.map(({ key }) => ({ dataset: { projectCardKey: key }, querySelector: () => boxes.get(key) ? footer(key) : null }));
      return state.items.filter(({ key }) => boxes.has(key)).map(({ key }) => footer(key));
    },
  };
  const footers = new Map();
  const footer = key => {
    if (!footers.has(key)) {
      const card = { key, card: true };
      footers.set(key, { key,
        closest: selector => selector === '.project-preview-card' ? card : null,
        getBoundingClientRect: () => {
          const box = boxes.get(key);
          return { height: (box?.height ?? 0) * (box?.scale ?? 1) * (box?.outerScale ?? 1) };
        },
      });
    }
    return footers.get(key);
  };
  const ref = { current: root };
  const { useProjectCardMetadata } = sourceModule('src/components/profile/useProjectCardMetadata.ts', { react }, {
    getComputedStyle: node => node.card ? { scale: boxes.get(node.key)?.scale === undefined ? 'none' : String(boxes.get(node.key).scale) }
      : { marginTop: `${boxes.get(node.key)?.margin ?? 0}px` },
    window: { requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame: id => frames.delete(id) },
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; this.observed = []; observers.push(this); }
      observe(node) { this.observed.push(node); }
      disconnect() { this.closed = true; }
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; mutations.push(this); }
      observe() {}
      disconnect() { this.closed = true; }
    },
  });
  const render = () => {
    for (let attempt = 0; attempt < 20; attempt++) {
      dirty = false; cursor = 0;
      result = useProjectCardMetadata(ref, state.items, state.scope);
      layouts.splice(0).forEach(run => run()); effects.splice(0).forEach(run => run());
      if (!dirty) return result;
    }
    assert.fail('Metadata measurements did not settle');
  };
  render();
  return {
    state, boxes, frames, observers, mutations, render,
    get result() { return result; },
    resize() { observers.filter(observer => !observer.closed).forEach(observer => observer.callback([])); },
    mutate() { mutations.filter(observer => !observer.closed).forEach(observer => observer.callback([])); },
    paint() { const batch = [...frames.values()]; frames.clear(); batch.forEach(run => run()); return render(); },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('footer measurement includes only its natural box and small top gap, never hover expansion', () => {
  const h = fixture();
  assert.deepEqual(plain(h.result.heights), { a: 56, b: 70 });
  assert.equal(h.result.compact, false);
  assert.ok(h.observers[0].observed.length === 3, 'Observe the wall and both natural footer boxes');
  const unchanged = h.result.heights;
  h.render();
  assert.equal(h.result.heights, unchanged, 'An unchanged render must not grow a settling history or allocate geometry');
  assert.equal(h.result.compact, false);
});

test('hover and in-flight card scale cannot feed observer changes back into packing or compact mode', () => {
  const h = fixture();
  h.state.scope = 'web:7:1280'; h.render(); h.paint();
  const natural = h.result.heights;
  for (const scale of [1.02, 1.012, 1.003, 1, 1.02, 1.008, 1, 1.02, 1]) {
    h.boxes.get('a').scale = scale;
    h.resize();
    const scheduled = h.frames.size;
    h.mutate();
    assert.equal(h.frames.size, scheduled, 'Late mutation reuses the resize measurement frame');
    h.paint();
    assert.equal(h.result.heights, natural, 'A visual scale does not allocate new packing measurements');
    assert.deepEqual(plain(h.result.heights), { a: 56, b: 70 });
    assert.deepEqual(Array.from(h.result.compactKeys), [], 'Hover cycles do not look like wrapping oscillation');
  }
  h.boxes.get('a').scale = 1.02;
  h.boxes.get('a').height = 72.25;
  h.resize(); h.mutate(); h.paint();
  assert.deepEqual(plain(h.result.heights), { a: 78.25, b: 70 }, 'A real footer resize still reaches row packing during hover');
  assert.equal(h.result.compact, false);
  h.dispose();
});

test('removing own-card hover scale preserves ancestor transform or zoom geometry and the existing top gap', () => {
  const h = fixture();
  h.boxes.get('a').outerScale = 1.25;
  h.boxes.get('a').scale = 1.02;
  h.boxes.get('b').outerScale = .8;
  h.resize(); h.paint();
  assert.deepEqual(plain(h.result.heights), { a: 68.5, b: 57.2 });
  const before = h.result.heights;
  h.boxes.get('a').scale = 1;
  h.mutate(); h.paint();
  assert.equal(h.result.heights, before);
  assert.equal(h.result.compact, false);
  h.dispose();
});

test('retained hidden or zero-width walls preserve visible measurements until shown again', () => {
  const h = fixture(), before = h.result.heights;
  h.state.width = 0; h.boxes.get('a').height = 0; h.render();
  assert.equal(h.result.heights, before);
  h.state.width = 388; h.state.hidden = true; h.render();
  assert.equal(h.result.heights, before);
  h.state.hidden = false; h.boxes.get('a').height = 35; h.render(); h.paint();
  assert.deepEqual(plain(h.result.heights), { a: 41, b: 70 });
});

test('observer bursts coalesce into one frame and unmount disconnects pending or stale work', () => {
  const h = fixture(); h.boxes.get('b').height = 48;
  h.resize(); h.resize(); h.mutate();
  assert.equal(h.frames.size, 1);
  assert.deepEqual(plain(h.paint().heights), { a: 56, b: 54 });
  h.resize(); assert.equal(h.frames.size, 1);
  h.dispose(); assert.equal(h.frames.size, 0);
  assert.ok(h.observers.every(observer => observer.closed));
  assert.ok(h.mutations.every(observer => observer.closed));
  h.observers[0].callback([]); assert.equal(h.frames.size, 0);
});

test('discrete wrapping cycles request compact text and a new layout scope resets that presentation choice', () => {
  const h = fixture();
  h.boxes.get('a').height = 64; h.boxes.get('b').height = 50; h.render(); h.paint();
  assert.equal(h.result.compact, false);
  h.boxes.get('a').height = 50; h.boxes.get('b').height = 64; h.render(); h.paint();
  assert.equal(h.result.compact, true);
  h.state.scope = 'web:7:1280'; h.render(); h.paint();
  assert.equal(h.result.compact, false);
  h.state.items = [{ key: 'new', ratio: 1, content: 'new' }]; h.state.scope = 'web:7:1280:new'; h.render(); h.paint();
  assert.deepEqual(plain(h.result.heights), { new: 0 }, 'Removed cards must not retain old metadata measurements');
});

test('responsive scope and footer-width feedback yields to a frame instead of nesting updates until React crashes', () => {
  const h = fixture();
  let reads = 0;
  h.state.onRead = () => {
    reads++;
    h.state.scope = `mobile:3:scrollbar-candidate-${reads % 2}`;
    h.boxes.get('a').height = reads % 2 ? 64 : 50;
  };
  assert.doesNotThrow(() => h.render(), 'Changing responsive candidates cannot exceed the nested-commit budget');
  assert.ok(reads < 20);
  assert.equal(h.frames.size, 1, 'Continue responsive settling in one deferred frame');
  const before = reads;
  assert.doesNotThrow(() => h.paint());
  assert.ok(reads - before < 20, 'A frame cannot restart an unbounded synchronous scope loop');
  h.state.onRead = null;
  h.paint(); h.paint();
  assert.equal(h.frames.size, 0, 'Stable natural footer geometry stops scheduling work');
  assert.ok(Number.isFinite(h.result.heights.a));
  h.dispose();
});

test('a wrapping cycle in one card leaves stable keys in another row outside compact mode', () => {
  const h = fixture();
  h.state.items = ['a', 'b', 'c', 'd', 'e', 'f'].map(key => ({ key, ratio: 1, content: key }));
  h.state.scope = 'mobile:3:six-projects';
  h.state.items.forEach(item => h.boxes.set(item.key, { height: 50, margin: 6 }));
  h.render(); h.paint();
  h.boxes.get('d').height = 64; h.render(); h.paint();
  h.boxes.get('d').height = 50; h.render(); h.paint();
  assert.deepEqual(Array.from(h.result.compactKeys), ['d']);
  for (const key of ['a', 'b', 'c', 'e', 'f']) assert.equal(h.result.compactKeys.has(key), false);
  assert.deepEqual(plain(h.result.heights), { a: 56, b: 56, c: 56, d: 56, e: 56, f: 56 });
  h.dispose();
});
