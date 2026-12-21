import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';

function harness(overrides = {}) {
  let cursor = 0, now = 0, timerId = 0, view;
  const slots = [], pending = [], timers = new Map(), listeners = new Map(), selected = [], exits = [], taps = [], doubleTaps = [], captured = new Set();
  const captureTargets = new Map(), pendingCaptureTargets = new Map(), captureLosses = [];
  const props = { current: 2, total: 5, zoom: 1,
    onSelect(page) { selected.push(page); props.current = page; },
    onExit: () => exits.push(true), onSingleTap: () => taps.push(true), onDoubleTap: (x, y) => doubleTaps.push([x, y]), ...overrides };
  class Element {
    constructor(control = false, { inStage = true, artwork = true } = {}) { Object.assign(this, { control, inStage, artwork }); }
    closest() { return this.control ? this : null; }
  }
  const host = { contains: target => target === host || target.inStage === true,
    getBoundingClientRect: () => ({ left: 0, right: 420, width: 420 }),
    hasPointerCapture: id => captured.has(id),
    setPointerCapture(id) { captured.add(id); pendingCaptureTargets.set(id, host); },
    releasePointerCapture(id) { captured.delete(id); pendingCaptureTargets.set(id, null); } };
  const effect = (run, deps) => {
    const i = cursor++, previous = slots[i];
    if (!previous || deps.some((value, j) => value !== previous.deps[j])) {
      slots[i] = { deps, cleanup: previous?.cleanup };
      pending.push(() => { slots[i].cleanup?.(); slots[i].cleanup = run(); });
    }
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/useMobilePageGestures.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, Element, performance: { now: () => now },
    window: { matchMedia: () => ({ matches: Boolean(overrides.reducedMotion) }) },
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout: id => timers.delete(id),
    document: { addEventListener: (name, fn, options) => listeners.set(name, { fn, options }), removeEventListener(name, fn, capture) {
      assert.equal(capture, true); assert.equal(listeners.get(name)?.fn, fn); listeners.delete(name);
    } },
    require(name) {
      assert.equal(name, 'react');
      return { useRef(value) { return slots[cursor++] ??= { current: value }; }, useLayoutEffect: effect,
        useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial;
          return [slots[i], next => { slots[i] = next; }]; },
      };
    },
  });
  const render = (next = {}) => {
    Object.assign(props, next); cursor = 0; view = exports.useMobilePageGestures(props);
    pending.splice(0).forEach(fn => fn()); return view;
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const next = [...timers.entries()].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      now = next[1].at; timers.delete(next[0]); next[1].fn();
    }
    now = until;
  };
  const event = (x = 210, y = 300, details = {}) => ({ clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
    currentTarget: host, target: new Element(), preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...details });
  const touch = (type, count, target = new Element()) => {
    const capture = listeners.get(type); assert.ok(capture); assert.equal(capture.options.capture, true); assert.equal(capture.options.passive, true);
    capture.fn({ type, target, touches: Array.from({ length: count }, () => ({})) });
  };
  const documentPointerDown = (details = {}) => {
    const capture = listeners.get('pointerdown'); assert.ok(capture); assert.equal(capture.options.capture, true);
    const e = event(210, 300, details); capture.fn(e); return e;
  };
  // Touch implicitly captures on its original descendant. Browser capture
  // changes are processed before the next pointer event and lost capture
  // bubbles from the previous owner to the stage.
  const processPendingCapture = (id = 1) => {
    if (!pendingCaptureTargets.has(id)) return;
    const previous = captureTargets.get(id), next = pendingCaptureTargets.get(id);
    pendingCaptureTargets.delete(id);
    if (previous && previous !== next) {
      captureLosses.push(previous === host ? 'stage' : 'child');
      view.handlers.onLostPointerCapture(event(210, 300, { pointerId: id, target: previous }));
    }
    if (next) captureTargets.set(id, next); else captureTargets.delete(id);
  };
  const down = (x = 210, y = 300, details) => {
    const e = event(x, y, details);
    documentPointerDown(e);
    if (e.pointerType === 'touch') pendingCaptureTargets.set(e.pointerId, e.target);
    view.handlers.onPointerDown(e);
  };
  const move = (x, y = 300) => {
    processPendingCapture();
    view.handlers.onPointerMove(event(x, y, { target: captureTargets.get(1) ?? new Element() }));
  };
  const up = (x = 210, y = 300, details) => {
    processPendingCapture(details?.pointerId);
    const e = event(x, y, { target: captureTargets.get(details?.pointerId ?? 1) ?? new Element(), ...details });
    view.handlers.onPointerUp(e);
    captured.delete(e.pointerId); pendingCaptureTargets.set(e.pointerId, null); processPendingCapture(e.pointerId);
    return e;
  };
  const loseCapture = (id = 1) => {
    processPendingCapture(id);
    captured.delete(id); pendingCaptureTargets.set(id, null); processPendingCapture(id);
  };
  render();
  return { render, advance, down, move, up, event, touch, documentPointerDown, loseCapture, captureLosses, host, selected, exits, taps, doubleTaps, listeners, captured, timers, Element,
    get view() { return view; }, unmount() { slots.forEach(slot => slot?.cleanup?.()); } };
}

