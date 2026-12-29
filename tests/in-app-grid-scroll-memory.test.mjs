import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const pageScroll = sourceModule('src/components/media/projectPageScroll.ts');

/** Model the browser's focused-child commit before its parent effect cleans up. */
function reader({ withinHost = true, inApp = true } = {}) {
  const key = 'workspace:project:long-project:grid';
  const memory = new Map([[key, { scrollTop: 20328 }]]), writes = [], frames = new Map();
  const hostEvents = new Map(), windowEvents = new Map();
  let focusedMarker = null, layoutEffect, cleanup, nextFrame = 0;
  const reference = { current: null };
  const stage = {
    isConnected: true, scrollTop: 0,
    hasAttribute: name => inApp && name === 'data-in-app-page-grid',
    closest: () => null,
    querySelector: selector => focusedMarker && selector.includes(focusedMarker) ? { focusedPage: true } : null,
    scrollTo({ top }) { this.scrollTop = top; },
    addEventListener: (name, callback) => hostEvents.set(name, callback),
    removeEventListener: (name, callback) => { if (hostEvents.get(name) === callback) hostEvents.delete(name); },
  };
  const browser = {
    scrollY: 0,
    scrollTo({ top }) { this.scrollY = top; },
    addEventListener: (name, callback) => windowEvents.set(name, callback),
    removeEventListener: (name, callback) => { if (windowEvents.get(name) === callback) windowEvents.delete(name); },
  };
  const { useDocumentReadingScroll } = sourceModule('src/components/media/useDocumentReadingScroll.ts', {
    react: { useRef: () => reference, useLayoutEffect: effect => { layoutEffect = effect; } },
    './projectPageScroll': pageScroll,
    './viewerMemory': {
      readViewerMemory: name => memory.get(name) ?? {},
      updateViewerMemory(name, patch) { writes.push({ name, patch }); memory.set(name, { ...memory.get(name), ...patch }); },
    },
  }, {
    window: browser,
    requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const mount = (enabled = true) => {
    cleanup?.();
    useDocumentReadingScroll(enabled, { current: stage }, key, null, null, withinHost);
    cleanup = layoutEffect();
  };
  const flush = () => {
    for (let pass = 0; frames.size && pass < 32; pass++) {
      const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback());
    }
    assert.equal(frames.size, 0, 'Restoration must settle');
  };
  return { stage, memory, key, writes, mount, flush,
    focusChild(marker) { focusedMarker = marker; },
    scroll(top) {
      if (withinHost) stage.scrollTop = top; else browser.scrollY = top;
      (withinHost ? hostEvents : windowEvents).get('scroll')?.();
    },
    get top() { return withinHost ? stage.scrollTop : browser.scrollY; },
    unmount() { cleanup?.(); assert.equal(hostEvents.size + windowEvents.size + frames.size, 0); },
  };
}

test('a focused child commit cannot overwrite the long in-app overview position before parent cleanup', () => {
  for (const withinHost of [false, true]) for (const marker of ['data-focused-page-scroll', 'data-mobile-focused-view']) {
    const h = reader({ withinHost });
    h.mount(); h.flush(); assert.equal(h.top, 20328);
    h.scroll(20200);
    assert.equal(h.memory.get(h.key).scrollTop, 20200, 'Ordinary overview scrolling remains remembered');
    const overviewWrites = h.writes.length;
    h.focusChild(marker);
    h.scroll(64); // Focused DOM has already shortened the browser's scroll range.
    assert.equal(h.memory.get(h.key).scrollTop, 20200,
      'The child focus DOM must be recognized while the old overview listener is still attached');
    assert.equal(h.writes.length, overviewWrites);
    h.mount(false); // Parent now receives its focus-mode callback and cleans up.
    h.focusChild(null);
    h.mount(true); h.flush();
    assert.equal(h.top, 20200, 'Escape back to the overview restores the saved deep reading position');
    h.unmount();
  }
});

test('the child-focus memory guard leaves the existing public reader behavior unchanged', () => {
  const h = reader({ inApp: false }); h.mount(); h.flush();
  h.focusChild('data-focused-page-scroll'); h.scroll(64);
  assert.equal(h.memory.get(h.key).scrollTop, 64, 'The new guard requires the explicit in-app grid scope');
  assert.equal(h.writes.length, 1);
  h.unmount();
});
