import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const hoverQuery = '(hover: hover) and (pointer: fine)';
const reducedQuery = '(prefers-reduced-motion: reduce)';
const propertyNames = ['--entry-hover-x', '--entry-hover-y', '--entry-hover-width', '--entry-hover-height'];
const attributeName = name => 'data-' + name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());

class Events {
  listeners = new Map();
  addEventListener(name, callback, capture = false) { this.listeners.set(`${name}:${capture}`, callback); }
  removeEventListener(name, callback, capture = false) {
    const key = `${name}:${capture}`;
    if (this.listeners.get(key) === callback) this.listeners.delete(key);
  }
  emit(name, event = {}) {
    for (const capture of [true, false]) this.listeners.get(`${name}:${capture}`)?.({ target: this, ...event });
  }
}

class Element extends Events {
  children = [];
  parentElement = null;
  attributes = new Map();
  values = new Map();
  writes = [];
  rect = { left: 0, top: 0, width: 600, height: 60 };
  cssWidth = 600;
  cssHeight = 60;
  isConnected = true;
  focusVisible = false;
  disabled = false;
  paint = null;
  constructor(attributes = {}) {
    super();
    Object.entries(attributes).forEach(([name, value]) => this.attributes.set(name, value));
    this.dataset = new Proxy({}, {
      get: (_, name) => this.attributes.get(attributeName(name)),
      set: (_, name, value) => { this.attributes.set(attributeName(name), value); return true; },
      deleteProperty: (_, name) => { this.attributes.delete(attributeName(name)); return true; },
    });
    this.style = {
      setProperty: (name, value) => { this.values.set(name, value); this.writes.push([name, value]); },
      removeProperty: name => this.values.delete(name),
      getPropertyValue: name => this.values.get(name) ?? '',
    };
  }
  append(child) { this.children.push(child); child.parentElement = this; return child; }
  matches(selector) {
    return selector.split(',').some(part => {
      const value = part.trim();
      if (value === ':disabled') return this.disabled;
      if (value === ':focus-visible') return this.focusVisible;
      if (value.startsWith('.')) return (this.attributes.get('class') ?? '').split(/\s+/).includes(value.slice(1));
      const attribute = value.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      return attribute ? this.attributes.has(attribute[1]) && (attribute[2] === undefined || this.attributes.get(attribute[1]) === attribute[2]) : false;
    });
  }
  closest(selector) {
    for (let node = this; node; node = node.parentElement) if (node.matches(selector)) return node;
    return null;
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  getBoundingClientRect() { return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height }; }
  getClientRects() { return this.closest('[hidden], [inert], [aria-hidden="true"]') ? [] : [this.getBoundingClientRect()]; }
  get offsetWidth() { return this.cssWidth; }
  get offsetHeight() { return this.cssHeight; }
  focus() { assert.fail('Hover feedback must not move native focus'); }
}

function harness({ enabled = true, rootPresent = true, fine = true, reduced = false } = {}) {
  const root = new Element(), window = new Events(), document = new Events(), observers = [], mutations = [], frames = new Map();
  document.visibilityState = 'visible';
  window.localStorage = new Proxy({}, { get() { assert.fail('Hover feedback must not read or write saved appearance'); } });
  const media = new Map([[hoverQuery, Object.assign(new Events(), { matches: fine })], [reducedQuery, Object.assign(new Events(), { matches: reduced })]]);
  window.matchMedia = query => { assert.ok(media.has(query), query); return media.get(query); };
  const groups = [3, 6, 3].map((length, groupIndex) => {
    const host = root.append(new Element({ 'data-entry-hover-group': '' }));
    host.rows = Array.from({ length }, (_, rowIndex) => {
      const row = host.append(new Element({ 'data-entry-hover-row': '' }));
      row.rect = { left: groupIndex ? 620 : 0, top: (groupIndex === 0 ? 110 : groupIndex === 2 ? 380 : 0) + rowIndex * 60, width: 600, height: 60 };
      return row;
    });
    return host;
  });
  const rows = groups.flatMap(group => group.rows), ref = { current: rootPresent ? root : null };
  let pending, previousDeps, cleanup, nextFrame = 1;
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
    fire() { this.callback([]); }
  }
  class MutationObserver extends ResizeObserver {
    constructor(callback) { super(callback); observers.pop(); mutations.push(this); }
  }
  const computedStyle = (element, pseudo) => {
    if (!pseudo) return { width: `${element.cssWidth}px`, height: `${element.cssHeight}px` };
    if (element.paint) return element.paint;
    return {
      transform: `matrix(1, 0, 0, 1, ${parseFloat(element.values.get('--entry-hover-x')) || 0}, ${parseFloat(element.values.get('--entry-hover-y')) || 0})`,
      width: element.values.get('--entry-hover-width') ?? `${element.cssWidth - 12}px`,
      height: element.values.get('--entry-hover-height') ?? `${element.cssHeight - 8}px`,
    };
  };
  const { useEntryHover } = sourceModule('src/components/auth/useEntryHover.ts', {
    react: { useLayoutEffect(callback, deps) { pending = { callback, deps }; } },
  }, {
    window, document, Element, getComputedStyle: computedStyle, ResizeObserver, MutationObserver,
    requestAnimationFrame(callback) { const id = nextFrame++; frames.set(id, callback); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const render = (nextEnabled = enabled) => {
    enabled = nextEnabled; useEntryHover(ref, enabled);
    if (!previousDeps || pending.deps.some((value, index) => !Object.is(value, previousDeps[index]))) {
      cleanup?.(); previousDeps = pending.deps; cleanup = pending.callback();
    }
  };
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); };
  const dispose = () => { cleanup?.(); cleanup = undefined; previousDeps = undefined; };
  render();
  return {
    root, ref, window, document, groups, rows, observers, mutations, frames, media, render, flush, dispose,
    get active() { return rows.filter(row => row.dataset.entryHoverActive === 'true'); },
    pointer(group, row, pointerType = 'mouse') { group.emit('pointerover', { target: row, pointerType }); },
    focus(group, row, keyboard = true) { row.focusVisible = keyboard; group.emit('focusin', { target: row }); },
    mediaChange(query, matches) { const entry = media.get(query); entry.matches = matches; entry.emit('change'); },
  };
}

