import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';
import { sourceModule } from './helpers/source-module.mjs';

const target = (pageIndex = 2, changes = {}) => ({ projectId: 'project', attachmentId: 'document', pageIndex, label: `Page ${pageIndex + 1}`, pageKind: 'document', ...changes });
const row = (id = 'comment', changes = {}) => ({ id, projectId: 'project', attachmentId: 'document', pageIndex: 2,
  body: 'Canonical comment', authorName: 'Alice', authorAvatarUrl: null, createdAt: '2026-12-29T12:00:00.000Z', canDelete: true, ...changes });
const page = (items = [row()], changes = {}) => ({ projectId: 'project', items, totalCount: items.length, nextCursor: null, ...changes });
function setup({ projectId = 'project', value = target(), enabled = true, guest = false } = {}) {
  const requests = [], gates = [], events = [];
  const auth = { isAuthenticated: !guest, user: guest ? null : { id: 'alice' }, loginSession: {}, requestAuthenticatedDestination: value => gates.push(value) };
  const changes = sourceModule('src/features/media-interactions/projectPageCommentChanges.ts');
  const unsubscribe = changes.subscribeProjectPageCommentChanges('project', change => events.push(change));
  const hook = hookHarness(new URL('../src/features/media-interactions/useOpenedPageComments.ts', import.meta.url), 'useOpenedPageComments', {}, auth,
    [projectId, value, enabled], undefined, {
      '../../types/comments': sourceModule('src/types/comments.ts'), './projectPageCommentChanges': changes,
      '../reads/pageHeadings': { readPageHeading: (id, index) => `${id} heading ${index}` },
      './useMediaInteractions': { mediaDeepLink(value) { return new URL(`https://portalink.test/p/creator/c/portal/${value.projectId}?${new URLSearchParams({media:value.attachmentId,page:String(value.pageIndex+1)})}`); } },
      './mediaInteractionRequest': { mediaInteractionRequest(path, init, required, account) { const response = deferred(); requests.push({ path, init, required, account, ...response }); return response.promise; } },
    }, { URLSearchParams });
  const reads = () => requests.filter(request => !request.init);
  const writes = () => requests.filter(request => request.init);
  return { hook, auth, requests, gates, events, changes, reads, writes, dispose() { hook.dispose(); unsubscribe(); },
    async ready(items = [row()], extra = {}) { await hook.flush(); reads().at(-1).resolve(page(items, extra)); await hook.flush(); },
    async select(value, enabled = true, id = 'project') { hook.options([id, value, enabled]); await hook.flush(); } };
}

test('closed/null scopes do not read or write and filtered reads use canonical page coordinates', async () => {
  const h = setup({ enabled: false });
  try {
    await h.hook.flush(); h.hook.value.setBody('hidden'); assert.equal(await h.hook.value.submit(), false); assert.equal(h.requests.length, 0);
    await h.select(null); assert.equal(h.requests.length, 0);
    await h.select(target()); const read = h.reads()[0], query = new URL(read.path, 'https://test.invalid').searchParams;
    assert.equal(query.get('projectId'), 'project'); assert.equal(query.get('attachmentId'), 'document'); assert.equal(query.get('pageIndex'), '2');
    assert.equal(read.required, false); assert.equal(read.account, 'alice');
    read.resolve(page()); await h.hook.flush(); assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.totalCount, 1);
  } finally { h.dispose(); }
});

test('page drafts survive navigation and panel toggles; image drafts follow stable attachment identity through reorder', async () => {
  const h = setup();
  try {
    await h.ready(); h.hook.value.setBody('  exact A\n '); await h.hook.flush();
    await h.select(target(3)); await h.ready([row('b', { pageIndex: 3 })]); h.hook.value.setBody('B'); await h.hook.flush();
    await h.select(target()); assert.equal(h.hook.value.composer.body, '  exact A\n ');
    await h.select(null, false); await h.select(target()); assert.equal(h.hook.value.composer.body, '  exact A\n ');
    const image = target(1, { attachmentId: 'image', pageKind: 'image' });
    await h.select(image); await h.ready([row('historical', { attachmentId: 'image', pageIndex: 0 })]);
    h.hook.value.setBody('Same photograph'); await h.hook.flush(); const count = h.reads().length;
    await h.select({ ...image, pageIndex: 5 });
    assert.equal(h.hook.value.composer.body, 'Same photograph'); assert.equal(h.reads().length, count);
    assert.equal(h.hook.value.items[0].pageIndex, 0, 'Historic persisted image index is preserved for deletion');
  } finally { h.dispose(); }
});

