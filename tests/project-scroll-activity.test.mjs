import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

class Target {
  constructor({ stage = true, mobile = true, outgoing = false, control = false, inert = false, interactive = false, focused = false } = {}) {
    Object.assign(this, { stage, mobile, outgoing, control, inert, interactive, focused, isConnected: true }); this.attributes = new Map();
    this.scrollTop = this.scrollLeft = 0; this.scrollHeight = 2000; this.clientHeight = 600; this.scrollWidth = this.clientWidth = 390;
  }
  closest(selector) {
    const matches = selector === '[data-project-stage]' ? this.stage
      : selector === '[data-mobile-project-view]' ? this.mobile
      : selector === '[data-mobile-focused-shell]' ? this.focused
      : selector.startsWith('audio,') ? this.interactive
      : selector === 'video' ? this.video
      : selector === '[data-mobile-project-page-count]' ? false
      : selector === '[role="button"], [data-focused-page-scroll]' ? false : this.outgoing || this.control;
    return matches ? this : null;
  }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  matches() { return false; }
  setAttribute(key, value) { this.attributes.set(key, value); }
  removeAttribute(key) { this.attributes.delete(key); }
}
function harness(nativeScrollEnd = false) {
  let effect, cleanup, deps, observer, observerOptions, focused = false, modal = false, overview = false, pageReader = false, focusedReader = null;
  let now = 0, timerId = 0;
  const timers = new Map(), controlQueries = [];
  const listeners = new Map(), listenerOptions = new Map(), controls = [new Target({ control: true }), new Target({ control: true, inert: true })], floatingControls = [];
  const videos = [Object.assign(new Target(), { controls: true, currentTime: 32, paused: false })];
  const frame = new Target();
  frame.contains = target => target instanceof Target && target.mobile;
  frame.querySelector = selector => {
    if (selector.includes('aria-modal')) return modal;
    if (selector.startsWith('[data-mobile-focused-shell]')) {
      return [focusedReader, pageReader instanceof Target && pageReader.getAttribute('data-immersive') === 'true' ? pageReader : null].find(reader =>
        reader && !reader.inert && !reader.outgoing && !reader.attributes.has('hidden') && reader.getAttribute('aria-hidden') !== 'true' &&
        !reader.ancestor?.inert && !reader.ancestor?.outgoing && !reader.ancestor?.hidden) ?? null;
    }
    if (selector.startsWith('[data-mobile-page-reader]')) {
      const candidate = selector.includes('data-mobile-focused-view') ? overview : pageReader;
      const reader = pageReader instanceof Target ? pageReader : candidate instanceof Target ? candidate : null;
      if (reader && ((reader.inert && selector.includes('[inert]')) || (reader.outgoing && selector.includes('.screen-exit')) ||
        (reader.getAttribute('aria-hidden') === 'true' && selector.includes('[aria-hidden="true"]')) ||
        (reader.ancestor?.inert && selector.includes('[inert] *')) || (reader.ancestor?.outgoing && selector.includes('.screen-exit *')) ||
        (reader.ancestor?.hidden && selector.includes('[aria-hidden="true"] *')))) return false;
      return candidate;
    }
    if (!selector.includes(':focus-visible')) return false;
    if (focused instanceof Target && focused.kind === 'back') return selector.includes('.mobile-project-back:focus-visible') ? focused : null;
    return focused;
  };
  frame.querySelectorAll = selector => { controlQueries.push(selector); return selector.endsWith(' video') ? videos : selector.includes('.mobile-context-floating') ? [...controls, ...floatingControls] : controls; };
  const navigation = { current: { closest: () => frame } };
  const surface = new Target();
  const document = {
    scrollingElement: new Target(),
    addEventListener(type, fn, options) { listeners.set(type, fn); listenerOptions.set(type, options); },
    removeEventListener(type, fn) { assert.equal(listeners.get(type), fn); listeners.delete(type); },
  };
  if (nativeScrollEnd) { surface.onscrollend = null; document.onscrollend = null; }
  const settling = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/presentation/mobile/navigationScrollSettling.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: settling });
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/presentation/mobile/useProjectScrollActivity.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, Element: Target, HTMLElement: Target, performance: { now: () => now },
    window: {
      addEventListener(type, fn, options) { listeners.set(type, fn); listenerOptions.set(type, options); },
      removeEventListener(type, fn) { assert.equal(listeners.get(type), fn); listeners.delete(type); },
      setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, due: now + delay }); return id; },
      clearTimeout(id) { timers.delete(id); },
    },
    document,
    MutationObserver: class { constructor(fn) { observer = fn; } observe(_target, options) { observerOptions = options; } disconnect() { observer = undefined; } },
    require: name => name === './navigationScrollSettling' ? settling : { useEffect(fn, next) { if (!deps || next.some((v, i) => v !== deps[i])) { effect = fn; deps = next; } } },
  });
  return {
    controls, floatingControls, videos, frame, surface, document, listeners, listenerOptions, controlQueries,
    get timers() { return timers.size; },
    get observerOptions() { return observerOptions; },
    get hidden() { return frame.attributes.has('data-project-reading'); },
    get scrolling() { return frame.attributes.has('data-project-scrolling'); },
    get persistent() { return frame.attributes.has('data-project-reading-persistent'); },
    render(enabled = true, path = '/project/a') {
      exports.useProjectScrollActivity(enabled, path, navigation);
      if (effect) { cleanup?.(); cleanup = effect(); effect = undefined; }
    },
    emit(type, target = surface, extra = {}) {
      const event = { target, isPrimary: true, button: 0, pointerId: 1, clientX: 100, clientY: 200, timeStamp: now,
        deltaY: 40, prevented: false, stopped: false,
        preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
      listeners.get(type)?.(event); return event;
    },
    refreshDom() { observer?.(); }, focus(value) { focused = value; }, modal(value) { modal = value; }, overview(value) { overview = value; }, pageReader(value) { pageReader = value; }, focusedReader(value) { focusedReader = value; },
    scroll(target, top, elapsed = 16, left = 0) { this.tick(elapsed); const owner = target === document ? document.scrollingElement : target; owner.scrollTop = top; owner.scrollLeft = left; this.emit('scroll', target); },
    tick(duration) {
      const end = now + duration;
      while (true) {
        const next = [...timers].filter(([, timer]) => timer.due <= end).sort((a, b) => a[1].due - b[1].due)[0];
        if (!next) break;
        const [id, timer] = next; now = timer.due; timers.delete(id); timer.fn();
      }
      now = end;
    },
    unmount() { cleanup?.(); cleanup = undefined; },
  };
}
const hide = h => { h.emit('wheel'); h.emit('scroll'); assert.equal(h.hidden, true); };
const readerControls = (h, { inertBack = false, inertHeader = false } = {}) => {
  const back = new Target({ control: true, inert: inertBack });
  const header = new Target({ control: true, inert: inertHeader });
  back.kind = 'back';
  back.matches = selector => selector === '.mobile-project-back:not(.mobile-project-portal-preview)';
  header.matches = selector => selector === '[data-document-reader-header]';
  h.controls.push(back, header);
  return { back, header };
};
const pageCounter = () => {
  const counter = new Target({ control: true }), closest = counter.closest.bind(counter);
  counter.closest = selector => selector === '[data-mobile-project-page-count]' ? counter : closest(selector);
  counter.matches = selector => selector === ':focus-visible' && Boolean(counter.keyboardFocus);
  return counter;
};

