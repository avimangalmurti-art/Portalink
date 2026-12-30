import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import postcss from 'postcss';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => React.isValidElement(node) ? React.Children.toArray(node.props.children).map(text).join('') : String(node ?? '');

function fixture(initial = {}) {
  const slots = [], effects = [], frames = new Map(), elements = new Map(), calls = [];
  let cursor = 0, dirty = true, tree, frame = 0, parentCloses = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const document = { listeners: new Map(), activeElement: null,
    addEventListener(name, run, capture = false) { const entries = this.listeners.get(name) ?? []; entries.push({ run, capture }); this.listeners.set(name, entries); },
    removeEventListener(name, run) { this.listeners.set(name, (this.listeners.get(name) ?? []).filter(entry => entry.run !== run)); },
    querySelector: () => null,
  };
  class Element {
    constructor(type, props = {}) { this.type = type; this.props = props; this.children = []; this.listeners = new Map(); this.isConnected = true; this.parent = null; this.tabIndex = props.tabIndex ?? (type === 'button' ? 0 : -1); }
    contains(node) { return node === this || this.children.some(child => child.contains(node)); }
    closest(selector) { if (selector === '[role="menu"]') return this.props.role === 'menu' ? this : this.parent?.closest(selector) ?? null; return null; }
    matches(selector) { return selector.includes(':disabled') && Boolean(this.props.disabled); }
    getClientRects() { return this.isConnected ? [{}] : []; }
    querySelectorAll(selector) { return this.children.flatMap(child => [child, ...child.querySelectorAll(selector)]).filter(child => selector.startsWith('[role=') ? child.props.role === 'menuitem' : child.type === 'button' || child.props.tabIndex !== undefined); }
    addEventListener(name, run) { const entries = this.listeners.get(name) ?? []; entries.push(run); this.listeners.set(name, entries); }
    removeEventListener(name, run) { this.listeners.set(name, (this.listeners.get(name) ?? []).filter(entry => entry !== run)); }
    focus(options) { assert.equal(options?.preventScroll, true); document.activeElement = this; for (const { run } of document.listeners.get('focusin') ?? []) run({ target: this }); }
  }
  document.body = new Element('body'); document.activeElement = document.body;
  const parent = new Element('section', { role: 'dialog', tabIndex: -1 });
  const react = { ...React,
    useRef(value) { return slots[cursor++] ??= { current: value }; },
    useId() { cursor++; return 'owner-page-actions'; },
    useState(value) { const index = cursor++; if (!(index in slots)) slots[index] = { value: typeof value === 'function' ? value() : value };
      return [slots[index].value, update => { const next = typeof update === 'function' ? update(slots[index].value) : update;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; } }]; },
    useEffect(run, deps) { const index = cursor++, previous = slots[index]; if (!same(previous?.deps, deps)) {
      const current = slots[index] = { deps }; effects.push(() => { previous?.cleanup?.(); current.cleanup = run(); });
    } },
  };
  const window = { listeners: [], addEventListener(name, run) { if (name === 'keydown') this.listeners.push(run); },
    removeEventListener(name, run) { if (name === 'keydown') this.listeners = this.listeners.filter(entry => entry !== run); } };
  const globals = { document, window, HTMLElement: Element, Element, getComputedStyle: () => ({ visibility: 'visible' }),
    requestAnimationFrame: run => { frames.set(++frame, run); return frame; }, cancelAnimationFrame: id => frames.delete(id) };
  const modal = sourceModule('src/hooks/useModalFocus.ts', { react }, globals);
  const menu = sourceModule('src/hooks/useMenuFocus.ts', { react, 'react-dom': { flushSync: run => { run(); render(); } } }, globals);
  const { OpenedPageOwnerMenu } = sourceModule('src/features/media-interactions/OpenedPageOwnerMenu.tsx', {
    react, 'react-dom': { flushSync: run => { run(); render(); } }, 'lucide-react': { MoreHorizontalIcon: 'more' }, '../../components/ui/InterfaceIcon': { InterfaceIcon: 'icon' },
    '../../hooks/useMenuFocus': menu, '../../hooks/useModalFocus': modal, './opened-page-owner-menu.css': {},
  }, globals);
  const props = { scope: 'account:project:image:0', actions: [
    { id: 'citation', label: 'Copy citation', onAction: () => calls.push('citation') },
    { id: 'disabled', label: 'Unavailable', disabled: true, onAction: () => calls.push('disabled') },
    { id: 'other', label: 'Other existing action', onAction: () => calls.push('other') },
  ], ...initial };
  function build(node, path = 'root', owner = parent) {
    if (!React.isValidElement(node)) return null;
    let element = elements.get(path); if (!element) elements.set(path, element = new Element(node.type, node.props));
    element.props = node.props; element.isConnected = true; element.parent = owner; element.tabIndex = node.props.tabIndex ?? (node.type === 'button' ? 0 : -1);
    element.children = React.Children.toArray(node.props.children).map((child, i) => build(child, `${path}.${i}`, element)).filter(Boolean);
    if (node.ref && typeof node.ref === 'object') node.ref.current = element;
    return element;
  }
  function render(patch) {
    if (patch) Object.assign(props, patch);
    for (let attempt = 0; attempt < 15; attempt++) {
      cursor = 0; dirty = false; tree = OpenedPageOwnerMenu(props); elements.forEach(element => { element.isConnected = false; });
      parent.children = [build(tree)].filter(Boolean); effects.splice(0).forEach(run => run());
      const queued = [...frames.values()]; frames.clear(); queued.forEach(run => run());
      if (!dirty) return tree;
    }
    assert.fail('Owner menu did not settle');
  }
  const find = role => nodes(tree).find(node => node.props.role === role);
  const triggerNode = () => nodes(tree).find(node => node.props['aria-haspopup'] === 'menu');
  const triggerElement = () => [...elements.values()].find(element => element.isConnected && element.props['aria-haspopup'] === 'menu');
  function key(key, target = document.activeElement, patch = {}) {
    const event = { key, target, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...patch };
    for (const run of [...window.listeners]) { run(event); if (event.stopped) break; }
    for (const { run, capture } of document.listeners.get('keydown') ?? []) if (capture) { run(event); if (event.stopped) break; }
    if (!event.stopped) for (let current = target; current && !event.stopped; current = current.parent) for (const run of current.listeners.get('keydown') ?? []) run(event);
    render(); return event;
  }
  function open() { triggerElement().focus({ preventScroll: true }); triggerNode().props.onClick(); return render(); }
  function outside(target = new Element('button')) { for (const { run } of document.listeners.get('pointerdown') ?? []) run({ target }); render(); }
  render();
  const releaseParent = modal.containModalFocus(parent, () => { parentCloses++; }, true);
  return { props, calls, document, elements, parent, render, open, key, outside, triggerNode, triggerElement, find,
    get tree() { return tree; }, get parentCloses() { return parentCloses; },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); releaseParent(); } };
}

