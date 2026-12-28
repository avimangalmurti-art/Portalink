import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';

const domain = sourceModule('src/types/comments.ts');
const leaves = {
  'lucide-react': { AlertCircleIcon: 'AlertCircleIcon', Loader2Icon: 'Loader2Icon', Trash2Icon: 'Trash2Icon', XIcon: 'XIcon' },
  '../../types/comments': domain,
  '../ui/ConfirmationDialog': { ConfirmationDialog: 'ConfirmationDialog' },
  '../ui/ResponsiveImage': { ResponsiveImage: 'ResponsiveImage' },
  '../profile/CreatorAvatar': { CreatorAvatar: 'CreatorAvatar' },
};
const threadModule = sourceModule('src/components/comments/CommentThreadView.tsx', { react: React, ...leaves });
const imports = react => ({ react, ...leaves,
  '../ui/InterfaceIcon': { InterfaceIcon: 'InterfaceIcon' },
  './CommentThreadView': threadModule,
  './project-details-comments.css': {},
});
const { ProjectDetailsThread } = sourceModule('src/components/comments/ProjectDetailsComments.tsx', imports(React));
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : React.isValidElement(node)
  ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node)
  ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const find = (tree, type) => nodes(tree).find(node => node.type === type);
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && text(node) === label);
const expand = node => Array.isArray(node) ? node.map(expand) : !React.isValidElement(node) ? node
  : typeof node.type === 'function' ? expand(node.type(node.props))
    : React.cloneElement(node, {}, React.Children.map(node.props.children, expand));
const comment = (id, patch = {}) => ({ id, projectId: 'project', body: `Body ${id}`,
  author: { name: `Author ${id}`, initials: 'A', profileId: `author-${id}`, avatarUrl: `${id}.png` },
  createdAt: '2026-10-01T12:00:00Z', parentId: null, rootId: null, canDelete: false, ...patch });
function lifecycle(patch = {}) {
  const calls = [];
  const state = body => ({ body, isSubmitting: false, error: null, errorCode: null, retry: null });
  const comments = { phase: 'ready', totalCount: 2, isEmpty: false, loadError: null, canWrite: true,
    threads: [{ comment: comment('top', { canDelete: true }), replies: [comment('reply', { parentId: 'top', rootId: 'top' })] }],
    pending: [], composer: state(''), replyComposer: state('Reply draft'), replyingToId: null,
    deletionRequestId: null, deletion: null, lastPosted: null,
    ...Object.fromEntries(['reload', 'submit', 'startReply', 'resumeReply', 'suspendReply', 'cancelReply', 'submitReply',
      'requestDelete', 'cancelDelete', 'confirmDelete'].map(name => [name, (...args) => calls.push([name, ...args])])),
    setBody(body) { calls.push(['setBody', body]); comments.composer = { ...comments.composer, body }; },
    setReplyBody(body) { calls.push(['setReplyBody', body]); comments.replyComposer = { ...comments.replyComposer, body }; },
    ...patch,
  };
  return { comments, calls };
}

test('Details reuses canonical rows in order with absolute US dates, avatars, count and no inline composers', () => {
  const h = lifecycle({ replyingToId: 'reply' });
  const tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project' }));
  assert.equal(tree.props['aria-label'], 'Comments on Project');
  assert.equal(text(find(tree, 'h3')), 'Comments2');
  assert.deepEqual(nodes(tree).filter(node => node.props['data-comment-id']).map(node => node.props['data-comment-id']), ['top', 'reply']);
  assert.deepEqual(nodes(tree).filter(node => node.type === 'time').map(node => text(node)), ['Oct 1, 2026', 'Oct 1, 2026']);
  assert.equal(find(tree, 'CreatorAvatar').props.avatar, 'top.png');
  assert.equal(nodes(tree).some(node => node.type === 'form' || node.type === 'textarea'), false);
  button(tree, 'Reply').props.onClick(); assert.deepEqual(h.calls, [['resumeReply', 'top']]);
});

test('the Details empty message is identical for the owner and other viewers', () => {
  for (const isOwner of [false, true]) {
    const h = lifecycle({ threads: [], totalCount: 0, isEmpty: true });
    const tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project', isOwner }));
    assert.ok(text(tree).includes('No comments yet. Be the first to share a thought.'));
    assert.equal(text(find(tree, 'h3')), 'Comments0');
  }
});

