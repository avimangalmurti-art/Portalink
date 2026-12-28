import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node) ? text(node.props.children) : typeof node === 'string' ? node : '';
function fixture(overrides = {}, currentUrl = 'https://images.example.test/saved-banner.png', disabled = false) {
  const calls = [], refs = [];
  let serial = 0;
  const { ProfileBannerEditor } = sourceModule('src/features/profile/ProfileBannerEditor.tsx', {
    react: { ...React, useId: () => `banner-test-${serial++}`, useRef: initial => { const ref = { current: initial }; refs.push(ref); return ref; } },
    './profileBannerEditor.css': {},
  });
  const selection = { banner: undefined, previewUrl: null, error: null, busy: false, dirty: false, select: value => { calls.push(['select', value]); return Promise.resolve(true); }, remove: () => calls.push(['remove']), reset: () => calls.push(['reset']), ...overrides };
  const tree = ProfileBannerEditor({ selection, currentUrl, disabled });
  const all = nodes(tree), buttons = all.filter(node => node.type === 'button');
  const button = label => buttons.find(node => text(node) === label);
  return { tree, all, calls, refs, selection, button };
}

test('saved banners expose local Replace and Remove actions, without changing a profile on render', () => {
  const h = fixture(); assert.equal(h.calls.length, 0);
  assert.equal(h.all.find(node => node.type === 'img').props.src, 'https://images.example.test/saved-banner.png');
  assert.equal(h.button('Replace banner').props.type, 'button'); assert.equal(h.button('Remove banner').props.type, 'button');
  assert.equal(h.button('Undo banner changes'), undefined);
  h.refs[0].current = { click: () => h.calls.push(['choose']) };
  h.button('Replace banner').props.onClick(); h.button('Remove banner').props.onClick();
  assert.deepEqual(h.calls, [['choose'], ['remove']]);
});

test('an absent or removed banner has no fabricated preview and can be uploaded again', () => {
  for (const h of [fixture({}, null), fixture({ banner: null, dirty: true })]) {
    assert.equal(h.all.some(node => node.type === 'img'), false); assert.ok(h.button('Upload banner'));
    assert.equal(h.button('Remove banner'), undefined);
  }
  const removed = fixture({ banner: null, dirty: true });
  removed.button('Undo banner changes').props.onClick(); assert.deepEqual(removed.calls, [['reset']]);
});

test('a prepared local image previews until Save and the chooser resets to allow reselection', () => {
  const chosen = new File(['pixels'], 'banner.png', { type: 'image/png' });
  const h = fixture({ banner: { file: chosen }, previewUrl: 'blob:local-banner', dirty: true });
  assert.equal(h.all.find(node => node.type === 'img').props.src, 'blob:local-banner');
  assert.match(text(h.tree), /have not been saved yet/);
  const input = h.all.find(node => node.type === 'input');
  const target = { files: [chosen], value: 'C:/fakepath/banner.png' };
  input.props.onChange({ currentTarget: target }); assert.equal(target.value, ''); assert.deepEqual(h.calls, [['select', chosen]]);
  input.props.onChange({ currentTarget: { files: [], value: '' } }); assert.equal(h.calls.length, 1);
});

test('preparation locks replace/remove, reports progress and retains a working Undo action', () => {
  const h = fixture({ busy: true }); assert.equal(h.button('Replace banner').props.disabled, true); assert.equal(h.button('Remove banner').props.disabled, true);
  assert.equal(h.button('Undo banner changes').props.disabled, false);
  assert.ok(h.all.some(node => node.props.role === 'status' && text(node) === 'Preparing banner…'));
  h.refs[0].current = { click: () => assert.fail('Busy chooser must remain closed') }; h.button('Replace banner').props.onClick();
  h.button('Undo banner changes').props.onClick(); assert.deepEqual(h.calls, [['reset']]);
});

test('save locking disables all banner actions and invalid replacements have a linked accessible error', () => {
  const busy = fixture({ dirty: true }, undefined, true);
  assert.ok(busy.all.filter(node => ['button', 'input'].includes(node.type)).every(node => node.props.disabled));
  const h = fixture({ error: 'Banner cannot be read' });
  const error = h.all.find(node => node.props.role === 'alert');
  assert.equal(text(error), 'Banner cannot be read'); assert.ok(h.button('Replace banner').props['aria-describedby'].split(' ').includes(error.props.id));
  assert.equal(h.all.find(node => node.type === 'input').props['aria-label'], 'Choose banner image');
  assert.equal(h.all.find(node => node.type === 'img').props.alt, 'Banner preview');
});
