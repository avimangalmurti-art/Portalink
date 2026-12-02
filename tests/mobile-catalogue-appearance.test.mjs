import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node) ? text(node.props.children) : typeof node === 'string' ? node : '';
const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const events = () => ({ listeners: new Map(), addEventListener(type, callback) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(callback); }, removeEventListener(type, callback) { this.listeners.get(type)?.delete(callback); if (!this.listeners.get(type)?.size) this.listeners.delete(type); }, emit(type, event = {}) { for (const callback of [...this.listeners.get(type) ?? []]) callback(event); } });

// Real component + AppearanceSwitch + ModalPortal + useModalFocus lifecycle.
// Only the DOM/visual viewport, React hook host and createPortal transport are
// synthetic. These tests do not establish physical-device paint or geometry.
function fixture(initial = {}) {
  const slots = [], dom = new Map(), observers = [], calls = [], focus = [], portals = [];
  const state = { theme: 'light', highContrast: false, active: true, scope: 'creator', presentation: 'mobile', ...initial };
  const anchor = { left: 350, right: 394, top: 48, bottom: 92, width: 44, height: 44 };
  let cursor = 0, dirty = false, pendingLayout = [], pendingPassive = [], tree;
  const document = { ...events(), activeElement: null };
  class Element {
    constructor(type = 'div') { this.type = type; this.props = {}; this.style = {}; this.children = []; this.parentElement = null; this.isConnected = true; this.inert = false; this.scrollTop = 0; this.scrollHeight = 290; this.clientHeight = 290; this.offsetHeight = 290; }
    get offsetWidth() { return parseFloat(this.style.width) || 280; }
    get tabIndex() { return this.props.tabIndex ?? (this.type === 'button' ? 0 : -1); }
    getBoundingClientRect() { return this.props['aria-label'] === 'Catalogue appearance' ? { ...anchor } : { left: 100, right: 380, top: 100, bottom: 390, width: 280, height: 290 }; }
    contains(target) { for (let node = target; node; node = node.parentElement) if (node === this) return true; return false; }
    matches(selector) { if (selector === ':disabled') return this.props.disabled === true; if (selector === '[data-presentation="mobile"]') return this.props['data-presentation'] === 'mobile'; return false; }
    closest(selector) {
      for (let node = this; node; node = node.parentElement) {
        if (selector === '.codex-shell' && node.props.className === 'codex-shell') return node;
        if ((selector.startsWith(':is(') || selector.includes('[role="dialog"]')) && node.props.role === 'dialog' && node.props['aria-modal'] === 'true') return node;
        if (selector.includes('[hidden]') && (node.props.hidden || node.inert || node.props['aria-hidden'] === true || node.props['aria-hidden'] === 'true' || selector.includes('.screen-exit') && node.props.className?.includes('screen-exit'))) return node;
      }
      return null;
    }
    getClientRects() { return this.isConnected && !this.closest('[hidden], [inert], [aria-hidden="true"]') ? [{}] : []; }
    querySelectorAll() { return this.children.flatMap(child => [...(child.type === 'button' ? [child] : []), ...child.querySelectorAll()]); }
    focus(settings) {
      if (!this.isConnected || this.props.disabled || this.closest('[hidden], [inert], [aria-hidden="true"]')) return;
      document.activeElement = this; focus.push({ element: this, settings }); document.emit('focusin', { target: this });
    }
  }
  const body = new Element('body'), shell = new Element(); shell.props = { className: 'codex-shell', 'data-presentation': 'mobile' }; shell.parentElement = body;
  const appShell = new Element(); appShell.props.className = 'app-shell'; appShell.parentElement = shell;
  document.body = body; document.activeElement = body; document.querySelector = selector => selector === '.app-shell' ? appShell : null;
  const viewport = { ...events(), width: 420, height: 912, offsetTop: 0, offsetLeft: 0, scale: 1 };
  const window = { ...events(), visualViewport: viewport, innerWidth: 420, innerHeight: 912 };
  const queueEffect = (queue, callback, dependencies) => {
    const index = cursor++, previous = slots[index];
    if (!same(previous?.dependencies, dependencies)) { const slot = slots[index] = { dependencies }; queue.push(() => { previous?.cleanup?.(); slot.cleanup = callback(); }); }
  };
  const react = { ...React,
    useState(initialValue) { const index = cursor++, slot = slots[index] ??= { value: typeof initialValue === 'function' ? initialValue() : initialValue }; return [slot.value, next => { const value = typeof next === 'function' ? next(slot.value) : next; if (!Object.is(value, slot.value)) { slot.value = value; dirty = true; } }]; },
    useRef(initialValue) { return slots[cursor++] ??= { current: initialValue }; },
    useId() { const index = cursor++; return (slots[index] ??= { value: `appearance-${index}` }).value; },
    useMemo(create, dependencies) { const index = cursor++; if (!same(slots[index]?.dependencies, dependencies)) slots[index] = { dependencies, value: create() }; return slots[index].value; },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    useLayoutEffect(callback, dependencies) { queueEffect(pendingLayout, callback, dependencies); },
    useEffect(callback, dependencies) { queueEffect(pendingPassive, callback, dependencies); },
  };
  const globals = { document, window, HTMLElement: Element, Node: Element, getComputedStyle: node => { let visibility = 'visible'; for (let current = node; current; current = current.parentElement) if (current.style.visibility === 'hidden') visibility = 'hidden'; return { visibility, overflowY: 'visible' }; },
    ResizeObserver: class { constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); } observe(target) { this.targets.push(target); } disconnect() { this.disconnected = true; } } };
  const focusHook = sourceModule('src/hooks/useModalFocus.ts', { react }, globals);
  const appearanceSwitch = sourceModule('src/components/ui/AppearanceSwitch.tsx', { react });
  const portal = sourceModule('src/components/ui/ModalPortal.tsx', { react, 'react-dom': { createPortal(children, target) { portals.push(target); return React.createElement('test-portal', { target }, children); } } }, globals);
  const { MobileCatalogueAppearance } = sourceModule('src/visitor/MobileCatalogueAppearance.tsx', {
    react, 'lucide-react': new Proxy({}, { get: (_, key) => key }), '../components/ui/AppearanceSwitch': appearanceSwitch,
    '../components/ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' }, '../components/ui/ModalPortal': portal,
    '../hooks/useModalFocus': focusHook, '../presentation/usePresentation': { usePresentation: () => state.presentation },
    '../utils/anchoredMenu': sourceModule('src/utils/anchoredMenu.ts'), './mobile/catalogue-appearance.css': {},
  }, globals);
  const props = { onThemeChange: value => { calls.push(['theme', value]); state.theme = value; }, onHighContrastChange: value => { calls.push(['contrast', value]); state.highContrast = value; } };
  function mount(node, parent, path, mounted) {
    if (!React.isValidElement(node)) return;
    if (node.type === React.Fragment) { React.Children.toArray(node.props.children).forEach((child, index) => mount(child, parent, `${path}.${index}`, mounted)); return; }
    if (typeof node.type === 'function') { mount(node.type(node.props), parent, `${path}.component`, mounted); return; }
    const key = `${path}:${node.type}:${node.key ?? ''}`;
    const element = dom.get(key) ?? new Element(node.type); dom.set(key, element); mounted.add(element);
    element.props = node.props; element.style = { ...node.props.style }; element.parentElement = node.type === 'test-portal' ? node.props.target : parent;
    element.children = []; element.isConnected = true; parent.children.push(element);
    if (node.ref && typeof node.ref === 'object') node.ref.current = element;
    React.Children.toArray(node.props.children).forEach((child, index) => mount(child, element, `${key}.${index}`, mounted));
  }
  function render() {
    for (let turn = 0; turn < 20; turn++) {
      cursor = 0; dirty = false; pendingLayout = []; pendingPassive = [];
      tree = MobileCatalogueAppearance({ ...props, ...state });
      const mounted = new Set(); for (const element of dom.values()) element.isConnected = false;
      appShell.children = []; mount(tree, appShell, 'root', mounted);
      if (!document.activeElement?.isConnected) document.activeElement = body;
      pendingLayout.forEach(effect => effect()); pendingPassive.forEach(effect => effect());
      if (!dirty) return tree;
    }
    assert.fail('Appearance failed to settle');
  }
  const current = () => [...dom.values()].filter(element => element.isConnected);
  const button = label => current().find(element => element.type === 'button' && (element.props['aria-label'] === label || text(element.props.children) === label));
  const dialog = () => current().find(element => element.props.role === 'dialog');
  render();
  return { state, calls, focus, observers, document, window, viewport, anchor, appShell, body, current, button, dialog, render,
    get tree() { return tree; }, get portals() { return portals; },
    open() { const trigger = button('Catalogue appearance'); trigger.focus({ preventScroll: true }); trigger.props.onClick(); render(); return dialog(); },
    key(key, shiftKey = false) { const event = { key, shiftKey, target: document.activeElement, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } }; document.emit('keydown', event); render(); return event; },
    dispose() { for (const element of dom.values()) element.isConnected = false; document.activeElement = body; slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('one named trigger opens an anchored themed dialog with current controlled values in both modes', () => {
  for (const theme of ['light', 'dark']) for (const highContrast of [false, true]) {
    const h = fixture({ theme, highContrast });
    assert.equal(h.dialog(), undefined);
    const trigger = h.button('Catalogue appearance'); assert.equal(trigger.props['aria-haspopup'], 'dialog'); assert.equal(trigger.props['aria-expanded'], false);
    const dialog = h.open(); assert.ok(dialog); assert.equal(dialog.props['aria-modal'], 'true');
    assert.equal(trigger.props['aria-expanded'], true); assert.equal(trigger.props['aria-controls'], dialog.props.id);
    assert.equal(h.current().find(node => node.props.id === dialog.props['aria-labelledby']).props.children, 'Appearance');
    assert.equal(h.button('Light').props['aria-pressed'], theme === 'light'); assert.equal(h.button('Dark').props['aria-pressed'], theme === 'dark');
    assert.equal(h.button('High Contrast').props.role, 'switch'); assert.equal(h.button('High Contrast').props['aria-checked'], highContrast);
    assert.ok(h.portals.every(target => target === h.appShell), 'The actual ModalPortal uses the themed application host');
    assert.ok(Number.isFinite(dialog.style.left) && Number.isFinite(dialog.style.top));
    assert.deepEqual(h.calls, []); h.dispose();
  }
});

test('theme and contrast callbacks update selected controls while the same popup remains open', () => {
  const h = fixture(); h.open();
  const dialog = h.dialog(), observations = h.observers.length, focuses = h.focus.length;
  h.button('Dark').props.onClick(); h.render();
  assert.equal(h.dialog(), dialog); assert.equal(h.button('Dark').props['aria-pressed'], true); assert.equal(h.button('Light').props['aria-pressed'], false);
  h.button('High Contrast').props.onClick(); h.render(); assert.equal(h.button('High Contrast').props['aria-checked'], true);
  h.button('High Contrast').props.onClick(); h.render(); assert.equal(h.button('High Contrast').props['aria-checked'], false);
  assert.deepEqual(h.calls, [['theme', 'dark'], ['contrast', true], ['contrast', false]]);
  assert.equal(h.observers.length, observations); assert.equal(h.focus.length, focuses, 'Changing appearance cannot reset keyboard focus');
  h.button('Close appearance').props.onClick(); h.render(); assert.equal(h.dialog(), undefined);
  h.open(); assert.equal(h.button('Dark').props['aria-pressed'], true); assert.equal(h.button('High Contrast').props['aria-checked'], false); h.dispose();
});

test('Close, Escape, outside pointer and trigger dismissal restore the opener and release all listeners', () => {
  for (const method of ['close', 'escape', 'outside', 'trigger']) {
    const h = fixture(); h.open();
    const trigger = h.button('Catalogue appearance');
    if (method === 'close') h.button('Close appearance').props.onClick();
    if (method === 'escape') { const event = h.key('Escape'); assert.equal(event.defaultPrevented, true); assert.equal(event.stopped, true); }
    if (method === 'outside') h.document.emit('pointerdown', { target: h.body });
    if (method === 'trigger') trigger.props.onClick();
    h.render();
    assert.equal(h.dialog(), undefined); assert.equal(h.document.activeElement, trigger);
    assert.equal(trigger.props['aria-expanded'], false);
    assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0); assert.equal(h.viewport.listeners.size, 0);
    assert.ok(h.observers.every(observer => observer.disconnected)); h.dispose();
  }
});