test('focused-page entry releases hidden overview chrome and never marks or conceals focused controls', () => {
  const h = harness(), shell = new Target({ focused: true });
  h.pageReader(true); h.render();
  h.emit('pointerdown'); h.emit('pointerup');
  assert.equal(h.hidden, true); assert.equal(h.persistent, true);
  const previouslyMarked = new Target({ control: true });
  h.controls.push(previouslyMarked); h.refreshDom();
  assert.equal(previouslyMarked.inert, true);
  assert.equal(previouslyMarked.attributes.has('data-project-reading-control'), true);
  previouslyMarked.focused = true;
  const toolbar = new Target({ control: true, focused: true });
  const pendingAction = new Target({ control: true, focused: true, inert: true });
  h.controls.push(toolbar, pendingAction);
  h.focusedReader(shell); h.refreshDom();
  assert.equal(h.hidden, false); assert.equal(h.persistent, false); assert.equal(h.scrolling, false);
  assert.equal(h.timers, 0);
  assert.equal(h.controls[0].inert, false); assert.equal(h.controls[1].inert, true);
  assert.equal(previouslyMarked.inert, false, 'A control already claimed by the overview is released');
  assert.equal(pendingAction.inert, true, 'The focused shell keeps its own disabled/loading state');
  for (const control of [previouslyMarked, toolbar, pendingAction]) {
    assert.equal(control.attributes.has('data-project-reading-control'), false);
  }
  h.unmount();
  assert.equal(pendingAction.inert, true);
});

test('focused artwork taps, page swipes and filmstrip scrolling leave visibility to the shell; exiting restores overview behavior', () => {
  const h = harness(), shell = new Target({ focused: true });
  const artwork = new Target({ focused: true }), strip = new Target({ focused: true });
  strip.scrollWidth = 1800; strip.scrollHeight = strip.clientHeight;
  h.render();
  // A still-active overview gesture must not turn a later filmstrip scroll
  // into global reading mode, even before a DOM observer gets its next turn.
  h.emit('pointerdown'); h.emit('pointermove', undefined, { clientY: 250 });
  h.focusedReader(shell);
  h.scroll(strip, 0, 16, 48);
  assert.equal(h.hidden, false); assert.equal(h.scrolling, false);
  for (const localHidden of ['false', 'true']) {
    shell.setAttribute('data-controls-hidden', localHidden);
    const down = h.emit('pointerdown', artwork), up = h.emit('pointerup', artwork);
    assert.equal(down.stopped || up.stopped || down.prevented || up.prevented, false, 'Both events still reach the focused tap handler');
    h.emit('pointerdown', artwork); h.emit('pointermove', artwork, { clientX: 250 }); h.emit('pointerup', artwork, { clientX: 250 });
    h.scroll(strip, 0, 16, 144); h.emit('wheel', strip); h.refreshDom(); h.tick(1000);
    assert.equal(h.hidden, false); assert.equal(h.scrolling, false); assert.equal(h.persistent, false);
    assert.equal(shell.getAttribute('data-controls-hidden'), localHidden);
    assert.equal(h.timers, 0);
  }
  h.focusedReader(null); h.refreshDom();
  hide(h); h.tick(100);
  assert.equal(h.hidden, false, 'Overview scrolling still settles normally after focused exit');
  h.emit('pointerdown'); h.emit('pointerup');
  assert.equal(h.hidden, true, 'Overview artwork taps retain their existing behavior');
  h.unmount();
});

test('focused handoff preserves preowned reading markers and original inert values', () => {
  const h = harness(), shell = new Target({ focused: true });
  const existing = new Target({ control: true }), disabled = new Target({ control: true, inert: true });
  existing.setAttribute('data-project-reading-control', 'existing-owner');
  disabled.setAttribute('data-project-reading-control', 'disabled-owner');
  h.controls.push(existing, disabled); h.render(); hide(h);
  assert.equal(existing.getAttribute('data-project-reading-control'), 'existing-owner');
  assert.equal(existing.inert, true);
  existing.focused = disabled.focused = true;
  h.focusedReader(shell); h.refreshDom();
  assert.equal(existing.inert, false); assert.equal(disabled.inert, true);
  assert.equal(existing.getAttribute('data-project-reading-control'), 'existing-owner');
  assert.equal(disabled.getAttribute('data-project-reading-control'), 'disabled-owner');
  h.unmount();
  assert.equal(existing.getAttribute('data-project-reading-control'), 'existing-owner');
  assert.equal(disabled.getAttribute('data-project-reading-control'), 'disabled-owner');
});

test('an immersive image or document owns controls across a cold-shell gap and attribute-only focus transitions', () => {
  const h = harness(), reader = new Target();
  reader.setAttribute('data-mobile-page-reader', '');
  reader.setAttribute('data-immersive', 'false');
  h.pageReader(reader); h.render();
  assert.equal(h.observerOptions.attributes, true);
  for (const name of ['data-immersive', 'hidden', 'inert', 'aria-hidden']) assert.ok(h.observerOptions.attributeFilter.includes(name));
  h.emit('pointerdown'); h.emit('pointerup'); assert.equal(h.hidden, true);
  reader.setAttribute('data-immersive', 'true'); h.refreshDom();
  assert.equal(h.hidden, false, 'A cold focused PDF claims chrome before its page shell exists');
  assert.equal(h.controls[0].inert, false);
  h.emit('pointerdown'); h.emit('pointermove', undefined, { clientX: 220 }); h.emit('pointerup', undefined, { clientX: 220 });
  h.scroll(h.surface, 0, 16, 80); h.tick(1000);
  assert.equal(h.hidden, false); assert.equal(h.persistent, false); assert.equal(h.timers, 0);
  const shell = new Target({ focused: true }); h.focusedReader(shell); h.refreshDom();
  h.focusedReader(null); h.refreshDom();
  assert.equal(h.hidden, false, 'Replacing the shell during file loading retains focused ownership');
  reader.setAttribute('data-immersive', 'false'); h.refreshDom();
  h.emit('pointerdown'); h.emit('pointerup'); assert.equal(h.hidden, true, 'Overview tap behavior resumes on attribute-only exit');
  h.unmount();
});

test('retained hidden, inert or outgoing focused readers cannot suspend the active overview', () => {
  for (const exclude of [reader => reader.setAttribute('hidden', ''), reader => reader.setAttribute('aria-hidden', 'true'),
    reader => { reader.inert = true; }, reader => { reader.outgoing = true; }, reader => { reader.ancestor = { hidden: true }; },
    reader => { reader.ancestor = { inert: true }; }, reader => { reader.ancestor = { outgoing: true }; }]) {
    const h = harness(), reader = new Target({ focused: true });
    reader.setAttribute('data-mobile-page-reader', ''); reader.setAttribute('data-immersive', 'true'); exclude(reader);
    h.focusedReader(reader); h.pageReader(reader); h.render();
    h.emit('pointerdown'); h.emit('pointerup'); assert.equal(h.hidden, true);
    h.unmount();
  }
});