test('disabled presentation and missing roots install no hover work or saved-preference access', () => {
  for (const options of [{ enabled: false }, { rootPresent: false }]) {
    const h = harness(options);
    assert.equal(h.root.listeners.size, 0);
    assert.equal(h.observers.length, 0);
    assert.equal(h.mutations.length, 0);
    assert.ok(h.groups.every(group => group.listeners.size === 0));
    for (const query of h.media.values()) assert.equal(query.listeners.size, 0);
    assert.deepEqual(h.active, []); h.dispose();
  }
});

test('pointer moves one group highlight from its current painted location without moving rows', () => {
  const h = harness(), group = h.groups[0], [first, second] = group.rows;
  const geometry = h.rows.map(row => ({ ...row.rect }));
  h.pointer(group, first);
  assert.deepEqual(h.active, [first]);
  assert.equal(first.values.get('--entry-hover-y'), '0px');
  assert.equal(first.values.get('--entry-hover-width'), '588px');
  assert.equal(first.values.get('--entry-hover-height'), '52px');
  first.paint = { transform: 'matrix(1, 0, 0, 1, 0, 20)', width: '588px', height: '52px' };
  h.pointer(group, second);
  assert.deepEqual(h.active, [second]);
  assert.ok(second.writes.some(([name, value]) => name === '--entry-hover-y' && value === '-40px'), 'A quick retarget starts from the in-flight position, not the old row destination');
  assert.equal(second.values.get('--entry-hover-y'), '0px');
  assert.ok(!first.dataset.entryHoverSnap && !second.dataset.entryHoverSnap);
  assert.deepEqual(h.rows.map(row => row.rect), geometry, 'Only highlight properties change; row bounds remain untouched');
  group.emit('pointerleave'); assert.deepEqual(h.active, []); h.dispose();
});

test('groups stay independent and a newly entered group begins at its own target', () => {
  const h = harness(), account = h.groups[0], company = h.groups[1];
  h.pointer(account, account.rows[2]); account.emit('pointerleave');
  h.pointer(company, company.rows[4]);
  assert.deepEqual(h.active, [company.rows[4]]);
  assert.ok(company.rows[4].writes.filter(([name]) => name === '--entry-hover-y').every(([, value]) => value === '0px'), 'A cross-card move does not fly across the empty page');
  company.emit('pointercancel'); assert.deepEqual(h.active, []); h.dispose();
});

test('scaled layout and matrix3d in-flight positions retain the same local hover geometry', () => {
  const h = harness(), group = h.groups[0], [first, second] = group.rows;
  first.rect.width = second.rect.width = 750;
  first.rect.height = second.rect.height = 75;
  second.rect.top = first.rect.top + 75;
  h.pointer(group, first);
  first.paint = { transform: 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 8, 20, 0, 1)', width: '588px', height: '52px' };
  h.pointer(group, second);
  assert.deepEqual(h.active, [second]);
  assert.ok(second.writes.some(([name, value]) => name === '--entry-hover-x' && value === '8px'));
  assert.ok(second.writes.some(([name, value]) => name === '--entry-hover-y' && value === '-40px'));
  assert.equal(second.values.get('--entry-hover-width'), '588px');
  assert.equal(second.values.get('--entry-hover-height'), '52px');
  h.dispose();
});

