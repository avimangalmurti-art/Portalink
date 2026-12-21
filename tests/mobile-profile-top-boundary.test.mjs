import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function fixture(visitor = false, initial = {}) {
  const state = { mobile: true, active: true, public: false, shared: false, retained: false, hidden: false,
    inert: false, exit: false, pulling: false, preview: false, headerHidden: false, project: false,
    headerInert: false, headerAriaHidden: false, modal: false, scale: 1, windowTop: 0, documentTop: 0, ...initial };
  const writes = [], documentListeners = new Map(), frames = new Map();
  let frameId = 0;
  class Element {
    constructor() {
      this.isConnected = true;
      this.inert = false;
      this.dataset = {};
      this.attrs = new Map();
      this.listeners = new Map();
      this.values = new Map();
      this.offsetHeight = 44;
      this.style = { getPropertyValue: name => this.values.get(name) ?? '', getPropertyPriority: () => '',
        setProperty: (name, value) => this.values.set(name, value), removeProperty: name => this.values.delete(name) };
    }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    hasAttribute(name) { return this.attrs.has(name); }
    setAttribute(name, value) { this.attrs.set(name, value); }
    removeAttribute(name) { this.attrs.delete(name); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    removeEventListener(name, callback) { if (this.listeners.get(name) === callback) this.listeners.delete(name); }
    contains(node) { return node === this || node === this.firstElementChild; }
    getBoundingClientRect() { return { top: 0, bottom: this.offsetHeight, left: 0, right: 420, width: 420, height: this.offsetHeight }; }
  }
  const profile = new Element(), header = new Element(), shell = new Element(), layer = new Element();
  const details = new Element(), content = new Element(), identity = new Element(), avatar = new Element();
  const leading = new Element(), leadingContent = new Element(), tabs = new Element(), tabsContent = new Element();
  details.firstElementChild = content; leading.firstElementChild = leadingContent; tabs.firstElementChild = tabsContent;
  content.offsetHeight = 180; leadingContent.offsetHeight = 58; avatar.offsetHeight = 76;
  if (visitor) profile.setAttribute('data-mobile-visitor-header', '');
  profile.closest = selector => {
    if (selector === '.codex-shell[data-presentation="mobile"]') return state.mobile ? shell : null;
    if (selector === '.app-screen-layer.screen-active') return state.active ? layer : null;
    return state.hidden || state.inert || state.exit || (selector.includes('data-profile-pulling') && state.pulling) ? profile : null;
  };
  profile.querySelector = () => state.project ? {} : null;
  shell.matches = () => state.public || state.shared;
  layer.hasAttribute = name => name === 'data-mobile-screen-retained' && state.retained;
  header.closest = selector => selector === '[data-profile-page]' ? profile
    : state.hidden || state.inert || state.exit || state.pulling || state.headerInert || state.headerAriaHidden ? header : null;
  header.matches = () => state.headerHidden || state.preview;
  details.closest = selector => selector === '.profile-header-region' ? header : null;
  header.querySelector = selector => ({
    '[data-mobile-profile-leading-controls]': leading,
    '[data-mobile-profile-tabs-viewport]': tabs,
    '.profile-identity-main': identity,
  })[selector] ?? null;
  identity.querySelector = selector => selector === '.profile-identity-avatar' ? avatar : null;
  const document = {
    activeElement: null,
    scrollingElement: { get scrollTop() { return state.documentTop; } },
    querySelector: () => state.modal ? {} : null,
    addEventListener(name, callback, options) { documentListeners.set(name, { callback, options }); },
    removeEventListener(name, callback) { if (documentListeners.get(name)?.callback === callback) documentListeners.delete(name); },
  };
  const window = {
    listeners: new Map(),
    get scrollY() { return state.windowTop; },
    visualViewport: { get scale() { return state.scale; } },
    addEventListener(name, callback) { this.listeners.set(name, callback); },
    removeEventListener(name, callback) { if (this.listeners.get(name) === callback) this.listeners.delete(name); },
    scrollTo(options) { writes.push({ ...options }); state.windowTop = state.documentTop = options.top; },
  };
  const module = sourceModule('src/components/profile/observeMobileProfileHeader.ts', {}, {
    document, window, HTMLElement: Element, getComputedStyle: () => ({ top: '0px' }),
    requestAnimationFrame: callback => { const id = ++frameId; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
  });
  const cleanup = module.observeMobileProfileHeader(details);
  const callback = documentListeners.get('scrollend')?.callback;
  return { state, profile, header, shell, layer, details, document, window, writes, frames, documentListeners, cleanup,
    end(target = document) { callback?.({ target }); }, callback };
}

for (const visitor of [false, true]) {
  const branch = visitor ? 'visitor' : 'own';
  test(`${branch} profile repairs only a settled negative document offset and stops at zero`, () => {
    const h = fixture(visitor);
    assert.equal('mobileVisitorProfileCollapse' in h.header.dataset, visitor, 'Exercise the actual observer branch');
    assert.equal(h.documentListeners.size, 1);
    assert.equal(h.documentListeners.get('scrollend').options.passive, true);
    for (const top of [900, 120, 0, -0.5, -1]) {
      h.state.windowTop = h.state.documentTop = top;
      h.end();
    }
    assert.deepEqual(h.writes, [], 'Valid reading positions and fractional boundary noise remain untouched');
    h.state.windowTop = -60; h.state.documentTop = 0;
    h.window.listeners.get('scroll')?.({ target: h.document });
    assert.equal(h.writes.length, 0, 'An ordinary scroll event never repairs an ongoing gesture');
    const queued = h.frames.size;
    h.end(); h.end();
    assert.deepEqual(h.writes, [{ top: 0, behavior: 'instant' }]);
    assert.equal(h.frames.size, queued, 'The boundary repair adds no animation-frame or timer loop');
    h.state.documentTop = -2;
    h.end(); h.end();
    assert.equal(h.writes.length, 2, 'The document offset is also checked when window.scrollY is zero');
    h.cleanup();
  });

  test(`${branch} profile rechecks mobile, overview, activity, modal and zoom guards at scrollend`, () => {
    const guards = ['mobile', 'active', 'public', 'shared', 'retained', 'hidden', 'inert', 'exit', 'pulling', 'preview', 'headerHidden', 'headerInert', 'headerAriaHidden', 'project', 'modal', 'scale'];
    for (const guard of guards) {
      const h = fixture(visitor);
      h.state.windowTop = h.state.documentTop = -60;
      h.state[guard] = ['mobile', 'active'].includes(guard) ? false : guard === 'scale' ? 1.2 : true;
      h.end();
      assert.equal(h.writes.length, 0, `${guard} prevents scroll repair`);
      h.cleanup();
    }
    for (const node of ['profile', 'header', 'shell']) {
      const h = fixture(visitor);
      h.state.windowTop = -60; h[node].isConnected = false;
      h.end(); assert.equal(h.writes.length, 0, `Disconnected ${node} cannot repair the document`);
      h.cleanup();
    }
  });

  test(`${branch} profile ignores nested and window events and removes both branch listeners on cleanup`, () => {
    const h = fixture(visitor);
    h.state.windowTop = -60;
    h.end(h.details); h.end(h.window);
    assert.equal(h.writes.length, 0, 'Only the native document event owns the document repair');
    h.cleanup();
    assert.equal(h.documentListeners.size, 0);
    assert.equal(h.window.listeners.size, 0, 'Existing collapse listeners are cleaned up too');
    h.end();
    assert.equal(h.writes.length, 0, 'Even a previously captured callback is inert after cleanup');
  });
}

test('WEB and public profiles do not install the document boundary listener', () => {
  for (const initial of [{ mobile: false }, { public: true }, { shared: true }]) {
    const h = fixture(false, initial);
    assert.equal(h.documentListeners.size, 0);
    h.state.windowTop = -60; h.end(); assert.equal(h.writes.length, 0);
    h.cleanup();
  }
});
