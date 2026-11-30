import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

function fixture({ height = 180, top = 0, stickyTop = 0, presentation = 'mobile' } = {}) {
  const layout = { height, top, stickyTop, presentation };
  const values = new Map(), attributes = new Map(), listeners = new Map(), focusListeners = new Map(), frames = new Map();
  const observed = [], effects = [], scrollWrites = [], focusReveals = [];
  let frameId = 0, resize, disconnected = false;
  const style = {
    getPropertyValue: name => values.get(name) ?? '',
    setProperty(name, value) { values.set(name, value); },
    removeProperty(name) { values.delete(name); },
  };
  const root = {
    closest: () => null,
    getBoundingClientRect: () => ({ top: layout.top, width: 420, height: 1800 }),
    scrollIntoView(options) { focusReveals.push(options); layout.top = 0; },
  };
  const header = {
    dataset: {}, style,
    closest: selector => selector === '[data-profile-page]' ? root : null,
    getBoundingClientRect: () => ({ top: layout.stickyTop, width: 420, height: 96 + layout.height - collapse() }),
  };
  const content = { get offsetHeight() { return layout.height; }, get scrollHeight() { return layout.height; } };
  const viewport = {
    firstElementChild: content, inert: false, style,
    closest: selector => selector === '.profile-header-region' ? header : null,
    contains: node => node === viewport || node === content,
    getAttribute: name => attributes.get(name) ?? null,
    hasAttribute: name => attributes.has(name),
    setAttribute(name, value) { attributes.set(name, value); },
    removeAttribute(name) { attributes.delete(name); },
    addEventListener(name, callback) { focusListeners.set(name, callback); },
    removeEventListener(name, callback) { if (focusListeners.get(name) === callback) focusListeners.delete(name); },
    getBoundingClientRect: () => ({ top: 96, bottom: 96 + layout.height - collapse() }),
  };
  class FocusControl {
    constructor({ keyboard = false, top = 100, bottom = top + 44 } = {}) { Object.assign(this, { keyboard, top, bottom }); }
    matches(selector) { assert.equal(selector, ':focus-visible'); return this.keyboard; }
    getBoundingClientRect() { return { top: this.top, bottom: this.bottom }; }
  }
  const schedule = callback => { const id = ++frameId; frames.set(id, callback); return id; };
  const cancel = id => frames.delete(id);
  const window = {
    addEventListener(name, callback, options) { listeners.set(name, { callback, options }); },
    removeEventListener(name, callback) { if (listeners.get(name)?.callback === callback) listeners.delete(name); },
    requestAnimationFrame: schedule, cancelAnimationFrame: cancel,
    scrollTo(...args) { scrollWrites.push(args); }, scrollBy(...args) { scrollWrites.push(args); },
  };
  const react = { ...React,
    useRef: () => ({ current: viewport }),
    useLayoutEffect: effect => effects.push(effect), useEffect: effect => effects.push(effect),
  };
  const globals = {
    window, document: { activeElement: null }, HTMLElement: FocusControl,
    requestAnimationFrame: schedule, cancelAnimationFrame: cancel,
    getComputedStyle: () => ({ top: `${layout.stickyTop}px` }),
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe(node) { observed.push(node); }
      disconnect() { disconnected = true; }
    },
  };
  let observer;
  function load(file) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(readFileSync(new URL(`../src/components/profile/${file}`, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
    }).outputText, { ...globals, exports, require(name) {
      if (name === 'react') return react;
      if (name.endsWith('/usePresentation')) return { usePresentation: () => layout.presentation };
      if (name === './observeMobileProfileHeader') return observer;
      if (name.endsWith('.css')) return {};
      assert.fail(`Unexpected header dependency ${name}`);
    } });
    return exports;
  }
  observer = load('observeMobileProfileHeader.ts');
  const component = load('MobileProfileHeaderDetails.tsx');
  function collapse() { return parseFloat(values.get('--profile-details-collapse') ?? '0'); }
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); };
  return { ...observer, ...component, layout, header, viewport, content, values, attributes, listeners, focusListeners, frames, effects, observed, scrollWrites, focusReveals,
    collapse, get disconnected() { return disconnected; },
    flush,
    scroll(top) { layout.top = -top; listeners.get('scroll')?.callback({ target: root }); },
    resize(height = layout.height) { layout.height = height; resize(); },
    focus(options) { focusListeners.get('focusin')?.({ target: new FocusControl(options) }); },
  };
}

