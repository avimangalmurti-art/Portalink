import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function fixture() {
  const layout = { height: 56, pageTop: 0, stickyTop: 0, hidden: false };
  const values = new Map(), attrs = new Map(), events = new Map(), focus = new Map(), frames = new Map();
  let frame = 0, resized, disconnected = false, reveals = 0;
  const content = { get offsetHeight() { return layout.height; } };
  const page = { closest: () => layout.hidden ? {} : null, getBoundingClientRect: () => ({ top: layout.pageTop }),
    scrollIntoView() { reveals++; layout.pageTop = 0; } };
  const header = { dataset: {}, closest: () => page, style: {
    setProperty: (key, value) => values.set(key, value), removeProperty: key => values.delete(key),
  } };
  const viewport = { firstElementChild: content, inert: false, closest: () => header,
    getAttribute: key => attrs.get(key) ?? null, setAttribute: (key, value) => attrs.set(key, value), removeAttribute: key => attrs.delete(key),
    addEventListener: (key, callback) => focus.set(key, callback), removeEventListener: key => focus.delete(key),
    getBoundingClientRect: () => ({ top: 16, bottom: 16 + layout.height - collapse() }),
  };
  class Control {
    constructor(keyboard) { this.keyboard = keyboard; }
    matches() { return this.keyboard; }
    getBoundingClientRect() { return { top: -12, bottom: 32 }; }
  }
  const { observePortalSearchHeader } = sourceModule('src/features/portals/observePortalSearchHeader.ts', {}, {
    HTMLElement: Control, getComputedStyle: () => ({ top: `${layout.stickyTop}px` }),
    requestAnimationFrame: callback => { frames.set(++frame, callback); return frame; },
    cancelAnimationFrame: id => frames.delete(id),
    window: { addEventListener: (key, callback, options) => events.set(key, { callback, options }), removeEventListener: key => events.delete(key) },
    ResizeObserver: class { constructor(callback) { resized = callback; } observe(element) { assert.equal(element, content); } disconnect() { disconnected = true; } },
  });
  const collapse = () => parseFloat(values.get('--portal-heading-collapse') ?? '0');
  const flush = () => { const tasks = [...frames.values()]; frames.clear(); tasks.forEach(callback => callback()); };
  const stop = observePortalSearchHeader(viewport);
  return { layout, values, attrs, events, focus, frames, viewport, header, collapse, flush, stop,
    get disconnected() { return disconnected; }, get reveals() { return reveals; },
    scroll(distance) { layout.pageTop = -distance; events.get('scroll').callback(); },
    resize(height) { layout.height = height; resized(); },
    focusControl(keyboard) { focus.get('focusin')({ target: new Control(keyboard) }); },
  };
}

test('portal title follows document scroll in either direction and coalesces fast gestures', () => {
  const h = fixture();
  assert.equal(h.events.get('scroll').options.capture, true);
  assert.equal(h.events.get('scroll').options.passive, true);
  for (const distance of [0, 1, 12, 28, 56, 200, 32, 0, -80]) {
    h.scroll(distance); h.flush();
    assert.equal(h.collapse(), Math.max(0, Math.min(56, distance)));
  }
  h.scroll(10); h.scroll(45); h.scroll(24);
  assert.equal(h.frames.size, 1); h.flush(); assert.equal(h.collapse(), 24);
  assert.equal(h.frames.size, 0, 'Scroll has no trailing animation loop');
  h.stop();
});

test('collapsed controls are inert and hidden, then become reachable on reverse scroll', () => {
  const h = fixture(); h.scroll(56); h.flush();
  assert.equal(h.viewport.inert, true); assert.equal(h.attrs.get('aria-hidden'), 'true');
  assert.equal(Number(h.values.get('--portal-heading-opacity')), 0);
  h.scroll(55); h.flush();
  assert.equal(h.viewport.inert, false); assert.equal(h.attrs.has('aria-hidden'), false);
  h.scroll(0); h.flush(); assert.equal(Number(h.values.get('--portal-heading-opacity')), 1);
  h.stop();
});

test('natural title height, sticky inset and repeated resize notifications cannot amplify collapse', () => {
  const h = fixture(); h.layout.stickyTop = 12; h.layout.pageTop = -8;
  h.resize(80); h.flush(); assert.equal(h.collapse(), 20);
  for (let index = 0; index < 4; index++) { h.resize(80); h.flush(); assert.equal(h.collapse(), 20); }
  h.resize(10); h.flush(); assert.equal(h.collapse(), 10);
  h.resize(0); h.flush(); assert.equal(h.collapse(), 0);
  assert.ok([...h.values.values()].every(value => !String(value).includes('NaN')));
  h.stop();
});

test('keyboard focus reveals a clipped control while touch focus does not reset scrolling', () => {
  const h = fixture(); h.scroll(28); h.flush();
  h.focusControl(false); assert.equal(h.reveals, 0);
  h.focusControl(true);
  assert.equal(h.reveals, 0, 'Let native keyboard focus scrolling finish first');
  h.flush(); h.flush(); assert.equal(h.reveals, 1); assert.equal(h.collapse(), 0);
  h.stop();
});

test('inactive pages do not change their header and cleanup cancels queued work and restores semantics', () => {
  const h = fixture(); h.layout.hidden = true; h.scroll(56); h.flush(); assert.equal(h.collapse(), 0);
  h.layout.hidden = false; h.scroll(56); h.flush(); assert.equal(h.viewport.inert, true);
  h.scroll(10); assert.equal(h.frames.size, 1); h.stop();
  assert.equal(h.frames.size, 0); assert.equal(h.events.size, 0); assert.equal(h.focus.size, 0);
  assert.equal(h.disconnected, true); assert.equal(h.viewport.inert, false); assert.equal(h.values.size, 0);
  assert.equal(h.attrs.has('aria-hidden'), false); assert.equal(h.header.dataset.portalHeadingCollapse, undefined);
});