test('inside pointer does not dismiss and keyboard focus remains contained until Escape', () => {
  const h = fixture(), dialog = h.open();
  h.document.emit('pointerdown', { target: h.button('Dark') }); h.render(); assert.equal(h.dialog(), dialog);
  assert.equal(h.document.activeElement, dialog);
  assert.equal(h.key('Tab').defaultPrevented, true); assert.equal(h.document.activeElement, h.button('Close appearance'));
  assert.equal(h.key('Tab', true).defaultPrevented, true); assert.equal(h.document.activeElement, h.button('High Contrast'));
  assert.equal(h.key('Tab').defaultPrevented, true); assert.equal(h.document.activeElement, h.button('Close appearance'));
  h.body.focus({ preventScroll: true }); assert.equal(dialog.contains(h.document.activeElement), true, 'Focus cannot escape the active modal');
  h.key('Escape'); assert.equal(h.document.activeElement, h.button('Catalogue appearance')); h.dispose();
});

test('creator scope, inactive screens and presentation changes close without resurrecting old state or focus', () => {
  for (const change of ['scope', 'active', 'presentation']) {
    const h = fixture(); h.open(); const oldTrigger = h.button('Catalogue appearance'), before = h.focus.length;
    if (change === 'scope') h.state.scope = 'other-creator';
    if (change === 'active') h.state.active = false;
    if (change === 'presentation') h.state.presentation = 'web';
    h.render(); assert.equal(h.dialog(), undefined);
    assert.equal(h.focus.slice(before).some(entry => entry.element === oldTrigger), false, 'A hidden, disconnected or disabled opener must not receive focus');
    assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0); assert.equal(h.viewport.listeners.size, 0);
    h.state.scope = 'creator'; h.state.active = true; h.state.presentation = 'mobile'; h.render();
    assert.equal(h.dialog(), undefined); assert.equal(h.button('Catalogue appearance').props['aria-expanded'], false);
    h.open(); assert.ok(h.dialog()); h.dispose();
  }
});

