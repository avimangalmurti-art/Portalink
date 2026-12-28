import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const commentsDomain = sourceModule('src/types/comments.ts');
const { CommentThreadView } = sourceModule('src/components/comments/CommentThreadView.tsx', {
  react: React,
  'lucide-react': { AlertCircleIcon: 'AlertCircleIcon', Loader2Icon: 'Loader2Icon', Trash2Icon: 'Trash2Icon' },
  '../../types/comments': commentsDomain,
  '../ui/ConfirmationDialog': { ConfirmationDialog: 'ConfirmationDialog' },
  '../ui/ResponsiveImage': { ResponsiveImage: 'ResponsiveImage' },
  '../profile/CreatorAvatar': { CreatorAvatar: 'CreatorAvatar' },
});

// Execute the actual local presentation components; only external UI leaves
// are inert. Service acknowledgements and permissions remain lifecycle inputs.
function expand(node) {
  if (Array.isArray(node)) return node.map(expand);
  if (!React.isValidElement(node)) return node;
  if (typeof node.type === 'function') return expand(node.type(node.props));
  return React.cloneElement(node, {}, React.Children.map(node.props.children, expand));
}
const children = node => React.Children.toArray(node.props.children).flatMap(child =>
  React.isValidElement(child) && child.type === React.Fragment ? children(child) : [child]);
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : React.isValidElement(node)
  ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node)
  ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const marked = (tree, name) => nodes(tree).find(node => node.props[name] !== undefined);
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && text(node) === label);
const comment = (id, patch = {}) => ({ id, projectId: 'project', body: `Body ${id}`,
  author: { profileId: `author-${id}`, name: `Author ${id}`, initials: 'A' },
  createdAt: '2026-12-01T12:00:00Z', parentId: null, rootId: null, canDelete: false, ...patch });

function fixture(patch = {}) {
  const calls = [];
  const composer = { body: 'Unposted draft', isSubmitting: false, error: null, retry: null };
  const comments = {
    phase: 'ready', totalCount: 2, isEmpty: false, loadError: null,
    composer, replyComposer: { ...composer, body: 'Unposted reply' },
    threads: [{ comment: comment('top', { canDelete: true }),
      replies: [comment('reply', { parentId: 'top', rootId: 'top' })] }],
    pending: [], replyingToId: null, deletionRequestId: null, deletion: null,
    ...Object.fromEntries(['setBody', 'submit', 'reload', 'startReply', 'requestDelete', 'cancelDelete',
      'confirmDelete', 'setReplyBody', 'submitReply', 'cancelReply'].map(name =>
      [name, (...args) => calls.push([name, ...args])])),
    ...patch,
  };
  return { comments, calls,
    render: (options = {}) => expand(CommentThreadView({ comments, projectTitle: 'A real project title', ...options })) };
}

test('the default inline/WEB thread retains its heading, composer and conversation order', () => {
  const tree = fixture().render();
  assert.equal(tree.props['aria-label'], 'Comments on A real project title');
  assert.equal(tree.props['data-comments-thread-sheet'], undefined);
  assert.deepEqual(children(tree).map(node => node.type), ['header', 'form', 'ul']);
  assert.equal(text(children(tree)[0]), 'Comment section (2)');
  assert.equal(marked(tree, 'data-comments-thread-scroll'), undefined);
  assert.equal(marked(tree, 'data-comments-thread-composer'), undefined);
});

test('the MOBILE sheet places the entire conversation before its independent composer', () => {
  const tree = fixture().render({ mobileSheet: true });
  const scroll = marked(tree, 'data-comments-thread-scroll');
  const composer = marked(tree, 'data-comments-thread-composer');
  assert.equal(tree.props['data-comments-thread-sheet'], true);
  assert.deepEqual(children(tree), [children(tree)[0], scroll, composer]);
  assert.equal(children(tree)[0].type, 'header');
  assert.ok(text(scroll).includes('Body top') && text(scroll).includes('Body reply'));
  assert.equal(nodes(scroll).some(node => node.type === 'form'), false);
  assert.equal(children(composer)[0].type, 'form');
  assert.equal(nodes(composer).find(node => node.type === 'textarea').props.value, 'Unposted draft');
});