test('scrolling disables Back and keeps the counter header usable until the momentum settles', () => {
  const h = harness(), { back, header } = readerControls(h);
  h.render();
  h.emit('scroll');
  assert.equal(h.scrolling, false, 'Restored or programmatic positions must retain resting controls');
  hide(h);
  assert.equal(h.scrolling, true);
  assert.equal(back.inert, true, 'A hidden Back cannot intercept a tap on the relocated counter');
  assert.equal(back.attributes.has('data-project-reading-control'), false);
  assert.equal(header.inert, false, 'The visible counter must not inherit inert from its header');
  assert.ok(h.controls.filter(control => control !== back && control !== header).every(control => control.inert));
  h.tick(50); h.emit('scroll'); h.tick(99);
  assert.equal(back.inert, true); assert.equal(header.inert, false); assert.equal(h.scrolling, true);
  h.tick(1);
  assert.equal(h.scrolling, false); assert.equal(h.hidden, false); assert.equal(back.inert, false); assert.equal(header.inert, false);
  h.emit('pointerdown'); h.emit('pointerup'); h.tick(340);
  assert.equal(h.hidden, true);
  assert.equal(h.scrolling, false, 'An artwork tap retains its distinct chrome state');
  assert.equal(back.inert, false);
  assert.equal(header.inert, true, 'An explicit tap still hides the complete header');
  assert.equal(back.attributes.has('data-project-reading-control'), false);
  h.unmount();
  assert.equal(back.inert, false); assert.equal(header.inert, false); assert.equal(h.scrolling, false);
});

test('starting a scroll from tap-hidden chrome enables only the counter header and restores on idle', () => {
  const h = harness(), { back, header } = readerControls(h), artwork = new Target();
  h.render(); h.emit('pointerdown', artwork); h.emit('pointerup', artwork);
  assert.equal(header.inert, true); assert.equal(back.inert, false); assert.equal(h.timers, 0);
  h.emit('pointerdown', artwork); h.emit('pointermove', artwork, { clientY: 225 }); h.emit('pointercancel', artwork);
  h.emit('scroll', artwork);
  assert.equal(h.scrolling, true); assert.equal(back.inert, true); assert.equal(header.inert, false);
  assert.equal(h.controls[0].inert, true, 'The counter exception cannot reveal unrelated chrome');
  h.tick(100);
  assert.equal(h.scrolling, false); assert.equal(h.hidden, false); assert.equal(back.inert, false); assert.equal(header.inert, false);
  h.unmount();
});

test('reader controls mounted during a scroll follow its state without overriding an existing inert value', () => {
  const h = harness(); h.render(); hide(h);
  const { back, header } = readerControls(h);
  const disabled = readerControls(h, { inertBack: true, inertHeader: true });
  h.refreshDom();
  assert.equal(back.inert, true); assert.equal(header.inert, false);
  assert.equal(disabled.back.inert, true); assert.equal(disabled.header.inert, true);
  h.tick(100);
  assert.equal(back.inert, false); assert.equal(header.inert, false);
  assert.equal(disabled.back.inert, true); assert.equal(disabled.header.inert, true);
  hide(h); h.unmount();
  assert.equal(h.hidden, false); assert.equal(h.scrolling, false); assert.equal(h.timers, 0);
  assert.equal(back.inert, false); assert.equal(header.inert, false);
  assert.equal(disabled.back.inert, true); assert.equal(disabled.header.inert, true);
});

test('pointer focus keeps the scrolling counter in place through activation while keyboard focus restores chrome', () => {
  const h = harness(), { back, header } = readerControls(h), counter = pageCounter();
  h.render(); hide(h); h.tick(50);
  const down = h.emit('pointerdown', counter); h.emit('focusin', counter); const up = h.emit('pointerup', counter);
  assert.equal(down.prevented || down.stopped || up.prevented || up.stopped, false, 'Counter activation keeps its normal events');
  assert.equal(h.scrolling, true, 'Pointer focus cannot move the counter away between down and click');
  assert.equal(back.inert, true); assert.equal(header.inert, false);
  assert.equal(h.timers, 1, 'Release starts a fresh quiet-reading interval');
  h.tick(99); assert.equal(h.scrolling, true);
  h.tick(1); assert.equal(h.scrolling, false); assert.equal(back.inert, false);
  hide(h); counter.keyboardFocus = true; h.emit('focusin', counter);
  assert.equal(h.scrolling, false); assert.equal(h.hidden, false); assert.equal(back.inert, false);
  assert.equal(h.timers, 0);
  h.emit('pointerdown'); h.emit('pointerup'); assert.equal(h.hidden, true);
  counter.keyboardFocus = false; h.emit('focusin', counter);
  assert.equal(h.hidden, false, 'Pointer focus during ordinary tap-hidden chrome still reveals the counter');
  hide(h); h.emit('focusin', new Target({ control: true }));
  assert.equal(h.hidden, false, 'The pointer-focus exception belongs only to the counter');
  h.unmount();
});

test('counter click restores controls before the page-preview callback without consuming activation', () => {
  const h = harness(), { back, header } = readerControls(h), counter = pageCounter();
  h.render(); hide(h); h.tick(50);
  h.emit('pointerdown', counter); h.emit('focusin', counter);
  assert.equal(h.scrolling, true); assert.equal(h.timers, 0, 'Pointer focus cannot return the counter before click resolves its target');
  h.emit('pointerup', counter);
  assert.equal(h.scrolling, true); assert.equal(h.timers, 1);
  assert.equal(h.listenerOptions.get('click'), true, 'The restoration must run in capture before React opens and focuses previews');
  const click = h.emit('click', counter);
  let opened = 0;
  const openPreviews = event => {
    assert.equal(event.target, counter, 'The resolved click retains the counter as its target');
    assert.equal(h.hidden, false); assert.equal(h.scrolling, false);
    assert.equal(back.inert, false); assert.equal(header.inert, false);
    assert.equal(h.timers, 0, 'Preview focus cannot race an old idle deadline');
    opened++;
  };
  assert.equal(click.prevented || click.stopped, false);
  openPreviews(click);
  assert.equal(opened, 1); h.tick(1000); assert.equal(h.hidden, false);
  for (const target of [new Target(), new Target({ control: true }), Object.assign(pageCounter(), { mobile: false })]) {
    hide(h); h.emit('click', target);
    assert.equal(h.scrolling, true, 'Only an in-frame counter activation restores scrolling chrome');
    h.tick(100);
  }
  h.emit('pointerdown'); h.emit('pointerup'); assert.equal(h.hidden, true);
  h.emit('click', counter); assert.equal(h.hidden, true, 'A click alone cannot change ordinary tap-hidden chrome');
  h.unmount();
});

test('a late counter press holds its position past idle until its own release or cancellation', () => {
  for (const release of ['pointerup', 'pointercancel']) {
    const h = harness(), { back, header } = readerControls(h), counter = pageCounter();
    h.render(); hide(h); h.tick(90);
    h.emit('pointerdown', counter, { pointerId: 7 }); h.emit('focusin', counter);
    assert.equal(h.timers, 0, 'A held press suspends the nearly expired idle deadline');
    h.tick(1400);
    assert.equal(h.scrolling, true); assert.equal(back.inert, true); assert.equal(header.inert, false);
    h.emit('pointerup', counter, { pointerId: 9 });
    h.tick(1000);
    assert.equal(h.timers, 0); assert.equal(h.scrolling, true, 'An unrelated pointer cannot release the counter');
    const event = h.emit(release, counter, { pointerId: 7 });
    assert.equal(event.prevented || event.stopped, false);
    assert.equal(h.timers, 1);
    h.tick(99); assert.equal(h.scrolling, true);
    h.tick(1); assert.equal(h.scrolling, false); assert.equal(back.inert, false); assert.equal(header.inert, false);
    h.unmount();
  }
});

