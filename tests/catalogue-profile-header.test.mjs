import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const profile = { id: 'creator', name: 'A Creator', avatar: '/avatar.png', location: 'San Francisco, USA' };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const withClass = (tree, className) => nodes(tree).find(node => node.props.className?.split(' ').includes(className));
let compact = false;
const react = { ...React, useState: () => [compact, () => {}], useRef: value => ({ current:value }), useLayoutEffect() {}, useCallback: callback => callback };
const { CatalogueProfileHeader: Header, CatalogueBannerPreview } = sourceModule('src/components/profile/CatalogueProfileHeader.tsx', {
  react, 'lucide-react': { InfoIcon:'info-icon', AudioLinesIcon:'audio-icon' },
  './ProfileAvatar': { ProfileAvatar:'profile-avatar' }, './DesktopProfileHeader': { DesktopProfileHeader:'compact-header' },
  './catalogue-profile-header.css': {}, '../../utils/imageCrop': sourceModule('src/utils/imageCrop.ts'),
});
const expand = tree => {
  if (!React.isValidElement(tree)) return tree;
  if (typeof tree.type === 'function') { const result = expand(tree.type(tree.props)); return React.isValidElement(result) ? React.cloneElement(result, { key:tree.key }) : result; }
  return React.cloneElement(tree, {}, React.Children.toArray(tree.props.children).map(expand));
};
const CatalogueProfileHeader = props => expand(Header(props));

test('canonical identity keeps navigation and link callbacks inside the avatar composition without any zoom UI', () => {
  const navigation = React.createElement('nav', { 'aria-label':'Profile view' });
  const links = React.createElement('ul', { 'aria-label':'Profile links' });
  const tree = CatalogueProfileHeader({ profile, navigation, links });
  const header = withClass(tree, 'catalogue-profile-header');
  assert.equal(header.type, 'header'); assert.equal(header.props['data-profile-id'], profile.id);
  assert.equal(withClass(tree, 'catalogue-profile-name').props.children[0], profile.name);
  assert.equal(withClass(tree, 'catalogue-profile-location').props.children[0], profile.location);
  const avatar = nodes(tree).find(node => node.type === 'profile-avatar');
  assert.equal(avatar.props.name, profile.name); assert.equal(avatar.props.avatar, profile.avatar); assert.equal(avatar.props.size, 'profile');
  assert.ok(nodes(withClass(tree, 'catalogue-profile-copy')).some(node => node.props['aria-label'] === 'Profile links'));
  assert.equal(nodes(tree).some(node => node.props.role === 'slider' || node.props.className?.includes('zoom')), false);
  assert.equal(nodes(tree).filter(node => node.type === 'button').length, 0);
});

test('optional banner stays decorative and uses the original saved focal point without rasterizing', () => {
  const plain = CatalogueProfileHeader({ profile });
  assert.equal(withClass(plain, 'catalogue-profile-header').props['data-banner'], undefined);
  assert.equal(withClass(plain, 'catalogue-profile-banner'), undefined);
  const position = { x:.2, y:.8, zoom:1.8 };
  const tree = CatalogueProfileHeader({ profile, bannerSrc:'/original.gif', bannerPosition:position, highContrast:true });
  assert.equal(withClass(tree, 'catalogue-profile-header').props['data-banner'], '');
  assert.equal(withClass(tree, 'catalogue-profile-header').props['data-high-contrast'], true);
  const image = nodes(withClass(tree, 'catalogue-profile-banner')).find(node => node.type === 'img');
  assert.equal(image.props.src, '/original.gif'); assert.equal(image.props.alt, '');
  assert.deepEqual(JSON.parse(JSON.stringify(image.props.style)), { objectPosition:'20% 80%', transform:'scale(1.8)', transformOrigin:'20% 80%' });
  assert.equal(nodes(tree).some(node => node.type === 'input' || node.type === 'button'), false);
});

test('compact header retains avatar/name/tabs but no location, link row or zoom', () => {
  const navigation = React.createElement('nav', { 'aria-label':'Profile view' });
  const action = React.createElement('button', { 'aria-label':'Profile options' });
  compact = true;
  try {
    const tree = CatalogueProfileHeader({ profile, navigation, actions:action, active:false });
    assert.equal(withClass(tree, 'catalogue-profile-actions'), undefined, 'Expanded action does not duplicate the compact trigger/ref');
    const condensed = nodes(tree).find(node => node.type === 'compact-header');
    assert.equal(condensed.props.profile, profile); assert.equal(condensed.props.navigation, navigation);
    assert.equal(condensed.props.navigationWhenCompact, true); assert.equal(condensed.props.active, false);
    assert.equal(condensed.props.actions, action); assert.equal(condensed.props.children.length, 0);
  } finally { compact = false; }
});