test('owner More stays in the opened page and exposes native menu semantics without a tooltip or portal', () => {
  const h = fixture(); let trigger = h.triggerNode();
  assert.equal(trigger.props['aria-label'], 'More page actions'); assert.equal(trigger.props['aria-expanded'], false);
  assert.equal(trigger.props.title, undefined); assert.equal(trigger.props['data-opened-page-action'], 'more');
  const icon = nodes(trigger).find(node => node.type === 'icon'); assert.equal(icon.props.icon, 'more'); assert.equal(icon.props.keepColor, true);
  h.open(); trigger = h.triggerNode(); const menu = h.find('menu');
  assert.equal(trigger.props['aria-expanded'], true); assert.equal(trigger.props['aria-controls'], menu.props.id);
  assert.equal(menu.props['aria-label'], 'Page actions'); assert.equal(menu.props['aria-modal'], undefined);
  assert.equal(h.parent.contains(h.document.activeElement), true);
  assert.deepEqual(nodes(menu).filter(node => node.props.role === 'menuitem').map(text), ['Copy citation', 'Unavailable', 'Other existing action']);
  assert.equal(h.document.activeElement.props.children, 'Copy citation'); h.dispose();
});

test('Arrow and Home/End navigation wrap enabled menu items and modifier combinations remain untouched', () => {
  const h = fixture(); h.open();
  h.key('ArrowUp'); assert.equal(h.document.activeElement.props.children, 'Other existing action');
  h.key('ArrowDown'); assert.equal(h.document.activeElement.props.children, 'Copy citation');
  h.key('End'); assert.equal(h.document.activeElement.props.children, 'Other existing action');
  h.key('Home'); assert.equal(h.document.activeElement.props.children, 'Copy citation');
  assert.equal(h.key('ArrowDown', undefined, { ctrlKey: true }).defaultPrevented, false);
  assert.equal(h.document.activeElement.props.children, 'Copy citation');
  for (const key of ['ArrowLeft', 'ArrowRight']) {
    const event = { key, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    h.find('menu').props.onKeyDown(event); assert.equal(event.prevented, true); assert.equal(event.stopped, true, 'Menu keys cannot turn the page behind it');
  }
  h.dispose();
});

test('ArrowUp from the closed trigger opens at the final enabled action', () => {
  const h = fixture(); const event = { key: 'ArrowUp', preventDefault() { this.prevented = true; } };
  h.triggerNode().props.onKeyDown(event); h.render();
  assert.equal(event.prevented, true); assert.equal(h.document.activeElement.props.children, 'Other existing action'); h.dispose();
});

test('first Escape closes only the nested menu and returns focus without closing the page', () => {
  const h = fixture(); h.open(); const event = h.key('Escape');
  assert.equal(event.defaultPrevented, true); assert.equal(h.find('menu'), undefined); assert.equal(h.parentCloses, 0);
  assert.equal(h.document.activeElement, h.triggerElement()); h.key('Escape'); assert.equal(h.parentCloses, 1); h.dispose();
});

test('outside pointer dismissal and trigger toggle close without invoking an action', () => {
  const h = fixture(); h.open(); h.outside(); assert.equal(h.find('menu'), undefined); assert.deepEqual(h.calls, []);
  h.open(); h.outside(h.document.activeElement); assert.ok(h.find('menu'), 'Inside pointers retain the menu');
  h.triggerNode().props.onClick(); h.render(); assert.equal(h.find('menu'), undefined); assert.deepEqual(h.calls, []); h.dispose();
});

test('Tab and Shift+Tab dismiss the temporary menu before the page computes its own focus order', () => {
  const h = fixture();
  for (const shiftKey of [false, true]) {
    h.open(); h.key('Tab', undefined, { shiftKey });
    assert.equal(h.find('menu'), undefined); assert.equal(h.parentCloses, 0); assert.deepEqual(h.calls, []);
    assert.equal(h.document.activeElement, h.triggerElement());
  }
  h.dispose();
});

test('action invocation closes and restores its trigger before forwarding the exact canonical callback', async () => {
  let resolve; const flight = new Promise(done => { resolve = done; }); let h;
  const callback = () => { assert.equal(h.document.activeElement, h.triggerElement()); h.calls.push('async citation'); return flight; };
  h = fixture({ actions: [{ id: 'citation', label: 'Copy citation', onAction: callback }] }); h.open();
  nodes(h.tree).find(node => node.props.role === 'menuitem').props.onClick(); h.render();
  assert.equal(h.find('menu'), undefined); assert.deepEqual(h.calls, ['async citation']); resolve(); await flight; h.dispose();
});

test('disabled actions cannot dispatch and page/account scope changes close stale menus immediately', () => {
  const h = fixture(); h.open(); nodes(h.tree).find(node => node.props.disabled).props.onClick(); h.render();
  assert.deepEqual(h.calls, []); assert.ok(h.find('menu'));
  h.render({ scope: 'account:project:pdf:1' }); assert.equal(h.find('menu'), undefined);
  h.render({ scope: 'account:project:image:0' }); assert.equal(h.find('menu'), undefined, 'Returning never reopens a prior scope');
  h.open(); h.render({ actions: [] }); assert.equal(h.tree, null);
  h.render({ actions: [{ id: 'citation', label: 'Copy citation', onAction: () => h.calls.push('restored') }] }); assert.equal(h.find('menu'), undefined); h.dispose();
});

test('scoped styles retain a white 18px glyph, 36px round trigger and keyboard/touch menu rows', () => {
  const source = readFileSync(new URL('../src/features/media-interactions/opened-page-owner-menu.css', import.meta.url), 'utf8');
  const css = postcss.parse(source), rules = new Map(); css.walkRules(rule => rules.set(rule.selector, Object.fromEntries(rule.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]))));
  const trigger = rules.get('.opened-page-owner-menu-trigger.media-item-action');
  for (const dimension of ['width', 'height', 'min-width', 'min-height']) assert.equal(trigger[dimension], '36px');
  assert.equal(trigger.color, '#fff'); assert.equal(trigger['border-radius'], '50%');
  assert.equal(rules.get('.opened-page-owner-menu-trigger.media-item-action [data-interface-icon-frame][data-icon-size]')['--interface-icon-size'], '18px');
  assert.equal(rules.get('.opened-page-owner-menu > button')['min-height'], '44px');
  assert.ok(rules.has('.opened-page-owner-menu > button:focus-visible')); assert.ok(rules.has('.opened-page-owner-menu-trigger:focus-visible'));
  assert.equal(rules.get('.opened-page-owner-menu').position, 'absolute');
});
