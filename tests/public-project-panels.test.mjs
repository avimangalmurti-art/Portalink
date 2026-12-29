import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const { PANEL_LAYOUT_RESET_EVENT } = sourceModule('src/utils/panelLayoutDefaults.ts');

/** Actual public provider and actual responsive hook, with only React/DOM hosting controlled. */
function fixture({ width = 1440, presentation = 'web', enabled = true, pathname = '/share/creator/c/portal/project-a', privateHook = false, includeMobile } = {}) {
  const slots = [], observers = [], listeners = new Map(), contexts = [];
  const state = { presentation, enabled, pathname };
  let cursor = 0, effects = [], dirty = true, mounted = true, value;
  const same = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
  const react = { ...React,
    createContext(initial) { const context = { current: initial, Provider: 'public-panels-provider' }; contexts.push(context); return context; },
    useContext: context => context.current,
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) {
        const slot = slots[index] = { value: typeof initial === 'function' ? initial() : initial };
        slot.set = next => { if (!mounted) return; const result = typeof next === 'function' ? next(slot.value) : next;
          if (!Object.is(result, slot.value)) { slot.value = result; dirty = true; } };
      }
      return [slots[index].value, slots[index].set];
    },
    useCallback(callback, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, callback }; return slots[index].callback; },
    useEffect(callback, deps) { const index = cursor++, previous = slots[index]; if (!same(previous?.deps, deps)) {
      const next = slots[index] = { deps };
      effects.push(() => { previous?.cleanup?.(); next.cleanup = callback(); });
    } },
  };
  const document = { documentElement: { clientWidth: width } };
  const window = {
    addEventListener(name, callback) { const group = listeners.get(name) ?? new Set(); group.add(callback); listeners.set(name, group); },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback); },
  };
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this); }
    observe(element) { this.element = element; }
    disconnect() { this.disconnected = true; }
  }
  const responsive = sourceModule('src/components/profile/useDesktopProjectPanels.ts', {
    react, '../../presentation/usePresentation': { usePresentation: () => state.presentation },
  }, { document, ResizeObserver });
  const publicModule = sourceModule('src/components/profile/PublicProjectPanels.tsx', {
    react, 'react-router-dom': { useLocation: () => ({ pathname: state.pathname }) },
    '../../utils/panelLayoutDefaults': { PANEL_LAYOUT_RESET_EVENT }, './useDesktopProjectPanels': responsive,
  }, { window });
  assert.equal(publicModule.usePublicProjectPanels(), null, 'A shared leaf remains usable outside a coordinated project provider');
  const render = (changes = {}) => {
    Object.assign(state, changes); dirty = true;
    for (let commits = 0; dirty && commits < 12; commits++) {
      cursor = 0; effects = []; dirty = false;
      if (privateHook) {
        const [collapsed, setCollapsed] = react.useState(false);
        const options = [state.enabled, state.pathname, collapsed, setCollapsed];
        if (includeMobile !== undefined) options.push(includeMobile);
        value = { ...responsive.useDesktopProjectPanels(...options), sidebarCollapsed: collapsed };
      } else {
        const tree = publicModule.PublicProjectPanelsProvider({ enabled: state.enabled, children: 'actual reader remains mounted' });
        assert.equal(tree.props.children, 'actual reader remains mounted');
        value = tree.props.value; contexts[0].current = value;
      }
      effects.forEach(effect => effect());
    }
    assert.equal(dirty, false, 'Provider effects settle without a render loop');
    return value;
  };
  return { render,
    get value() { return dirty || !value ? render() : value; },
    contextValue: () => publicModule.usePublicProjectPanels(),
    resize(next) { document.documentElement.clientWidth = next; for (const observer of observers) if (!observer.disconnected) observer.callback([{ contentRect: { width: next } }]); return render(); },
    reset() { for (const callback of [...(listeners.get(PANEL_LAYOUT_RESET_EVENT) ?? [])]) callback(); return render(); },
    listenerCount: () => [...listeners.values()].reduce((sum, group) => sum + group.size, 0), observers, document,
    dispose() { mounted = false; for (const slot of slots) slot?.cleanup?.(); },
  };
}
const flags = value => [value.sidebarOpen, value.indexOpen, value.detailsOpen];

test('the actual public provider defaults to open wide navigation/index and closed Details', () => {
  const h = fixture();
  try {
    assert.equal(h.value.enabled, true); assert.equal(h.value.overlay, false); assert.equal(h.value.activePanel, null);
    assert.equal(h.value.sidebarCollapsed, false); assert.deepEqual(flags(h.value), [true, true, false]);
    assert.equal(h.contextValue(), h.value);
    assert.equal(h.observers.length, 1); assert.equal(h.observers[0].element, h.document.documentElement);
    assert.equal(h.listenerCount(), 1);
  } finally { h.dispose(); }
});

