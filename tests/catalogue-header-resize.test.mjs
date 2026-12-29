import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const profile = { id:'creator', name:'A Creator', avatar:'/avatar.png', location:'San Francisco' };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const byClass = (tree, name) => nodes(tree).find(node => node.props.className?.split(' ').includes(name));

function harness() {
  let delivering = false, nextFrame = 0, writes = 0;
  const frames = new Map(), observers = [], mutations = [], effects = [], dependencies = [];
  const write = () => { assert.equal(delivering, false, 'Observed geometry must not change during native ResizeObserver delivery'); writes++; };
  class Style {
    values = new Map();
    getPropertyValue(name) { return this.values.get(name) ?? ''; }
    setProperty(name, value) { write(); this.values.set(name, value); }
    removeProperty(name) { write(); this.values.delete(name); }
    get opacity() { return this.getPropertyValue('opacity'); }
    set opacity(value) { this.setProperty('opacity', value); }
  }
  class Node {
    style = new Style(); attrs = new Set(); children = new Map(); listeners = new Map();
    clientWidth = 1000; offsetWidth = 1000; offsetHeight = 164; offsetLeft = 0; offsetTop = 0; offsetParent = null;
    scrollWidth = 84; inert = false; _open = true;
    get open() { return this._open; } set open(value) { write(); this._open = value; }
    hasAttribute(name) { return this.attrs.has(name); }
    setAttribute(name) { write(); this.attrs.add(name); }
    removeAttribute(name) { write(); this.attrs.delete(name); }
    toggleAttribute(name, on) { write(); if (on) this.attrs.add(name); else this.attrs.delete(name); }
    querySelector(name) { return this.children.get(name) ?? null; }
    querySelectorAll() { return [{}, {}]; }
    contains() { return false; } closest() { return null; } focus() {}
    addEventListener(name, fn) { this.listeners.set(name, fn); }
    removeEventListener(name) { this.listeners.delete(name); }
    getBoundingClientRect() { return { left:0, top:0, right:this.clientWidth, width:this.clientWidth, height:this.offsetHeight }; }
  }
  class ResizeObserver {
    targets = []; disconnected = false;
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
    deliver(targets = this.targets) { delivering = true; try { this.callback(targets.map(target => ({ target }))); } finally { delivering = false; } }
  }
  class MutationObserver {
    constructor(callback) { this.callback = callback; mutations.push(this); }
    observe() {} disconnect() {}
  }
  const document = { activeElement:null, querySelector:() => null, addEventListener() {}, removeEventListener() {} };
  const globals = { document, Node, Element:Node, HTMLElement:Node, ResizeObserver, MutationObserver, queueMicrotask,
    requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); } };
  const react = { ...React, useRef:current => ({ current }), useLayoutEffect:(effect,deps) => { effects.push(effect); dependencies.push(deps); }, useEffect() {} };
  const imports = { react, 'lucide-react':{ InfoIcon:'info', AudioLinesIcon:'audio', MoreHorizontalIcon:'more', ChevronDownIcon:'down' },
    './ProfileAvatar':{ ProfileAvatar:'profile-avatar' }, './catalogue-profile-header.css':{}, '../../utils/imageCrop':{ imagePositionStyle:() => ({}) } };
  const module = sourceModule('src/components/profile/CatalogueProfileHeader.tsx', imports, globals);
  return { Node, document, globals, react, imports, module, effects, dependencies, observers, mutations, frames,
    get writes() { return writes; }, resetWrites() { writes = 0; },
    flush() { const queued = [...frames.values()]; frames.clear(); for (const fn of queued) fn(); },
    mountSurface(props = {}) {
      const outer = module.CatalogueProfileHeader({ profile, ...props });
      const surface = nodes(outer).find(node => typeof node.type === 'function');
      return surface.type(surface.props);
    },
    start() { return effects.map(effect => effect()).filter(cleanup => typeof cleanup === 'function'); },
  };
}