function composerFixture(patch = {}) {
  const h = lifecycle(patch), slots = []; let cursor = 0, dirty = false, tree, effects = [], fieldNode;
  let scrollHeight = 40, focuses = 0;
  const input = { style: {}, get scrollHeight() { return scrollHeight; },
    focus() { focuses++; fieldNode?.props.onFocus(); } };
  const effect = (callback, deps) => {
    const index = cursor++, previous = slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
      slots[index] = { deps }; effects.push(callback);
    }
  };
  const react = { ...React,
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { const next = typeof value === 'function' ? value(slots[index]) : value;
        if (!Object.is(next, slots[index])) { slots[index] = next; dirty = true; } }]; },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useId() { const index = cursor++; return slots[index] ??= `details-field-${index}`; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const { ProjectDetailsComposer } = sourceModule('src/components/comments/ProjectDetailsComments.tsx', imports(react));
  return { ...h, input, get focuses() { return focuses; }, setScrollHeight(value) { scrollHeight = value; },
    render() {
      for (let count = 0; count < 8; count++) {
        cursor = 0; dirty = false; effects = [];
        tree = ProjectDetailsComposer({ comments: h.comments, projectTitle: 'Project', viewer: { name: 'Viewer', avatar: 'viewer.png' }, onSignIn: () => h.calls.push(['signIn']) });
        fieldNode = find(tree, 'textarea'); if (fieldNode) fieldNode.ref.current = input;
        effects.forEach(callback => callback()); if (!dirty) return tree;
      }
      assert.fail('Composer did not settle');
    },
  };
}

test('Details retains delete permissions and the existing destructive confirmation callbacks', () => {
  const h = lifecycle();
  let tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project', isOwner: true }));
  assert.equal(nodes(tree).filter(node => node.type === 'button' && text(node) === 'Delete').length, 1);
  button(tree, 'Delete').props.onClick(); assert.deepEqual(h.calls, [['requestDelete', 'top']]);
  h.comments.deletionRequestId = 'top'; h.comments.deletion = { commentId: 'top', isDeleting: true, error: 'Keep until confirmed' };
  tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project' }));
  const confirmation = find(tree, 'ConfirmationDialog');
  assert.equal(confirmation.props.variant, 'destructive'); assert.equal(confirmation.props.pending, true);
  assert.equal(confirmation.props.error, 'Keep until confirmed');
  confirmation.props.onCancel(); confirmation.props.onConfirm();
  assert.deepEqual(h.calls.slice(-2), [['cancelDelete'], ['confirmDelete']]);
});

test('Details retains loading, read retry and visibly pending writes without confirmed IDs', () => {
  const h = lifecycle({ phase: 'loading' });
  let tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project' }));
  assert.ok(text(tree).includes('Loading comments…'));
  h.comments.phase = 'error'; h.comments.loadError = 'Comments unavailable';
  tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project' }));
  button(tree, 'Try again').props.onClick(); assert.deepEqual(h.calls, [['reload']]);
  h.comments.phase = 'ready'; h.comments.pending = [{ localId: 'pending', parentId: null, body: 'Still posting' }];
  tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project' }));
  const pending = nodes(tree).find(node => node.type === 'article' && node.props['aria-busy']);
  assert.ok(text(pending).includes('Posting…Still posting')); assert.equal(pending.props['data-comment-id'], undefined);
});

test('the compact composer opens on focus and cancels without clearing its canonical draft', () => {
  const h = composerFixture(); let tree = h.render();
  assert.equal(tree.props['data-project-comment-expanded'], undefined);
  assert.equal(find(tree, 'textarea').props.placeholder, 'Comment on the project');
  assert.equal(find(tree, 'textarea').props.maxLength, domain.COMMENT_MAX_LENGTH);
  assert.equal(find(tree, 'CreatorAvatar').props.avatar, 'viewer.png');
  find(tree, 'textarea').props.onFocus(); tree = h.render();
  assert.equal(tree.props['data-project-comment-expanded'], true); assert.equal(button(tree, 'Post').props.disabled, true);
  find(tree, 'textarea').props.onChange({ target: { value: 'Retain this draft' } }); tree = h.render();
  button(tree, 'Cancel').props.onClick(); tree = h.render();
  assert.equal(tree.props['data-project-comment-expanded'], undefined); assert.equal(find(tree, 'textarea').props.value, 'Retain this draft');
  assert.deepEqual(h.calls, [['setBody', 'Retain this draft']]); assert.equal(h.focuses, 1);
  find(tree, 'textarea').props.onClick(); tree = h.render(); assert.equal(button(tree, 'Post').props.disabled, false);
});

test('Post refuses whitespace and pending repeats and uses the canonical submit callback', () => {
  const h = composerFixture(); let tree = h.render(); find(tree, 'textarea').props.onFocus(); tree = h.render();
  find(tree, 'textarea').props.onChange({ target: { value: ' \n ' } }); tree = h.render();
  assert.equal(button(tree, 'Post').props.disabled, true); tree.props.onSubmit({ preventDefault() {} });
  assert.equal(h.calls.some(call => call[0] === 'submit'), false);
  h.comments.composer.body = 'A thought'; tree = h.render(); tree.props.onSubmit({ preventDefault() {} });
  assert.equal(h.calls.filter(call => call[0] === 'submit').length, 1);
  h.comments.composer.isSubmitting = true; tree = h.render();
  assert.equal(find(tree, 'textarea').props.disabled, true); assert.equal(button(tree, 'Posting…').props.disabled, true);
  assert.equal(button(tree, 'Cancel').props.disabled, true); tree.props.onSubmit({ preventDefault() {} });
  assert.equal(h.calls.filter(call => call[0] === 'submit').length, 1);
});