test('missing location reserves its line without inventing accessible text', () => {
  const location = withClass(CatalogueProfileHeader({ profile:{ ...profile, location:'' } }), 'catalogue-profile-location');
  assert.equal(location.props['aria-hidden'], true); assert.equal(location.props.children[0].trim(), '');
});

test('banner editor/crop preview uses the identical surface but cannot expose interactive controls', () => {
  const preview = expand(CatalogueBannerPreview({ profile, bannerSrc:'/banner.png', aspectRatio:7 }));
  const root = withClass(preview, 'catalogue-banner-preview');
  assert.equal(root.props['aria-hidden'], 'true');
  const element = { inert:false }; root.ref(element); assert.equal(element.inert, true);
  const surface = withClass(preview, 'catalogue-profile-preview');
  assert.equal(surface.props.style.aspectRatio, 7); assert.equal(surface.props['data-banner'], '');
  assert.equal(nodes(preview).filter(node => node.type === 'compact-header').length, 0);
  assert.equal(nodes(preview).filter(node => node.type === 'button').length, 0);
  const overlay = expand(CatalogueBannerPreview({ profile, overlayOnly:true }));
  assert.equal(withClass(overlay, 'catalogue-profile-header').props['data-banner'], '');
  assert.equal(nodes(overlay).some(node => node.type === 'img'), false, 'The cropper owns the moving image');
});

function focusHarness() {
  const slots = []; let cursor = 0, effects = [];
  const document = { activeElement:null };
  class Element {
    constructor(label, action = true) { this.label = label; this.action = action; this.focuses = []; }
    closest() { return this.action ? this : null; }
    getAttribute() { return this.label; }
    focus(options) { this.focuses.push(options); document.activeElement = this; }
  }
  const composition = { controls:[], contains(node) { return this.controls.includes(node); }, querySelectorAll() { return this.controls; } };
  const react = { ...React,
    useState(initial) { const i = cursor++; slots[i] ??= { value:initial }; return [slots[i].value, next => { slots[i].value = next; }]; },
    useRef(initial) { return slots[cursor++] ??= { current:initial }; },
    useCallback(callback) { return callback; },
    useLayoutEffect(effect, deps) { const i = cursor++, previous = slots[i]; if (!previous || deps.some((value,index) => value !== previous.deps[index])) { slots[i] = { deps }; effects.push(effect); } },
  };
  const { CatalogueProfileHeader } = sourceModule('src/components/profile/CatalogueProfileHeader.tsx', {
    react, 'lucide-react': {}, './ProfileAvatar': { ProfileAvatar:'avatar' }, './DesktopProfileHeader': { DesktopProfileHeader:'compact-header' },
    './catalogue-profile-header.css': {}, '../../utils/imageCrop': sourceModule('src/utils/imageCrop.ts'),
  }, { document, HTMLElement:Element });
  return { document, Element, composition,
    render(overrides = {}) { cursor = 0; effects = []; const tree = CatalogueProfileHeader({ profile, ...overrides }); tree.ref.current = composition; effects.forEach(effect => effect()); return tree; },
    compact(tree, next) { nodes(tree).find(node => node.type === 'compact-header').props.onCompactChange(next); },
  };
}

test('scrolling transfers focus to the replacement menu or Back trigger without scrolling the page', () => {
  for (const label of ['Profile options', 'Back to previous screen']) {
    const h = focusHarness();
    let tree = h.render();
    const expanded = new h.Element(label), condensed = new h.Element(label);
    h.composition.controls = [expanded]; h.document.activeElement = expanded;
    h.compact(tree, true);
    // React removes the old focused node before the new layout effect runs.
    h.document.activeElement = null; h.composition.controls = [condensed]; tree = h.render();
    assert.equal(condensed.focuses.length, 1); assert.equal(condensed.focuses[0].preventScroll, true); assert.equal(h.document.activeElement, condensed);
    h.compact(tree, false); h.document.activeElement = null; h.composition.controls = [expanded]; h.render();
    assert.equal(expanded.focuses.length, 1); assert.equal(expanded.focuses[0].preventScroll, true); assert.equal(h.document.activeElement, expanded);
  }
});

test('compact changes do not steal focus from outside controls or inactive retained pages', () => {
  for (const fixture of ['outside', 'ordinary', 'inactive']) {
    const h = focusHarness(), active = fixture !== 'inactive';
    const tree = h.render({ active });
    const before = new h.Element('Profile options', fixture !== 'ordinary'), after = new h.Element('Profile options');
    h.composition.controls = fixture === 'outside' ? [] : [before]; h.document.activeElement = before;
    h.compact(tree, true); h.composition.controls = [after]; h.render({ active });
    assert.deepEqual(after.focuses, []); assert.equal(h.document.activeElement, before);
  }
});