test('submit captures its original target, prevents duplicates, and cannot clear another page draft', async () => {
  const h = setup();
  try {
    await h.ready(); h.hook.value.setBody('  A draft\n'); await h.hook.flush();
    const posting = h.hook.value.submit(), duplicate = h.hook.value.submit(); await h.hook.flush();
    assert.equal(await duplicate, false); assert.equal(h.writes().length, 1); assert.equal(h.hook.value.composer.isSubmitting, true);
    const request = h.writes()[0], body = JSON.parse(request.init.body);
    assert.equal(body.attachmentId, 'document'); assert.equal(body.pageIndex, 2); assert.equal(body.body, 'A draft'); assert.equal(body.pageHeading, 'document heading 2');
    await h.select(target(3)); await h.ready([row('b', { pageIndex: 3 })]); h.hook.value.setBody('B stays'); await h.hook.flush();
    assert.equal(h.hook.value.postingTarget.pageIndex, 2);
    assert.equal(h.hook.value.isPostingAny, true); assert.equal(h.hook.value.composer.isSubmitting, false);
    assert.equal(await h.hook.value.submit(), false); assert.equal(h.writes().length, 1, 'The global lock does not dispatch another page post');
    const posted = row('actual-new-id', { body: 'A draft', createdAt: '2026-12-29T12:01:00.000Z' });
    request.resolve({ postedComment: posted, comments: [] }); assert.equal(await posting, true); await h.hook.flush();
    assert.equal(h.hook.value.composer.body, 'B stays'); assert.equal(h.hook.value.items[0].id, 'b'); assert.equal(h.hook.value.postingTarget, null);
    assert.equal(h.events.length, 1); assert.equal(h.events[0].comment.id, 'actual-new-id');
    h.reads().at(-1).resolve(page([row()], { totalCount: 201, nextCursor: 'older-pages' })); await h.hook.flush();
    await h.select(target());
    assert.equal(h.hook.value.composer.body, ''); assert.equal(h.hook.value.lastPosted.commentId, 'actual-new-id');
    assert.equal(h.hook.value.totalCount, 201); assert.ok(h.hook.value.items.some(item => item.id === 'actual-new-id'));
  } finally { h.dispose(); }
});

test('post failures preserve exact draft/error and retries cannot dispatch stale text after editing', async () => {
  const h = setup();
  try {
    await h.ready(); const text = '  keep every character\n\n ';
    h.hook.value.setBody(text); await h.hook.flush(); const posting = h.hook.value.submit(); await h.hook.flush();
    h.writes()[0].reject(new Error('Rate limited. Try again in 20 seconds.')); assert.equal(await posting, false); await h.hook.flush();
    assert.equal(h.hook.value.composer.body, text); assert.equal(h.hook.value.composer.error, 'Rate limited. Try again in 20 seconds.');
    const retry = h.hook.value.composer.retry;
    await h.select(target(3)); await h.ready([row('b', { pageIndex: 3 })]); assert.equal(h.hook.value.composer.error, null);
    await h.select(target()); assert.equal(h.hook.value.composer.body, text);
    h.hook.value.setBody('revised'); await h.hook.flush(); retry(); await h.hook.flush(); assert.equal(h.writes().length, 1);
    const revised = h.hook.value.submit(); await h.hook.flush(); h.writes()[1].resolve({ postedComment: row('revised', { body: 'revised' }) });
    assert.equal(await revised, true); await h.hook.flush(); assert.equal(h.hook.value.composer.body, '');
  } finally { h.dispose(); }
});

test('validation never truncates a draft and guest submission opens the exact page intent without posting', async () => {
  const h = setup({ guest: true });
  try {
    await h.ready(); h.hook.value.setBody('guest draft'); await h.hook.flush();
    assert.equal(await h.hook.value.submit(), false); assert.equal(h.writes().length, 0); assert.equal(h.gates.length, 1);
    const url = new URL(h.gates[0].path, 'https://test.invalid'); assert.equal(url.searchParams.get('page'), '3'); assert.equal(url.searchParams.get('view'), 'page');
    assert.equal(h.hook.value.composer.body, 'guest draft');
    h.auth.isAuthenticated = true; h.auth.user = { id: 'alice' }; h.auth.loginSession = {}; h.hook.rerender(); await h.hook.flush();
    h.hook.value.setBody('x'.repeat(1001)); await h.hook.flush(); assert.equal(await h.hook.value.submit(), false); await h.hook.flush();
    assert.equal(h.hook.value.composer.body.length, 1001); assert.match(h.hook.value.composer.error, /1000/); assert.equal(h.writes().length, 0);
  } finally { h.dispose(); }
});