test('wide choices survive narrow overlay toggles and restore at1101px without adopting overlay visibility', () => {
  const h = fixture();
  try {
    h.value.onSidebarToggle(); h.value.onIndexChange(false); h.value.onDetailsChange(true);
    assert.deepEqual(flags(h.value), [false, false, true]); assert.equal(h.value.sidebarCollapsed, true);
    h.resize(1100); assert.equal(h.value.overlay, true); assert.deepEqual(flags(h.value), [false, false, false]);
    h.value.onSidebarToggle(); assert.deepEqual(flags(h.value), [true, false, false]);
    h.value.onIndexChange(true); assert.deepEqual(flags(h.value), [false, true, false]);
    h.value.onDetailsChange(true); assert.deepEqual(flags(h.value), [false, false, true]);
    h.value.onIndexChange(false); assert.equal(h.value.activePanel, 'response', 'Closing another panel cannot dismiss the active one');
    h.value.onDetailsChange(false); assert.deepEqual(flags(h.value), [false, false, false]);
    h.resize(1101); assert.equal(h.value.overlay, false); assert.deepEqual(flags(h.value), [false, false, true]);
    assert.equal(h.value.sidebarCollapsed, true);
  } finally { h.dispose(); }
});

for (const [presentation, width] of [['web', 900], ['mobile', 420]]) {
  test(`${presentation} public projects permit one active overlay and keep the underlying wide defaults`, () => {
    const h = fixture({ presentation, width });
    try {
      assert.equal(h.value.overlay, true); assert.deepEqual(flags(h.value), [false, false, false]);
      for (const panel of ['sidebar', 'index', 'response']) {
        h.value.onPanelChange(panel);
        assert.equal(h.value.activePanel, panel); assert.equal(flags(h.value).filter(Boolean).length, 1);
      }
      h.value.onSidebarToggle(); assert.equal(h.value.activePanel, 'sidebar');
      h.value.onSidebarToggle(); assert.equal(h.value.activePanel, null);
      h.render({ presentation: 'web' }); h.resize(1440);
      assert.deepEqual(flags(h.value), [true, true, false]); assert.equal(h.value.sidebarCollapsed, false);
    } finally { h.dispose(); }
  });
}

test('project, Portal and catalogue route changes dismiss overlays while preserving public visit preferences', () => {
  const h = fixture();
  try {
    h.value.onSidebarCollapsedChange(true); h.value.onIndexChange(false); h.value.onDetailsChange(true); h.resize(420);
    for (const pathname of ['/share/creator/c/portal/project-b', '/share/creator/c/other/project-c']) {
      h.value.onDetailsChange(true); assert.equal(h.value.activePanel, 'response');
      h.render({ pathname }); assert.equal(h.value.activePanel, null); assert.deepEqual(flags(h.value), [false, false, false]);
    }
    h.value.onSidebarToggle(); h.render({ enabled: false, pathname: '/share/creator' });
    assert.equal(h.value.overlay, false); assert.equal(h.value.activePanel, null); assert.equal(h.value.sidebarCollapsed, true);
    h.value.onSidebarCollapsedChange(false); assert.equal(h.value.sidebarOpen, true, 'The catalogue still controls this visit’s same Sidebar preference');
    h.render({ enabled: true, pathname: '/share/creator/c/portal/project-a' });
    assert.equal(h.value.overlay, true); assert.equal(h.value.activePanel, null);
    h.resize(1440); assert.deepEqual(flags(h.value), [true, false, true]);
  } finally { h.dispose(); }
});

test('Reset restores the wide defaults, closes the current overlay and does not accumulate listeners', () => {
  const h = fixture();
  try {
    h.value.onSidebarToggle(); h.value.onIndexChange(false); h.value.onDetailsChange(true); h.resize(900);
    h.value.onDetailsChange(true); assert.equal(h.value.activePanel, 'response'); assert.equal(h.listenerCount(), 1);
    h.reset(); assert.equal(h.value.activePanel, null); assert.deepEqual(flags(h.value), [false, false, false]);
    assert.equal(h.value.sidebarCollapsed, false); assert.equal(h.listenerCount(), 1);
    h.resize(1440); assert.deepEqual(flags(h.value), [true, true, false]);
    h.value.onSidebarToggle(); h.value.onIndexChange(false); h.value.onDetailsChange(true); h.reset();
    assert.deepEqual(flags(h.value), [true, true, false]); assert.equal(h.listenerCount(), 1);
  } finally { h.dispose(); }
  assert.equal(h.listenerCount(), 0); assert.equal(h.observers.every(observer => observer.disconnected), true);
});

test('the shared responsive hook keeps its existing private MOBILE behavior unless includeMobile is explicitly enabled', () => {
  for (const includeMobile of [undefined, false, true]) {
    const h = fixture({ privateHook: true, includeMobile, presentation: 'mobile', width: 420 });
    try {
      assert.equal(h.value.overlay, includeMobile === true);
      if (includeMobile === true) {
        h.value.onSidebarToggle(); assert.equal(h.value.activePanel, 'sidebar'); assert.equal(h.value.sidebarCollapsed, false);
      } else {
        assert.equal(h.value.sidebarOpen, true); h.value.onSidebarToggle();
        assert.equal(h.value.sidebarCollapsed, true); assert.equal(h.value.activePanel, null);
      }
    } finally { h.dispose(); }
  }
  const web = fixture({ privateHook: true, width: 1100 });
  try {
    assert.equal(web.value.overlay, true); web.value.onSidebarToggle(); assert.equal(web.value.activePanel, 'sidebar');
    web.render({ pathname: 'next-private-project' }); assert.equal(web.value.activePanel, null);
    web.resize(1101); assert.equal(web.value.overlay, false);
    web.resize(1100); web.render({ enabled: false }); assert.equal(web.value.overlay, false);
  } finally { web.dispose(); }
});