test('visual viewport resize and scroll keep placement bounded, then an offscreen or inert anchor closes', () => {
  for (const boundary of ['offscreen', 'inert']) {
    const h = fixture(); h.open();
    h.viewport.width = 260; h.viewport.height = 380; h.viewport.offsetLeft = 10; h.viewport.offsetTop = 20;
    Object.assign(h.anchor, { left: 208, right: 252, top: 60, bottom: 104 });
    h.viewport.emit('resize'); h.render();
    const style = h.dialog().style;
    assert.ok(style.left >= 18); assert.ok(style.top >= 28); assert.ok(style.left + style.width <= 262);
    assert.ok(style.maxHeight <= 364); assert.ok(style.width <= 244);
    h.viewport.emit('scroll'); h.window.emit('resize'); h.window.emit('scroll'); h.render(); assert.ok(h.dialog());
    if (boundary === 'offscreen') Object.assign(h.anchor, { top: 800, bottom: 844 });
    else h.button('Catalogue appearance').inert = true;
    h.window.emit('scroll'); h.render(); assert.equal(h.dialog(), undefined);
    assert.equal(h.window.listeners.size, 0); assert.equal(h.viewport.listeners.size, 0); h.dispose();
  }
});

test('desktop and inactive first entry cannot open or leak a modal; unmount releases active observers and focus traps', () => {
  const web = fixture({ presentation: 'web' }); assert.equal(web.tree, null); assert.equal(web.document.listeners.size, 0); web.dispose();
  const inactive = fixture({ active: false }); assert.equal(inactive.button('Catalogue appearance').props.disabled, true); assert.equal(inactive.dialog(), undefined); inactive.dispose();
  const h = fixture(); h.open(); assert.ok(h.document.listeners.size); h.dispose();
  assert.equal(h.document.listeners.size, 0); assert.equal(h.window.listeners.size, 0); assert.equal(h.viewport.listeners.size, 0);
  assert.ok(h.observers.every(observer => observer.disconnected));
});
