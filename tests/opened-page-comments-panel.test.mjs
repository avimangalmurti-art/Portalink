import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => React.isValidElement(node) ? React.Children.toArray(node.props.children).map(text).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const find = (tree, type) => nodes(tree).find(node => node.type === type);
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && text(node) === label);
const expand = node => !React.isValidElement(node) ? node : typeof node.type === 'function' ? expand(node.type(node.props))
  : React.cloneElement(node, {}, React.Children.map(node.props.children, expand));
const pageComment = (id, patch = {}) => ({ id, projectId: 'project', attachmentId: 'pdf', pageIndex: 2,
  authorName: 'Ada Lovelace', authorAvatarUrl: '/canonical-avatar.jpg', body: `Full comment ${id}\nSecond paragraph`,
  createdAt: '2026-10-01T12:00:00Z', canDelete: false, ...patch });

function fixture(initial = {}) {
  const slots = [], layouts = [], effects = [], calls = [], timers = new Map(), scrolls = [];
  let cursor = 0, dirty = true, tree, timer = 0, focused = 0;
  const lifecycle = { target: { projectId: 'project', attachmentId: 'pdf', pageIndex: 2, label: 'Page 3' }, phase: 'ready',
    items: [pageComment('one'), pageComment('two')], totalCount: 2, loadError: null, hasMore: false, isLoadingMore: false,
    composer: { body: 'Retained exact page draft', isSubmitting: false, error: null, errorCode: null, retry: null },
    lastPosted: null, canWrite: true, postingTarget: null, isPostingAny: false, deletionRequestId: null, deletion: null,
    reload: () => calls.push(['reload']), loadMore: () => calls.push(['loadMore']), setBody: body => calls.push(['setBody', body]),
    submit: async () => { calls.push(['submit']); return false; },
    requestDelete: id => { calls.push(['requestDelete', id]); lifecycle.deletionRequestId = id; },
    cancelDelete: () => { calls.push(['cancelDelete']); lifecycle.deletionRequestId = null; },
    confirmDelete: async () => { calls.push(['confirmDelete']); return false; },
  };
  const props = { pageNumber: 3, lifecycle, viewer: { name: 'Viewer', avatar: '/viewer.jpg' },
    onSignIn: () => calls.push(['signIn']), onClose: () => calls.push(['close']), ...initial };
  const container = { scrollTop: 0, clientHeight: 200, scrollHeight: 1600,
    focus: () => { focused++; }, getBoundingClientRect: () => ({ top: 100 }),
    querySelectorAll: () => props.lifecycle?.phase === 'ready' ? props.lifecycle.items.map((comment, index) => ({
      dataset: { commentId: comment.id }, getBoundingClientRect: () => ({ top: 100 + index * 240 - container.scrollTop }),
    })) : [],
    scrollTo: value => { scrolls.push(value); container.scrollTop = value.top; },
  };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const effect = (queue, run, deps) => { const index = cursor++, previous = slots[index];
    if (!same(previous?.deps, deps)) { const slot = { deps }; slots[index] = slot; queue.push(() => { previous?.cleanup?.(); slot.cleanup = run(); }); }
  };
  const react = { ...React,
    useRef: initialValue => slots[cursor++] ??= { current: initialValue }, useId: () => 'page-comments-title',
    useState(initialValue) { const index = cursor++; if (!(index in slots)) slots[index] = { value: typeof initialValue === 'function' ? initialValue() : initialValue };
      return [slots[index].value, update => { const value = typeof update === 'function' ? update(slots[index].value) : update;
        if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }]; },
    useLayoutEffect: (run, deps) => effect(layouts, run, deps), useEffect: (run, deps) => effect(effects, run, deps),
  };
  const row = sourceModule('src/components/comments/ProjectDetailsComments.tsx', {
    react: React, 'lucide-react': {}, '../../types/comments': { COMMENT_MAX_LENGTH: 2000 },
    '../profile/CreatorAvatar': { CreatorAvatar: 'CreatorAvatar' }, '../ui/ConfirmationDialog': { ConfirmationDialog: 'confirmation' },
    '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, './CommentThreadView': { CommentThreadList: 'legacy-list' },
    './project-details-comments.css': {}, './project-details-comments-unified.css': {},
  });
  const helpers = sourceModule('src/components/media/projectDetailsLayout.ts', {}, { getComputedStyle: () => ({ scrollPaddingTop: '12px' }) });
  const { OpenedPageCommentsPanel } = sourceModule('src/components/media/OpenedPageCommentsPanel.tsx', {
    react, 'lucide-react': {}, '../comments/ProjectDetailsComments': { ProjectDetailsCommentRow: row.ProjectDetailsCommentRow, ProjectDetailsComposer: 'composer' },
    '../ui/ConfirmationDialog': { ConfirmationDialog: 'confirmation' }, '../ui/InterfaceIcon': { InterfaceIcon: 'icon' },
    './projectDetailsLayout': helpers, './opened-page-comments-panel.css': {},
  }, { window: { setTimeout: (run, ms) => { timers.set(++timer, { run, ms }); return timer; }, clearTimeout: id => timers.delete(id) } });
  const render = patch => {
    if (patch) Object.assign(props, patch);
    for (let attempt = 0; attempt < 15; attempt++) {
      cursor = 0; dirty = false; tree = OpenedPageCommentsPanel(props);
      tree.ref.current = container;
      nodes(tree).find(node => node.props['data-opened-page-comments-scroll'] !== undefined).ref.current = container;
      layouts.splice(0).forEach(run => run()); if (dirty) continue;
      effects.splice(0).forEach(run => run()); if (!dirty) return expand(tree);
    }
    assert.fail('Page comments panel did not settle');
  };
  return { props, lifecycle, calls, container, scrolls, timers, render, get focused() { return focused; },
    expireHighlight() { const queued = [...timers.values()]; timers.clear(); queued.forEach(value => value.run()); return render(); },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('the PageN header shows only a positive exact total and a real close action inside the parent dialog', () => {
  const h = fixture(); let tree = h.render();
  assert.equal(tree.props.role, undefined); assert.equal(tree.props['aria-modal'], undefined); assert.equal(tree.props['data-opened-page-comments-panel'], '');
  assert.equal(tree.props.id, 'opened-page-comments-panel');
  assert.equal(text(find(tree, 'h3')), 'Page 3 2 comments'); assert.equal(find(tree, 'h3').props.id, tree.props['aria-labelledby']);
  assert.equal(text(nodes(tree).find(node => node.props.className === 'opened-page-comments-count')), '2 comments');
  h.lifecycle.totalCount = 1; tree = h.render(); assert.equal(text(nodes(tree).find(node => node.props.className === 'opened-page-comments-count')), '1 comment');
  nodes(tree).find(node => node.props['aria-label'] === 'Hide comments').props.onClick(); assert.deepEqual(h.calls, [['close']]);
  for (const totalCount of [0, null]) { h.lifecycle.totalCount = totalCount; tree = h.render(); assert.equal(text(find(tree, 'h3')), 'Page 3'); }
  assert.equal(h.focused, 1, 'Opening focuses the new region without focusing/raising the software keyboard'); h.dispose();
});

test('existing flat page comments reuse full Step4 rows/avatar/date without inventing Reply or duplicate page tags', () => {
  const h = fixture(); const tree = h.render();
  assert.deepEqual(nodes(tree).filter(node => node.props['data-comment-id']).map(node => node.props['data-comment-id']), ['one', 'two']);
  assert.ok(text(tree).includes(h.lifecycle.items[0].body)); assert.equal(text(find(tree, 'time')), 'Oct 1, 2026');
  assert.equal(find(tree, 'CreatorAvatar').props.name, 'A'); assert.equal(find(tree, 'CreatorAvatar').props.avatar, '/canonical-avatar.jpg');
  assert.equal(button(tree, 'Reply'), undefined); assert.equal(nodes(tree).some(node => node.props.className === 'project-details-unified-comment-page'), false);
  assert.equal(nodes(tree).filter(node => node.type === 'composer').length, 1); h.dispose();
});

test('the pinned composer receives the same canonical draft/pending/failure controller and exact page placeholder', () => {
  const h = fixture(); h.lifecycle.composer.isSubmitting = true; h.lifecycle.composer.error = 'Retain this failed text';
  const tree = h.render(), composer = find(tree, 'composer');
  assert.equal(composer.props.comments, h.lifecycle); assert.equal(composer.props.comments.composer.body, 'Retained exact page draft');
  assert.equal(composer.props.placeholder, 'Comment on page 3'); assert.equal(composer.props.projectTitle, 'page 3'); assert.equal(composer.props.unified, true);
  assert.equal(composer.props.viewer, h.props.viewer); composer.props.onSignIn(); assert.deepEqual(h.calls, [['signIn']]);
  assert.equal(h.lifecycle.composer.isSubmitting, true); assert.equal(h.lifecycle.composer.error, 'Retain this failed text'); h.dispose();
});

test('a pending post on another page disables only the current page Post through the shared composer adapter', () => {
  const h = fixture(); h.lifecycle.postingTarget = { ...h.lifecycle.target, pageIndex: 0, label: 'Page 1' };
  h.lifecycle.isPostingAny = true;
  let tree = h.render(), composer = find(tree, 'composer');
  assert.equal(composer.props.submitDisabled, true); assert.equal(composer.props.comments, h.lifecycle);
  assert.equal(composer.props.comments.composer.isSubmitting, false, 'Current page text remains editable');
  assert.equal(composer.props.comments.composer.body, 'Retained exact page draft');
  h.lifecycle.isPostingAny = false; h.lifecycle.postingTarget = null; tree = h.render();
  composer = find(tree, 'composer'); assert.equal(composer.props.submitDisabled, false);
  assert.equal(composer.props.comments.composer.body, 'Retained exact page draft'); h.dispose();
});

test('null/loading/error/empty/paginated states remain distinct and every retry reaches its existing controller', () => {
  const h = fixture({ lifecycle: null }); let tree = h.render();
  assert.ok(text(tree).includes('Loading comments…')); assert.equal(find(tree, 'composer'), undefined); assert.equal(text(tree).includes('No comments on this page yet.'), false);
  h.lifecycle.phase = 'error'; h.lifecycle.loadError = 'Backend failure'; tree = h.render({ lifecycle: h.lifecycle });
  assert.ok(text(tree).includes('Comments could not be loaded.')); button(tree, 'Try again').props.onClick(); assert.deepEqual(h.calls, [['reload']]);
  h.lifecycle.phase = 'ready'; h.lifecycle.items = []; h.lifecycle.totalCount = 0; h.lifecycle.loadError = null; tree = h.render();
  assert.ok(text(tree).includes('No comments on this page yet.'));
  h.lifecycle.hasMore = true; tree = h.render(); assert.equal(text(tree).includes('No comments on this page yet.'), false);
  button(tree, 'Load more comments').props.onClick(); assert.deepEqual(h.calls.at(-1), ['loadMore']);
  h.lifecycle.isLoadingMore = true; tree = h.render(); assert.equal(button(tree, 'Loading…').props.disabled, true);
  h.lifecycle.isLoadingMore = false; h.lifecycle.loadError = 'Next page failed'; tree = h.render(); button(tree, 'Try again').props.onClick();
  assert.deepEqual(h.calls.at(-1), ['loadMore']); h.dispose();
});

test('delete permission, pending confirmation and failure retain the existing row until canonical state changes', async () => {
  const h = fixture(); h.lifecycle.items[0].canDelete = true;
  let tree = h.render(); assert.equal(nodes(tree).filter(node => node.type === 'button' && text(node) === 'Delete').length, 1);
  button(tree, 'Delete').props.onClick(); tree = h.render();
  let confirmation = find(tree, 'confirmation'); assert.equal(confirmation.props.variant, 'destructive');
  h.lifecycle.deletion = { commentId: 'one', isDeleting: true, error: null }; tree = h.render(); assert.equal(find(tree, 'confirmation').props.pending, true);
  h.lifecycle.deletion = { commentId: 'one', isDeleting: false, error: 'Could not delete' }; tree = h.render(); confirmation = find(tree, 'confirmation');
  assert.equal(confirmation.props.error, 'Could not delete'); await confirmation.props.onConfirm();
  assert.ok(nodes(h.render()).some(node => node.props['data-comment-id'] === 'one'));
  confirmation.props.onCancel(); assert.equal(find(h.render(), 'confirmation'), undefined);
  assert.deepEqual(h.calls, [['requestDelete', 'one'], ['confirmDelete'], ['cancelDelete']]); h.dispose();
});

test('a requested row scrolls only this list, highlights briefly, and loads missing target pages without retry loops', () => {
  const h = fixture({ highlightCommentId: 'two' }); let tree = h.render();
  assert.equal(h.scrolls.length, 1); assert.equal(h.scrolls[0].top, 220); assert.equal(h.scrolls[0].behavior, 'auto');
  assert.equal(nodes(tree).filter(node => node.props['data-opened-page-comment-highlight']).length, 1);
  assert.equal([...h.timers.values()][0].ms, 2200); h.render(); assert.equal(h.scrolls.length, 1);
  tree = h.expireHighlight(); assert.equal(nodes(tree).some(node => node.props['data-opened-page-comment-highlight']), false);
  const pending = fixture({ highlightCommentId: 'later' }); pending.lifecycle.hasMore = true; pending.render();
  assert.deepEqual(pending.calls, [['loadMore']]); pending.render(); assert.deepEqual(pending.calls, [['loadMore']]);
  pending.lifecycle.isLoadingMore = true; pending.render(); assert.deepEqual(pending.calls, [['loadMore']]);
  pending.lifecycle.items = [...pending.lifecycle.items, pageComment('later')]; pending.lifecycle.isLoadingMore = false; pending.lifecycle.hasMore = false;
  tree = pending.render(); assert.equal(pending.scrolls.length, 1); assert.equal(nodes(tree).filter(node => node.props['data-opened-page-comment-highlight']).length, 1);
  h.dispose(); pending.dispose(); assert.equal(pending.timers.size, 0);
});

test('confirmed posts scroll once and announce each sequence; changing the page resets only the list without replaying old posts', () => {
  const h = fixture(); h.render(); assert.equal(h.scrolls.length, 0);
  h.lifecycle.lastPosted = { projectId: 'project', commentId: 'two', sequence: 1 }; let tree = h.render();
  assert.equal(h.scrolls.length, 1); assert.ok(text(tree).includes('Comment posted.')); h.render(); assert.equal(h.scrolls.length, 1);
  const firstAnnouncementKey = find(nodes(tree).find(node => node.props['aria-live'] === 'polite'), 'span').key;
  h.lifecycle.items = [...h.lifecycle.items, pageComment('three')]; h.lifecycle.lastPosted = { projectId: 'project', commentId: 'three', sequence: 2 }; tree = h.render();
  assert.equal(h.scrolls.length, 2); assert.notEqual(find(nodes(tree).find(node => node.props['aria-live'] === 'polite'), 'span').key, firstAnnouncementKey);
  h.container.scrollTop = 700; h.lifecycle.target = { ...h.lifecycle.target, pageIndex: 3 }; h.lifecycle.lastPosted = null; h.lifecycle.items = [];
  h.render({ pageNumber: 4 }); assert.equal(h.container.scrollTop, 0); assert.equal(h.focused, 1); assert.equal(h.scrolls.length, 2);
  const reopened = fixture(); reopened.lifecycle.lastPosted = { projectId: 'project', commentId: 'two', sequence: 1 }; reopened.render();
  assert.equal(reopened.scrolls.length, 0, 'An old confirmed post must not replay when the panel reopens'); h.dispose(); reopened.dispose();
});

test('panel styles keep63px header/36px tile, independent scrolling and fixed composer without a mobile overlay', () => {
  const css = readFileSync(new URL('../src/components/media/opened-page-comments-panel.css', import.meta.url), 'utf8');
  assert.match(css, /comments-header\s*\{[^}]*63px/); assert.match(css, /comments-close\s*\{[^}]*width:\s*36px;\s*height:\s*36px/);
  assert.match(css, /--interface-icon-size:\s*20px/); assert.match(css, /comments-scroll\s*\{[^}]*min-height:\s*0[^}]*overflow:\s*auto/);
  assert.match(css, /comments-composer\s*\{[^}]*max-height:\s*calc\(100% - 63px\)[^}]*overflow-y:\s*auto/);
  assert.doesNotMatch(css, /(?:position:\s*(?:fixed|absolute)|animation\s*:|transition\s*:)/);
  assert.doesNotMatch(css, /(?:^|\})\s*(?:body|aside|button|textarea)\s*\{/m);
});