test('reply targets focus the same box and use retained drafts, suspend and legacy fallback APIs', () => {
  const h = composerFixture(); h.render(); h.comments.composer.body = 'Retain root draft'; h.comments.replyingToId = 'reply';
  let tree = h.render(); assert.ok(text(tree).includes('Replying to Author reply')); assert.equal(h.focuses, 1);
  assert.equal(find(tree, 'textarea').props.value, 'Reply draft');
  find(tree, 'textarea').props.onChange({ target: { value: 'Retain reply draft' } }); tree = h.render();
  tree.props.onSubmit({ preventDefault() {} }); button(tree, 'Cancel').props.onClick();
  assert.deepEqual(h.calls, [['setReplyBody', 'Retain reply draft'], ['submitReply'], ['suspendReply']]);
  assert.equal(h.comments.composer.body, 'Retain root draft'); assert.equal(h.comments.replyComposer.body, 'Retain reply draft');
  const legacy = composerFixture({ replyingToId: 'top', suspendReply: undefined }); tree = legacy.render();
  nodes(tree).find(node => node.props['aria-label'] === 'Cancel reply').props.onClick();
  assert.deepEqual(legacy.calls, [['cancelReply']]);
  const row = lifecycle({ resumeReply: undefined });
  button(expand(ProjectDetailsThread({ comments: row.comments, projectTitle: 'Project' })), 'Reply').props.onClick();
  assert.deepEqual(row.calls, [['startReply', 'top']]);
});

test('failed posts retain exact text and reply target, associate errors and offer the existing retry', () => {
  const retry = [];
  const h = composerFixture({ replyingToId: 'top', replyComposer: { body: 'Keep after failure', isSubmitting: false, error: 'Connection interrupted', retry: () => retry.push('retry') } });
  const tree = h.render(), field = find(tree, 'textarea'), alert = nodes(tree).find(node => node.props.role === 'alert');
  assert.equal(field.props.value, 'Keep after failure'); assert.equal(field.props['aria-invalid'], true);
  assert.ok(field.props['aria-describedby'].includes(alert.props.id)); assert.ok(text(tree).includes('Replying to Author top'));
  button(tree, 'Try again').props.onClick(); assert.deepEqual(retry, ['retry']);
});

test('the field grows to about six lines then scrolls internally and becomes compact on Cancel', () => {
  const h = composerFixture(); let tree = h.render(); assert.equal(h.input.style.height, '40px');
  h.setScrollHeight(90); find(tree, 'textarea').props.onFocus(); tree = h.render();
  assert.equal(h.input.style.height, '90px'); assert.equal(h.input.style.overflowY, 'hidden');
  h.setScrollHeight(300); find(tree, 'textarea').props.onChange({ target: { value: 'Many\nlines\nof\na\nlong\ncomment\ncontinue' } }); tree = h.render();
  assert.equal(h.input.style.height, '140px'); assert.equal(h.input.style.overflowY, 'auto');
  button(tree, 'Cancel').props.onClick(); h.render(); assert.equal(h.input.style.height, '40px');
});

test('only a new confirmed post signal closes the composer', () => {
  const h = composerFixture(); let tree = h.render(); find(tree, 'textarea').props.onFocus(); tree = h.render();
  h.comments.lastPosted = { projectId: 'project', commentId: 'posted', sequence: 1 }; tree = h.render();
  assert.equal(tree.props['data-project-comment-expanded'], undefined);
  find(tree, 'textarea').props.onClick(); tree = h.render();
  assert.equal(tree.props['data-project-comment-expanded'], true);
});

test('guests receive the explicit sign-in action without a writable composer', () => {
  const h = composerFixture({ canWrite: false }); const tree = h.render();
  assert.equal(find(tree, 'textarea'), undefined); button(tree, 'Sign in to comment').props.onClick();
  assert.deepEqual(h.calls, [['signIn']]);
});

test('Details CSS scopes 14px comment text, pink Post and inner field scrolling to its components', () => {
  const css = readFileSync(new URL('../src/components/comments/project-details-comments.css', import.meta.url), 'utf8');
  assert.match(css, /\.project-details-comment-body\s*\{[^}]*font-size:\s*14px/);
  assert.match(css, /\.project-details-comment-field\s*\{[^}]*max-height:\s*140px/);
  assert.match(css, /\.project-details-composer \.project-details-comment-post\s*\{[^}]*var\(--system-pink\)[^}]*#fff/);
  assert.doesNotMatch(css, /(?:^|\})\s*(?:body|aside|textarea|button|\[data-presentation)/m);
  assert.doesNotMatch(css, /\.project-details-comments\s*\{[^}]*(?:overflow|height:)/);
});