test('restoring or leaving the reader clears a held counter press and late release cannot restart idle', () => {
  for (const restore of [h => h.emit('keydown', undefined, { key: 'Escape' }),
    h => { h.modal(true); h.refreshDom(); }, h => h.render(true, '/project/another'), h => h.unmount()]) {
    const h = harness(), { back } = readerControls(h), counter = pageCounter();
    h.render(); hide(h); h.tick(90); h.emit('pointerdown', counter); h.tick(1000);
    assert.equal(h.scrolling, true); assert.equal(h.timers, 0);
    restore(h);
    assert.equal(h.scrolling, false); assert.equal(back.inert, false);
    h.emit('pointerup', counter); h.tick(1000);
    assert.equal(h.scrolling, false); assert.equal(h.timers, 0);
    h.unmount();
  }
});

test('a keyboard-focused Back stays visible and usable when content starts scrolling', () => {
  const h = harness(), { back, header } = readerControls(h);
  h.render(); h.focus(back); h.emit('wheel'); h.emit('scroll');
  assert.equal(h.hidden, false); assert.equal(h.scrolling, false);
  assert.equal(back.inert, false); assert.equal(header.inert, false);
  h.focus(false); hide(h); assert.equal(back.inert, true);
  h.unmount(); assert.equal(back.inert, false);
});

test('decorative PDF canvases inside a visible labelled page still start content scrolling', () => {
  const h = harness(), stage = new Target(); h.render();
  const canvas = new Target();
  canvas.closest = selector => selector === '[data-project-stage]' ? stage : selector.includes('aria-hidden') ? canvas : null;
  h.emit('wheel', canvas); h.emit('scroll', stage);
  assert.equal(h.hidden, true); h.unmount();
});

test('scroll momentum uses the same 100ms fallback as the platform navigation', () => {
  const h = harness(); h.render();
  h.emit('scroll'); assert.equal(h.hidden, false, 'Restored scroll on entry is not a user gesture');
  hide(h);
  assert.ok(h.controls.every(c => c.inert));
  h.emit('pointermove'); h.tick(50); assert.equal(h.hidden, true);
  h.emit('scroll'); h.tick(99); assert.equal(h.hidden, true, 'Each momentum frame restarts the quiet pause');
  h.tick(1); assert.equal(h.hidden, false);
  assert.equal(h.controls[0].inert, false); assert.equal(h.controls[1].inert, true);
  h.emit('scroll'); assert.equal(h.hidden, false, 'Programmatic scroll after completion is not a new gesture');
  hide(h); h.emit('scrollend', new Target({ stage: false })); assert.equal(h.hidden, true);
  h.emit('scrollend'); assert.equal(h.hidden, false, 'A matching native end returns controls immediately');
  assert.equal(h.timers, 0);
  h.unmount();
});

test('native scrollend returns document and nested reader controls immediately and ignores other owners', () => {
  for (const documentOverview of [false, true]) {
    const h = harness(true), { back, header } = readerControls(h);
    const owner = documentOverview ? h.document : h.surface;
    h.overview(documentOverview); h.render();
    h.emit('wheel'); h.emit('scroll', owner);
    assert.equal(h.hidden, true); assert.equal(h.scrolling, true);
    assert.equal(h.timers, 0, 'Native scrollend owns completion, without a duplicate fallback timer');
    h.tick(1000); assert.equal(h.hidden, true, 'A paused native gesture waits for its actual end');
    h.emit('scrollend', new Target()); assert.equal(h.hidden, true);
    h.emit('scrollend', owner);
    assert.equal(h.hidden, false); assert.equal(h.scrolling, false);
    assert.equal(back.inert, false); assert.equal(header.inert, false); assert.equal(h.timers, 0);
    h.emit('scroll', owner); assert.equal(h.hidden, false, 'Restored positions without new intent stay visible');
    h.unmount(); assert.equal(h.listeners.size, 0);
  }
});

test('reader controls return during the same slow tail as the dock and stay visible until movement accelerates', () => {
  for (const nativeScrollEnd of [false, true]) {
    const h = harness(nativeScrollEnd), owner = h.surface, { back } = readerControls(h); h.render();
    h.emit('wheel', owner); h.scroll(owner, 0, 0); h.scroll(owner, 16);
    assert.equal(h.hidden, true); assert.equal(back.inert, true);
    for (const top of [18, 20]) { h.emit('wheel', owner); h.scroll(owner, top); assert.equal(h.hidden, true, 'Fewer than 48ms of slowing does not reveal'); }
    h.emit('wheel', owner); h.scroll(owner, 22);
    assert.equal(h.hidden, false); assert.equal(h.scrolling, false); assert.equal(back.inert, false);
    for (const top of [24, 26, 28, 32]) { h.emit('wheel', owner); h.scroll(owner, top); assert.equal(h.hidden, false, 'Low-speed events retain the returned controls'); }
    h.emit('wheel', owner); h.scroll(owner, 48);
    assert.equal(h.hidden, true, 'Fresh fast movement hides again without requiring a new route or gesture');
    for (const top of [50, 52]) { h.scroll(owner, top); assert.equal(h.hidden, true); }
    h.scroll(owner, 54); assert.equal(h.hidden, false);
    h.emit('scrollend', owner); assert.equal(h.timers, 0); h.unmount();
  }
});

test('an artwork tap after slow-tail return owns its hidden state despite the previous native scrollend', () => {
  const h = harness(true), owner = h.surface, artwork = new Target(); h.render();
  h.emit('wheel', owner); h.scroll(owner, 0, 0); h.scroll(owner, 16);
  for (const top of [18, 20, 22]) h.scroll(owner, top);
  assert.equal(h.hidden, false, 'Slow movement has already returned the controls before native completion');
  h.emit('pointerdown', artwork); const release = h.emit('pointerup', artwork);
  assert.equal(release.prevented || release.stopped, false);
  assert.equal(h.hidden, true); assert.equal(h.scrolling, false); assert.equal(h.timers, 0);
  h.emit('scrollend', owner);
  h.tick(340);
  assert.equal(h.hidden, true, 'The old scroll owner cannot undo an explicit artwork tap');
  assert.equal(h.scrolling, false); assert.equal(h.timers, 0);
  h.emit('pointerdown', artwork); h.emit('pointerup', artwork);
  assert.equal(h.hidden, false, 'The next independent artwork tap still reveals the controls');
  h.unmount();
});

test('reader sampling rejects stationary events, resets for another owner and uses document horizontal displacement', () => {
  const h = harness(true), first = h.surface, second = Object.assign(new Target(), { onscrollend: null }); h.render();
  h.emit('wheel', first); h.scroll(first, 0, 0); h.scroll(first, 16); h.scroll(first, 18);
  h.scroll(first, 18, 48); assert.equal(h.hidden, true, 'Stationary timestamps cannot count as a slowing tail');
  h.scroll(second, 70);
  for (const top of [72, 74, 76, 78]) { h.scroll(second, top); assert.equal(h.hidden, true, 'A new owner cannot inherit fast samples'); }
  h.scroll(second, 110); h.scroll(second, 112); h.scroll(second, 114); h.scroll(second, 116);
  assert.equal(h.hidden, false); h.emit('scrollend', second);
  h.overview(true); h.document.scrollingElement.scrollWidth = 2000;
  h.emit('wheel', first, { deltaX: 20, deltaY: 0 }); h.scroll(h.document, 0, 0, 0); h.scroll(h.document, 0, 16, 16);
  for (const left of [18, 20]) { h.scroll(h.document, 0, 16, left); assert.equal(h.hidden, true); }
  h.scroll(h.document, 0, 16, 22); assert.equal(h.hidden, false);
  h.emit('scrollend', h.document); assert.equal(h.timers, 0); h.unmount();
});