test('expanded geometry keeps initial sizing synchronous and defers/coalesces resize feedback without steady writes', () => {
  const h = harness(), root = new h.Node(), expanded = new h.Node();
  const part = (x, y, parent = expanded) => Object.assign(new h.Node(), { offsetLeft:x, offsetTop:y, offsetParent:parent });
  const avatar = part(18,18), copy = part(168,18), nav = part(0,50,copy), reserve = part(0,104,copy), links = part(168,122), button = new h.Node();
  avatar.children.set('button', button);
  for (const [selector, node] of [['[data-catalogue-scroll-avatar]',avatar],['[data-catalogue-header-copy]',copy],['[data-catalogue-header-navigation]',nav],['[data-catalogue-links-reserve]',reserve],['[data-catalogue-scroll-links]',links],['.catalogue-profile-name',{offsetHeight:28}]]) expanded.children.set(selector,node);
  root.children.set('[data-catalogue-header-expanded]', expanded);
  h.module.CatalogueProfileHeader({ profile, scrollRef:{ current:root } });
  const [cleanup] = h.start(), observer = h.observers[0];
  assert.equal(root.style.getPropertyValue('--catalogue-expanded-height'), '200px');
  assert.equal(expanded.style.getPropertyValue('--catalogue-header-width'), '1000px');
  expanded.offsetWidth = 900; expanded.offsetHeight = 180; links.scrollWidth = 120;
  h.resetWrites(); observer.deliver(); observer.deliver(); observer.deliver();
  assert.equal(h.writes,0); assert.equal(h.frames.size,1);
  assert.equal(expanded.style.getPropertyValue('--catalogue-header-width'),'1000px');
  h.flush();
  assert.equal(expanded.style.getPropertyValue('--catalogue-header-width'),'900px');
  assert.equal(root.style.getPropertyValue('--catalogue-expanded-height'),'216px');
  assert.equal(expanded.style.getPropertyValue('--catalogue-full-links-width'),'120px');
  assert.ok(h.writes > 0); assert.equal(h.frames.size,0);
  h.resetWrites(); observer.deliver(); h.flush(); observer.deliver(); h.flush();
  assert.equal(h.writes,0,'Unchanged derived sizes must not feed another layout/attribute cycle');
  observer.deliver(); assert.equal(h.frames.size,1); cleanup();
  assert.equal(observer.disconnected,true); assert.equal(h.frames.size,0);
  h.resetWrites(); observer.deliver(); h.flush();
  assert.equal(h.writes,0); assert.equal(h.frames.size,0,'Late native delivery must not resurrect a frame');
});

test('preview scale changes are applied after native delivery and unchanged shade geometry settles', () => {
  const h = harness(), header = new h.Node(), copy = new h.Node();
  header.clientWidth = 984;
  copy.getBoundingClientRect = () => ({ right:240, width:200 });
  const preview = h.module.CatalogueBannerPreview({ profile, aspectRatio:6 });
  const surface = nodes(preview).find(node => typeof node.type === 'function');
  const tree = surface.type(surface.props);
  byClass(tree,'catalogue-profile-header').ref.current = header;
  byClass(tree,'catalogue-profile-copy').ref.current = copy;
  const [cleanup] = h.start(), observer = h.observers[0];
  assert.equal(header.style.getPropertyValue('--catalogue-header-scale'),'1');
  header.clientWidth = 492; h.resetWrites(); observer.deliver(); observer.deliver();
  assert.equal(h.writes,0); assert.equal(h.frames.size,1);
  h.flush(); assert.equal(header.style.getPropertyValue('--catalogue-header-scale'),'0.5');
  h.resetWrites(); observer.deliver(); h.flush(); assert.equal(h.writes,0);
  observer.deliver(); cleanup(); assert.equal(h.frames.size,0);
  h.resetWrites(); observer.deliver(); h.flush(); assert.equal(h.writes,0);
});

