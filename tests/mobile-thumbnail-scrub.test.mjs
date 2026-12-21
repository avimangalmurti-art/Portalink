import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/components/media/useMobileThumbnailScrub.ts', import.meta.url), 'utf8');

function harness({ current = 2, total = 101 } = {}) {
  const listeners = new Map(), frames = new Map(), selected = [], notifications = [];
  let now = 0, nextFrame = 0;
  const eventTarget = name => ({
    addEventListener(type, fn, options) {
      const key = `${name}:${type}`;
      const group = listeners.get(key) ?? new Map();
      group.set(fn, options); listeners.set(key, group);
    },
    removeEventListener(type, fn) {
      const key = `${name}:${type}`, group = listeners.get(key);
      group?.delete(fn); if (!group?.size) listeners.delete(key);
    },
  });
  const win = { ...eventTarget('window'),
    requestAnimationFrame(fn) { const id = ++nextFrame; frames.set(id, fn); return id; },
    cancelAnimationFrame: id => frames.delete(id),
  };
  const doc = { ...eventTarget('document'), defaultView: win, hidden: false };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, performance: { now: () => now }, require(name) { assert.equal(name, 'react'); return {}; } });
  const session = exports.createMobileThumbnailScrubSession();
  const options = { current, total, onSelect(page) { selected.push(page); options.current = page; } };
  const makeHost = () => {
    const host = { ownerDocument: doc, isConnected: true, scrollLeft: (current - 1) * 48, scrolls: [],
      scrollTo(options) { this.scrolls.push(options); this.scrollLeft = options.left; },
      clientWidth: 420, scrollWidth: 420 + (total - 1) * 48,
      getBoundingClientRect: () => ({ left: 0, right: 420, width: 420 }),
      querySelectorAll() { return Array.from({ length: total }, (_, i) => ({
        dataset: { focusedThumbnailPage: String(i + 1) },
        getBoundingClientRect: () => ({ left: 188 + i * 48 - host.scrollLeft, width: 44 }),
      })); },
    };
    return host;
  };
  const host = makeHost();
  const bind = (next = host) => session.bind({ host: next, options: () => options, notify: value => notifications.push(value) });
  const detach = bind();
  const event = (x = 210, y = 40, changes = {}) => ({ pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
    currentTarget: host, clientX: x, clientY: y,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...changes });
  const dispatch = (type, detail = event(), target = 'document') => {
    for (const fn of [...(listeners.get(`${target}:${type}`)?.keys() ?? [])]) fn(detail);
    return detail;
  };
  const frame = (elapsed = 16) => { now += elapsed; const work = [...frames.values()]; frames.clear(); work.forEach(fn => fn(now)); };
  return { session, host, options, selected, notifications, listeners, frames, doc, makeHost, bind, detach, event, dispatch, frame,
    down: (x, y, changes) => session.start(event(x, y, changes)),
    move: (x, y, changes) => dispatch('pointermove', event(x, y, changes)),
    up: (x, y, changes) => dispatch('pointerup', event(x, y, changes)),
    click(detail = 1) { const e = event(210, 40, { detail }); session.click(e); return e; },
  };
}

test('the main page changes under a held finger in either direction without waiting for release', () => {
  const h = harness(); h.down();
  assert.equal(h.host.scrolls[0].left, 48); assert.equal(h.host.scrolls[0].behavior, 'instant', 'Taking over cancels any in-flight centering animation');
  assert.equal(h.session.isScrubbing(), false);
  assert.deepEqual(h.selected, []);
  const move = h.move(310);
  assert.equal(move.prevented, true); assert.equal(move.stopped, true);
  assert.equal(h.session.isScrubbing(), true);
  assert.deepEqual(h.selected, [4]);
  h.move(312); assert.deepEqual(h.selected, [4], 'No duplicate selection while remaining on a thumbnail');
  h.move(170); assert.deepEqual(h.selected, [4, 1]);
  h.move(260); assert.deepEqual(h.selected, [4, 1, 3]);
  h.up(260);
  assert.equal(h.session.isScrubbing(), false);
  assert.equal(h.listeners.size, 0); assert.equal(h.frames.size, 0);
  assert.equal(h.click().prevented, true, 'The release click must not select the original touched page');
  assert.equal(h.click().prevented, undefined, 'Only the release click is consumed');
});

test('an ordinary tap and keyboard activation remain clicks, and a fresh tap is not blocked by a prior scrub', () => {
  const h = harness(); h.down(); h.up();
  assert.deepEqual(h.selected, []); assert.equal(h.click().prevented, undefined);
  h.down(); h.move(310); h.up(310);
  assert.equal(h.click(0).prevented, undefined, 'Keyboard activation is preserved');
  h.down(310); h.up(310);
  assert.equal(h.click().prevented, undefined);
  assert.equal(h.listeners.size, 0);
});

test('holding at a strip edge scrolls to offscreen thumbnails and updates the image at the finger', () => {
  const h = harness(); h.down(); h.move(410);
  assert.deepEqual(h.selected, [6]);
  const initialLeft = h.host.scrollLeft;
  for (let i = 0; i < 30; i++) h.frame();
  assert.ok(h.host.scrollLeft > initialLeft + 200);
  assert.ok(h.selected.at(-1) > 10, 'Offscreen pages are selected while the finger stays down');
  h.move(210); assert.equal(h.frames.size, 0, 'Moving away from the edge stops automatic scrolling');
  h.move(10);
  const rightLeft = h.host.scrollLeft;
  for (let i = 0; i < 20; i++) h.frame();
  assert.ok(h.host.scrollLeft < rightLeft - 100);
  h.up(10); assert.equal(h.frames.size, 0); assert.equal(h.listeners.size, 0);
});