function linksHarness() {
  const listeners = new Map();
  const refs = [];
  const react = { ...React, useRef(value) { const ref = { current: value }; refs.push(ref); return ref; }, useEffect(effect) { effect(); } };
  const { CatalogueProfileLinks } = sourceModule('src/components/profile/CatalogueProfileLinks.tsx', {
    react, 'lucide-react': { ChevronDownIcon: 'chevron-down' }, './PlatformGrid': { PlatformGrid: 'platform-grid' },
    '../../features/profile/profileLinks': { isProfileLinkAction: action => ['bio', 'collaboration', 'message'].includes(action) },
  }, { document: { addEventListener(name, callback) { listeners.set(name, callback); }, removeEventListener() {} }, Node: class Node {} });
  return { CatalogueProfileLinks, listeners, refs };
}

test('link row keeps core callbacks/audio and moves only excess destinations into More', () => {
  const h = linksHarness();
  const onOpenBio = () => {};
  const profileAudio = { profileId: 'creator', accountId: null, editable: false, active: true };
  const core = [{ action: 'bio', label: 'Bio' }, { action: 'collaboration', label: 'Audio' }, { action: 'message', label: 'Message' }];
  const external = Array.from({ length: 5 }, (_, index) => ({ label: `Destination ${index}`, href: `https://example.com/${index}` }));
  const tree = h.CatalogueProfileLinks({ links: [...core, ...external], profileName: profile.name, isSharedView: true, onOpenBio, profileAudio });
  const grids = nodes(tree).filter(node => node.type === 'platform-grid');
  assert.deepEqual(JSON.parse(JSON.stringify(grids[0].props.links)), [...core.slice(0, 2), ...external.slice(0, 2)]);
  assert.deepEqual(JSON.parse(JSON.stringify(grids[1].props.links)), external.slice(2));
  assert.equal(grids[0].props.onOpenBio, onOpenBio);
  assert.equal(grids[0].props.profileAudio, profileAudio);
  assert.equal(nodes(tree).find(node => node.type === 'summary').props['aria-label'], 'More profile links');
  assert.ok(!nodes(tree).some(node => node.props['aria-label']?.includes('Edit')));
});

test('hidden links and unavailable audio do not create empty slots or duplicate menus', () => {
  const { CatalogueProfileLinks } = linksHarness();
  const links = [{ action: 'bio', label: 'Bio', hidden: true }, { action: 'collaboration', label: 'Audio' }, { label: 'Website', href: 'https://example.com' }];
  const tree = CatalogueProfileLinks({ links, profileName: profile.name, isSharedView: true });
  assert.deepEqual(JSON.parse(JSON.stringify(nodes(tree).find(node => node.type === 'platform-grid').props.links)), links.slice(2));
  assert.equal(nodes(tree).filter(node => node.type === 'details').length, 0);
});

test('Escape closes the overflow disclosure and returns focus to its trigger', () => {
  const h = linksHarness();
  const tree = h.CatalogueProfileLinks({ links: Array.from({ length: 6 }, (_, index) => ({ label: `Link ${index}`, href: '/' })), profileName: profile.name });
  const more = nodes(tree).find(node => node.type === 'details');
  let focused = 0, prevented = 0, stopped = 0;
  more.ref.current = { open: true, querySelector: () => ({ focus() { focused++; } }) };
  more.props.onKeyDown({ key: 'Escape', preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
  assert.equal(more.ref.current.open, false);
  assert.deepEqual([focused, prevented, stopped], [1, 1, 1]);
});


test('in-app actions remain caller-owned slots and are absent from the public composition', () => {
  let opened = 0;
  const action = React.createElement('button', { 'aria-label': 'Profile options', onClick: () => opened++ });
  const back = React.createElement('button', { 'aria-label': 'Back to previous screen' });
  const app = CatalogueProfileHeader({ profile, catalogue: true, actions: action, leadingActions: back });
  assert.equal(withClass(app, 'catalogue-profile-actions').props.children[0].props.onClick, action.props.onClick);
  assert.equal(withClass(app, 'catalogue-profile-leading').props.children[0].props['aria-label'], back.props['aria-label']);
  nodes(app).find(node => node.props['aria-label'] === 'Profile options').props.onClick();
  assert.equal(opened, 1);
  const shared = CatalogueProfileHeader({ profile, catalogue: true });
  assert.equal(withClass(shared, 'catalogue-profile-controls'), undefined);
  assert.equal(nodes(shared).filter(node => node.type === 'button').length, 0);
});