test('a held scrolling counter stays under the finger through native completion and deceleration', () => {
  const h = harness(true), owner = h.surface, { back, header } = readerControls(h), counter = pageCounter(); h.render();
  h.emit('wheel', owner); h.scroll(owner, 0, 0); h.scroll(owner, 16);
  h.emit('pointerdown', counter); h.emit('focusin', counter);
  for (const top of [18, 20, 22, 24]) h.scroll(owner, top);
  h.emit('scrollend', owner); h.tick(1000);
  assert.equal(h.scrolling, true); assert.equal(back.inert, true); assert.equal(header.inert, false); assert.equal(h.timers, 0);
  h.emit('pointerup', counter);
  assert.equal(h.scrolling, true, 'Release cannot relocate the counter before its click resolves');
  assert.equal(h.timers, 1, 'A released counter has a bounded fallback if native completion was consumed while held');
  h.emit('scrollend', owner);
  assert.equal(h.scrolling, true, 'A late native end between release and click cannot relocate the resolved click target');
  assert.equal(back.inert, true); assert.equal(header.inert, false); assert.equal(h.timers, 1);
  h.tick(99); assert.equal(h.scrolling, true);
  const click = h.emit('click', counter);
  assert.equal(click.prevented || click.stopped, false);
  assert.equal(h.hidden, false); assert.equal(h.scrolling, false); assert.equal(back.inert, false);
  assert.equal(h.timers, 0); h.unmount();
});

test('a released counter without a click returns after its bounded fallback despite late native completion', () => {
  const h = harness(true), owner = h.surface, { back, header } = readerControls(h), counter = pageCounter(); h.render();
  h.emit('wheel', owner); h.emit('scroll', owner);
  h.emit('pointerdown', counter); h.emit('focusin', counter); h.emit('pointerup', counter);
  h.emit('scrollend', owner);
  assert.equal(h.scrolling, true); assert.equal(h.timers, 1);
  h.tick(99); assert.equal(h.scrolling, true); assert.equal(back.inert, true); assert.equal(header.inert, false);
  h.tick(1);
  assert.equal(h.hidden, false); assert.equal(h.scrolling, false);
  assert.equal(back.inert, false); assert.equal(header.inert, false); assert.equal(h.timers, 0);
  h.unmount();
});

test('route, desktop and unmount cleanup clear a native reader deceleration cycle', () => {
  for (const finish of [h => h.render(true, '/project/other'), h => h.render(false), h => h.unmount()]) {
    const h = harness(true), owner = h.surface; h.render();
    h.emit('wheel', owner); h.scroll(owner, 0, 0); h.scroll(owner, 16); h.scroll(owner, 18);
    assert.equal(h.hidden, true); finish(h);
    assert.equal(h.hidden, false); assert.equal(h.scrolling, false); assert.equal(h.timers, 0);
    h.tick(1000); assert.equal(h.hidden, false);
    if (h.listeners.size) h.unmount();
  }
});

test('single artwork taps toggle controls immediately without a timer or changing content', () => {
  const h = harness(), artwork = new Target(); h.render();
  h.emit('pointerdown', artwork);
  const release = h.emit('pointerup', artwork);
  assert.equal(release.prevented, false); assert.equal(release.stopped, false, 'Page gesture handlers still receive their events');
  assert.equal(h.hidden, true, 'The first pointer-up hides controls before any clock advance');
  assert.equal(h.timers, 0);
  h.tick(340); assert.equal(h.hidden, true);
  h.tick(1000); assert.equal(h.hidden, true, 'Explicit tap-to-hide has no automatic idle reveal');
  h.emit('pointerdown', artwork); assert.equal(h.hidden, true, 'Touching before movement must not flash controls');
  h.emit('pointerup', artwork); assert.equal(h.hidden, false, 'A reveal tap is immediate too');
  assert.equal(h.timers, 0);
  h.emit('pointerdown', new Target({ stage: false })); h.emit('pointerup'); h.tick(340); assert.equal(h.hidden, false);
  h.emit('pointerdown', artwork); artwork.isConnected = false; h.emit('pointerup', artwork);
  assert.equal(h.hidden, false, 'A page removed during the gesture cannot toggle the next page');
  h.unmount();
});

test('a page double tap restores its original chrome state and reaches both page handlers', () => {
  for (const initiallyHidden of [false, true]) {
    const h = harness(), artwork = new Target(); h.render();
    if (initiallyHidden) { h.emit('pointerdown', artwork); h.emit('pointerup', artwork); h.tick(340); }
    h.emit('pointerdown', artwork); const first = h.emit('pointerup', artwork); h.tick(180);
    assert.equal(h.hidden, !initiallyHidden, 'The first tap takes effect immediately');
    h.emit('pointerdown', artwork); const second = h.emit('pointerup', artwork); h.tick(400);
    assert.equal(h.hidden, initiallyHidden);
    assert.equal(first.prevented || first.stopped || second.prevented || second.stopped, false);
    assert.equal(h.emit('click', artwork).prevented, false);
    h.unmount();
  }
});

test('double-tap rollback preserves the original scroll-idle deadline without delaying either tap', () => {
  const h = harness(), { back, header } = readerControls(h), artwork = new Target(); h.render(); hide(h); h.tick(20);
  h.emit('pointerdown', artwork); h.emit('pointerup', artwork);
  assert.equal(h.hidden, false); assert.equal(h.timers, 0, 'A single reveal cancels the scroll timer immediately');
  assert.equal(h.scrolling, false); assert.equal(back.inert, false); assert.equal(header.inert, false);
  h.tick(20); h.emit('pointerdown', artwork); h.emit('pointerup', artwork); assert.equal(h.hidden, true);
  assert.equal(h.scrolling, true, 'Double-tap rollback retains the scrolling layout, not the tap-hidden layout');
  assert.equal(back.inert, true); assert.equal(header.inert, false);
  h.tick(59); assert.equal(h.hidden, true);
  h.tick(1); assert.equal(h.hidden, false, 'The original 100ms deadline remains, rather than restarting after double tap');
  assert.equal(h.scrolling, false); assert.equal(back.inert, false); assert.equal(header.inert, false);
  assert.equal(h.timers, 0); h.unmount();
});

test('expired scroll deadlines and unrelated gestures cannot restore stale idle timers', () => {
  const expired = harness(), artwork = new Target(); expired.render(); hide(expired); expired.tick(50);
  expired.emit('pointerdown', artwork); expired.emit('pointerup', artwork); expired.tick(150);
  expired.emit('pointerdown', artwork); expired.emit('pointerup', artwork);
  assert.equal(expired.hidden, false); assert.equal(expired.timers, 0, 'An elapsed original deadline cannot hide chrome again');
  expired.unmount();
  for (const clear of [h => { h.emit('wheel', artwork); h.emit('scroll', artwork); },
    h => h.emit('keydown', artwork, { key: 'Tab' }), h => h.render(true, '/project/other')]) {
    const h = harness(); h.render(); hide(h); h.tick(20);
    h.emit('pointerdown', artwork); h.emit('pointerup', artwork); clear(h);
    h.emit('pointerdown', artwork); h.emit('pointerup', artwork);
    assert.equal(h.timers, 0); h.tick(1000); assert.equal(h.timers, 0); h.unmount();
  }
});

test('focus gained by a tapped page does not turn a reveal tap into another hide', () => {
  const h = harness(), artwork = new Target(); h.render(); hide(h);
  h.emit('pointerdown', artwork); h.emit('focusin', artwork);
  assert.equal(h.hidden, false);
  h.emit('pointerup', artwork); h.tick(340);
  assert.equal(h.hidden, false); h.unmount();
});

