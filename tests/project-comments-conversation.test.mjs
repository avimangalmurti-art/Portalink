import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : React.isValidElement(node)
  ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node)
  ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const expand = node => Array.isArray(node) ? node.map(expand) : !React.isValidElement(node) ? node
  : typeof node.type === 'function' ? expand(node.type(node.props))
    : React.cloneElement(node, {}, React.Children.map(node.props.children, expand));
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && text(node) === label);
const find = (tree, type) => nodes(tree).find(node => node.type === type);
const comment = (id, createdAt = '2026-10-01T12:00:00Z') => ({ id, projectId: 'project', body: `Project body ${id}`,
  author: { name: `Author ${id}`, initials: 'A', profileId: id }, createdAt, parentId: null, rootId: null, canDelete: false });
const pageComment = (id, patch = {}) => ({ id, projectId: 'project', attachmentId: 'pdf', pageIndex: 2,
  body: `Page body ${id}`, authorName: 'Page author', authorAvatarUrl: '/canonical-avatar.jpg',
  createdAt: '2026-10-02T12:00:00Z', canDelete: false, ...patch });

function fixture() {
  const slots = [], effects = [], calls = [], deletion = { deletingId: null, error: null };
  let cursor = 0, dirty = true, tree, projectId = 'project', deletes = async () => false;
  const effect = (run, deps) => {
    const index = cursor++, previous = slots[index];
    if (!previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps?.[i]))) {
      const slot = { deps }; slots[index] = slot;
      effects.push(() => { previous?.cleanup?.(); slot.cleanup = run(); });
    }
  };
  const react = { ...React,
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, update => { const next = typeof update === 'function' ? update(slots[index].value) : update;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; } }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const details = sourceModule('src/components/comments/ProjectDetailsComments.tsx', {
    react: React, 'lucide-react': {}, '../../types/comments': { COMMENT_MAX_LENGTH: 2000 },
    '../profile/CreatorAvatar': { CreatorAvatar: 'CreatorAvatar' }, '../ui/ConfirmationDialog': { ConfirmationDialog: 'ConfirmationDialog' },
    '../ui/InterfaceIcon': { InterfaceIcon: 'InterfaceIcon' }, './CommentThreadView': { CommentThreadList: 'legacy-list' },
    './project-details-comments.css': {}, './project-details-comments-unified.css': {},
  });
  const module = sourceModule('src/components/comments/ProjectCommentsConversation.tsx', {
    react, '../../features/media-interactions/useProjectPageCommentDeletion': {
      useProjectPageCommentDeletion: id => ({ ...deletion,
        clearError: () => { calls.push(['clearError', id]); deletion.error = null; },
        deleteComment: async item => { calls.push(['delete', id, item]); return deletes(item); },
      }),
    },
    './ProjectDetailsComments': details, '../media/MobilePageThumbnails': { PageThumbnail: 'PageThumbnail' },
    '../ui/ConfirmationDialog': { ConfirmationDialog: 'ConfirmationDialog' }, './project-comments-conversation.css': {},
  });
  const comments = { phase: 'ready', totalCount: 1, isEmpty: false, pending: [], composer: { isSubmitting: false }, replyComposer: { isSubmitting: false },
    threads: [{ comment: comment('root'), replies: [] }], deletionRequestId: null, deletion: null,
    resumeReply: id => calls.push(['reply', id]), requestDelete: id => calls.push(['projectDelete', id]),
  };
  const pages = { phase: 'ready', items: [pageComment('one')], error: null, hasMore: false, isLoadingMore: false,
    reload: () => calls.push(['reload']), loadMore: () => calls.push(['loadMore']) };
  let resolver = reference => ({ number: 7, requestPage: reference.pageIndex + 1, source: '/page-3.jpg' });
  const pdf = { id: 'existing-reader-document' };
  const render = () => {
    for (let count = 0; count < 12; count++) {
      cursor = 0; dirty = false;
      tree = module.ProjectCommentsConversation({ projectId, projectTitle: 'Project', comments, pages,
        resolvePage: reference => resolver(reference), onOpenPage: reference => calls.push(['open', reference]),
        documentFor: id => { calls.push(['document', id]); return pdf; } });
      while (effects.length) effects.shift()();
      if (!dirty) return expand(tree);
    }
    assert.fail('Conversation failed to settle');
  };
  return { comments, pages, calls, deletion, pdf, render,
    resolve(fn) { resolver = fn; }, deletes(fn) { deletes = fn; }, project(id) { projectId = id; return render(); },
  };
}

test('page tags open the canonical attachment/page and reuse its preview document without offering unsupported page replies', () => {
  const h = fixture(), tree = h.render(), original = h.pages.items[0];
  const pageRow = nodes(tree).find(node => node.props['data-comment-id'] === 'page:one');
  assert.ok(text(pageRow).includes('Page author')); assert.ok(text(pageRow).includes('Page body one'));
  assert.equal(find(pageRow, 'CreatorAvatar').props.avatar, '/canonical-avatar.jpg');
  assert.equal(button(pageRow, 'Reply'), undefined);
  const tag = nodes(pageRow).find(node => node.props['aria-label'] === 'Open page 7');
  assert.equal(text(tag), 'On page 7'); tag.props.onClick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.find(call => call[0] === 'open')[1])), { ...original, commentId: original.id });
  assert.equal(original.commentId, undefined, 'Opening a tag never changes its saved comment');
  const thumbnail = find(tag, 'PageThumbnail');
  assert.equal(thumbnail.props.number, 7); assert.equal(thumbnail.props.documentPage, 3);
  assert.equal(thumbnail.props.pdfDocument, h.pdf); assert.equal(thumbnail.props.source, '/page-3.jpg');
  assert.ok(h.calls.some(call => call[0] === 'document' && call[1] === 'pdf'));
  const projectRow = nodes(tree).find(node => node.props['data-comment-id'] === 'root');
  button(projectRow, 'Reply').props.onClick(); assert.ok(h.calls.some(call => call[0] === 'reply' && call[1] === 'root'));
});

