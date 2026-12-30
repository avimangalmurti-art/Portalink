import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import postcss from 'postcss';
import { sourceModule } from './helpers/source-module.mjs';

const { ProjectDetailsActions } = sourceModule('src/components/media/ProjectDetailsActions.tsx', {
  react: React,
  'lucide-react': { BookmarkIcon: 'bookmark', PencilIcon: 'pencil', QuoteIcon: 'quote', SendIcon: 'send' },
  '../ui/InterfaceIcon': { InterfaceIcon: 'icon' },
  './project-details-actions.css': {},
});
const nodes = value => React.isValidElement(value)
  ? [value, ...React.Children.toArray(value.props.children).flatMap(nodes)] : [];
const buttons = tree => nodes(tree).filter(node => node.type === 'button');
const icon = button => nodes(button).find(node => node.type === 'icon');

function fixture() {
  const state = { saved: false, pending: false, resolving: false, resolveError: null, failure: null };
  const calls = [];
  const engagement = {
    record: null,
    get isResolving() { return state.resolving; },
    get resolveError() { return state.resolveError; },
    get failure() { return state.failure; },
    canEngage: true,
    isEngaged(kind) { assert.equal(kind, 'save'); return state.saved; },
    isPending(kind) { assert.equal(kind, 'save'); return state.pending; },
    count() { assert.fail('Header actions do not load or display counts.'); },
    retryResolve() { calls.push('resolve'); },
    dismissFailure() { assert.fail('The body owns engagement feedback.'); },
    toggle(kind) {
      calls.push(kind);
      state.saved = !state.saved;
      state.pending = true;
    },
  };
  return { state, calls, engagement, render: (onShare, onCite, citeOpen) => ProjectDetailsActions({ engagement, onShare, onCite, citeOpen }) };
}

test('header actions contain Save then working Share using the existing page-bar glyphs', () => {
  const h = fixture();
  let shares = 0;
  const onShare = () => { shares++; };
  const tree = h.render(onShare);
  assert.equal(tree.type, 'div');
  assert.equal(tree.props.role, 'group');
  assert.equal(tree.props['aria-label'], 'Project actions');
  const [save, share] = buttons(tree);
  assert.equal(buttons(tree).length, 2);
  assert.deepEqual(buttons(tree).map(button => button.props['aria-label']), ['Save project', 'Share project']);
  assert.equal(save.props.title, 'Save project');
  assert.equal(share.props.title, 'Share project');
  assert.equal(icon(save).props.icon, 'bookmark');
  assert.equal(icon(share).props.icon, 'send');
  for (const button of [save, share]) {
    assert.equal(button.props.type, 'button');
    assert.equal(icon(button).props.size, 'sm');
    assert.equal(icon(button).props.weight, 'regular');
    assert.equal(icon(button).props.keepColor, true);
    assert.equal(icon(button).props.stroke, 'currentColor');
    assert.equal(button.props.onKeyDown, undefined, 'Native buttons keep Enter and Space activation.');
  }
  assert.equal(share.props.onClick, onShare);
  share.props.onClick();
  assert.equal(shares, 1);
  assert.deepEqual(h.calls, []);
  assert.equal(nodes(tree).some(node => ['header', 'aside', 'h2', 'p'].includes(node.type)), false);
});

test('Share is omitted when its working callback is unavailable', () => {
  const tree = fixture().render();
  assert.equal(buttons(tree).length, 1);
  assert.equal(buttons(tree)[0].props['aria-label'], 'Save project');
});

test('working project Cite is between Save and Share and keeps the page Quote glyph and native dialog semantics', () => {
  const h = fixture(), trigger = {}, cites = [];
  const tree = h.render(() => {}, button => cites.push(button), true);
  assert.deepEqual(buttons(tree).map(button => button.props['aria-label']), ['Save project', 'Cite project', 'Share project']);
  const cite = buttons(tree)[1];
  assert.equal(cite.props.title, 'Cite project'); assert.equal(cite.props['aria-haspopup'], 'dialog');
  assert.equal(cite.props['aria-expanded'], true); assert.equal(cite.props.type, 'button');
  assert.equal(icon(cite).props.icon, 'quote'); assert.equal(icon(cite).props.size, 'sm');
  assert.equal(icon(cite).props.weight, 'regular'); assert.equal(cite.props.onKeyDown, undefined);
  cite.props.onClick({ currentTarget: trigger }); assert.deepEqual(cites, [trigger]);
  assert.equal(buttons(h.render(() => {}, () => {}))[1].props['aria-expanded'], false);
});