test('combined and visitor disclosures defer width-driven native details changes and cancel stale deliveries', () => {
  for (const visitor of [false,true]) {
    const h = harness(), root = new h.Node(), header = new h.Node(), more = new h.Node(), controls = new h.Node();
    root.style.setProperty('--catalogue-links-right-stage','1');
    root.style.setProperty('--catalogue-links-opacity','1');
    header.clientWidth = 500; header.closest = () => root;
    more.parentElement = controls; more.children.set('summary',new h.Node());
    const tree = h.mountSurface(visitor ? { leadingActions:React.createElement('button'), actions:React.createElement('button') } : {});
    byClass(tree,'catalogue-profile-header').ref.current = header;
    byClass(tree,visitor ? 'catalogue-profile-controls-more':'catalogue-profile-combined-more').ref.current = more;
    const cleanups = h.start(), observer = h.observers.at(-1), attribute = visitor ? 'data-compact-actions':'data-combined-actions';
    assert.equal(header.hasAttribute(attribute),false);
    header.clientWidth = visitor ? 400:237; h.resetWrites();
    observer.deliver(); observer.deliver();
    assert.equal(h.writes,0); assert.equal(header.hasAttribute(attribute),false); assert.equal(h.frames.size,1);
    h.flush(); assert.equal(header.hasAttribute(attribute),true); assert.equal(more.open,false);
    h.resetWrites(); observer.deliver(); h.flush();
    for (const mutation of h.mutations) mutation.callback();
    assert.equal(h.writes,0,'Stable scroll/disclosure phases must not continually rewrite opacity or native details');
    observer.deliver(); assert.equal(h.frames.size,1);
    cleanups.forEach(cleanup => cleanup()); assert.equal(h.frames.size,0); h.resetWrites();
    observer.deliver(); h.mutations.forEach(mutation => mutation.callback()); h.flush();
    assert.equal(h.writes,0); assert.equal(h.frames.size,0);
  }
});

test('profile links schedule one width update outside native delivery and preserve cleanup boundaries', () => {
  const h = harness(), root = new h.Node(), header = new h.Node(), host = new h.Node(), compact = new h.Node(), overflow = new h.Node();
  root.style.setProperty('--catalogue-links-right-stage','1'); header.clientWidth = 500;
  host.closest = selector => selector === '[data-catalogue-scroll-header]' ? root : selector === '[data-catalogue-header-expanded]' ? header : null;
  const { CatalogueProfileLinks } = sourceModule('src/components/profile/CatalogueProfileLinks.tsx', {
    react:h.react, 'lucide-react':h.imports['lucide-react'], './PlatformGrid':{ PlatformGrid:'platform-grid' },
    '../../features/profile/profileLinks':{ isProfileLinkAction:action => action === 'collaboration' },
  }, h.globals);
  const tree = CatalogueProfileLinks({ links:[{action:'collaboration',label:'Audio'},...Array.from({length:7},(_,i) => ({label:`Link ${i}`,href:`/${i}`}))], profileName:profile.name, profileAudio:{profileId:profile.id,active:true} });
  byClass(tree,'catalogue-profile-links').ref.current = host;
  byClass(tree,'catalogue-profile-compact-more').ref.current = compact;
  byClass(tree,'catalogue-profile-links-more').ref.current = overflow;
  const [cleanup] = h.start(), observer = h.observers[0];
  header.clientWidth = 400; h.resetWrites(); observer.deliver(); observer.deliver();
  assert.equal(h.writes,0); assert.equal(host.hasAttribute('data-compact-links'),false); assert.equal(h.frames.size,1);
  h.flush(); assert.equal(host.hasAttribute('data-compact-links'),true); assert.equal(compact.open,false); assert.equal(overflow.open,true);
  const actors = nodes(tree).filter(node => node.type === 'platform-grid').flatMap(node => node.props.links);
  assert.equal(actors.filter(link => link.action === 'collaboration').length,1); assert.equal(actors.filter(link => link.href).length,7);
  h.resetWrites(); observer.deliver(); h.flush(); assert.equal(h.writes,0);
  observer.deliver(); cleanup(); assert.equal(h.frames.size,0); h.resetWrites();
  observer.deliver(); h.mutations.forEach(mutation => mutation.callback()); h.flush();
  assert.equal(h.writes,0); assert.equal(h.frames.size,0);
});

