import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const profile = { id: 'creator-one', name: 'Creator One', avatar: '/creator-one.png' };
const nodes = tree => React.isValidElement(tree)
  ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const withClass = (tree, className) => nodes(tree).find(node => node.props.className?.split(' ').includes(className));
const compact = tree => nodes(tree).find(node => node.type === 'header')?.props['data-compact'] === '';

function element(overflowY = 'visible', top = 0, parentElement = null) {
  const listeners = new Map();
  return {
    overflowY, top, parentElement, clientTop: 0, listeners,
    getBoundingClientRect() { return { top: this.top, bottom: this.top + 1, height: 1 }; },
    addEventListener(type, callback, options) { listeners.set(type, { callback, options }); },
    removeEventListener(type, callback) { if (listeners.get(type)?.callback === callback) listeners.delete(type); },
  };
}

// Execute the component's real observer/effect lifecycle. The fixture has only
// DOM geometry and never loads an account, router or backend service.
function harness({ presentation: initialPresentation = 'web', observer = true, markerTop = 150, scrollRoot = true } = {}) {
  const body = element(), html = element(), page = element('auto', 10, body);
  page.clientTop = 2;
  const layout = element('hidden', 10, scrollRoot ? page : body);
  const marker = element('visible', markerTop, element('visible', 10, layout));
  const observers = [], frames = new Map(), slots = [];
  const window = element();
  let presentation = initialPresentation, cursor = 0, pending = [], dirty = false, frameId = 0;
  const react = { ...React,
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useState(initial) {
      const index = cursor++;
      const slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, next => {
        const value = typeof next === 'function' ? next(slot.value) : next;
        if (!Object.is(value, slot.value)) { slot.value = value; dirty = true; }
      }];
    },
    useLayoutEffect(effect, deps) {
      const index = cursor++, previous = slots[index];
      if (previous && deps.every((value, i) => Object.is(value, previous.deps[i]))) return;
      pending.push(() => {
        previous?.cleanup?.();
        slots[index] = { deps, cleanup: effect() };
      });
    },
  };
  class Observer {
    constructor(callback, options) { this.callback = callback; this.options = options; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
    emit(top, rootTop = 12, isIntersecting = top >= rootTop) {
      marker.top = top;
      this.callback([{ target: marker, boundingClientRect: { top }, rootBounds: rootTop === null ? null : { top: rootTop }, isIntersecting }]);
    }
  }
  const { DesktopProfileHeader } = sourceModule('src/components/profile/DesktopProfileHeader.tsx', {
    react, '../../presentation/usePresentation': { usePresentation: () => presentation },
    './CreatorAvatar': { CreatorAvatar: 'creator-avatar' },
  }, {
    document: { body, documentElement: html }, window,
    getComputedStyle: target => ({ overflowY: target.overflowY }),
    ...(observer ? { IntersectionObserver: Observer } : {}),
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  return {
    page, marker, window, observers, frames,
    setPresentation(value) { presentation = value; },
    render(overrides = {}) {
      let tree;
      for (let attempt = 0; attempt < 6; attempt++) {
        cursor = 0; pending = []; dirty = false;
        tree = DesktopProfileHeader({ profile, ...overrides });
        const markerNode = nodes(tree).find(node => node.props['data-desktop-profile-header-marker'] !== undefined);
        if (markerNode) markerNode.ref.current = marker;
        pending.forEach(effect => effect());
        if (!dirty) return tree;
      }
      assert.fail('Header failed to settle after layout effects');
    },
    flushFrames() { const queued = [...frames.values()]; frames.clear(); queued.forEach(callback => callback()); },
    cleanup() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('WEB observes its nearest scrolling ancestor and starts expanded below the scrollport edge', () => {
  const h = harness(), tree = h.render({ actions: React.createElement('button', {}, 'Back') });
  assert.equal(compact(tree), false);
  assert.equal(h.observers.length, 1);
  assert.equal(h.observers[0].options.root, h.page, 'An intervening overflow-hidden layout is not the page scroller');
  assert.deepEqual([...h.observers[0].targets], [h.marker]);
  assert.equal(withClass(tree, 'desktop-profile-condensed-identity').props['aria-hidden'], true);
});

test('restored scroll and observer changes show the identity only after the expanded section passes the top', () => {
  const h = harness({ markerTop: -120 });
  assert.equal(compact(h.render()), true, 'A restored scrolled page does not wait for the first observer delivery');
  const observer = h.observers[0];
  observer.emit(40);
  assert.equal(compact(h.render()), false, 'Reverse scroll restores the expanded presentation');
  observer.emit(1100, 12, false);
  assert.equal(compact(h.render()), false, 'A marker below the viewport is not a collapsed profile');
  observer.emit(4);
  assert.equal(compact(h.render()), true);
  observer.emit(14, null);
  assert.equal(compact(h.render()), false, 'Missing observer root bounds fall back to the actual scrollport border');
});

test('the compact bar uses the current creator image and name while retaining the same navigation and actions', () => {
  const h = harness(), calls = [];
  const navigation = React.createElement('button', { onClick: () => calls.push('catalogue'), 'aria-pressed': true }, 'Catalogue');
  const actions = React.createElement('button', { onClick: () => calls.push('options') }, 'Profile options');
  const tools = React.createElement('input', { type: 'range', 'aria-label': 'Projects per row', value: 4 });
  const props = { navigation, actions, children: tools, displayName: 'Current creator name' };
  const expanded = h.render(props);
  h.observers[0].emit(-1);
  const collapsed = h.render(props);
  assert.equal(compact(collapsed), true);
  const avatar = nodes(collapsed).find(node => node.type === 'creator-avatar');
  assert.equal(avatar.props.avatar, profile.avatar);
  assert.equal(avatar.props.name, 'Current creator name');
  assert.equal(avatar.props.shape, 'squircle');
  assert.equal(withClass(collapsed, 'desktop-profile-condensed-name').props.children, 'Current creator name');
  assert.equal(withClass(collapsed, 'desktop-profile-condensed-identity').props['aria-hidden'], false);
  for (const tree of [expanded, collapsed]) {
    assert.equal(withClass(tree, 'desktop-profile-views').props.children, navigation);
    assert.equal(withClass(tree, 'desktop-profile-header-actions').props.children, actions);
    assert.equal(nodes(tree).filter(node => node.props['aria-label'] === 'Projects per row').length, 1);
    assert.ok(nodes(tree).find(node => node.type === 'header').props.children.includes(tools), 'The same density control is retained');
  }
  withClass(collapsed, 'desktop-profile-views').props.children.props.onClick();
  withClass(collapsed, 'desktop-profile-header-actions').props.children.props.onClick();
  assert.deepEqual(calls, ['catalogue', 'options']);
});

test('profile changes, inactive retained screens and MOBILE dispose the previous observer', () => {
  const h = harness({ markerTop: -20 });
  assert.equal(compact(h.render()), true);
  const first = h.observers[0];
  h.marker.top = 80;
  const nextProfile = { id: 'creator-two', name: 'Creator Two', avatar: '/creator-two.png' };
  let tree = h.render({ profile: nextProfile, actions: React.createElement('button', {}, 'Back') });
  assert.equal(first.disconnected, true);
  assert.equal(compact(tree), false);
  assert.equal(nodes(tree).find(node => node.type === 'creator-avatar').props.avatar, nextProfile.avatar);
  const second = h.observers[1];
  tree = h.render({ profile: nextProfile, active: false });
  assert.equal(second.disconnected, true);
  assert.equal(h.observers.length, 2, 'An inactive retained screen must not subscribe to scrolling');
  assert.equal(compact(tree), false);
  h.setPresentation('mobile');
  assert.equal(h.render({ profile: nextProfile }), null);
  assert.equal(h.observers.length, 2, 'MOBILE keeps its existing header without a desktop observer');
});

test('identity navigation is absent from the expanded toolbar and returns with the same actions and density only when compact', () => {
  const h = harness();
  const navigation = React.createElement('button', { 'aria-pressed': true }, 'Catalogue');
  const actions = React.createElement('button', {}, 'Profile options');
  const density = React.createElement('input', { type: 'range', 'aria-label': 'Projects per row' });
  const props = { navigationWhenCompact: true, navigation, actions, children: density };
  const assertRetained = tree => {
    assert.equal(withClass(tree, 'desktop-profile-header-actions').props.children, actions);
    assert.equal(nodes(tree).filter(node => node.props['aria-label'] === 'Projects per row').length, 1);
  };
  let tree = h.render(props);
  assert.equal(withClass(tree, 'desktop-profile-views'), undefined, 'Identity owns the one expanded navigation group');
  assertRetained(tree);
  h.observers[0].emit(-1);
  tree = h.render(props);
  assert.equal(withClass(tree, 'desktop-profile-views').props.children, navigation);
  assertRetained(tree);
  h.observers[0].emit(60);
  tree = h.render(props);
  assert.equal(withClass(tree, 'desktop-profile-views'), undefined);
  assertRetained(tree);
  h.setPresentation('mobile');
  assert.equal(h.render(props), null, 'MOBILE never mounts the desktop navigation or observer');
  assert.equal(h.observers[0].disconnected, true);
});

test('expanded density has no empty toolbar row and reports when sticky navigation takes over', () => {
  const h = harness(), changes = [];
  const props = { navigationWhenCompact: true,
    navigation: React.createElement('button', {}, 'Catalogue'),
    children: React.createElement('input', { type: 'range', 'aria-label': 'Projects per row' }),
    onCompactChange: value => changes.push(value) };
  let tree = h.render(props);
  assert.equal(withClass(tree, 'desktop-profile-header-row'), undefined, 'The expanded header reserves no empty menu/navigation band');
  assert.equal(nodes(tree).filter(node => node.props['aria-label'] === 'Projects per row').length, 1);
  assert.equal(changes.at(-1), false);
  h.observers[0].emit(-1);
  tree = h.render(props);
  assert.ok(withClass(tree, 'desktop-profile-header-row'));
  assert.equal(withClass(tree, 'desktop-profile-views').props.children, props.navigation);
  assert.equal(changes.at(-1), true);
  h.observers[0].emit(60);
  tree = h.render(props);
  assert.equal(withClass(tree, 'desktop-profile-header-row'), undefined);
  assert.deepEqual(changes, [false, true, false]);
  h.setPresentation('mobile');
  assert.equal(h.render(props), null);
});

test('compact leading Back precedes identity and tabs without replacing trailing actions or callbacks', () => {
  const h=harness({markerTop:-10}),calls=[];
  const back=React.createElement('button',{'aria-label':'Back',onClick:()=>calls.push('back')});
  const actions=React.createElement('button',{'aria-label':'Options',onClick:()=>calls.push('options')});
  const tree=h.render({leadingActions:back,actions,navigation:React.createElement('button',{},'Catalogue')});
  assert.equal(compact(tree),true);
  const row=withClass(tree,'desktop-profile-header-row');
  assert.equal(React.Children.toArray(row.props.children)[0].props.className,'desktop-profile-header-leading-actions');
  assert.equal(withClass(tree,'desktop-profile-header-leading-actions').props.children,back);
  assert.equal(withClass(tree,'desktop-profile-header-actions').props.children,actions);
  back.props.onClick(); actions.props.onClick(); assert.deepEqual(calls,['back','options']);
  h.setPresentation('mobile'); assert.equal(h.render({leadingActions:back,actions}),null);
});

test('without an element scrollport, intersection observation uses the viewport boundary', () => {
  const h = harness({ scrollRoot: false, markerTop: -1 });
  assert.equal(compact(h.render()), true);
  assert.equal(h.observers[0].options.root, null);
  h.observers[0].emit(1, null);
  assert.equal(compact(h.render()), false);
  h.cleanup();
  assert.equal(h.observers[0].disconnected, true);
});

test('the observer fallback coalesces scroll measurements and cleans up scroll, resize and pending frames', () => {
  const h = harness({ observer: false });
  assert.equal(compact(h.render()), false);
  assert.equal(h.page.listeners.get('scroll').options.passive, true);
  assert.ok(h.window.listeners.has('resize'));
  h.marker.top = -30;
  h.page.listeners.get('scroll').callback();
  h.page.listeners.get('scroll').callback();
  assert.equal(h.frames.size, 1);
  h.flushFrames();
  assert.equal(compact(h.render()), true);
  h.marker.top = 60;
  h.window.listeners.get('resize').callback();
  h.flushFrames();
  assert.equal(compact(h.render()), false);
  h.page.listeners.get('scroll').callback();
  assert.equal(h.frames.size, 1);
  h.cleanup();
  assert.equal(h.page.listeners.size, 0);
  assert.equal(h.window.listeners.size, 0);
  assert.equal(h.frames.size, 0);
});
