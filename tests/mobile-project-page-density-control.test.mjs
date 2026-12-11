import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const pageLayout = sourceModule('src/features/projects/pageLayout.ts');
const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];

function mount({ value = 1, saving = false, direction = 'ltr', withCommit = true, withPreview = true } = {}) {
  const slots = [], frames = new Map(), previews = [], changes = [], commits = [], styles = new Map();
  let cursor = 0, frameId = 0, tree, slider, layouts = [], effects = [], disposed = false;
  const equal = (left, right) => left && right && left.length === right.length && left.every((entry, index) => Object.is(entry, right[index]));
  const effect = (callback, deps, queue) => {
    const index = cursor++, previous = slots[index];
    if (!equal(previous?.deps, deps)) {
      slots[index] = { deps };
      queue.push(() => { previous?.cleanup?.(); slots[index].cleanup = callback(); });
    }
  };
  const input = { value: String(value), textContent: '', style: { setProperty: (key, entry) => styles.set(key, entry) },
    setAttribute(key, entry) { this[key] = entry; }, getAttribute(key) { return this[key]; } };
  const label = { textContent: `${value} per row` };
  input.parentElement = { querySelector: selector => selector === '[data-pages-per-row-label]' ? label : null };
  const props = { value, saving, onChange: next => changes.push(next),
    ...(withPreview ? { onPreview: next => previews.push(next) } : {}),
    ...(withCommit ? { onCommit: next => commits.push(next) } : {}) };
  const { MobileProjectPageDensityControl } = sourceModule('src/components/media/MobileProjectPageDensityControl.tsx', {
    react: { ...React, useRef: initial => slots[cursor++] ??= { current: initial },
      useState: initial => { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
        return [slots[index].value, next => { slots[index].value = typeof next === 'function' ? next(slots[index].value) : next; }]; },
      useLayoutEffect: (fn, deps) => effect(fn, deps, layouts), useEffect: (fn, deps) => effect(fn, deps, effects),
      startTransition: fn => fn(), useCallback: fn => fn(), useMemo: fn => fn() },
    '../../features/projects/pageLayout': pageLayout,
  }, { getComputedStyle: () => ({ direction }), requestAnimationFrame: fn => { frames.set(++frameId, fn); return frameId; },
    cancelAnimationFrame: id => frames.delete(id) });
  const render = patch => {
    Object.assign(props, patch); cursor = 0; tree = MobileProjectPageDensityControl(props);
    slider = nodes(tree).find(node => node.type === 'input');
    for (const node of nodes(tree)) if (node.ref && typeof node.ref === 'object') {
      node.ref.current = node.type === 'input' ? input : label;
    }
    layouts.splice(0).forEach(fn => fn()); effects.splice(0).forEach(fn => fn()); return tree;
  };
  const event = (x = 100, y = 100, pointerType = 'touch') => ({ pointerId: 1, pointerType, clientX: x, clientY: y, currentTarget: input,
    stopPropagation() {}, preventDefault() { assert.fail('Native touch intent must remain available'); } });
  render();
  return { input, label, props, styles, frames, previews, changes, commits, render, event,
    get tree() { return tree; }, get slider() { return slider; },
    start(pointerType = 'touch') { slider.props.onPointerDown(event(100, 100, pointerType)); },
    move(x = 125, y = 101) { slider.props.onPointerMove(event(x, y)); },
    change(next) { input.value = String(next); slider.props.onChange({ currentTarget: input }); },
    end() { slider.props.onPointerUp(event()); }, cancel() { slider.props.onPointerCancel(event()); },
    keyDown(key) { let prevented = false; slider.props.onKeyDown({ key, currentTarget: input, preventDefault() { prevented = true; } }); return prevented; },
    keyUp() { slider.props.onKeyUp({ currentTarget: input }); }, blur() { slider.props.onBlur({ currentTarget: input }); },
    flush() { for (const [id, fn] of [...frames]) { frames.delete(id); fn(); } },
    dispose() { if (disposed) return; disposed = true; slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('reader range keeps its capsule markup, endpoints, label and native fractional thumb', () => {
  const h = mount();
  assert.equal(h.tree.type, 'label');
  assert.equal(h.tree.props.className, 'mobile-project-density');
  assert.equal(h.tree.props['data-mobile-reader-density'], '');
  assert.equal(h.slider.props.type, 'range');
  assert.equal(h.slider.props.min, 1); assert.equal(h.slider.props.max, 13);
  assert.equal(h.slider.props.step, 'any');
  assert.equal(h.slider.props.value, undefined, 'Grid rendering cannot hold back the native thumb');
  assert.equal(h.slider.props.defaultValue, 1);
  assert.equal(h.slider.props['aria-label'], 'Pages per row');
  assert.equal(h.slider.props['aria-valuetext'], '1 page per row');
  assert.deepEqual(nodes(h.tree).filter(node => 'data-pages-per-row-endpoint' in node.props).map(node => node.props.children), [1, 13]);
  assert.equal(nodes(h.tree).find(node => 'data-pages-per-row-label' in node.props).props.children, '1 per row');
  h.render({ saving: true }); assert.equal(h.slider.props.disabled, true);
  h.dispose();
});

test('fractional touch motion updates the fill immediately and coalesces integer live previews', () => {
  const h = mount(); h.start(); h.change(3.25);
  assert.equal(h.frames.size, 0, 'A touch-down value waits for horizontal intent');
  h.move(); h.change(3.3);
  assert.equal(h.input.value, '3.3');
  assert.equal(h.label.textContent, '3 per row'); assert.equal(h.input['aria-valuetext'], '3 pages per row');
  assert.ok(Math.abs(parseFloat(h.styles.get('--reader-density-fill')) - 2.3 / 12 * 100) < 1e-8);
  assert.equal(h.frames.size, 1); assert.deepEqual(h.previews, []); assert.deepEqual(h.changes, []);
  h.flush(); assert.deepEqual(h.previews, [3]);
  h.render({ value: 3 }); assert.equal(h.input.value, '3.3', 'A rounded layout preview cannot snap the thumb');
  h.change(3.4); h.flush(); assert.deepEqual(h.previews, [3], 'The same whole column is not repeatedly rendered');
  h.change(3.6); h.change(4.4); assert.equal(h.frames.size, 1);
  h.flush(); assert.deepEqual(h.previews, [3, 4]); assert.deepEqual(h.changes, []); assert.deepEqual(h.commits, []);
  h.end(); h.blur(); h.keyUp();
  assert.equal(h.input.value, '4'); assert.deepEqual(h.changes, [4]); assert.deepEqual(h.commits, [4]);
  h.dispose();
});

test('release cancels a pending frame and commits the latest bounded integer once', () => {
  for (const [raw, expected] of [[5.7, 6], [0.2, 1], [99.8, 13]]) {
    const h = mount({ withCommit: false }); h.start(); h.move(); h.change(raw);
    assert.equal(h.frames.size, 1); assert.deepEqual(h.previews, []);
    h.end(); h.flush(); h.blur(); h.keyUp();
    assert.equal(h.input.value, String(expected)); assert.equal(h.frames.size, 0);
    assert.deepEqual(h.previews, []); assert.deepEqual(h.changes, [expected]); assert.deepEqual(h.commits, []);
    h.dispose();
  }
});

test('vertical swipes and cancellation restore the original viewing density without persistence', () => {
  for (const finish of ['end', 'cancel', 'blur']) {
    const h = mount({ value: 4 }); h.start(); h.change(8.25); h.move(102, 130); h.change(9.25); h[finish](); h.flush();
    assert.equal(h.input.value, '4'); assert.deepEqual(h.previews, []); assert.deepEqual(h.changes, []); assert.deepEqual(h.commits, []);
    h.dispose();
  }
  const h = mount({ value: 4 }); h.start(); h.move(); h.change(7.25); h.flush();
  assert.deepEqual(h.previews, [7]); h.cancel(); h.flush();
  assert.equal(h.input.value, '4'); assert.deepEqual(h.previews, [7, 4]);
  assert.deepEqual(h.changes, []); assert.deepEqual(h.commits, []); assert.equal(h.frames.size, 0); h.dispose();
});

test('reader thumb uses the profile magnetic stops with a wider release zone', () => {
  const h = mount(); h.start(); h.move(); h.change(3.91); h.flush(); assert.equal(h.input.value, '4');
  for (const raw of [3.85, 4.12, 4.2]) { h.change(raw); h.flush(); assert.equal(h.input.value, '4'); }
  assert.deepEqual(h.previews, [4]);
  h.change(4.21); assert.equal(h.input.value, '4.21');
  h.change(4.19); assert.equal(h.input.value, '4.19');
  h.change(4.12); assert.equal(h.input.value, '4');
  h.change(5.06); h.flush(); assert.equal(h.input.value, '5'); assert.deepEqual(h.previews, [4, 5]);
  h.end(); assert.deepEqual(h.changes, [5]); h.dispose();
});

test('one gesture can preview away from its starting density and return before release', () => {
  const h = mount({ value: 3 }); h.start(); h.move(); h.change(7.25); h.flush(); h.render({ value: 7 });
  h.change(3.25); h.flush(); assert.deepEqual(h.previews, [7, 3]);
  h.render({ value: 3 }); assert.equal(h.input.value, '3.25', 'Returning the wall to its original density retains free thumb movement');
  h.end(); assert.equal(h.input.value, '3'); assert.deepEqual(h.changes, [3]); assert.deepEqual(h.commits, [3]);
  h.dispose();
});

test('keyboard arrows choose bounded whole columns and respect native horizontal direction', () => {
  for (const direction of ['ltr', 'rtl']) {
    for (const [key, expected] of [['ArrowRight', direction === 'ltr' ? 6 : 4], ['ArrowLeft', direction === 'ltr' ? 4 : 6], ['ArrowUp', 6], ['ArrowDown', 4]]) {
      const h = mount({ value: 5, direction }); assert.equal(h.keyDown(key), true);
      assert.equal(h.input.value, String(expected)); h.flush(); assert.deepEqual(h.previews, [expected]);
      h.keyUp(); h.keyUp(); h.blur(); assert.deepEqual(h.changes, [expected]); assert.deepEqual(h.commits, [expected]); h.dispose();
    }
  }
  for (const [value, key] of [[1, 'ArrowDown'], [13, 'ArrowUp']]) {
    const h = mount({ value }); h.keyDown(key); h.flush(); h.keyUp();
    assert.equal(h.input.value, String(value)); assert.deepEqual(h.previews, []); assert.deepEqual(h.changes, []); h.dispose();
  }
  for (const [key, expected] of [['Home', 1], ['End', 13]]) {
    const h = mount({ value: 4 }); assert.equal(h.keyDown(key), false); h.change(expected); h.keyUp();
    assert.equal(h.input.value, String(expected)); assert.deepEqual(h.changes, [expected]); h.dispose();
  }
});

test('external viewing changes synchronize an idle thumb and old unmounted gestures cannot leak', () => {
  const h = mount({ value: 3 }); h.render({ value: 9 }); assert.equal(h.input.value, '9');
  assert.ok(Math.abs(parseFloat(h.styles.get('--reader-density-fill')) - 8 / 12 * 100) < 1e-8);
  h.start(); h.move(); h.change(11.25); assert.equal(h.frames.size, 1);
  h.dispose(); h.flush(); assert.equal(h.frames.size, 0); assert.deepEqual(h.previews, []); assert.deepEqual(h.changes, []); assert.deepEqual(h.commits, []);
  const next = mount({ value: 2 }); assert.equal(next.input.value, '2'); assert.deepEqual(next.changes, []); next.dispose();
});

test('a local viewer can still commit without optional preview or authored-save callbacks', () => {
  const h = mount({ withCommit: false, withPreview: false }); h.start(); h.move(); h.change(12.6); h.flush(); h.end(); h.blur();
  assert.equal(h.input.value, '13'); assert.deepEqual(h.previews, []); assert.deepEqual(h.changes, [13]); assert.deepEqual(h.commits, []); h.dispose();
});
