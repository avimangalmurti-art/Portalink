import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const profile = { id: 'creator', name: 'A Creator', avatar: '/avatar.png', location: 'San Francisco, USA' };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const withClass = (tree, className) => nodes(tree).find(node => node.props.className?.split(' ').includes(className));
const { CatalogueProfileHeader } = sourceModule('src/components/profile/CatalogueProfileHeader.tsx', {
  react: React, './ProfileAvatar': { ProfileAvatar: 'profile-avatar' }, './catalogue-profile-header.css': {}, '../../utils/imageCrop': sourceModule('src/utils/imageCrop.ts'),
});

test('catalogue header uses canonical identity and the existing avatar preview', () => {
  const navigation = React.createElement('nav', { 'aria-label': 'Profile view' });
  const zoom = React.createElement('div', { role: 'slider', 'aria-label': 'Zoom projects' });
  const links = React.createElement('ul', { 'aria-label': 'Profile links' });
  const tree = CatalogueProfileHeader({ profile, navigation, zoom, links, catalogue: true });
  assert.equal(tree.type, 'header');
  assert.equal(tree.props['data-profile-id'], profile.id);
  assert.equal(withClass(tree, 'catalogue-profile-name').props.children, profile.name);
  assert.equal(withClass(tree, 'catalogue-profile-location').props.children, profile.location);
  assert.deepEqual(nodes(tree).find(node => node.type === 'profile-avatar').props, {
    name: profile.name, avatar: profile.avatar, size: 'profile', priority: 'viewport',
  });
  assert.equal(withClass(tree, 'catalogue-profile-navigation').props.children, navigation);
  assert.equal(withClass(tree, 'catalogue-profile-zoom-space').props.children, zoom);
  assert.equal(withClass(tree, 'catalogue-profile-links-row').props.children, links);
  assert.equal(nodes(tree).filter(node => node.type === 'button').length, 0, 'Header does not invent owner or edit actions.');
});

test('Timeline retains the dial footprint while removing its pointer and keyboard access', () => {
  const tree = CatalogueProfileHeader({ profile, catalogue: false });
  const space = withClass(tree, 'catalogue-profile-zoom-space');
  assert.equal(space.props.hidden, true);
  assert.equal(space.props['aria-hidden'], true);
  const element = { inert: false };
  space.ref(element);
  assert.equal(element.inert, true);
  const catalogue = withClass(CatalogueProfileHeader({ profile, catalogue: true }), 'catalogue-profile-zoom-space');
  catalogue.ref(element);
  assert.equal(element.inert, false);
});

test('banner is optional, decorative and cannot add a placeholder or editable controls', () => {
  const plain = CatalogueProfileHeader({ profile, catalogue: true });
  assert.equal(plain.props['data-banner'], undefined);
  assert.equal(withClass(plain, 'catalogue-profile-banner'), undefined);
  const tree = CatalogueProfileHeader({ profile, catalogue: true, bannerSrc: '/saved-banner.webp', highContrast: true });
  assert.equal(tree.props['data-banner'], '');
  assert.equal(tree.props['data-high-contrast'], true);
  const banner = withClass(tree, 'catalogue-profile-banner');
  assert.equal(banner.props['aria-hidden'], 'true');
  assert.equal(banner.props.children.props.src, '/saved-banner.webp');
  assert.equal(banner.props.children.props.alt, '');
  assert.equal(nodes(tree).filter(node => node.type === 'input').length, 0);
});

test('the shared banner uses the saved position without rasterizing or adding authoring controls', () => {
  const position = { x: 0.2, y: 0.8, zoom: 1.8 };
  const tree = CatalogueProfileHeader({ profile, catalogue: true, bannerSrc: '/original-banner.gif', bannerPosition: position });
  const image = withClass(tree, 'catalogue-profile-banner').props.children;
  assert.equal(image.props.src, '/original-banner.gif');
  assert.deepEqual(JSON.parse(JSON.stringify(image.props.style)), { objectPosition: '20% 80%', transform: 'scale(1.8)', transformOrigin: '20% 80%' });
  assert.equal(image.props.alt, '');
  assert.equal(nodes(tree).some(node => node.type === 'input' || node.type === 'button'), false);
  const legacy = CatalogueProfileHeader({ profile, catalogue: true, bannerSrc: '/original-banner.gif' });
  assert.equal(withClass(legacy, 'catalogue-profile-banner').props.children.props.style, undefined);
});

test('missing location reserves its geometry without inventing accessible profile text', () => {
  const tree = CatalogueProfileHeader({ profile: { ...profile, location: '' }, catalogue: true });
  const location = withClass(tree, 'catalogue-profile-location');
  assert.equal(location.props['aria-hidden'], true);
  assert.equal(location.props.children.trim(), '');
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
  assert.equal(withClass(app, 'catalogue-profile-actions').props.children, action);
  assert.equal(withClass(app, 'catalogue-profile-leading').props.children, back);
  nodes(app).find(node => node.props['aria-label'] === 'Profile options').props.onClick();
  assert.equal(opened, 1);
  const shared = CatalogueProfileHeader({ profile, catalogue: true });
  assert.equal(withClass(shared, 'catalogue-profile-controls'), undefined);
  assert.equal(nodes(shared).filter(node => node.type === 'button').length, 0);
});