test('both presentations keep the same editable draft, bounded input and submit callbacks', () => {
  for (const mobileSheet of [false, true]) {
    const h = fixture(), tree = h.render({ mobileSheet });
    const field = nodes(tree).find(node => node.type === 'textarea');
    const form = nodes(tree).find(node => node.type === 'form');
    assert.equal(field.props.value, 'Unposted draft');
    assert.equal(field.props.maxLength, commentsDomain.COMMENT_MAX_LENGTH);
    assert.equal(field.props.disabled, false);
    field.props.onChange({ target: { value: 'Edited draft' } });
    let prevented = false;
    form.props.onSubmit({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.deepEqual(h.calls, [['setBody', 'Edited draft'], ['submit']]);
  }
});

test('posting and failed-write states retain the draft, disabled controls and explicit retry', () => {
  for (const mobileSheet of [false, true]) {
    const busy = fixture({ composer: { body: 'Keep while posting', isSubmitting: true, error: null, retry: null } }).render({ mobileSheet });
    assert.equal(nodes(busy).find(node => node.type === 'textarea').props.value, 'Keep while posting');
    assert.equal(nodes(busy).find(node => node.type === 'textarea').props.disabled, true);
    assert.equal(button(busy, 'Posting…').props.disabled, true);
    const calls = [];
    const failed = fixture({ composer: { body: 'Keep after failure', isSubmitting: false,
      error: 'Connection interrupted', retry: () => calls.push('retry') } }).render({ mobileSheet });
    const field = nodes(failed).find(node => node.type === 'textarea');
    const alert = nodes(failed).find(node => node.props.role === 'alert');
    assert.equal(field.props.value, 'Keep after failure');
    assert.equal(field.props['aria-invalid'], true);
    assert.equal(field.props['aria-describedby'], alert.props.id);
    assert.ok(text(alert).includes('Connection interrupted'));
    button(alert, 'Try again').props.onClick();
    assert.deepEqual(calls, ['retry']);
  }
});

test('loading, read errors and unacknowledged writes stay inside the mobile conversation region', () => {
  const loading = fixture({ phase: 'loading' }).render({ mobileSheet: true });
  assert.equal(text(marked(loading, 'data-comments-thread-scroll')).trim(), 'Loading comments…');
  assert.ok(nodes(marked(loading, 'data-comments-thread-composer')).some(node => node.type === 'form'));
  const h = fixture({ phase: 'error', loadError: 'Comments unavailable' });
  const failed = marked(h.render({ mobileSheet: true }), 'data-comments-thread-scroll');
  assert.ok(text(failed).includes('Comments unavailable'));
  button(failed, 'Try again').props.onClick(); assert.deepEqual(h.calls, [['reload']]);
  const pending = fixture({ pending: [{ localId: 'top-write', parentId: null, body: 'Pending top-level text' },
    { localId: 'reply-write', parentId: 'top', body: 'Pending reply text' }] }).render({ mobileSheet: true });
  const rows = nodes(marked(pending, 'data-comments-thread-scroll')).filter(node => node.type === 'article' && node.props['aria-busy']);
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => text(row).includes('Posting…')));
  assert.ok(rows.some(row => text(row).includes('Pending top-level text')));
  assert.ok(rows.some(row => text(row).includes('Pending reply text')));
});

test('reply editors stay within their thread and retain reply, cancel and validation callbacks', () => {
  for (const mobileSheet of [false, true]) {
    const h = fixture({ replyingToId: 'reply' }), tree = h.render({ mobileSheet });
    const fields = nodes(tree).filter(node => node.type === 'textarea');
    const replyField = fields.find(node => node.props.placeholder === 'Write a reply');
    assert.equal(replyField.props.value, 'Unposted reply'); assert.equal(replyField.props.autoFocus, true);
    if (mobileSheet) assert.ok(nodes(marked(tree, 'data-comments-thread-scroll'))
      .some(node => node.type === 'textarea' && node.props.id === replyField.props.id));
    replyField.props.onChange({ target: { value: 'Edited reply' } });
    const replyForm = nodes(tree).find(node => node.type === 'form' && nodes(node)
      .some(child => child.type === 'textarea' && child.props.id === replyField.props.id));
    replyForm.props.onSubmit({ preventDefault() {} }); button(replyForm, 'Cancel').props.onClick();
    const replyActions = nodes(tree).filter(node => node.type === 'article' && !node.props['aria-busy'])
      .map(row => button(row, 'Reply'));
    replyActions[0].props.onClick(); replyActions[1].props.onClick();
    assert.deepEqual(h.calls, [['setReplyBody', 'Edited reply'], ['submitReply'], ['cancelReply'],
      ['startReply', 'top'], ['startReply', 'reply']]);
  }
});

test('delete actions follow service permission and retain destructive confirmation state in both layouts', () => {
  for (const mobileSheet of [false, true]) {
    const h = fixture(), tree = h.render({ mobileSheet, isOwner: true });
    const deletes = nodes(tree).filter(node => node.type === 'button' && text(node) === 'Delete');
    assert.equal(deletes.length, 1, 'Ownership must not add deletion permission to another author’s reply');
    deletes[0].props.onClick(); assert.deepEqual(h.calls, [['requestDelete', 'top']]);
    h.comments.deletionRequestId = 'top';
    h.comments.deletion = { commentId: 'top', isDeleting: true, error: 'Deletion not confirmed' };
    const confirmation = nodes(h.render({ mobileSheet })).find(node => node.type === 'ConfirmationDialog');
    assert.equal(confirmation.props.variant, 'destructive'); assert.equal(confirmation.props.pending, true);
    assert.equal(confirmation.props.error, 'Deletion not confirmed');
    confirmation.props.onCancel(); confirmation.props.onConfirm();
    assert.deepEqual(h.calls.slice(-2), [['cancelDelete'], ['confirmDelete']]);
  }
});
