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
  './project-details-comments-unified.css': {},
});
const { ProjectDetailsThread, ProjectDetailsCommentRow } = sourceModule('src/components/comments/ProjectDetailsComments.tsx', imports(React));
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

function composerFixture(patch = {}, { observeResize = false, unified = false, replyTargetName, submitDisabled: initiallySubmitDisabled = false } = {}) {
  const h = lifecycle(patch), slots = []; let cursor = 0, dirty = false, tree, effects = [], fieldNode;
  let submitDisabled = initiallySubmitDisabled;
  let scrollHeight = 40, focuses = 0, visible = true, width = 260, delivering = false, writes = 0, frame = 0;
  const frames = new Map(), observers = [];
  const style = new Proxy({}, { set(target, property, value) {
    assert.equal(delivering, false, 'Textarea geometry must not be written during ResizeObserver delivery');
    writes++; target[property] = value; return true;
  } });
  const input = { style, isConnected: true, get clientWidth() { return width; }, get scrollHeight() { return scrollHeight; },
    getClientRects: () => visible && width > 0 ? [{}] : [],
    focus() { focuses++; fieldNode?.props.onFocus(); } };
  const effect = (callback, deps) => {
    const index = cursor++, previous = slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
      const slot = { deps }; slots[index] = slot;
      effects.push(() => { previous?.cleanup?.(); slot.cleanup = callback(); });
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
  const globals = {
    requestAnimationFrame(callback) { frames.set(++frame, callback); return frame; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  if (observeResize) globals.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { assert.equal(target, input); }
    disconnect() { this.disconnected = true; }
  };
  const { ProjectDetailsComposer } = sourceModule('src/components/comments/ProjectDetailsComments.tsx', imports(react), globals);
  return { ...h, input, frames, observers, get focuses() { return focuses; }, get writes() { return writes; }, resetWrites() { writes = 0; },
    setSubmitDisabled(value) { submitDisabled = value; },
    setScrollHeight(value) { scrollHeight = value; }, setVisible(value) { visible = value; },
    deliverWidth(value, observer = observers.at(-1)) {
      width = value; delivering = true;
      try { observer.callback([{ contentRect: { width: value } }]); } finally { delivering = false; }
    },
    flushFrames() { const queued = [...frames.values()]; frames.clear(); queued.forEach(callback => callback()); },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); input.isConnected = false; },
    render() {
      for (let count = 0; count < 8; count++) {
        cursor = 0; dirty = false; effects = [];
        tree = ProjectDetailsComposer({ comments: h.comments, projectTitle: 'Project', viewer: { name: 'Viewer', avatar: 'viewer.png' },
          unified, replyTargetName, submitDisabled, onSignIn: () => h.calls.push(['signIn']) });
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

test('while another page posts, this draft stays editable and cancellable while Post/form submission wait', () => {
  const h = composerFixture({ composer: { body: 'Page B draft', isSubmitting: false, error: null } }, { unified: true, submitDisabled: true });
  let tree = h.render(); find(tree, 'textarea').props.onFocus(); tree = h.render();
  assert.equal(find(tree, 'textarea').props.disabled, false); assert.equal(button(tree, 'Cancel').props.disabled, false);
  assert.equal(button(tree, 'Post').props.disabled, true); tree.props.onSubmit({ preventDefault() {} });
  assert.equal(h.calls.some(call => call[0] === 'submit'), false);
  find(tree, 'textarea').props.onChange({ target: { value: 'Page B can still be edited' } }); tree = h.render();
  assert.equal(find(tree, 'textarea').props.value, 'Page B can still be edited'); assert.equal(find(tree, 'textarea').props.disabled, false);
  button(tree, 'Cancel').props.onClick(); tree = h.render(); assert.equal(find(tree, 'textarea').props.value, 'Page B can still be edited');
  h.setSubmitDisabled(false); find(tree, 'textarea').props.onClick(); tree = h.render();
  assert.equal(button(tree, 'Post').props.disabled, false); tree.props.onSubmit({ preventDefault() {} });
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

test('textarea observer delivery never writes geometry and coalesces changed widths into one frame', () => {
  const h = composerFixture({}, { observeResize: true }); let tree = h.render();
  h.setScrollHeight(90); find(tree, 'textarea').props.onFocus(); tree = h.render();
  assert.equal(h.input.style.height, '90px'); h.resetWrites();
  h.deliverWidth(260); assert.equal(h.writes, 0); assert.equal(h.frames.size, 0);
  h.deliverWidth(250); h.deliverWidth(230); h.deliverWidth(210);
  assert.equal(h.writes, 0); assert.equal(h.frames.size, 1);
  h.setScrollHeight(300); h.flushFrames();
  assert.equal(h.input.style.height, '140px'); assert.equal(h.input.style.overflowY, 'auto');
  h.resetWrites();
  for (let i = 0; i < 20; i++) h.deliverWidth(210);
  assert.equal(h.writes, 0); assert.equal(h.frames.size, 0, 'Height-only observer feedback cannot restart sizing');
  assert.deepEqual(h.calls, []); h.unmount();
});

test('a width changed before the first observer delivery still resizes outside delivery', () => {
  const h = composerFixture({}, { observeResize: true }); let tree = h.render();
  h.setScrollHeight(90); find(tree, 'textarea').props.onFocus(); h.render(); h.resetWrites();
  h.setScrollHeight(120); h.deliverWidth(210);
  assert.equal(h.writes, 0); assert.equal(h.frames.size, 1);
  h.flushFrames(); assert.equal(h.input.style.height, '120px'); h.unmount();
});

test('hidden or zero-width tabs preserve textarea height and draft until a visible width can be measured', () => {
  const h = composerFixture({ composer: { body: 'Keep the complete draft', isSubmitting: false, error: null } }, { observeResize: true });
  let tree = h.render(); h.setScrollHeight(90); find(tree, 'textarea').props.onFocus(); h.render();
  h.deliverWidth(260); h.deliverWidth(240); assert.equal(h.frames.size, 1);
  h.setVisible(false); h.resetWrites(); h.flushFrames(); assert.equal(h.writes, 0);
  h.setVisible(true); h.deliverWidth(240); assert.equal(h.frames.size, 1); h.flushFrames();
  h.setVisible(false); h.deliverWidth(0); h.setScrollHeight(130);
  h.comments.composer = { ...h.comments.composer, body: 'Keep the complete draft\nAnd the next line' }; tree = h.render();
  assert.equal(h.input.style.height, '90px'); h.resetWrites();
  h.deliverWidth(260); assert.equal(h.frames.size, 0); assert.equal(h.writes, 0);
  h.setVisible(true); h.deliverWidth(260); assert.equal(h.frames.size, 1); h.flushFrames();
  assert.equal(h.input.style.height, '130px'); assert.equal(find(tree, 'textarea').props.value, 'Keep the complete draft\nAnd the next line');
  assert.deepEqual(h.calls, []); h.unmount();
});

test('post collapse and unmount disconnect the observer and cancel pending or stale resize callbacks', () => {
  const h = composerFixture({ composer: { body: 'A post', isSubmitting: false, error: null } }, { observeResize: true });
  let tree = h.render(); find(tree, 'textarea').props.onFocus(); tree = h.render();
  h.deliverWidth(260); h.deliverWidth(230); const beforePost = h.observers.at(-1);
  assert.equal(h.frames.size, 1);
  h.comments.lastPosted = { projectId: 'project', commentId: 'posted', sequence: 1 };
  h.comments.composer = { ...h.comments.composer, body: '' }; tree = h.render();
  assert.equal(tree.props['data-project-comment-expanded'], undefined); assert.equal(h.input.style.height, '40px');
  assert.equal(beforePost.disconnected, true); assert.equal(h.frames.size, 0);
  h.resetWrites(); h.deliverWidth(200, beforePost); assert.equal(h.writes, 0); assert.equal(h.frames.size, 0);
  find(tree, 'textarea').props.onClick(); h.render(); h.deliverWidth(260); h.deliverWidth(230);
  const stale = [...h.frames.values()][0], observer = h.observers.at(-1);
  h.unmount(); assert.equal(h.frames.size, 0); assert.ok(h.observers.every(value => value.disconnected));
  h.resetWrites(); stale(); h.deliverWidth(180, observer); h.flushFrames(); assert.equal(h.writes, 0);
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

test('the unified conversation merges page roots chronologically while retaining whole project threads and replies', () => {
  const h = lifecycle();
  const entries = [
    { key: 'page:newer', createdAt: '2026-10-02T12:00:00Z', content: React.createElement(ProjectDetailsCommentRow, { comment: comment('newer') }) },
    { key: 'page:older', createdAt: '2026-09-30T12:00:00Z', content: React.createElement(ProjectDetailsCommentRow, { comment: comment('older') }) },
  ];
  const tree = expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project', unified: true, entries }));
  assert.equal(tree.props['data-project-comments-unified'], true);
  assert.equal(find(tree, 'h3'), undefined, 'The existing Comments tab is the only heading/count');
  assert.deepEqual(nodes(tree).filter(node => node.props['data-comment-id']).map(node => node.props['data-comment-id']), ['older', 'top', 'reply', 'newer']);
  button(tree, 'Reply').props.onClick(); assert.deepEqual(h.calls, [['resumeReply', 'top']]);
  assert.equal(find(tree, 'form'), undefined); assert.equal(find(tree, 'textarea'), undefined);
  assert.equal(h.comments.threads[0].comment.id, 'top'); assert.equal(entries[0].key, 'page:newer', 'Inputs are not reordered or mutated');
});

test('unified comment rows preserve full text and accessible dates, with first-letter canonical avatar fallback and page/action slots', () => {
  const fullBody = 'First paragraph\n\nThe entire long comment remains visible without a read-more button. '.repeat(8);
  const row = { ...comment('page-comment'), author: { name: 'Ada Lovelace', initials: 'AL', avatarUrl: 'canonical.png', profileId: 'ada' }, body: fullBody };
  const actionCalls = [];
  const tree = expand(ProjectDetailsCommentRow({ comment: row,
    pageTag: React.createElement('button', { type: 'button', onClick: () => actionCalls.push('page') }, 'Page 7'),
    actions: React.createElement('button', { type: 'button', onClick: () => actionCalls.push('delete') }, 'Delete'),
    children: React.createElement('p', null, 'Existing options remain'),
  }));
  assert.equal(tree.props['data-comment-id'], 'page-comment');
  assert.equal(text(find(tree, 'time')), 'Oct 1, 2026'); assert.equal(find(tree, 'time').props.dateTime, row.createdAt);
  assert.ok(nodes(tree).some(node => node.type === 'p' && text(node) === fullBody));
  const avatar = find(tree, 'CreatorAvatar');
  assert.equal(avatar.props.name, 'A'); assert.equal(avatar.props.avatar, 'canonical.png');
  assert.match(avatar.props.className, /project-details-unified-avatar/);
  assert.match(avatar.props.fallbackClassName, /project-details-unified-avatar-color-\d/);
  assert.ok(text(tree).includes('Ada Lovelace')); assert.ok(text(tree).includes('Existing options remain'));
  button(tree, 'Page 7').props.onClick(); button(tree, 'Delete').props.onClick(); assert.deepEqual(actionCalls, ['page', 'delete']);
  const noImage = expand(ProjectDetailsCommentRow({ comment: { ...row, author: { ...row.author, avatarUrl: undefined } } }));
  assert.equal(find(noImage, 'CreatorAvatar').props.name, 'A');
  assert.equal(find(noImage, 'CreatorAvatar').props.fallbackClassName, avatar.props.fallbackClassName);
});

test('unified empty-state logic distinguishes unavailable page reads from a confirmed empty conversation', () => {
  const h = lifecycle({ threads: [], totalCount: 0, isEmpty: true });
  const render = patch => expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project', unified: true, ...patch }));
  assert.ok(text(render()).includes('No comments yet. Be the first to share a thought.'));
  assert.equal(text(render({ suppressEmpty: true })).includes('No comments yet.'), false);
  assert.equal(text(render({ entries: [{ key: 'page:one', createdAt: '2026-10-01', content: 'Existing page comment' }] })).includes('No comments yet.'), false);
  h.comments.pending = [{ localId: 'pending', parentId: null, body: 'Awaiting confirmation' }];
  let tree = render(); assert.equal(text(tree).includes('No comments yet.'), false);
  const pending = nodes(tree).find(node => node.type === 'article' && node.props['aria-busy']);
  assert.ok(text(pending).includes('Posting…Awaiting confirmation')); assert.equal(pending.props['data-comment-id'], undefined);
  h.comments.phase = 'loading'; tree = render({ entries: [{ key: 'page:existing', createdAt: '2026-10-01', content: 'Existing page comment' }] });
  assert.ok(text(tree).includes('Loading comments…')); assert.ok(text(tree).includes('Existing page comment'));
  h.comments.phase = 'error'; h.comments.loadError = 'Read failed'; tree = render();
  assert.equal(text(tree).includes('No comments yet.'), false); button(tree, 'Try again').props.onClick();
  assert.deepEqual(h.calls, [['reload']]);
});

test('unified project rows retain service delete permissions, confirmation failures and reply draft lifecycle', () => {
  const h = lifecycle({ pending: [{ localId: 'pending-reply', body: 'Reply awaiting confirmation', parentId: 'reply' }] });
  const render = () => expand(ProjectDetailsThread({ comments: h.comments, projectTitle: 'Project', unified: true }));
  let tree = render(); assert.equal(nodes(tree).filter(node => node.type === 'button' && text(node) === 'Delete').length, 1);
  assert.ok(text(tree).includes('Reply awaiting confirmation'));
  button(tree, 'Delete').props.onClick(); assert.deepEqual(h.calls, [['requestDelete', 'top']]);
  h.comments.deletionRequestId = 'top'; h.comments.deletion = { commentId: 'top', isDeleting: true, error: 'Still visible until confirmed' };
  tree = render(); const confirmation = find(tree, 'ConfirmationDialog');
  assert.equal(confirmation.props.pending, true); assert.equal(confirmation.props.error, 'Still visible until confirmed');
  assert.equal(confirmation.props.title, 'Delete this comment?');
  confirmation.props.onCancel(); confirmation.props.onConfirm(); assert.deepEqual(h.calls.slice(-2), [['cancelDelete'], ['confirmDelete']]);
  h.comments.composer.isSubmitting = true; tree = render(); assert.ok(nodes(tree).filter(node => node.type === 'button' && text(node) === 'Reply').every(node => node.props.disabled));
});

test('unified composer keeps the current field, draft, reply target and real retry with exact failure copy', () => {
  const retry = [], h = composerFixture({ replyingToId: 'top',
    replyComposer: { body: 'Keep my complete reply\nOn two lines', isSubmitting: false, error: 'Connection interrupted', errorCode: 'unknown', retry: () => retry.push('retry') },
  }, { unified: true });
  let tree = h.render(); assert.equal(tree.props['data-project-comments-unified'], true);
  assert.ok(text(tree).includes('Replying to Author top')); assert.equal(find(tree, 'textarea').props.value, 'Keep my complete reply\nOn two lines');
  const alert = nodes(tree).find(node => node.props.role === 'alert');
  assert.equal(text(alert), 'Your comment was not posted. Try again.');
  assert.ok(find(tree, 'textarea').props['aria-describedby'].includes(alert.props.id));
  button(tree, 'Try again.').props.onClick(); assert.deepEqual(retry, ['retry']);
  button(tree, 'Cancel').props.onClick(); assert.deepEqual(h.calls, [['suspendReply']]);
  assert.equal(h.comments.replyComposer.body, 'Keep my complete reply\nOn two lines');
  h.comments.replyingToId = null; tree = h.render(); assert.equal(tree.props['data-project-comment-expanded'], undefined);
  const named = composerFixture({ replyingToId: 'outside-project-thread' }, { unified: true, replyTargetName: 'Page author' });
  assert.ok(text(named.render()).includes('Replying to Page author'));
});

test('unified composer retains validation guidance and signed-out sign-in instead of creating a write path', () => {
  const validation = composerFixture({ composer: { body: 'Draft', isSubmitting: false, error: 'Keep it under the limit.', errorCode: 'validation', retry: null } }, { unified: true });
  const tree = validation.render(); assert.equal(text(nodes(tree).find(node => node.props.role === 'alert')), 'Keep it under the limit.');
  const guest = composerFixture({ canWrite: false }, { unified: true }); const signedOut = guest.render();
  assert.equal(signedOut.props['data-project-comments-unified'], true); assert.equal(find(signedOut, 'textarea'), undefined);
  button(signedOut, 'Sign in to comment').props.onClick(); assert.deepEqual(guest.calls, [['signIn']]);
});

test('unified styles isolate29px square avatars, complete14px comments, pink focus and fixed composer without changing legacy scopes', () => {
  const css = readFileSync(new URL('../src/components/comments/project-details-comments-unified.css', import.meta.url), 'utf8');
  assert.match(css, /\.project-details-unified-avatar,[\s\S]*?width:\s*29px;\s*height:\s*29px/);
  assert.match(css, /unified-avatar-fallback\s*\{[^}]*mask-image:\s*none/);
  assert.match(css, /unified-comment-body\s*\{[^}]*font-size:\s*14px[^}]*white-space:\s*pre-wrap[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\[data-project-comments-unified\]\s+\.project-details-comment-field:focus\s*\{[^}]*var\(--system-pink\)/);
  assert.match(css, /\[data-project-comments-unified\]\s+\.project-details-comment-post\s*\{[^}]*var\(--system-pink\)[^}]*#fff/);
  assert.doesNotMatch(css, /(?:^|\})\s*(?:body|aside|textarea|button|\.project-details-comment-field)\b/m);
  assert.doesNotMatch(css, /(?:line-clamp|text-overflow:\s*ellipsis|position:\s*fixed|overflow-y:\s*(?:auto|scroll))/);
});