test('a fitted page tracks the finger, completes one slide, then selects the adjacent page', () => {
  const h = harness(); h.down(); h.advance(120); h.move(90);
  let view = h.render(); assert.equal(view.offset, -120); assert.equal(view.dragging, true); assert.ok(h.captured.has(1));
  const release = h.up(70); view = h.render();
  assert.equal(release.prevented, true); assert.equal(release.stopped, true); assert.equal(view.offset, -420); assert.equal(view.settling, true);
  h.up(70); h.advance(179); assert.deepEqual(h.selected, []);
  h.advance(1); assert.deepEqual(h.selected, [3]); h.render(); view = h.render();
  assert.equal(view.offset, 0); assert.equal(view.settling, false); assert.equal(h.captured.size, 0);
  h.down(); h.advance(120); h.move(330); h.up(330); h.advance(180);
  assert.deepEqual(h.selected, [3, 2]);
});

test('a touch beginning on page artwork survives implicit capture transferring to the stage', () => {
  const h = harness(); h.down(); h.advance(100); h.move(120);
  assert.equal(h.render().offset, -90);
  h.move(90);
  assert.deepEqual(h.captureLosses, ['child'], 'Transfer emits a bubbling descendant capture loss before the next move');
  assert.equal(h.render().offset, -120); assert.equal(h.view.dragging, true);
  h.up(70);
  assert.deepEqual(h.captureLosses, ['child', 'stage'], 'Normal release also loses stage capture after pointerup');
  assert.equal(h.render().settling, true); h.advance(180);
  assert.deepEqual(h.selected, [3]); assert.deepEqual(h.taps, []);
});

test('only loss of the active stage capture cancels an unfinished swipe', () => {
  const h = harness(); h.down(); h.move(120); h.move(90);
  h.view.handlers.onLostPointerCapture(h.event(90, 300, { target: h.host, pointerId: 2 }));
  assert.equal(h.render().dragging, true, 'Another pointer cannot cancel the active swipe');
  h.loseCapture();
  assert.deepEqual(h.captureLosses, ['child', 'stage']);
  assert.equal(h.render().offset, 0); assert.equal(h.view.dragging, false);
  h.up(70); h.advance(500);
  assert.deepEqual(h.selected, []); assert.deepEqual(h.taps, []); assert.deepEqual(h.exits, []);
  h.down(); h.move(80); h.up(80); h.advance(180);
  assert.deepEqual(h.selected, [3], 'A new gesture works after actual capture loss');
});

test('short drags snap back, quick flicks turn one page, and settling ignores extra drags', () => {
  const h = harness(); h.down(); h.advance(500); h.move(175); h.up(175); h.advance(200);
  assert.deepEqual(h.selected, []); assert.equal(h.render().offset, 0);
  h.down(); h.advance(40); h.move(175); h.up(175);
  h.down(); h.up(320); h.advance(180);
  assert.deepEqual(h.selected, [3]); assert.deepEqual(h.taps, []);
});

test('first and last pages resist a boundary drag without navigating out of range', () => {
  for (const [current, destination, offset] of [[1, 330, 28.8], [5, 90, -28.8]]) {
    const h = harness({ current }); h.down(); h.move(destination);
    assert.ok(Math.abs(h.render().offset - offset) < 0.001);
    h.up(destination); h.advance(400); assert.deepEqual(h.selected, []); assert.equal(h.render().offset, 0);
  }
});

test('short and boundary drags animate back to fit without selecting a page', () => {
  for (const { current, destination } of [{ current: 2, destination: 175 }, { current: 1, destination: 330 }, { current: 5, destination: 90 }]) {
    const h = harness({ current }); h.down(); h.advance(400); h.move(destination);
    assert.equal(h.render().dragging, true);
    h.up(destination);
    let view = h.render(); assert.equal(view.offset, 0); assert.equal(view.dragging, false); assert.equal(view.settling, true);
    h.advance(179); assert.equal(h.render().settling, true); assert.deepEqual(h.selected, []);
    h.advance(1); view = h.render(); assert.equal(view.settling, false); assert.deepEqual(h.selected, []);
    assert.deepEqual(h.taps, []);
  }
});