test('profile details follow slow scroll, fast jumps and reverse scroll without a timed transition', () => {
  const h = fixture(), stop = h.observeMobileProfileHeader(h.viewport);
  assert.equal(h.collapse(), 0);
  assert.equal(h.listeners.get('scroll').options.capture, true);
  assert.equal(h.listeners.get('scroll').options.passive, true, 'Observation cannot block the user’s scrolling');
  for (const distance of [1, 5, 23, 64, 142, 180, 72, 12, 0]) {
    h.scroll(distance); h.flush();
    assert.equal(h.collapse(), distance, 'The same scroll distance has the same geometry at every speed and direction');
  }
  h.scroll(171); h.scroll(33); h.scroll(120);
  assert.equal(h.frames.size, 1, 'Multiple scroll events coalesce into the next paint');
  h.flush(); assert.equal(h.collapse(), 120, 'A fast gesture paints its latest position');
  assert.equal(h.frames.size, 0, 'There is no easing loop after the scroll stops');
  stop();
});

test('the collapse is relative to this profile and its existing sticky inset', () => {
  const h = fixture({ top: 100, stickyTop: 12 }), stop = h.observeMobileProfileHeader(h.viewport);
  assert.equal(h.collapse(), 0, 'A profile below the sticky inset stays fully expanded');
  h.layout.top = 12; h.listeners.get('scroll').callback(); h.flush(); assert.equal(h.collapse(), 0);
  h.layout.top = -38; h.listeners.get('scroll').callback(); h.flush(); assert.equal(h.collapse(), 50);
  stop();
});

test('elastic overscroll and large jumps clamp safely, with hidden controls restored on reverse scroll', () => {
  const h = fixture(), stop = h.observeMobileProfileHeader(h.viewport);
  h.scroll(-80); h.flush(); assert.equal(h.collapse(), 0);
  assert.equal(h.header.dataset.mobileProfileContracting, undefined, 'Fully expanded headers allow existing popups to extend');
  assert.equal(h.viewport.inert, false); assert.notEqual(h.viewport.getAttribute('aria-hidden'), 'true');
  h.scroll(5000); h.flush(); assert.equal(h.collapse(), 180);
  assert.equal(h.header.dataset.mobileProfileContracting, '');
  assert.equal(h.viewport.inert, true); assert.equal(h.viewport.getAttribute('aria-hidden'), 'true');
  assert.equal(Number(h.values.get('--profile-details-opacity')), 0);
  h.scroll(179); h.flush();
  assert.equal(h.viewport.inert, false, 'Revealed controls become usable during the same scroll-linked update');
  assert.notEqual(h.viewport.getAttribute('aria-hidden'), 'true');
  h.scroll(0); h.flush(); assert.equal(Number(h.values.get('--profile-details-opacity')), 1);
  assert.equal(h.header.dataset.mobileProfileContracting, undefined);
  stop();
});

test('responsive details measure their natural content rather than the already clipped viewport', () => {
  const h = fixture(), stop = h.observeMobileProfileHeader(h.viewport);
  assert.deepEqual(h.observed, [h.content]);
  h.scroll(140); h.flush();
  h.resize(260); h.flush();
  assert.equal(parseFloat(h.values.get('--profile-details-height')), 260);
  assert.equal(h.collapse(), 140, 'A wrapped link row does not reinterpret the reading position');
  h.resize(90); h.flush(); assert.equal(h.collapse(), 90);
  h.resize(0); h.flush(); assert.equal(h.collapse(), 0);
  assert.ok([...h.values.values()].every(value => !String(value).includes('NaN')));
  stop();
});