test('pan movement, cancellation, multi-touch and long holds do not reveal controls', () => {
  const h = harness(); h.render(); hide(h);
  h.emit('pointerdown'); h.emit('pointermove', undefined, { clientY: 220 }); h.emit('pointerup'); assert.equal(h.hidden, true);
  h.emit('pointerdown'); h.emit('pointercancel'); h.emit('pointerup'); assert.equal(h.hidden, true);
  h.emit('pointerdown'); h.emit('pointerdown', undefined, { isPrimary: false, pointerId: 2 }); h.emit('pointerup'); assert.equal(h.hidden, true);
  h.emit('pointerdown'); h.emit('pointerup', undefined, { timeStamp: 800 }); assert.equal(h.hidden, true);
  h.unmount();
});

test('touch panning arms hiding, but unrelated rails, pages, dialogs and pinch do not', () => {
  const h = harness(); h.render();
  for (const target of [new Target({ stage: false }), new Target({ mobile: false }), new Target({ outgoing: true }), new Target({ control: true })]) {
    h.emit('wheel', target); h.emit('scroll', target); assert.equal(h.hidden, false);
  }
  h.emit('pointerdown'); h.emit('pointerdown', undefined, { isPrimary: false, pointerId: 2 }); h.emit('pointercancel'); h.emit('scroll');
  assert.equal(h.hidden, false);
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }]) {
    h.emit('wheel'); h.emit('wheel', undefined, modifiers); h.emit('scroll'); assert.equal(h.hidden, false);
  }
  h.modal(true); h.emit('wheel'); h.emit('scroll'); assert.equal(h.hidden, false); h.modal(false);
  h.emit('pointerdown'); h.emit('pointermove', undefined, { clientY: 215 }); h.emit('pointercancel'); h.emit('scroll');
  assert.equal(h.hidden, true); h.unmount();
});

test('native players, 3D controls, inputs and action buttons keep their taps; scrolling still preserves playback', () => {
  const h = harness(); h.render();
  for (const target of [new Target({ interactive: true }), new Target({ control: true }), new Target({ mobile: false })]) {
    h.emit('pointerdown', target); const release = h.emit('pointerup', target); h.tick(500);
    assert.equal(h.hidden, false); assert.equal(release.prevented || release.stopped, false);
  }
  hide(h); assert.equal(h.videos[0].controls, false);
  h.tick(100); assert.equal(h.videos[0].controls, true);
  assert.equal(h.videos[0].paused, false); assert.equal(h.videos[0].currentTime, 32);
  assert.ok(h.controlQueries.every(selector => !selector.includes('[data-mobile-project-page-count]')));
  assert.ok(h.controlQueries.some(selector => selector.includes('button:not([data-mobile-page-navigator] *)')),
    'the counter and thumbnail buttons must stay usable while other chrome hides');
  const video = Object.assign(new Target(), { video: true });
  h.emit('pointerdown', video); h.emit('pointerup', video); h.tick(340); assert.equal(h.hidden, false, 'Visible native video taps stay with the player');
  const artwork = new Target();
  h.emit('pointerdown', artwork); h.emit('pointerup', artwork); h.tick(340); assert.equal(h.hidden, true);
  h.emit('pointerdown', video); h.emit('pointerup', video); h.tick(340); assert.equal(h.hidden, false, 'A video with its controls hidden can reveal them');
  h.unmount();
});

test('scroll restoration respects the current requested video controls instead of a stale snapshot', () => {
  const h = harness(), video = h.videos[0];
  video.controls = false; video.setAttribute('data-video-controls-requested', 'false');
  h.render(); hide(h); h.tick(100);
  assert.equal(video.controls, false, 'Finishing a scroll must not reveal untouched playback controls');
  hide(h);
  video.setAttribute('data-video-controls-requested', 'true');
  h.tick(100);
  assert.equal(video.controls, true, 'A first tap during reading mode supersedes the captured false value');
  hide(h);
  video.setAttribute('data-video-controls-requested', 'false');
  h.emit('keydown', undefined, { key: 'Escape' });
  assert.equal(video.controls, false, 'A reset clip must not inherit the previous revealed state');
  assert.equal(video.currentTime, 32); assert.equal(video.paused, false);
  h.unmount();
});

test('the Three.js model canvas owns taps while decorative PDF canvases still toggle controls', () => {
  const h = harness(), model = new Target(), pdf = new Target(); h.render();
  const closest = model.closest.bind(model);
  model.closest = selector => selector.startsWith('audio,')
    ? (selector.split(',').map(part => part.trim()).includes('canvas[role="img"]') ? model : null)
    : closest(selector);
  h.emit('pointerdown', model); const release = h.emit('pointerup', model); h.tick(340);
  assert.equal(h.hidden, false);
  assert.equal(release.prevented || release.stopped, false, 'The model retains its own pointer handlers');
  h.emit('pointerdown', pdf); h.emit('pointerup', pdf); h.tick(340);
  assert.equal(h.hidden, true, 'PDF canvases without role=img remain artwork tap surfaces');
  h.emit('pointerdown', model); h.emit('pointerup', model); h.tick(340);
  assert.equal(h.hidden, true, 'Model interaction does not toggle already hidden chrome');
  h.unmount();
});

test('media keeps its playback and controls are restored; controls mounted while hidden follow the same state', () => {
  const h = harness(); h.render(); hide(h);
  assert.equal(h.videos[0].controls, false); assert.equal(h.videos[0].currentTime, 32); assert.equal(h.videos[0].paused, false);
  const later = new Target({ control: true }); h.controls.push(later); h.refreshDom(); assert.equal(later.inert, true);
  h.emit('keydown', undefined, { key: 'Escape' });
  assert.equal(h.hidden, false); assert.equal(h.videos[0].controls, true); assert.equal(later.inert, false);
  h.unmount(); assert.equal(later.attributes.size, 0);
});

test('navigation, desktop switch, keyboard and modal opening safely restore controls', () => {
  const h = harness(), { back, header } = readerControls(h);
  const restored = () => {
    assert.equal(h.hidden, false); assert.equal(h.scrolling, false);
    assert.equal(back.inert, false); assert.equal(header.inert, false);
    assert.equal(h.controls[1].inert, true, 'Pre-existing inert controls retain their own state');
    assert.equal(h.timers, 0);
  };
  h.render(); h.focus(true); h.emit('wheel'); h.emit('scroll'); restored();
  h.focus(false); hide(h); h.emit('keydown', undefined, { key: 'Tab' }); restored();
  hide(h); h.emit('focusin'); restored();
  hide(h); h.modal(true); h.refreshDom(); restored(); h.modal(false);
  hide(h); h.render(true, '/project/b'); restored(); h.emit('scroll'); restored();
  hide(h); h.render(false, '/profile'); restored(); assert.equal(h.listeners.size, 0);
  h.render(); hide(h); h.unmount(); assert.equal(h.listeners.size, 0); restored();
  assert.equal(h.timers, 0);
});

test('immediate taps leave no delayed change after scrolling, keyboard, modal opening or route cleanup', () => {
  for (const cancel of [h => { h.emit('wheel'); h.emit('scroll'); }, h => h.emit('keydown', undefined, { key: 'Tab' }),
    h => { h.modal(true); h.refreshDom(); }, h => h.render(true, '/project/other'), h => h.unmount()]) {
    const h = harness(), artwork = new Target(); h.render();
    h.emit('pointerdown', artwork); h.emit('pointerup', artwork); assert.equal(h.hidden, true);
    cancel(h); h.tick(1000);
    assert.equal(h.hidden, false); assert.equal(h.timers, 0); h.unmount();
  }
});