test('keyboard focus wins over a stationary pointer and glides through a same-group handoff', () => {
  const h = harness(), account = h.groups[0], company = h.groups[1];
  h.pointer(company, company.rows[0]);
  h.focus(account, account.rows[0]);
  assert.deepEqual(h.active, [account.rows[0]]);
  account.emit('pointerleave'); assert.deepEqual(h.active, [account.rows[0]], 'Keyboard feedback survives pointer exit');
  account.emit('focusout', { target: account.rows[0], relatedTarget: account.rows[1] });
  h.focus(account, account.rows[1]);
  assert.deepEqual(h.active, [account.rows[1]]);
  assert.ok(account.rows[1].writes.some(([name, value]) => name === '--entry-hover-y' && value === '-60px'), 'Focus transfer does not clear the origin before the next row receives focus');
  account.emit('focusout', { target: account.rows[1], relatedTarget: company.rows[0] });
  h.focus(company, company.rows[0]);
  assert.deepEqual(h.active, [company.rows[0]]);
  company.emit('focusout', { target: company.rows[0], relatedTarget: null });
  assert.deepEqual(h.active, []); h.dispose();
});

test('touch, coarse pointers and unavailable controls cannot acquire hover feedback', () => {
  const h = harness(), group = h.groups[0], [first, second, third] = group.rows;
  h.pointer(group, first, 'touch'); assert.deepEqual(h.active, []);
  first.disabled = true; h.pointer(group, first); assert.deepEqual(h.active, []);
  second.attributes.set('aria-disabled', 'true'); h.pointer(group, second); assert.deepEqual(h.active, []);
  third.attributes.set('inert', ''); h.pointer(group, third); assert.deepEqual(h.active, []);
  third.attributes.delete('inert'); h.pointer(group, third); assert.deepEqual(h.active, [third]);
  h.mediaChange(hoverQuery, false); assert.deepEqual(h.active, []);
  h.pointer(group, third); assert.deepEqual(h.active, []);
  h.focus(group, third); assert.deepEqual(h.active, [third], 'Coarse-pointer devices retain keyboard feedback');
  group.emit('focusout', { target: third });
  h.focus(group, third, false); assert.deepEqual(h.active, [], 'Pointer focus alone does not leave a persistent hover state');
  h.dispose();
});

test('layout, disclosure and reduced-motion changes remeasure without an animated handoff', () => {
  const h = harness(), group = h.groups[2], row = group.rows[0];
  h.pointer(group, row);
  row.cssWidth = row.rect.width = 1220; row.cssHeight = row.rect.height = 72;
  h.root.emit('toggle', { target: row }); h.flush();
  assert.equal(row.values.get('--entry-hover-width'), '1208px');
  assert.equal(row.values.get('--entry-hover-height'), '64px');
  assert.deepEqual(h.active, [row]);
  h.observers[0].fire(); h.flush();
  h.mediaChange(reducedQuery, true); h.flush();
  const next = group.rows[1]; next.writes.length = 0;
  h.pointer(group, next);
  assert.deepEqual(h.active, [next]);
  assert.ok(next.writes.filter(([name]) => name === '--entry-hover-y').every(([, value]) => value === '0px'), 'Reduced motion jumps directly to the destination');
  assert.equal(h.observers[0].targets.length, 16, 'The root, all groups and all rows are measured');
  h.dispose();
});

test('hidden or blurred screens clear feedback, and disable/unmount removes all observers, listeners and properties', () => {
  const h = harness(), group = h.groups[0], row = group.rows[0];
  h.pointer(group, row); h.window.emit('blur'); assert.deepEqual(h.active, []);
  h.pointer(group, row); h.document.visibilityState = 'hidden'; h.document.emit('visibilitychange'); assert.deepEqual(h.active, []);
  h.document.visibilityState = 'visible'; h.document.emit('visibilitychange'); h.flush();
  h.pointer(group, row); h.root.attributes.set('inert', ''); h.mutations[0].fire(); h.flush(); assert.deepEqual(h.active, []);
  h.root.attributes.delete('inert'); h.pointer(group, row); h.root.emit('scroll');
  assert.ok(h.frames.size > 0);
  const resize = h.observers[0], mutation = h.mutations[0];
  h.render(false);
  assert.equal(h.frames.size, 0);
  assert.ok(resize.disconnected && mutation.disconnected);
  for (const target of [h.root, h.window, h.document, ...h.groups, ...h.media.values()]) assert.equal(target.listeners.size, 0);
  for (const item of h.rows) {
    assert.ok(!item.dataset.entryHoverActive && !item.dataset.entryHoverSnap);
    for (const property of propertyNames) assert.equal(item.values.has(property), false);
  }
  resize.fire(); mutation.fire(); h.flush(); assert.deepEqual(h.active, []);
  h.render(true); h.pointer(group, row); assert.deepEqual(h.active, [row]);
  h.dispose(); assert.deepEqual(h.active, []);
});