for (const boundary of ['project', 'account', 'login', 'unmount']) {
  test(`late posts and retained callbacks cannot affect a replacement ${boundary} scope`, async () => {
    const h = setup();
    try {
      await h.ready(); h.hook.value.setBody('old'); await h.hook.flush(); const oldSet = h.hook.value.setBody, oldSubmit = h.hook.value.submit, posting = oldSubmit(); await h.hook.flush();
      if (boundary === 'project') await h.select(target(2, { projectId: 'other' }), true, 'other');
      if (boundary === 'account') { h.auth.user = { id: 'bob' }; h.hook.rerender(); await h.hook.flush(); }
      if (boundary === 'login') { h.auth.loginSession = {}; h.hook.rerender(); await h.hook.flush(); }
      if (boundary === 'unmount') h.hook.dispose();
      oldSet('stale'); assert.equal(await oldSubmit(), false);
      h.writes()[0].resolve({ postedComment: row('old-success', { body: 'old' }) }); assert.equal(await posting, false); await h.hook.flush();
      assert.notEqual(h.hook.value.composer.body, 'stale'); assert.ok(h.hook.value.items.every(item => item.id !== 'old-success'));
      if (boundary === 'account' || boundary === 'login') { assert.equal(h.events.length, 1); assert.equal(h.events[0].comment, undefined, 'Old account permissions/body must not enter the new account cache'); }
      else assert.equal(h.events.length, 0);
    } finally { h.dispose(); }
  });
}

test('deletion requires confirmation and captures the persisted historical image target across page changes', async () => {
  const h = setup({ value: target(5, { attachmentId: 'image', pageKind: 'image' }) });
  try {
    await h.ready([row('historic/id', { attachmentId: 'image', pageIndex: 1 }), row('other', { attachmentId: 'image', pageIndex: 4, canDelete: false })]);
    h.hook.value.requestDelete('other'); assert.equal(h.hook.value.deletionRequestId, null);
    h.hook.value.requestDelete('historic/id'); await h.hook.flush(); assert.equal(h.writes().length, 0);
    await h.select(target(3)); await h.ready([row('b', { pageIndex: 3 })]);
    const deleting = h.hook.value.confirmDelete(), duplicate = h.hook.value.confirmDelete(); await h.hook.flush();
    assert.equal(await duplicate, false); assert.equal(h.writes().length, 1);
    const request = h.writes()[0]; assert.equal(request.path, '/api/media-interactions/comments/historic%2Fid');
    assert.deepEqual(JSON.parse(request.init.body), { projectId: 'project', attachmentId: 'image', pageIndex: 1 });
    request.resolve({ comments: [] }); assert.equal(await deleting, true); await h.hook.flush();
    assert.equal(h.events[0].deletedId, 'historic/id'); assert.equal(h.hook.value.items[0].id, 'b'); assert.equal(h.hook.value.deletionRequestId, null);
  } finally { h.dispose(); }
});

test('failed deletion keeps confirmation/error, and its old retry cannot confirm a new account selection', async () => {
  const h = setup();
  try {
    await h.ready(); h.hook.value.requestDelete('comment'); await h.hook.flush(); const deleting = h.hook.value.confirmDelete(); await h.hook.flush();
    h.writes()[0].reject(new Error('Delete failed exactly.')); assert.equal(await deleting, false); await h.hook.flush();
    assert.equal(h.hook.value.deletion.error, 'Delete failed exactly.'); const retry = h.hook.value.deletion.retry;
    h.auth.user = { id: 'bob' }; h.auth.loginSession = {}; h.hook.rerender(); await h.hook.flush();
    h.reads().at(-1).resolve(page([row('bob-own')])); await h.hook.flush(); h.hook.value.requestDelete('bob-own'); await h.hook.flush();
    retry(); await h.hook.flush(); assert.equal(h.writes().length, 1); assert.equal(h.hook.value.deletionRequestId, 'bob-own');
    h.hook.value.cancelDelete(); await h.hook.flush(); assert.equal(h.hook.value.deletionRequestId, null);
  } finally { h.dispose(); }
});