test('double-tap metadata expires and cancelled multi-touch cannot undo a later independent tap', () => {
  const h = harness(), artwork = new Target(); h.render();
  h.emit('pointerdown', artwork); h.emit('pointerup', artwork); assert.equal(h.hidden, true);
  h.tick(320); h.emit('pointerdown', artwork);
  // Focus can reveal controls between down/up. An expired pair must retain
  // this new tap's original reveal intent, never roll back the earlier tap.
  h.emit('focusin', artwork); h.emit('pointerup', artwork); assert.equal(h.hidden, false);
  h.emit('pointerdown', artwork); h.emit('pointerdown', artwork, { isPrimary: false, pointerId: 2 });
  h.emit('pointerup', artwork); assert.equal(h.hidden, false);
  h.emit('pointerdown', artwork); h.emit('pointerup', artwork); assert.equal(h.hidden, true);
  assert.equal(h.timers, 0); h.unmount();
});

test('page reader tap-hidden controls including Back remain hidden through scrolling, release, native end and idle', () => {
  for (const nativeScrollEnd of [false, true]) for (const documentOverview of [false, true]) for (const panEnd of ['pointerup', 'pointercancel']) {
    const h = harness(nativeScrollEnd), { back, header } = readerControls(h), artwork = new Target();
    const owner = documentOverview ? h.document : h.surface;
    h.pageReader(true); h.overview(documentOverview); h.render();
    h.emit('pointerdown', artwork); h.emit('pointerup', artwork); h.tick(340);
    const concealed = () => {
      assert.equal(h.hidden, true); assert.equal(h.persistent, true);
      assert.equal(back.inert, true, 'Back follows the same deliberate hiding state as the other page controls');
      assert.equal(header.inert, true, 'The page counter cannot remain usable inside a hidden header');
      assert.ok(h.controls.every(control => control.inert));
    };
    concealed();
    h.emit('pointerdown', artwork); h.emit('pointermove', artwork, { clientY: 230 }); h.scroll(owner, 16);
    concealed();
    h.emit(panEnd, artwork, { clientY: 230 }); concealed();
    h.emit('scrollend', owner); h.tick(1500); concealed();
    assert.equal(h.scrolling, false, 'Completing momentum may clear scrolling without returning the controls');
    h.emit('wheel', artwork); h.scroll(owner, 32);
    for (const top of [34, 36, 38, 40]) { h.scroll(owner, top); concealed(); }
    h.emit('scrollend', owner); h.tick(1500); concealed();
    h.emit('pointerdown', artwork); const release = h.emit('pointerup', artwork);
    assert.equal(release.prevented || release.stopped, false, 'The reveal tap still reaches the existing page handlers');
    assert.equal(h.hidden, false); assert.equal(h.persistent, false); assert.equal(h.scrolling, false);
    assert.equal(back.inert, false); assert.equal(header.inert, false);
    assert.equal(h.controls[1].inert, true, 'A pre-existing inert control keeps its own state after reveal');
    h.unmount(); assert.equal(h.timers, 0);
  }
});

test('scrolling from visible page controls hides all chrome until an independent single tap on main and visitor routes', () => {
  for (const path of ['/p/creator/c/portal/project', '/share/creator/c/portal/project']) for (const nativeScrollEnd of [false, true]) for (const input of ['wheel', 'touch']) {
    const h = harness(nativeScrollEnd), { back, header } = readerControls(h), artwork = new Target();
    h.pageReader(true); h.overview(true); h.render(true, path);
    h.emit('scroll', h.document);
    assert.equal(h.hidden, false, 'Restored or programmatic scroll without intent retains visible controls');
    if (input === 'wheel') h.emit('wheel', artwork);
    else { h.emit('pointerdown', artwork); h.emit('pointermove', artwork, { clientY: 230 }); }
    h.scroll(h.document, 0, 0); h.scroll(h.document, 16);
    if (input === 'touch') h.emit('pointerup', artwork, { clientY: 230 });
    assert.equal(h.hidden, true); assert.equal(h.persistent, true);
    assert.equal(back.inert, true); assert.equal(header.inert, true);
    for (const top of [18, 20, 22, 24, 26]) {
      h.scroll(h.document, top);
      assert.equal(h.hidden, true, 'The page reader cannot use legacy video/audio deceleration to reveal controls');
      assert.equal(header.inert, true); assert.equal(back.inert, true);
    }
    h.emit('scrollend', h.document); h.tick(2000); h.refreshDom();
    assert.equal(h.hidden, true); assert.equal(h.persistent, true); assert.equal(h.scrolling, false);
    h.emit('pointerdown', artwork); h.emit('pointerup', artwork);
    assert.equal(h.hidden, false); assert.equal(h.persistent, false);
    assert.equal(back.inert, false); assert.equal(header.inert, false); h.unmount();
  }
});

test('pointer focus from page content cannot auto-show persistent controls before a deliberate reveal tap', () => {
  const h = harness(), { back, header } = readerControls(h), artwork = new Target();
  h.pageReader(true); h.render(); h.emit('wheel', artwork); h.emit('scroll', artwork); h.tick(1000);
  h.emit('focusin', artwork);
  assert.equal(h.hidden, true); assert.equal(h.persistent, true); assert.equal(back.inert, true); assert.equal(header.inert, true);
  h.emit('pointerdown', artwork); h.emit('focusin', artwork);
  assert.equal(h.hidden, true, 'Focus on pointer-down must not return controls before a tap has been recognized');
  h.emit('pointermove', artwork, { clientY: 230 }); h.emit('pointerup', artwork, { clientY: 230 });
  assert.equal(h.hidden, true, 'A focused pan remains a pan rather than a reveal tap');
  h.emit('pointerdown', artwork); h.emit('focusin', artwork); h.emit('pointerup', artwork);
  assert.equal(h.hidden, false); assert.equal(h.persistent, false); h.unmount();
});

test('page double taps roll back their original sticky state without reviving old scroll deadlines', () => {
  for (const initiallyHidden of [false, true]) {
    const h = harness(true), { back, header } = readerControls(h), artwork = new Target();
    h.pageReader(true); h.overview(true); h.render();
    if (initiallyHidden) { h.emit('wheel', artwork); h.emit('scroll', h.document); h.tick(20); }
    h.emit('pointerdown', artwork); const first = h.emit('pointerup', artwork);
    assert.equal(h.hidden, !initiallyHidden, 'The first tap still takes effect immediately');
    h.tick(180);
    h.emit('pointerdown', artwork); const second = h.emit('pointerup', artwork);
    assert.equal(h.hidden, initiallyHidden); assert.equal(h.persistent, initiallyHidden);
    assert.equal(back.inert, initiallyHidden); assert.equal(header.inert, initiallyHidden);
    assert.equal(first.prevented || first.stopped || second.prevented || second.stopped, false, 'Both double-tap page events remain untouched');
    h.emit('scrollend', h.document); h.tick(2000);
    assert.equal(h.hidden, initiallyHidden, 'An expired scroll deadline cannot undo the double-tap rollback');
    assert.equal(h.persistent, initiallyHidden); assert.equal(h.timers, 0); h.unmount();
  }
});