test('font readiness coalesces with resize and cannot schedule work after cleanup', async () => {
  for (const earlyCleanup of [false,true]) {
    const h = harness(), root = new h.Node(), expanded = new h.Node(), part = new h.Node();
    const selectors = ['[data-catalogue-scroll-avatar]','[data-catalogue-header-copy]','[data-catalogue-header-navigation]','[data-catalogue-links-reserve]','[data-catalogue-scroll-links]','.catalogue-profile-name'];
    for (const selector of selectors) expanded.children.set(selector,part);
    part.children.set('button',new h.Node()); root.children.set('[data-catalogue-header-expanded]',expanded);
    let ready;
    h.document.fonts = { ready:new Promise(resolve => { ready = resolve; }) };
    h.module.CatalogueProfileHeader({ profile, scrollRef:{ current:root } });
    const [cleanup] = h.start(); h.resetWrites(); h.observers[0].deliver();
    if (earlyCleanup) cleanup();
    ready(); await h.document.fonts.ready; await Promise.resolve();
    assert.equal(h.frames.size,earlyCleanup ? 0:1);
    h.flush(); assert.equal(h.writes,0);
    if (!earlyCleanup) cleanup();
  }
});

test('hidden retained headers keep valid geometry and refresh synchronously when active again', () => {
  const h = harness(), root = new h.Node(), expanded = new h.Node(), part = new h.Node(), scrollRef = { current:root };
  for (const selector of ['[data-catalogue-scroll-avatar]','[data-catalogue-header-copy]','[data-catalogue-header-navigation]','[data-catalogue-links-reserve]','[data-catalogue-scroll-links]','.catalogue-profile-name']) expanded.children.set(selector,part);
  part.children.set('button',new h.Node()); root.children.set('[data-catalogue-header-expanded]',expanded);
  h.module.CatalogueProfileHeader({ profile, scrollRef, active:true });
  const cleanup = h.effects[0](), observer = h.observers[0];
  assert.equal(root.style.getPropertyValue('--catalogue-expanded-height'),'200px');
  assert.equal(expanded.style.getPropertyValue('--catalogue-header-width'),'1000px');
  for (const [width,height] of [[0,164],[1000,0],[0,0]]) {
    expanded.offsetWidth = width; expanded.offsetHeight = height; h.resetWrites();
    observer.deliver(); h.flush();
    assert.equal(h.writes,0,'A retained hidden box must not replace its last valid geometry');
    assert.equal(root.style.getPropertyValue('--catalogue-expanded-height'),'200px');
    assert.equal(expanded.style.getPropertyValue('--catalogue-header-width'),'1000px');
  }
  expanded.offsetWidth = 800; expanded.offsetHeight = 170; observer.deliver();
  assert.equal(h.frames.size,1);
  expanded.offsetWidth = 0; expanded.offsetHeight = 0;
  h.module.CatalogueProfileHeader({ profile, scrollRef, active:false });
  assert.notDeepEqual(h.dependencies[0],h.dependencies[1],'Changing active must rerun the layout effect');
  cleanup(); const cleanupInactive = h.effects[1]();
  assert.equal(h.frames.size,0); assert.equal(root.style.getPropertyValue('--catalogue-expanded-height'),'200px');
  expanded.offsetWidth = 900; expanded.offsetHeight = 180;
  h.module.CatalogueProfileHeader({ profile, scrollRef, active:true });
  assert.notDeepEqual(h.dependencies[1],h.dependencies[2]);
  cleanupInactive(); const cleanupActive = h.effects[2]();
  assert.equal(root.style.getPropertyValue('--catalogue-expanded-height'),'216px','Reactivation updates before another native resize/frame');
  assert.equal(expanded.style.getPropertyValue('--catalogue-header-width'),'900px');
  assert.equal(h.frames.size,0);
  h.resetWrites(); observer.deliver(); h.observers[1].deliver(); h.flush();
  assert.equal(h.writes,0,'Stale inactive/previous-scope delivery cannot overwrite active geometry');
  cleanupActive();
});