test('filtered pagination retries without duplicates and external confirmed changes preserve new rows outside the first100', async () => {
  const h = setup();
  try {
    await h.ready([row()], { totalCount: 205, nextCursor: 'cursor-1' });
    h.hook.value.loadMore(); h.hook.value.loadMore(); await h.hook.flush(); assert.equal(h.reads().length, 2);
    h.reads()[1].reject(new Error('Page load failed')); await h.hook.flush();
    assert.equal(h.hook.value.items.length, 1); assert.equal(h.hook.value.loadError, 'Page load failed'); assert.equal(h.hook.value.hasMore, true);
    h.hook.value.loadMore(); await h.hook.flush(); h.reads()[2].resolve(page([row(), row('second')], { totalCount: 205, nextCursor: null })); await h.hook.flush();
    assert.equal(h.hook.value.items.length, 2);
    const added = row('external-new', { createdAt: '2026-12-29T12:01:00.000Z' });
    h.changes.notifyProjectPageCommentsChanged('project', { comment: added }); await h.hook.flush();
    h.reads().at(-1).resolve(page([row()], { totalCount: 206, nextCursor: 'cursor-1' })); await h.hook.flush();
    assert.ok(h.hook.value.items.some(item => item.id === 'external-new')); assert.equal(h.hook.value.totalCount, 206);
    h.changes.notifyProjectPageCommentsChanged('project', { deletedId: 'external-new' }); await h.hook.flush();
    h.reads().at(-1).resolve(page([row()], { totalCount: 205 })); await h.hook.flush();
    assert.ok(h.hook.value.items.every(item => item.id !== 'external-new'));
  } finally { h.dispose(); }
});

test('read failures preserve the draft, retry the same filter, and reject another page response', async () => {
  const h = setup();
  try {
    await h.hook.flush(); h.hook.value.setBody('draft while loading'); await h.hook.flush();
    h.reads()[0].reject(new Error('Read access is unavailable.')); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'error'); assert.equal(h.hook.value.loadError, 'Read access is unavailable.');
    assert.equal(h.hook.value.composer.body, 'draft while loading');
    h.hook.value.reload(); await h.hook.flush(); assert.equal(h.reads()[1].path, h.reads()[0].path);
    h.reads()[1].resolve(page([row('wrong-page', { pageIndex: 3 })])); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'error'); assert.equal(h.hook.value.items.length, 0);
    h.hook.value.reload(); await h.hook.flush(); h.reads()[2].resolve(page()); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.composer.body, 'draft while loading');
  } finally { h.dispose(); }
});

test('an older read cannot erase a confirmed post and edits made during the flight stay verbatim', async () => {
  const h = setup();
  try {
    await h.hook.flush(); h.hook.value.setBody('send this'); await h.hook.flush();
    const posting = h.hook.value.submit(); await h.hook.flush();
    h.hook.value.setBody('  a newer draft\n '); await h.hook.flush();
    h.writes()[0].resolve({ postedComment: row('confirmed', { body: 'send this' }) }); assert.equal(await posting, true); await h.hook.flush();
    h.reads()[0].resolve(page([row('stale')])); await h.hook.flush();
    h.reads()[1].resolve(page([row()], { totalCount: 202, nextCursor: 'next' })); await h.hook.flush();
    assert.equal(h.hook.value.composer.body, '  a newer draft\n ');
    assert.ok(h.hook.value.items.some(item => item.id === 'confirmed')); assert.ok(h.hook.value.items.every(item => item.id !== 'stale'));
    assert.equal(h.hook.value.lastPosted.commentId, 'confirmed');
  } finally { h.dispose(); }
});

test('a confirmed external deletion invalidates an older paginated read before it can resurrect the row', async () => {
  const h = setup();
  try {
    await h.ready([row()], { totalCount: 101, nextCursor: 'next' });
    h.hook.value.loadMore(); await h.hook.flush();
    h.changes.notifyProjectPageCommentsChanged('project', { deletedId: 'comment' }); await h.hook.flush();
    h.reads()[1].resolve(page([row()], { totalCount: 101 })); await h.hook.flush();
    h.reads()[2].resolve(page([], { totalCount: 0 })); await h.hook.flush();
    assert.equal(h.hook.value.items.length, 0); assert.equal(h.hook.value.totalCount, 0);
  } finally { h.dispose(); }
});