test('collapse leaves scroll ownership intact and repeated layout observation cannot amplify the offset', () => {
  const h = fixture(), stop = h.observeMobileProfileHeader(h.viewport);
  for (const position of [0, 48, 120, 180, 700, 30, 0]) {
    h.scroll(position); h.flush();
    h.listeners.get('scroll').callback(); h.flush();
    assert.equal(h.collapse(), Math.min(position, 180), 'A repeated layout observation cannot amplify the collapse');
    h.resize(); h.flush();
    assert.equal(h.collapse(), Math.min(position, 180), 'A layout notification cannot become another scroll delta');
  }
  assert.deepEqual(h.scrollWrites, [], 'Scrolling remains owned by the user and existing restoration code');
  stop();
});

test('cleanup cancels pending paints, removes observation and restores hidden controls', () => {
  const h = fixture(), stop = h.observeMobileProfileHeader(h.viewport);
  h.scroll(900); h.flush(); assert.equal(h.viewport.inert, true);
  h.scroll(20); assert.equal(h.frames.size, 1);
  stop();
  assert.equal(h.frames.size, 0); assert.equal(h.listeners.size, 0); assert.equal(h.disconnected, true);
  assert.equal(h.focusListeners.size, 0);
  assert.equal(h.viewport.inert, false); assert.equal(h.viewport.getAttribute('aria-hidden'), null);
  assert.equal(h.header.dataset.mobileProfileCollapse, undefined);
  assert.equal(h.header.dataset.mobileProfileContracting, undefined);
  for (const name of ['--profile-details-height', '--profile-details-collapse', '--profile-details-opacity']) assert.equal(h.values.has(name), false);
});

test('keyboard focus reveals a clipped control while visible and pointer-focused controls retain the reading position', () => {
  const h = fixture(), stop = h.observeMobileProfileHeader(h.viewport);
  h.scroll(90); h.flush();
  h.focus({ keyboard: false, top: 220, bottom: 264 });
  assert.equal(h.focusReveals.length, 0, 'Pointer focus does not jump to the top of the profile');
  assert.equal(h.collapse(), 90); assert.equal(h.frames.size, 0);
  h.focus({ keyboard: true, top: 110, bottom: 154 });
  assert.equal(h.focusReveals.length, 0, 'A visible keyboard target needs no recovery');
  h.focus({ keyboard: true, top: 220, bottom: 264 });
  assert.equal(h.focusReveals.length, 1);
  assert.equal(h.focusReveals[0].block, 'start'); assert.equal(h.focusReveals[0].behavior, 'instant');
  h.flush(); assert.equal(h.collapse(), 0, 'The previously clipped keyboard control is revealed immediately');
  h.scroll(50); h.flush();
  h.focus({ keyboard: true, top: 70, bottom: 94 });
  assert.equal(h.focusReveals.length, 2, 'Controls clipped above the viewport are also recovered');
  h.flush(); assert.equal(h.collapse(), 0);
  stop();
});

test('inactive mobile details and WEB never install scroll behavior, and WEB adds no layout wrapper', () => {
  const children = React.createElement('section', {}, 'Existing profile controls');
  for (const presentation of ['mobile', 'web']) for (const active of [false, true]) {
    const h = fixture({ presentation });
    const tree = h.MobileProfileHeaderDetails({ active, scope: 'profile-a', children });
    const cleanups = h.effects.map(effect => effect());
    assert.equal(h.observed.length > 0, presentation === 'mobile' && active);
    if (presentation === 'web') {
      assert.equal(tree.type, React.Fragment);
      assert.equal(tree.props.children, children, 'Desktop retains its original children and layout');
    }
    cleanups.forEach(cleanup => cleanup?.());
  }
});