test('edge scrubbing clamps at first and last page and schedules no endless boundary frames', () => {
  for (const current of [1, 4]) {
    const h = harness({ current, total: 4 }); h.down(); h.move(current === 1 ? 0 : 420);
    for (let i = 0; i < 4; i++) h.frame();
    assert.equal(h.host.scrollLeft, current === 1 ? 0 : 144);
    assert.equal(h.frames.size, 0);
    assert.ok(h.selected.every(page => page >= 1 && page <= 4));
    h.up(current === 1 ? 0 : 420);
  }
});

test('file replacement preserves a held scrub, scroll offset and click suppression without capturing a removed child', () => {
  const h = harness(); h.down(); h.move(410); h.frame();
  const rememberedLeft = h.host.scrollLeft;
  h.host.isConnected = false; h.detach();
  assert.equal(h.session.isScrubbing(), true);
  assert.equal(h.frames.size, 0);
  h.move(310); // No live file shell during loading: keep input, do not select a stale renderer.
  const before = h.selected.length;
  const incoming = h.makeHost(); incoming.scrollLeft = 0;
  const detachIncoming = h.bind(incoming);
  assert.equal(incoming.scrollLeft, rememberedLeft);
  h.detach(); // A stale outgoing cleanup must not unregister its replacement.
  h.move(260); assert.equal(h.selected.length, before + 1);
  assert.equal(h.notifications.at(-1), true);
  h.up(260);
  assert.equal(h.click().prevented, true);
  assert.equal(h.listeners.size, 0); assert.equal(h.frames.size, 0);
  detachIncoming();
});

test('release during a cross-file loading gap clears the input and the incoming shell is idle', () => {
  const h = harness(); h.down(); h.move(310); h.host.isConnected = false; h.detach(); h.up(310);
  const before = [...h.selected];
  h.bind(h.makeHost()); h.move(260);
  assert.equal(h.session.isScrubbing(), false); assert.deepEqual(h.selected, before);
  assert.equal(h.listeners.size, 0); assert.equal(h.frames.size, 0);
});

test('another project session cannot inherit the pointer and destroying the owner cleans up even without a replacement', () => {
  const first = harness(), other = harness();
  first.down(); first.move(410); first.detach();
  other.move(310); assert.deepEqual(other.selected, []); assert.equal(other.session.isScrubbing(), false);
  first.session.destroy(); first.move(310);
  assert.equal(first.listeners.size, 0); assert.equal(first.frames.size, 0); assert.deepEqual(first.selected, [6]);
  const incoming = first.makeHost(); first.bind(incoming); first.down(210, 40, { currentTarget: incoming }); first.move(310); first.up(310);
  assert.ok(first.selected.length > 1, 'The owner can open another focused session after exit');
});

test('cancel, a second touch, blur, hidden document and a vertical gesture stop scrubbing and release resources', () => {
  const cancels = [
    h => h.dispatch('pointercancel'),
    h => h.dispatch('pointerdown', h.event(210, 40, { pointerId: 2, isPrimary: false })),
    h => h.dispatch('touchstart', { touches: [{}, {}] }),
    h => h.dispatch('blur', {}, 'window'),
    h => { h.doc.hidden = true; h.dispatch('visibilitychange', {}); },
  ];
  for (const cancel of cancels) {
    const h = harness(); h.down(); h.move(410); const before = [...h.selected]; cancel(h); h.move(260); h.up(260); h.frame();
    assert.deepEqual(h.selected, before); assert.equal(h.session.isScrubbing(), false);
    assert.equal(h.listeners.size, 0); assert.equal(h.frames.size, 0);
  }
  const h = harness(); h.down(); h.move(211, 65); h.move(310, 65); h.up(310, 65);
  assert.deepEqual(h.selected, []); assert.equal(h.listeners.size, 0);
  assert.equal(h.click().prevented, true, 'A rejected vertical drag cannot become a click');
  const pinch = harness(); pinch.down(); pinch.dispatch('touchstart', { touches: [{}, {}] }); pinch.up();
  assert.equal(pinch.click().prevented, true, 'A pinch beginning before the drag threshold cannot become a click');
});

test('an asynchronously appearing filmstrip binds, and a standalone shell cleans up its active input on unmount', () => {
  const h = harness(); h.detach();
  const slots = [], pending = [];
  let cursor = 0;
  const react = {
    useState(initial) { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, value => { slots[index].value = value; }]; },
    useRef: value => slots[cursor++] ??= { current: value },
    useLayoutEffect(run, deps) {
      const index = cursor++, old = slots[index];
      if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) {
        slots[index] = { deps };
        pending.push(() => { old?.cleanup?.(); slots[index].cleanup = run(); });
      }
    },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, performance: { now: () => 0 }, require: () => react });
  const ref = { current: null };
  const render = total => {
    cursor = 0;
    const view = exports.useMobileThumbnailScrub(ref, { ...h.options, total });
    pending.splice(0).forEach(run => run()); return view;
  };
  let view = render(1);
  ref.current = h.host; view = render(101);
  view.handlers.onPointerDown(h.event()); h.move(310);
  assert.deepEqual(h.selected, [4], 'A strip added after document/page counts resolve accepts live input');
  assert.ok(h.listeners.size > 0);
  slots.forEach(slot => slot?.cleanup?.());
  assert.equal(h.listeners.size, 0); assert.equal(h.frames.size, 0);
});
