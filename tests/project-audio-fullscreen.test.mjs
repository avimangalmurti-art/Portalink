import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { sourceModule } from './helpers/source-module.mjs';

const { createProjectAudioFullscreen } = sourceModule('src/components/media/useProjectAudioFullscreen.ts', {
  react: {}, '../../hooks/useDialogViewport': {}, '../../hooks/useModalFocus': {},
});

function fixture({ native, popover = true } = {}) {
  const changes = [], attributes = new Map(), events = new EventTarget(), document = new EventTarget();
  const root = { name: 'html' }, styles = { transform: 'none', perspective: 'none', filter: 'none', backdropFilter: 'none', willChange: 'auto', contain: 'none', contentVisibility: 'visible' };
  let topLayer = false, requests = 0, exits = 0;
  const ancestorAttributes = new Map();
  const ancestor = { parentElement: root, getAttribute: key => ancestorAttributes.get(key) ?? null,
    setAttribute: (key, value) => ancestorAttributes.set(key, value), removeAttribute: key => ancestorAttributes.delete(key) };
  document.documentElement = root; document.fullscreenElement = null;
  document.defaultView = { getComputedStyle: () => styles };
  document.exitFullscreen = async () => { exits++; document.fullscreenElement = null; document.dispatchEvent(new Event('fullscreenchange')); };
  const stage = { ownerDocument: document, parentElement: ancestor, isConnected: true,
    getAttribute: key => attributes.get(key) ?? null,
    setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    matches: selector => selector === ':popover-open' && topLayer,
    contains: node => node === stage,
  };
  if (popover) {
    stage.showPopover = () => { assert.equal(attributes.get('popover'), 'manual'); topLayer = true; };
    stage.hidePopover = () => { topLayer = false; };
  }
  if (native) stage.requestFullscreen = () => { requests++; return native({ stage, document }); };
  const controller = createProjectAudioFullscreen(stage, value => changes.push(value));
  return { stage, document, controller, attributes, ancestorAttributes, styles, changes,
    get topLayer() { return topLayer; }, get requests() { return requests; }, get exits() { return exits; },
    syncNative(element) { document.fullscreenElement = element; document.dispatchEvent(new Event('fullscreenchange')); },
    closePopover() { topLayer = false; const event = new Event('toggle'); event.newState = 'closed'; events.dispatchEvent(event); },
    stalePopoverClose() { const event = new Event('toggle'); event.newState = 'closed'; events.dispatchEvent(event); },
  };
}

test('native expansion acts synchronously on the existing container and follows browser exit', async t => {
  const h = fixture({ native: ({ stage, document }) => { document.fullscreenElement = stage; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve(); } });
  t.after(() => h.controller.dispose());
  h.controller.enter();
  assert.equal(h.requests, 1);
  assert.deepEqual(h.changes, [true]);
  assert.equal(h.attributes.get('data-project-audio-expansion-mode'), 'native');
  assert.equal(h.attributes.has('popover'), false);
  await Promise.resolve();
  h.syncNative(null);
  assert.deepEqual(h.changes, [true, false]);
  assert.equal(h.attributes.has('data-project-audio-expanded'), false);
  assert.equal(h.exits, 0, 'Browser-owned exit is not repeated');
});

test('missing and rejected fullscreen use the same manual top-layer container without calling a video API', async t => {
  for (const native of [undefined, () => Promise.reject(new Error('Not allowed')), () => { throw new Error('Unavailable'); }]) {
    const h = fixture({ native }); t.after(() => h.controller.dispose());
    h.controller.enter(); await setImmediate();
    assert.equal(h.topLayer, true);
    assert.equal(h.attributes.get('data-project-audio-expansion-mode'), 'popover');
    assert.equal(h.attributes.get('popover'), 'manual');
    h.stalePopoverClose();
    assert.deepEqual(h.changes, [true], 'A stale toggle cannot close a currently open top-layer player');
    h.controller.exit();
    assert.equal(h.topLayer, false); assert.equal(h.attributes.has('popover'), false);
    assert.deepEqual(h.changes, [true, false]);
  }
});

test('the last fallback neutralizes only real containing-block ancestors and restores their existing attributes', t => {
  const h = fixture({ popover: false }); t.after(() => h.controller.dispose());
  h.styles.transform = 'matrix(1,0,0,1,0,0)';
  h.ancestorAttributes.set('data-project-audio-expanded-ancestor', 'retained');
  h.controller.enter();
  assert.equal(h.attributes.get('data-project-audio-expansion-mode'), 'viewport');
  assert.equal(h.ancestorAttributes.get('data-project-audio-expanded-ancestor'), '');
  h.controller.exit();
  assert.equal(h.ancestorAttributes.get('data-project-audio-expanded-ancestor'), 'retained');
  h.styles.transform = 'none'; h.ancestorAttributes.clear();
  h.controller.enter();
  assert.equal(h.ancestorAttributes.size, 0, 'An ordinary ancestor needs no global layout override');
  h.controller.dispose(); assert.equal(h.attributes.size, 0);
});

test('closing or disposing during a pending native request cannot reopen fallback and exits late ownership', async () => {
  for (const dispose of [false, true]) {
    let resolve;
    const h = fixture({ native: () => new Promise(done => { resolve = done; }) });
    h.controller.enter();
    if (dispose) h.controller.dispose(); else h.controller.exit();
    h.document.fullscreenElement = h.stage; resolve(); await setImmediate();
    assert.equal(h.exits, 1);
    assert.equal(h.topLayer, false);
    assert.equal(h.attributes.size, 0);
    assert.equal(h.document.fullscreenElement, null);
    h.controller.dispose();
  }
  let reject;
  const h = fixture({ native: () => new Promise((_resolve, fail) => { reject = fail; }) });
  h.controller.enter(); h.controller.exit(); reject(new Error('Denied')); await setImmediate();
  assert.equal(h.topLayer, false); assert.equal(h.attributes.size, 0); h.controller.dispose();
});

test('inactive cleanup and popover browser dismissal leave no expansion, and another fullscreen owner is protected', t => {
  const h = fixture(); t.after(() => h.controller.dispose());
  h.controller.enter(); h.closePopover();
  assert.deepEqual(h.changes, [true, false]);
  h.controller.enter(); h.controller.dispose();
  assert.equal(h.topLayer, false); assert.equal(h.attributes.size, 0);
  h.controller.enter(); assert.equal(h.topLayer, false, 'A disposed lifetime cannot reopen');
  const other = fixture(); t.after(() => other.controller.dispose());
  const foreign = { contains: () => false };
  other.document.fullscreenElement = foreign;
  other.controller.enter(); other.controller.exit();
  assert.equal(other.exits, 0); assert.equal(other.document.fullscreenElement, foreign);
  assert.equal(other.topLayer, false);
});