test('background refresh keeps loaded rows/count ready, including exact refresh errors and their correct retry filter', async () => {
  const h = setup();
  try {
    await h.ready([row(), row('second')], { totalCount: 205, nextCursor: 'next' });
    h.hook.value.setBody('keep draft'); await h.hook.flush(); h.hook.value.reload(); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.items.length, 2); assert.equal(h.hook.value.totalCount, 205);
    h.reads()[1].reject(new Error('Refresh failed exactly.')); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.items.length, 2); assert.equal(h.hook.value.totalCount, 205);
    assert.equal(h.hook.value.loadError, 'Refresh failed exactly.'); assert.equal(h.hook.value.composer.body, 'keep draft');
    h.hook.value.loadMore(); await h.hook.flush();
    assert.equal(h.reads()[2].path, h.reads()[1].path, 'A refresh retry must not accidentally skip to the next cursor page');
    h.reads()[2].resolve(page([row(), row('second')], { totalCount: 205, nextCursor: 'next' })); await h.hook.flush();
    assert.equal(h.hook.value.loadError, null); assert.equal(h.hook.value.items.length, 2);
  } finally { h.dispose(); }
});

test('a confirmed post is immediately visible and counted once before the exact first100 refresh settles', async () => {
  const h = setup();
  try {
    await h.ready([row()], { totalCount: 200, nextCursor: 'more' }); h.hook.value.setBody('new'); await h.hook.flush();
    const posting = h.hook.value.submit(); await h.hook.flush();
    const posted = row('new-after-200', { body: 'new', createdAt: '2026-12-29T12:01:00.000Z' });
    h.writes()[0].resolve({ postedComment: posted }); assert.equal(await posting, true); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.totalCount, 201);
    assert.deepEqual(Array.from(h.hook.value.items, item => item.id), ['comment', 'new-after-200']);
    assert.equal(h.hook.value.lastPosted.commentId, 'new-after-200');
    h.changes.notifyProjectPageCommentsChanged('project', { comment: posted }); await h.hook.flush();
    assert.equal(h.hook.value.totalCount, 201, 'Repeated delivery of the same confirmed id cannot increment the count twice');
    h.reads().at(-1).resolve(page([row()], { totalCount: 201, nextCursor: 'more' })); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.totalCount, 201);
    assert.ok(h.hook.value.items.some(item => item.id === 'new-after-200'), 'Absence from first100 does not prove deletion');
  } finally { h.dispose(); }
});

test('an authoritative complete-page refresh removes a formerly confirmed overlay absent from the server', async () => {
  const h = setup();
  try {
    await h.ready(); const added = row('later-deleted', { createdAt: '2026-12-29T12:01:00.000Z' });
    h.changes.notifyProjectPageCommentsChanged('project', { comment: added }); await h.hook.flush();
    h.reads().at(-1).resolve(page([row(), added], { totalCount: 2 })); await h.hook.flush();
    assert.equal(h.hook.value.items.length, 2);
    h.hook.value.reload(); await h.hook.flush(); assert.equal(h.hook.value.items.length, 2, 'Keep existing content until the authoritative response arrives');
    h.reads().at(-1).resolve(page([row()], { totalCount: 1, nextCursor: null })); await h.hook.flush();
    assert.deepEqual(Array.from(h.hook.value.items, item => item.id), ['comment']); assert.equal(h.hook.value.totalCount, 1);
    h.hook.value.reload(); await h.hook.flush();
    assert.deepEqual(Array.from(h.hook.value.items, item => item.id), ['comment'], 'The removed overlay cannot resurrect on another refresh');
  } finally { h.dispose(); }
});

test('confirmed deletion updates ready rows/count immediately while its exact filtered refresh is pending', async () => {
  const h = setup();
  try {
    await h.ready([row(), row('survivor')], { totalCount: 2 }); h.hook.value.requestDelete('comment'); await h.hook.flush();
    const deleting = h.hook.value.confirmDelete(); await h.hook.flush();
    h.writes()[0].resolve({}); assert.equal(await deleting, true); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.totalCount, 1);
    assert.deepEqual(Array.from(h.hook.value.items, item => item.id), ['survivor']);
    assert.equal(h.hook.value.deletionRequestId, null);
    h.reads().at(-1).resolve(page([row('survivor')], { totalCount: 1 })); await h.hook.flush();
    assert.equal(h.hook.value.totalCount, 1);
  } finally { h.dispose(); }
});