test('unavailable page references retain existing comments without an unrelated open target or invented ordinal', () => {
  const h = fixture(); h.resolve(() => null); let tree = h.render();
  let page = nodes(tree).find(node => node.props['data-comment-id'] === 'page:one');
  assert.ok(text(page).includes('Page unavailable')); assert.equal(nodes(page).some(node => node.type === 'button'), false);
  assert.equal(find(page, 'PageThumbnail'), undefined); assert.equal(h.calls.some(call => call[0] === 'open'), false);
  h.resolve(() => ({ number: null, requestPage: 3, source: null })); tree = h.render();
  page = nodes(tree).find(node => node.props['data-comment-id'] === 'page:one');
  const tag = nodes(page).find(node => node.props['aria-label'] === 'Open commented page');
  assert.equal(text(tag), 'On this page'); assert.equal(find(tag, 'PageThumbnail').props.number, 3);
});

test('project roots and page comments merge chronologically while project replies remain attached to their root', () => {
  const h = fixture(); h.comments.threads[0].replies = [comment('reply', '2026-10-03T12:00:00Z')];
  h.pages.items = [pageComment('new', { createdAt: '2026-10-04T12:00:00Z' }), pageComment('old', { createdAt: '2026-09-01T12:00:00Z' })];
  const tree = h.render();
  assert.deepEqual(nodes(tree).filter(node => node.props['data-comment-id']).map(node => node.props['data-comment-id']), ['page:old', 'root', 'reply', 'page:new']);
  assert.deepEqual(h.pages.items.map(item => item.id), ['new', 'old']);
});

test('page loading, read errors and pagination cannot masquerade as a confirmed empty conversation', () => {
  const h = fixture(); h.comments.threads = []; h.pages.items = [];
  h.pages.phase = 'loading'; let tree = h.render(); assert.ok(text(tree).includes('Loading page comments…'));
  assert.equal(text(tree).includes('No comments yet.'), false);
  h.pages.phase = 'error'; h.pages.error = 'Read failed'; tree = h.render();
  assert.equal(text(tree).includes('No comments yet.'), false); button(tree, 'Try again').props.onClick();
  assert.deepEqual(h.calls, [['reload']]);
  h.pages.phase = 'ready'; h.pages.error = null; h.pages.hasMore = true; tree = h.render();
  assert.equal(text(tree).includes('No comments yet.'), false); button(tree, 'Load more comments').props.onClick();
  assert.deepEqual(h.calls.at(-1), ['loadMore']);
  h.pages.isLoadingMore = true; tree = h.render(); assert.equal(button(tree, 'Loading…').props.disabled, true);
  h.pages.isLoadingMore = false; h.pages.error = 'Next page failed'; tree = h.render(); button(tree, 'Try again').props.onClick();
  assert.deepEqual(h.calls.at(-1), ['loadMore']);
  h.pages.hasMore = false; h.pages.error = null; tree = h.render(); assert.ok(text(tree).includes('No comments yet. Be the first to share a thought.'));
});

test('page deletion uses existing author permission, confirmation and canonical retry without optimistic row removal', async () => {
  const h = fixture(); h.pages.items[0].canDelete = true;
  let tree = h.render(); const original = h.pages.items[0];
  button(tree, 'Delete').props.onClick(); tree = h.render(); let confirmation = find(tree, 'ConfirmationDialog');
  assert.equal(confirmation.props.variant, 'destructive'); assert.equal(confirmation.props.confirmLabel, 'Delete comment');
  h.deletion.deletingId = 'one'; tree = h.render(); confirmation = find(tree, 'ConfirmationDialog'); assert.equal(confirmation.props.pending, true);
  h.deletion.deletingId = null; h.deletion.error = 'Connection interrupted'; tree = h.render(); confirmation = find(tree, 'ConfirmationDialog');
  assert.equal(confirmation.props.error, 'Connection interrupted'); await confirmation.props.onConfirm();
  tree = h.render(); assert.ok(find(tree, 'ConfirmationDialog')); assert.ok(nodes(tree).some(node => node.props['data-comment-id'] === 'page:one'));
  assert.equal(h.calls.find(call => call[0] === 'delete')[2], original);
  h.deletes(async () => true); await find(tree, 'ConfirmationDialog').props.onConfirm(); tree = h.render();
  assert.equal(find(tree, 'ConfirmationDialog'), undefined); assert.equal(h.pages.items[0], original, 'Only canonical reload removes confirmed data');
  button(tree, 'Delete').props.onClick(); tree = h.render(); const beforeCancel = h.calls.filter(call => call[0] === 'delete').length;
  find(tree, 'ConfirmationDialog').props.onCancel(); assert.equal(find(h.render(), 'ConfirmationDialog'), undefined);
  assert.equal(h.calls.filter(call => call[0] === 'delete').length, beforeCancel);
});

test('a project switch dismisses the prior project page-delete confirmation before it can appear on another conversation', () => {
  const h = fixture(); h.pages.items[0].canDelete = true; button(h.render(), 'Delete').props.onClick();
  assert.ok(find(h.render(), 'ConfirmationDialog')); h.pages.items = [];
  assert.equal(find(h.project('different-project'), 'ConfirmationDialog'), undefined);
});
