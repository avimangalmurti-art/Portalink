import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import postcss from 'postcss';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
function fixture(feedback = null) {
  const calls = [], shares = [];
  const { PublicOpenedPageActions } = sourceModule('src/components/media/PublicOpenedPageActions.tsx', {
    react: React, 'lucide-react': { SendIcon: 'send' }, '../ui/InterfaceIcon': { InterfaceIcon: 'icon' },
    '../../features/sharing/usePublicProjectShare': { usePublicProjectShare: options => { calls.push(options); return { feedback, share: async () => shares.push(options.url) }; } },
    './public-opened-page-actions.css': {},
  });
  const props = { projectId: 'project', title: 'Original project title', pageNumber: 12,
    url: 'https://portalinknetworks.com/share/creator/c/portal/project?media=pdf&page=4&view=page' };
  return { calls, shares, props, render: patch => PublicOpenedPageActions({ ...props, ...patch }) };
}

test('public opened page exposes one working Share with its global number and the controller page URL', async () => {
  const h = fixture(), tree = h.render(), buttons = nodes(tree).filter(node => node.type === 'button');
  assert.equal(tree.props.role, 'group'); assert.equal(tree.props['aria-label'], 'Page actions'); assert.equal(buttons.length, 1);
  const share = buttons[0]; assert.equal(share.props['aria-label'], 'Share page 12'); assert.equal(share.props.type, 'button');
  assert.equal(share.props.title, undefined); assert.equal(share.props.onKeyDown, undefined);
  const icon = nodes(share).find(node => node.type === 'icon'); assert.equal(icon.props.icon, 'send'); assert.equal(icon.props.keepColor, true);
  assert.equal(icon.props.weight, 'regular'); assert.equal(h.calls[0].projectId, 'project'); assert.equal(h.calls[0].title, 'Original project title');
  assert.equal(h.calls[0].url, h.props.url); assert.equal(h.calls[0].enabled, true); assert.equal(h.calls[0].linkLabel, 'Public page link');
  await share.props.onClick(); assert.deepEqual(h.shares, [h.props.url]);
  assert.equal(nodes(tree).some(node => /save|comment|cite|read/i.test(node.props['aria-label'] ?? '')), false);
  const next = h.render({ pageNumber: 13, url: h.props.url.replace('page=4', 'page=5') });
  assert.equal(nodes(next).find(node => node.type === 'button').props['aria-label'], 'Share page 13');
  assert.match(h.calls.at(-1).url, /page=5&view=page$/);
});

test('share feedback remains in the same footer column and invalid targets never create a dead action', () => {
  const feedback = React.createElement('p', { className: 'public-project-share-feedback', role: 'status' }, 'Link copied');
  const h = fixture(feedback), tree = h.render(); assert.equal(React.Children.toArray(tree.props.children)[0].props.children, 'Link copied');
  assert.equal(nodes(tree).filter(node => node.props.role === 'status').length, 1);
  for (const patch of [{ projectId: '' }, { url: '' }, { pageNumber: 0 }, { pageNumber: NaN }, { pageNumber: 1.5 }]) {
    assert.equal(h.render(patch), null); assert.equal(h.calls.at(-1).enabled, false);
  }
});

test('public Share has a44px dark circular target,20px white glyph and scoped appearance protection', () => {
  const css = postcss.parse(readFileSync(new URL('../src/components/media/public-opened-page-actions.css', import.meta.url), 'utf8'));
  const declarations = selector => { const values = {}; css.walkRules(rule => { if (rule.selectors.includes(selector)) rule.walkDecls(item => { values[item.prop] = item.value; }); }); return values; };
  const control = declarations('.public-opened-page-actions > .public-opened-page-share');
  for (const field of ['width', 'min-width', 'max-width', 'height', 'min-height', 'max-height']) assert.equal(control[field], '44px');
  assert.equal(control['border-radius'], '50%'); assert.equal(control.background, '#1c1c1e'); assert.equal(control.color, '#fff'); assert.equal(control.padding, '0');
  assert.equal(declarations('.public-opened-page-share [data-interface-icon-frame][data-icon-size]')['--interface-icon-size'], '20px');
  assert.equal(declarations('.public-opened-page-actions > .public-opened-page-share:focus-visible').outline, '2px solid var(--focus-ring)');
  const protectedStyle = declarations('#root .codex-shell [data-public-opened-page-actions] > .public-opened-page-share');
  assert.equal(protectedStyle.width, '44px'); assert.equal(protectedStyle.background, '#1c1c1e'); assert.equal(protectedStyle.color, '#fff');
  assert.equal(declarations('.public-opened-page-actions > .public-project-share-feedback').position, 'static');
  css.walkRules(rule => rule.selectors.forEach(selector => assert.match(selector, /public-opened-page/)));
});