test('page controls mounted while persistently hidden inherit concealment and retain their prior inert state on reveal', () => {
  const h = harness(); h.pageReader(true); h.render(); h.emit('pointerdown'); h.emit('pointerup');
  const normal = readerControls(h), disabled = readerControls(h, { inertBack: true, inertHeader: true });
  h.refreshDom();
  for (const control of [normal.back, normal.header, disabled.back, disabled.header]) assert.equal(control.inert, true);
  h.tick(500); h.emit('pointerdown'); h.emit('pointerup');
  assert.equal(normal.back.inert, false); assert.equal(normal.header.inert, false);
  assert.equal(disabled.back.inert, true); assert.equal(disabled.header.inert, true);
  h.unmount();
});

test('page keyboard, modal, route, desktop and unmount cleanup still restore controls and clear persistent reading', () => {
  for (const finish of [h => h.emit('keydown', undefined, { key: 'Tab' }), h => h.emit('keydown', undefined, { key: 'Escape' }),
    h => { h.modal(true); h.refreshDom(); }, h => h.render(true, '/project/another'), h => h.render(false, '/profile'), h => h.unmount()]) {
    const h = harness(true), { back, header } = readerControls(h);
    h.pageReader(true); h.overview(true); h.render(); h.emit('wheel'); h.emit('scroll', h.document);
    assert.equal(h.hidden, true); assert.equal(h.persistent, true); assert.equal(back.inert, true); assert.equal(header.inert, true);
    finish(h);
    assert.equal(h.hidden, false); assert.equal(h.scrolling, false); assert.equal(h.persistent, false);
    assert.equal(back.inert, false); assert.equal(header.inert, false); assert.equal(h.controls[1].inert, true);
    h.emit('pointerup'); h.emit('scrollend', h.document); h.tick(1000);
    assert.equal(h.hidden, false); assert.equal(h.persistent, false); assert.equal(h.timers, 0);
    h.unmount(); assert.equal(h.listeners.size, 0);
  }
});

test('retained outgoing, inert and aria-hidden page readers cannot make the active media or document scroll persistently hidden', () => {
  for (const state of ['outgoing', 'inert', 'hidden']) for (const ancestor of [false, true]) {
    const h = harness(), { back, header } = readerControls(h), retained = new Target();
    if (ancestor) retained.ancestor = { [state]: true };
    else if (state === 'hidden') retained.setAttribute('aria-hidden', 'true');
    else retained[state] = true;
    h.pageReader(retained); h.overview(retained); h.render();
    h.emit('wheel'); h.emit('scroll', h.document);
    assert.equal(h.hidden, false, 'An inactive retained page cannot claim window/document scrolling from the new active media');
    assert.equal(h.persistent, false);
    h.emit('wheel'); h.emit('scroll');
    assert.equal(h.hidden, true); assert.equal(h.persistent, false, 'The active non-page stage keeps its legacy settling behavior');
    assert.equal(back.inert, true); assert.equal(header.inert, false);
    h.tick(100);
    assert.equal(h.hidden, false); assert.equal(back.inert, false); assert.equal(header.inert, false); h.unmount();
  }
});

test('an active focused page remains a persistent reader while window/document overview scrolling is excluded', () => {
  const h = harness(true), { back, header } = readerControls(h);
  h.pageReader(true); h.overview(false); h.render();
  h.emit('wheel'); h.emit('scroll', h.document);
  assert.equal(h.hidden, false, 'A focused page cannot claim the overview document scroll owner');
  h.emit('wheel'); h.emit('scroll', h.surface);
  assert.equal(h.hidden, true); assert.equal(h.persistent, true);
  assert.equal(back.inert, true); assert.equal(header.inert, true);
  h.emit('scrollend', h.surface); h.tick(1000);
  assert.equal(h.hidden, true); assert.equal(h.persistent, true); assert.equal(h.scrolling, false);
  h.emit('pointerdown'); h.emit('pointerup'); assert.equal(h.hidden, false); assert.equal(h.persistent, false); h.unmount();
});

test('a legacy slow tail cannot reveal a newly active page reader on the same route', () => {
  for (const nativeScrollEnd of [false, true]) {
    const h = harness(nativeScrollEnd), { back, header } = readerControls(h), owner = h.surface;
    h.render(true, '/same-route'); h.emit('wheel'); h.scroll(owner, 0, 0); h.scroll(owner, 16);
    h.scroll(owner, 18); h.scroll(owner, 20);
    assert.equal(h.hidden, true); assert.equal(h.persistent, false);
    h.pageReader(true); h.overview(false); h.render(true, '/same-route');
    h.scroll(owner, 22);
    assert.equal(h.hidden, true, 'The already-sampled legacy deceleration cannot show chrome over the new page');
    assert.equal(h.persistent, true); assert.equal(back.inert, true); assert.equal(header.inert, true);
    h.emit('scrollend', owner); h.tick(1000);
    assert.equal(h.hidden, true); assert.equal(h.persistent, true); h.unmount();
  }
});

test('floating page actions restore their inert state and remove only the reading marker introduced for persistent hiding', () => {
  for (const existingMarker of [false, true]) for (const initiallyInert of [false, true]) for (const unmountHidden of [false, true]) {
    const h = harness(), floating = new Target({ control: true, inert: initiallyInert });
    floating.matches = selector => selector === '.mobile-context-floating';
    if (existingMarker) floating.setAttribute('data-project-reading-control', '');
    h.floatingControls.push(floating); h.pageReader(true); h.render();
    assert.equal(floating.getAttribute('data-project-reading-control') !== null, existingMarker);
    h.emit('pointerdown'); h.emit('pointerup');
    assert.equal(h.persistent, true); assert.equal(floating.inert, true);
    assert.equal(floating.getAttribute('data-project-reading-control'), '');
    if (unmountHidden) {
      h.unmount();
      assert.equal(floating.inert, initiallyInert);
      assert.equal(floating.getAttribute('data-project-reading-control') !== null, existingMarker, 'Unmount while hidden restores only state and markers this hook owns');
      continue;
    }
    h.tick(340); h.emit('pointerdown'); h.emit('pointerup');
    assert.equal(h.hidden, false); assert.equal(floating.inert, initiallyInert);
    assert.equal(floating.getAttribute('data-project-reading-control') !== null, existingMarker, 'Reveal retains an existing marker and removes the marker this hook temporarily added');
    h.pageReader(false); h.overview(false); h.render(); hide(h);
    assert.equal(h.persistent, false); assert.equal(floating.inert, initiallyInert);
    assert.equal(floating.getAttribute('data-project-reading-control') !== null, existingMarker, 'Later legacy media cannot inherit the temporary page-action marker');
    h.tick(100); assert.equal(h.hidden, false); assert.equal(floating.inert, initiallyInert); h.unmount();
    assert.equal(floating.inert, initiallyInert);
    assert.equal(floating.getAttribute('data-project-reading-control') !== null, existingMarker, 'Unmount cannot remove a floating-action marker owned before this hook tracked it');
  }
});

test('a revealed transient floating action leaves the hook control map so later marker ownership survives cleanup', () => {
  const h = harness(), floating = new Target({ control: true });
  floating.matches = selector => selector === '.mobile-context-floating';
  h.floatingControls.push(floating); h.pageReader(true); h.render();
  h.emit('pointerdown'); h.emit('pointerup'); h.tick(340); h.emit('pointerdown'); h.emit('pointerup');
  assert.equal(floating.getAttribute('data-project-reading-control'), null);
  floating.setAttribute('data-project-reading-control', 'owned-later');
  h.pageReader(false); hide(h); h.tick(100); h.unmount();
  assert.equal(floating.getAttribute('data-project-reading-control'), 'owned-later', 'A control no longer tracked by this hook keeps a marker added later by another owner');
});