test('a confirmed owner receives working Edit instead of Save, followed by unchanged Cite and Share', () => {
  const h = fixture(), calls = [], trigger = {};
  const tree = ProjectDetailsActions({ engagement: h.engagement, owner: true,
    onEdit: () => calls.push('edit'), onCite: button => calls.push(button), onShare: () => calls.push('share') });
  const [edit, cite, share] = buttons(tree);
  assert.deepEqual(buttons(tree).map(button => button.props['aria-label']), ['Edit project', 'Cite project', 'Share project']);
  assert.equal(edit.props.title, 'Edit project'); assert.equal(edit.props.type, 'button');
  assert.equal(edit.props['aria-pressed'], undefined); assert.equal(edit.props.onKeyDown, undefined);
  assert.equal(icon(edit).props.icon, 'pencil'); assert.equal(icon(edit).props.size, 'sm');
  assert.equal(icon(edit).props.weight, 'regular'); assert.equal(icon(edit).props.keepColor, true);
  assert.equal(icon(edit).props.fill, 'none'); assert.equal(icon(edit).props.stroke, 'currentColor');
  edit.props.onClick(); cite.props.onClick({ currentTarget: trigger }); share.props.onClick();
  assert.deepEqual(calls, ['edit', trigger, 'share']); assert.deepEqual(h.calls, []);
});

test('ownership resolution hides Save and Edit without removing working Cite or Share', () => {
  const h = fixture();
  for (const owner of [false, true]) {
    const tree = ProjectDetailsActions({ engagement: h.engagement, ownershipReady: false, owner,
      onEdit: () => assert.fail('Unresolved ownership cannot edit.'), onCite() {}, onShare() {} });
    assert.deepEqual(buttons(tree).map(button => button.props['aria-label']), ['Cite project', 'Share project']);
  }
  assert.deepEqual(h.calls, []);
});

test('an owner without an editor omits the first control, while visitors retain canonical Save', () => {
  const h = fixture();
  assert.deepEqual(buttons(ProjectDetailsActions({ engagement: h.engagement, owner: true, onCite() {}, onShare() {} }))
    .map(button => button.props['aria-label']), ['Cite project', 'Share project']);
  const visitor = ProjectDetailsActions({ engagement: h.engagement, owner: false,
    onEdit: () => assert.fail('Visitors cannot use the owner editor.') });
  assert.equal(buttons(visitor)[0].props['aria-label'], 'Save project');
  buttons(visitor)[0].props.onClick(); assert.deepEqual(h.calls, ['save']);
});

test('Save reflects canonical optimism, guards a pending write and restores the rolled-back state', () => {
  const h = fixture();
  let save = buttons(h.render())[0];
  assert.equal(save.props['aria-pressed'], false);
  assert.equal(icon(save).props.fill, 'none');
  save.props.onClick();
  save = buttons(h.render())[0];
  assert.deepEqual(h.calls, ['save']);
  assert.equal(save.props.title, 'Remove from saved');
  assert.equal(save.props['aria-label'], 'Remove from saved');
  assert.equal(save.props['aria-pressed'], true);
  assert.equal(icon(save).props.fill, 'currentColor');
  assert.equal(save.props['aria-disabled'], true);
  assert.equal(save.props['aria-busy'], true);
  assert.equal(save.props.disabled, undefined, 'A pending save must not remove keyboard focus.');
  save.props.onClick();
  assert.deepEqual(h.calls, ['save']);

  h.state.saved = false;
  h.state.pending = false;
  h.state.failure = { kind: 'save', message: 'That could not be saved.', retry() {} };
  const tree = h.render();
  save = buttons(tree)[0];
  assert.equal(save.props['aria-label'], 'Save project');
  assert.equal(save.props['aria-pressed'], false);
  assert.equal(icon(save).props.fill, 'none');
  assert.equal(save.props['aria-disabled'], undefined);
  assert.equal(save.props['aria-busy'], undefined);
  assert.equal(nodes(tree).some(node => ['status', 'alert'].includes(node.props.role)), false,
    'Existing feedback is rendered in the Details body, never the header.');
  save.props.onClick();
  assert.deepEqual(h.calls, ['save', 'save']);
});