test('a fresh swipe can interrupt snap-back without the old timer canceling its page turn', () => {
  const h = harness(); h.down(); h.advance(400); h.move(175); h.up(175); assert.equal(h.render().settling, true);
  h.advance(40); h.down(); h.move(80); h.up(80); assert.equal(h.render().offset, -420);
  h.advance(140); assert.deepEqual(h.selected, []); assert.equal(h.render().settling, true);
  h.advance(40); assert.deepEqual(h.selected, [3]); h.render(); assert.equal(h.render().settling, false);
});

test('snap-back is canceled by pinch, pointer cancellation, page jumps or cleanup and respects reduced motion', () => {
  for (const cancel of [h => h.touch('touchstart', 2), h => h.view.handlers.onPointerCancel(), h => h.render({ current: 4 }), h => h.unmount()]) {
    const h = harness(); h.down(); h.advance(400); h.move(175); h.up(175); assert.equal(h.render().settling, true);
    cancel(h); h.advance(300); assert.deepEqual(h.selected, []); assert.equal(h.timers.size, 0);
  }
  const h = harness({ reducedMotion: true }); h.down(); h.advance(400); h.move(175); h.up(175); h.advance(0);
  assert.equal(h.render().offset, 0); assert.equal(h.render().settling, false); assert.deepEqual(h.selected, []);
});

test('a second native touch cancels visible dragging and its release cannot turn or tap', () => {
  const h = harness(); h.down(); h.touch('touchstart', 1); h.move(120); assert.equal(h.render().dragging, true);
  h.touch('touchmove', 2); assert.equal(h.render().offset, 0); h.touch('touchend', 1); h.up(80); h.advance(500);
  assert.deepEqual(h.selected, []); assert.deepEqual(h.taps, []); assert.deepEqual(h.exits, []);
  h.down(); h.up(80); h.advance(200); assert.deepEqual(h.selected, [], 'The remaining finger cannot start a new turn');
  h.touch('touchend', 0); h.down(); h.move(80); h.up(80); h.advance(180); assert.deepEqual(h.selected, [3]);
});

test('pinching during a settling slide, pointer cancellation and external page jumps discard pending turns', () => {
  for (const cancel of [h => h.touch('touchstart', 2), h => h.view.handlers.onPointerCancel(), h => h.render({ current: 4 })]) {
    const h = harness(); h.down(); h.move(80); h.up(80); cancel(h); h.advance(300);
    assert.deepEqual(h.selected, []); assert.equal(h.render().offset, 0);
  }
  const h = harness(); h.down(); h.move(80); h.loseCapture(); h.up(80); h.advance(300);
  assert.deepEqual(h.selected, []);
});

test('zoomed content pans natively, including when zoom changes while a pointer is held', () => {
  const h = harness(); h.down(); h.render({ zoom: 2.5 });
  const e = h.event(80); h.view.handlers.onPointerMove(e); h.up(80); h.advance(400);
  assert.equal(e.prevented, undefined); assert.equal(h.render().offset, 0); assert.deepEqual(h.selected, []);
  h.down(); h.move(80); h.up(80); h.advance(400); assert.deepEqual(h.selected, []); assert.deepEqual(h.taps, []);
});

test('single taps toggle controls after the double-tap window; double taps zoom without hiding controls', () => {
  const h = harness(); h.down(); h.up(); h.advance(299); assert.deepEqual(h.taps, []); h.advance(1); assert.deepEqual(h.taps, [true]);
  h.down(); h.up(); h.advance(100); h.down(215, 302); const e = h.up(215, 302); h.advance(400);
  assert.deepEqual(h.doubleTaps, [[215, 302]]); assert.deepEqual(h.taps, [true]); assert.equal(e.prevented, true);
  h.render({ zoom: 2.5 }); h.down(); h.up(); h.advance(80); h.down(); h.up(); h.advance(300);
  assert.equal(h.doubleTaps.length, 2, 'Double-tap can return a zoomed page to fit'); assert.equal(h.taps.length, 1);
});

