import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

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
    hasAttribute: () => false,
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

function visitorFixture({ leadingHeight = 58, detailsHeight = 180, tabsHeight = 44, identityOffset = 48, avatarHeight = 76,
  stickyTop = 0, top = 0, menu = true, marked = true } = {}) {
  const layout = { leadingHeight, detailsHeight, tabsHeight, identityOffset, avatarHeight, stickyTop, top, inactive: false };
  const values = new Map(), priorities = new Map(), windowListeners = new Map(), frames = new Map(), observed = new Set(), focusReveals = [], scrollWrites = [];
  const document = { activeElement: null };
  let id = 0, resizeCallback, mutationCallback, mutationOptions, disconnected = 0;
  class ElementFixture {
    constructor() {
      this.attributes = new Map();
      const attribute = key => 'data-' + String(key).replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
      this.dataset = new Proxy({}, { get: (_, key) => this.attributes.get(attribute(key)), set: (_, key, value) => { this.attributes.set(attribute(key), value); return true; }, deleteProperty: (_, key) => { this.attributes.delete(attribute(key)); return true; } });
      this.inert = false; this.listeners = new Map(); this.style = {
        getPropertyValue: name => values.get(name) ?? '', getPropertyPriority: name => priorities.get(name) ?? '',
        setProperty(name, value, priority = '') { values.set(name, value); if (priority) priorities.set(name, priority); else priorities.delete(name); },
        removeProperty(name) { values.delete(name); priorities.delete(name); },
      };
    }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    hasAttribute(name) { return this.attributes.has(name); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    removeEventListener(name, callback) { if (this.listeners.get(name) === callback) this.listeners.delete(name); }
    contains(node) { return node === this || node?.region === this || node === this.firstElementChild; }
  }
  class FocusControl extends ElementFixture {
    constructor(region, { keyboard = false, top = 100, bottom = top + 44 } = {}) { super(); Object.assign(this, { region, keyboard, top, bottom }); }
    matches(selector) { assert.equal(selector, ':focus-visible'); return this.keyboard; }
    getBoundingClientRect() { return { top: this.top, bottom: this.bottom }; }
    blur() { this.blurred = true; document.activeElement = null; }
  }
  const profile = new ElementFixture(), header = new ElementFixture(), identity = new ElementFixture(), avatar = new ElementFixture();
  const name = new ElementFixture(), city = new ElementFixture(), leading = new ElementFixture(), tabs = new ElementFixture(), details = new ElementFixture();
  const leadingContent = new ElementFixture(), tabsContent = new ElementFixture(), detailsContent = new ElementFixture();
  let replacementName = null, replacementCity = null;
  let currentMenu = menu ? new ElementFixture() : null;
  if (marked) profile.setAttribute('data-mobile-visitor-header', '');
  const number = name => parseFloat(values.get(name) ?? '0');
  const bounds = (top, height) => ({ top, bottom: top + height, left: 0, right: 420, width: 420, height });
  const identityTop = () => layout.stickyTop + layout.leadingHeight - number('--profile-leading-collapse');
  const identityHeight = () => Math.max(layout.avatarHeight, layout.identityOffset + layout.tabsHeight);
  const lookup = selector => {
    if (selector.includes('data-mobile-profile-leading-controls')) return leading;
    if (selector.includes('data-mobile-profile-tabs-viewport')) return tabs;
    if (selector.includes('data-inline-screen-actions')) return currentMenu;
    if (selector.includes('profile-identity-main')) return identity;
    if (selector.includes('profile-identity-avatar')) return avatar;
    if (selector.includes('h1')) return replacementName ?? name;
    if (selector.includes('p')) return replacementCity ?? city;
    return null;
  };
  profile.closest = () => layout.inactive ? {} : null;
  profile.getBoundingClientRect = () => bounds(layout.top, 1800);
  profile.scrollIntoView = options => { focusReveals.push(options); layout.top = layout.stickyTop; };
  header.closest = selector => selector === '[data-profile-page]' ? profile : null;
  header.querySelector = lookup;
  header.getBoundingClientRect = () => bounds(layout.stickyTop, layout.leadingHeight + Math.max(layout.avatarHeight, layout.identityOffset + layout.tabsHeight) + layout.detailsHeight - number('--profile-controls-collapse'));
  identity.querySelector = lookup; identity.querySelectorAll = selector => selector.includes('h1') || selector.includes('p') ? [replacementName ?? name, replacementCity ?? city] : [];
  identity.getBoundingClientRect = () => bounds(identityTop(), identityHeight());
  avatar.getBoundingClientRect = () => bounds(identityTop(), layout.avatarHeight);
  name.getBoundingClientRect = () => bounds(identityTop(), 24);
  city.getBoundingClientRect = () => bounds(identityTop() + 24, layout.identityOffset - 24);
  leading.firstElementChild = leadingContent; tabs.firstElementChild = tabsContent; details.firstElementChild = detailsContent;
  leading.getBoundingClientRect = () => bounds(layout.stickyTop, Math.max(0, layout.leadingHeight - number('--profile-leading-collapse')));
  tabs.getBoundingClientRect = () => bounds(identityTop() + layout.identityOffset, layout.tabsHeight);
  details.getBoundingClientRect = () => bounds(identityTop() + identityHeight(), Math.max(0, layout.detailsHeight - number('--profile-details-collapse')));
  details.closest = selector => selector === '.profile-header-region' ? header : null;
  const setupMenu = node => { node.getBoundingClientRect = () => bounds(identityTop(), 44); return node; };
  if (currentMenu) setupMenu(currentMenu);
  for (const [node, height] of [[leadingContent, () => layout.leadingHeight], [tabsContent, () => layout.tabsHeight], [detailsContent, () => layout.detailsHeight], [avatar, () => layout.avatarHeight], [name, () => 24], [city, () => layout.identityOffset - 24]]) {
    Object.defineProperty(node, 'offsetHeight', { get: height }); Object.defineProperty(node, 'scrollHeight', { get: height });
  }
  const schedule = callback => { const key = ++id; frames.set(key, callback); return key; };
  const globals = {
    HTMLElement: ElementFixture, document, requestAnimationFrame: schedule, cancelAnimationFrame: key => frames.delete(key),
    getComputedStyle: () => ({ top: String(layout.stickyTop) + 'px' }),
    window: { addEventListener(name, callback, options) { windowListeners.set(name, { callback, options }); }, removeEventListener(name, callback) { if (windowListeners.get(name)?.callback === callback) windowListeners.delete(name); }, scrollTo: (...args) => scrollWrites.push(args), scrollBy: (...args) => scrollWrites.push(args) },
    ResizeObserver: class { constructor(callback) { resizeCallback = callback; } observe(node) { observed.add(node); } unobserve(node) { observed.delete(node); } disconnect() { disconnected++; observed.clear(); } },
    MutationObserver: class { constructor(callback) { mutationCallback = callback; } observe(node, options) { assert.equal(node, identity); mutationOptions = options; } disconnect() { disconnected++; } },
  };
  const observer = sourceModule('src/components/profile/observeMobileProfileHeader.ts', {}, globals);
  return { ...observer, layout, values, priorities, header, profile, identity, avatar, name, city, leading, tabs, details, leadingContent, tabsContent, detailsContent,
    frames, observed, focusReveals, scrollWrites, windowListeners, document,
    number, get menu() { return currentMenu; }, get disconnected() { return disconnected; }, get mutationOptions() { return mutationOptions; },
    flush() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); },
    scroll(distance) { layout.top = layout.stickyTop - distance; windowListeners.get('scroll')?.callback(); },
    resize(patch = {}) { Object.assign(layout, patch); resizeCallback(); },
    focus(region, options) { const target = new FocusControl(region, options); document.activeElement = target; header.listeners.get('focusin')?.({ target }); return target; },
    replaceMenu(present = true) { currentMenu = present ? setupMenu(new ElementFixture()) : null; mutationCallback?.([]); return currentMenu; },
    replaceText(kind) {
      const previous = kind === 'name' ? replacementName ?? name : replacementCity ?? city, next = new ElementFixture();
      for (const property of ['offsetHeight', 'scrollHeight']) Object.defineProperty(next, property, Object.getOwnPropertyDescriptor(previous, property));
      next.getBoundingClientRect = previous.getBoundingClientRect;
      if (kind === 'name') replacementName = next; else replacementCity = next;
      mutationCallback?.([]); return next;
    },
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

test('visitor relationship and detail regions collapse while the complete identity and tabs stay pinned', () => {
  const h = visitorFixture(), stop = h.observeMobileProfileHeader(h.details);
  assert.equal(h.header.dataset.mobileVisitorProfileCollapse, '');
  assert.equal(h.windowListeners.get('scroll').options.capture, true);
  assert.equal(h.windowListeners.get('scroll').options.passive, true);
  const distance = 58 + 180, identityHeight = 48 + 44;
  const naturalHeaderHeight = distance + identityHeight;
  for (const scroll of [0, 1, 5, 23, 64, 142, 238, 180, 72, 12, 0]) {
    h.scroll(scroll); h.flush();
    const progress = scroll / distance;
    assert.ok(Math.abs(h.number('--profile-controls-progress') - progress) < 1e-9);
    assert.ok(Math.abs(h.number('--profile-leading-collapse') - 58 * progress) < 1e-9);
    assert.ok(Math.abs(h.number('--profile-details-collapse') - 180 * progress) < 1e-9);
    assert.equal(h.identity.getBoundingClientRect().height, identityHeight);
    assert.equal(h.tabs.getBoundingClientRect().height, 44);
    assert.ok(Math.abs(h.tabs.getBoundingClientRect().top - h.identity.getBoundingClientRect().top - 48) < 1e-9);
    assert.ok(Math.abs(h.header.getBoundingClientRect().height + h.number('--profile-controls-collapse') - naturalHeaderHeight) < 1e-9,
      'The compensating flow height remains constant without removing any identity or tab height');
    assert.ok(Math.abs(h.header.getBoundingClientRect().height - (identityHeight + distance * (1 - progress))) < 1e-9);
    for (const pinned of [h.identity, h.avatar, h.name, h.city, h.tabs, h.tabsContent]) {
      assert.equal(pinned.inert, false); assert.equal(pinned.getAttribute('aria-hidden'), null);
      assert.equal(pinned.hasAttribute('data-mobile-profile-controls-hidden'), false);
    }
  }
  h.scroll(127); h.flush();
  assert.equal(h.number('--profile-controls-collapse'), 127, 'Only the disappearing leading/detail controls contribute to compensation');
  assert.equal(h.identity.getBoundingClientRect().height, identityHeight);
  h.scroll(171); h.scroll(33); h.scroll(120); assert.equal(h.frames.size, 1); h.flush();
  assert.equal(h.number('--profile-controls-progress'), 120 / distance); assert.equal(h.frames.size, 0);
  assert.deepEqual(h.scrollWrites, []); stop();
});

test('fully collapsed visitors hide relationship, detail and menu controls while tabs stay available on reverse scroll', () => {
  const h = visitorFixture(), stop = h.observeMobileProfileHeader(h.details), regions = [h.leading, h.details, h.menu];
  const focused = h.focus(h.menu, { keyboard: false, top: 0, bottom: 44 });
  h.scroll(5000); h.flush();
  assert.equal(h.number('--profile-controls-progress'), 1); assert.equal(h.number('--profile-controls-collapse'), 238);
  assert.equal(focused.blurred, true); assert.equal(h.document.activeElement, null);
  for (const region of regions) { assert.equal(region.inert, true); assert.equal(region.getAttribute('aria-hidden'), 'true'); assert.equal(region.hasAttribute('data-mobile-profile-controls-hidden'), true); }
  assert.equal(h.tabs.inert, false); assert.equal(h.tabs.getAttribute('aria-hidden'), null); assert.equal(h.tabs.hasAttribute('data-mobile-profile-controls-hidden'), false);
  assert.equal(h.menu.listeners.size, 0, 'The existing header owns focus observation; menu DOM is retained');
  h.scroll(237); h.flush();
  for (const region of regions) { assert.equal(region.inert, false); assert.equal(region.getAttribute('aria-hidden'), null); assert.equal(region.hasAttribute('data-mobile-profile-controls-hidden'), false); }
  h.scroll(-80); h.flush(); assert.equal(h.number('--profile-controls-progress'), 0); assert.equal(h.header.dataset.mobileProfileContracting, undefined);
  stop();
});

test('natural visitor measurements reflow without counting an absolute menu or amplifying repeated updates', () => {
  const h = visitorFixture(), stop = h.observeMobileProfileHeader(h.details);
  for (const content of [h.leadingContent, h.detailsContent]) assert.equal(h.observed.has(content), true);
  for (const clipped of [h.leading, h.details, h.tabs, h.menu]) assert.equal(h.observed.has(clipped), false);
  h.scroll(127); h.flush(); const first = h.number('--profile-controls-collapse');
  h.windowListeners.get('scroll').callback(); h.flush(); h.resize(); h.flush(); assert.equal(h.number('--profile-controls-collapse'), first);
  h.resize({ detailsHeight: 260, identityOffset: 90 }); h.flush();
  assert.equal(h.number('--profile-details-height'), 260); assert.equal(h.number('--profile-leading-height'), 58);
  assert.equal(h.number('--profile-controls-progress'), 127 / 318, 'Wrapped pinned identity does not change the distance of disappearing controls');
  h.scroll(318); h.flush(); assert.equal(h.number('--profile-controls-collapse'), 318);
  assert.equal(h.identity.getBoundingClientRect().height, 134, 'Long name/city and the complete tabs row remain visible');
  assert.equal(h.header.getBoundingClientRect().height, 134);
  h.resize({ tabsHeight: 64 }); h.flush(); assert.equal(h.tabs.getBoundingClientRect().height, 64);
  assert.equal(h.identity.getBoundingClientRect().height, 154); assert.equal(h.header.getBoundingClientRect().height, 154);
  assert.equal(h.number('--profile-controls-progress'), 1, 'A taller pinned tab row does not reopen hidden relationship controls');
  h.resize({ leadingHeight: 0, detailsHeight: 0, tabsHeight: 0, identityOffset: 40 }); h.flush();
  assert.equal(h.number('--profile-controls-progress'), 0); assert.ok([...h.values.values()].every(value => !String(value).includes('NaN')));
  stop();
});

test('visitor keyboard focus recovers clipped leading, details and menu controls without moving pointer focus', () => {
  const h = visitorFixture(), stop = h.observeMobileProfileHeader(h.details);
  for (const region of [h.leading, h.details, h.menu]) {
    h.scroll(127); h.flush(); const bounds = region.getBoundingClientRect();
    h.focus(region, { keyboard: false, top: bounds.bottom + 5 }); assert.equal(h.frames.size, 0);
    const before = h.focusReveals.length;
    h.focus(region, { keyboard: true, top: bounds.bottom + 5 });
    assert.equal(h.focusReveals.length, before, 'Focus recovery waits for layout from the same key event');
    h.flush(); assert.equal(h.focusReveals.length, before + 1); assert.equal(h.focusReveals.at(-1).behavior, 'instant');
    h.flush(); assert.equal(h.number('--profile-controls-progress'), 0);
  }
  h.scroll(80); h.flush(); const bounds = h.details.getBoundingClientRect();
  const before = h.focusReveals.length; h.focus(h.details, { keyboard: true, top: bounds.top + 5, bottom: bounds.top + 20 });
  h.flush(); assert.equal(h.focusReveals.length, before, 'Visible keyboard controls retain the reading position');
  stop();
});

test('visible pinned tabs remain keyboard-focusable through full and reverse collapse without a reading-position jump', () => {
  const h = visitorFixture(); h.tabs.setAttribute('aria-hidden', 'false'); h.tabs.setAttribute('tabindex', '0');
  const stop = h.observeMobileProfileHeader(h.details);
  h.scroll(5000); h.flush(); const bounds = h.tabs.getBoundingClientRect();
  const focused = h.focus(h.tabs, { keyboard: true, top: bounds.top, bottom: bounds.bottom });
  for (const position of [5000, 100, 0, 238, 5000, 20]) {
    h.scroll(position); h.flush();
    assert.equal(h.tabs.inert, false); assert.equal(h.tabs.getAttribute('aria-hidden'), 'false');
    assert.equal(h.tabs.getAttribute('tabindex'), '0'); assert.equal(h.tabs.hasAttribute('data-mobile-profile-controls-hidden'), false);
    assert.equal(h.tabs.getBoundingClientRect().height, 44);
    assert.equal(h.document.activeElement, focused); assert.notEqual(focused.blurred, true);
  }
  assert.deepEqual(h.focusReveals, []); assert.deepEqual(h.scrollWrites, []);
  stop(); assert.equal(h.tabs.getAttribute('aria-hidden'), 'false'); assert.equal(h.tabs.getAttribute('tabindex'), '0');
});

test('menu-less visitors retain collapse and a late menu joins the already collapsed state', () => {
  const h = visitorFixture({ menu: false }), stop = h.observeMobileProfileHeader(h.details);
  assert.equal(h.header.dataset.mobileVisitorProfileCollapse, ''); h.scroll(5000); h.flush();
  assert.equal(h.leading.inert, true); assert.equal(h.tabs.inert, false); assert.equal(h.details.inert, true);
  const menu = h.replaceMenu(); menu.setAttribute('aria-hidden', 'false'); h.flush();
  assert.equal(menu.inert, true); assert.equal(menu.getAttribute('aria-hidden'), 'true'); assert.equal(menu.hasAttribute('data-mobile-profile-controls-hidden'), true);
  assert.equal(h.mutationOptions.childList, true); assert.equal(h.mutationOptions.subtree, true); assert.notEqual(h.mutationOptions.attributes, true);
  h.replaceMenu(false); h.flush(); stop();
  assert.equal(menu.inert, false); assert.equal(menu.getAttribute('aria-hidden'), 'false'); assert.equal(menu.hasAttribute('data-mobile-profile-controls-hidden'), false);
});

test('wrapped replacement identity stays pinned while inactive profiles and superseded keyboard focus do not move the page', () => {
  const h = visitorFixture(), stop = h.observeMobileProfileHeader(h.details);
  h.scroll(127); h.flush();
  const newName = h.replaceText('name'); h.layout.identityOffset = 90; const newCity = h.replaceText('city'); h.flush();
  assert.equal(h.observed.has(h.name), false); assert.equal(h.observed.has(h.city), false);
  assert.equal(h.observed.has(newName), true); assert.equal(h.observed.has(newCity), true);
  assert.equal(newName.getBoundingClientRect().height, 24); assert.equal(newCity.getBoundingClientRect().height, 66);
  assert.equal(h.identity.getBoundingClientRect().height, 134); assert.equal(h.tabs.getBoundingClientRect().height, 44);
  assert.equal(h.number('--profile-controls-progress'), 127 / 238);
  const before = new Map(h.values); h.layout.inactive = true; h.scroll(5000); h.flush(); assert.deepEqual(h.values, before);
  h.layout.inactive = false; h.scroll(127); h.flush();
  const target = h.focus(h.details, { keyboard: true, top: 600, bottom: 644 }); target.keyboard = false; h.flush();
  assert.deepEqual(h.focusReveals, []); assert.equal(h.number('--profile-controls-progress'), 127 / 238);
  stop();
});

test('visitor cleanup cancels scroll and focus paints and restores pre-existing control accessibility and header markers', () => {
  const h = visitorFixture();
  h.menu.inert = true; h.menu.setAttribute('aria-hidden', 'false'); h.menu.setAttribute('data-mobile-profile-controls-hidden', 'existing');
  h.header.dataset.mobileProfileCollapse = 'old-collapse'; h.header.dataset.mobileProfileContracting = 'old-contracting';
  h.header.dataset.mobileVisitorProfileCollapse = 'old-visitor';
  const originalValues = new Map([
    ['--profile-leading-height', '58px'], ['--profile-leading-collapse', '0px'], ['--profile-tabs-height', '44px'], ['--profile-tabs-collapse', '0px'],
    ['--profile-details-height', '180px'], ['--profile-details-collapse', '0px'], ['--profile-details-opacity', '.7'], ['--profile-controls-collapse', '0px'], ['--profile-controls-progress', '.3'],
  ]);
  for (const [property, value] of originalValues) h.header.style.setProperty(property, value, property.endsWith('height') ? 'important' : '');
  const originalPriorities = new Map(h.priorities);
  const stop = h.observeMobileProfileHeader(h.details);
  h.scroll(5000); h.flush(); h.scroll(127); h.flush();
  assert.equal(h.menu.inert, true); assert.equal(h.menu.getAttribute('aria-hidden'), 'false'); assert.equal(h.menu.getAttribute('data-mobile-profile-controls-hidden'), 'existing');
  h.scroll(120); h.focus(h.details, { keyboard: true, top: 500, bottom: 544 }); assert.equal(h.frames.size, 2);
  const stale = [...h.frames.values()]; stop(); stale.forEach(callback => callback());
  assert.equal(h.frames.size, 0); assert.equal(h.windowListeners.size, 0); assert.equal(h.header.listeners.size, 0); assert.equal(h.disconnected, 2);
  assert.deepEqual(h.focusReveals, []); assert.deepEqual(h.scrollWrites, []);
  assert.equal(h.header.dataset.mobileProfileCollapse, 'old-collapse'); assert.equal(h.header.dataset.mobileProfileContracting, 'old-contracting'); assert.equal(h.header.dataset.mobileVisitorProfileCollapse, 'old-visitor');
  assert.equal(h.menu.inert, true); assert.equal(h.menu.getAttribute('aria-hidden'), 'false'); assert.equal(h.menu.getAttribute('data-mobile-profile-controls-hidden'), 'existing');
  for (const region of [h.leading, h.tabs, h.details]) { assert.equal(region.inert, false); assert.equal(region.getAttribute('aria-hidden'), null); assert.equal(region.hasAttribute('data-mobile-profile-controls-hidden'), false); }
  assert.deepEqual(h.values, originalValues); assert.deepEqual(h.priorities, originalPriorities);
});

test('unmarked own/public headers retain the existing single-region observer contract', () => {
  const h = visitorFixture({ marked: false }), stop = h.observeMobileProfileHeader(h.details);
  h.scroll(90); h.flush(); assert.equal(h.number('--profile-details-collapse'), 90);
  assert.equal(h.header.dataset.mobileVisitorProfileCollapse, undefined);
  assert.equal(h.values.has('--profile-leading-collapse'), false); assert.equal(h.values.has('--profile-tabs-collapse'), false);
  assert.equal(h.leading.inert, false); assert.equal(h.tabs.inert, false); assert.equal(h.menu.inert, false);
  assert.deepEqual([...h.observed], [h.detailsContent]); stop();
});