test('Save waits for resolution and retries a failed read without issuing a blind toggle', () => {
  const h = fixture();
  h.state.resolving = true;
  let save = buttons(h.render())[0];
  assert.equal(save.props['aria-disabled'], true);
  assert.equal(save.props.disabled, undefined);
  save.props.onClick();
  assert.deepEqual(h.calls, []);
  h.state.resolving = false;
  h.state.resolveError = 'Saved state could not be loaded.';
  save = buttons(h.render())[0];
  assert.equal(save.props['aria-disabled'], undefined);
  assert.equal(save.props['aria-label'], 'Save project');
  save.props.onClick();
  assert.deepEqual(h.calls, ['resolve']);
});

test('a failed removal returns to the saved glyph while Share remains available during the write', () => {
  const h = fixture();
  h.state.saved = true;
  let shares = 0;
  const share = () => { shares++; };
  buttons(h.render(share))[0].props.onClick();
  let [save, shareButton] = buttons(h.render(share));
  assert.equal(save.props['aria-label'], 'Save project');
  assert.equal(save.props['aria-pressed'], false);
  assert.equal(icon(save).props.fill, 'none');
  assert.equal(save.props['aria-disabled'], true);
  assert.equal(shareButton.props['aria-disabled'], undefined);
  shareButton.props.onClick();
  assert.equal(shares, 1);
  h.state.saved = true;
  h.state.pending = false;
  h.state.failure = { kind: 'save', message: 'Removal failed.', retry() {} };
  [save] = buttons(h.render(share));
  assert.equal(save.props['aria-label'], 'Remove from saved');
  assert.equal(save.props['aria-pressed'], true);
  assert.equal(icon(save).props.fill, 'currentColor');
  assert.equal(save.props['aria-disabled'], undefined);
});

test('guest Save delegates the account gate to the canonical lifecycle', () => {
  const h = fixture();
  h.engagement.canEngage = false;
  h.engagement.toggle = kind => h.calls.push(['canonical-account-gate', kind]);
  buttons(h.render())[0].props.onClick();
  assert.deepEqual(h.calls, [['canonical-account-gate', 'save']]);
});

test('scoped controls keep35px targets with20px icons, semantic pink, neutral hover and keyboard focus', () => {
  const css = postcss.parse(readFileSync(new URL('../src/components/media/project-details-actions.css', import.meta.url), 'utf8'));
  const declarations = selector => {
    const result = {};
    css.walkRules(rule => {
      if (!rule.selectors.includes(selector)) return;
      rule.walkDecls(declaration => { result[declaration.prop] = declaration.value; });
    });
    return result;
  };
  css.walkRules(rule => {
    for (const selector of rule.selectors) assert.ok(selector.startsWith('.project-details-actions'), selector);
  });
  const button = declarations('.project-details-actions > .project-details-action');
  for (const dimension of ['width', 'min-width', 'max-width', 'height', 'min-height', 'max-height']) {
    assert.equal(button[dimension], '35px');
  }
  assert.equal(button.flex, '0 0 35px');
  assert.equal(button.padding, '0');
  assert.equal(button.margin, '0');
  assert.equal(button.background, 'transparent');
  assert.equal(button.color, 'var(--text-primary)');
  assert.equal(declarations(".project-details-actions .project-details-action[aria-pressed='true']").background, 'transparent');
  const glyph = declarations('.project-details-actions .project-details-action [data-interface-icon-frame][data-icon-size]');
  assert.equal(glyph['--interface-icon-size'], '20px');
  assert.equal(glyph['--interface-icon-stroke'], 'var(--interface-icon-stroke-regular)');
  assert.equal(declarations(".project-details-actions .project-details-action[aria-pressed='true'] [data-interface-icon-frame]").color, 'var(--system-pink)');
  assert.equal(declarations(".project-details-actions .project-details-action:hover:not([aria-disabled='true'])").background, 'var(--surface-hover)');
  assert.equal(declarations('.project-details-actions .project-details-action:focus-visible').outline, '2px solid var(--focus-ring)');
  assert.equal(declarations(".project-details-actions .project-details-action[aria-disabled='true']").opacity, '1');
  const reduced = css.nodes.find(node => node.type === 'atrule' && node.params === '(prefers-reduced-motion: reduce)');
  assert.ok(reduced);
  assert.equal(reduced.nodes[0].nodes.find(node => node.prop === 'transition').value, 'none');
});