test('a new artwork contact pauses the pending single tap while preserving genuine double-tap zoom', () => {
  const h = harness(); h.down(); h.up(); h.advance(200);
  h.down(215, 302); h.touch('touchstart', 1); h.advance(100);
  assert.deepEqual(h.taps, [], 'The earlier timer cannot hide controls with a second finger held');
  h.up(215, 302); h.advance(400);
  assert.deepEqual(h.doubleTaps, [[215, 302]]); assert.deepEqual(h.taps, []);
  h.down(); h.up(); h.advance(200); h.down(); h.advance(400); h.up(); h.advance(400);
  assert.deepEqual(h.taps, [], 'A following long press discards the deferred first tap');
});

test('controls and thumbnail contacts cancel an earlier pending tap before a scrub begins', () => {
  for (const begin of [
    h => h.documentPointerDown({ target: new h.Element(true, { inStage: false }) }),
    h => h.documentPointerDown({ target: new h.Element(false, { inStage: false }) }),
    h => h.touch('touchstart', 1, new h.Element(true, { inStage: false })),
  ]) {
    const h = harness(); h.down(); h.up(); h.advance(200); begin(h); h.advance(400);
    assert.deepEqual(h.taps, []); assert.deepEqual(h.doubleTaps, []);
    h.down(); h.up(); h.advance(300);
    assert.deepEqual(h.taps, [true], 'The next deliberate artwork tap still works');
  }
});

test('only eligible active artwork taps toggle controls while blank-stage swipes still turn pages', () => {
  const h = harness({ isTapTarget: target => target.artwork });
  const background = new h.Element(false, { artwork: false });
  h.down(210, 300, { target: background }); h.up(); h.advance(300);
  assert.deepEqual(h.taps, []);
  h.down(210, 300, { target: background }); h.move(80); h.up(80); h.advance(180); h.render();
  assert.deepEqual(h.selected, [3]); assert.deepEqual(h.taps, []);
  h.down(); h.up(); h.advance(300); assert.deepEqual(h.taps, [true]);
  h.down(); h.up(); h.advance(100); h.down(210, 300, { target: background }); h.up(); h.advance(400);
  assert.deepEqual(h.taps, [true]); assert.deepEqual(h.doubleTaps, [], 'A background tap cannot complete an artwork double tap');
});

test('a pending tap followed by a swipe, boundary drag or out-and-back movement never hides controls', () => {
  for (const [current, move] of [
    [2, h => h.move(80)], [1, h => h.move(330)], [2, h => { h.move(100); h.move(210); }],
  ]) {
    const h = harness({ current }); h.down(); h.up(); h.advance(200); h.down(); move(h); h.up(); h.advance(500);
    assert.deepEqual(h.taps, []); assert.deepEqual(h.doubleTaps, []);
  }
});

test('controls, screen edges, long presses and mouse drags retain their interactions', () => {
  const h = harness();
  for (const details of [{ target: new h.Element(true) }, { isPrimary: false }, { button: 2 }]) {
    h.down(210, 300, details); h.up(80);
  }
  for (const x of [5, 415]) { h.down(x); h.up(80); }
  h.down(); h.advance(400); h.up();
  h.down(210, 300, { pointerType: 'mouse' }); h.move(80); h.up(80, 300, { pointerType: 'mouse' }); h.advance(400);
  assert.deepEqual(h.selected, []); assert.deepEqual(h.taps, []); assert.deepEqual(h.exits, []);
});

test('vertical gestures never turn a page; an optional downward dismissal is intentional', () => {
  const h = harness(); h.down(); h.move(215, 420); h.up(215, 420); h.advance(400);
  assert.deepEqual(h.exits, [true]); assert.deepEqual(h.selected, []);
  for (const [x, y] of [[215, 180], [300, 390], [215, 345]]) { h.down(); h.move(x, y); h.up(x, y); }
  h.advance(400); assert.equal(h.exits.length, 1); assert.deepEqual(h.selected, []);
  const noExit = harness({ onExit: undefined }); noExit.down(); noExit.move(210, 430); noExit.up(210, 430); noExit.advance(400);
  assert.deepEqual(noExit.selected, []); assert.deepEqual(noExit.taps, []);
});

test('reduced motion commits without an animation delay and unmount clears all timers/listeners', () => {
  const h = harness({ reducedMotion: true }); h.down(); h.up(80); h.advance(0); assert.deepEqual(h.selected, [3]);
  h.render(); h.down(); h.up(); assert.ok(h.timers.size); h.unmount();
  assert.equal(h.listeners.size, 0); assert.equal(h.timers.size, 0); h.advance(500); assert.deepEqual(h.taps, []);
});
