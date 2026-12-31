import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';
import { sourceModule } from './helpers/source-module.mjs';

const item = (id = 'page-comment', projectId = 'project-a') => ({ id, projectId, attachmentId: 'document', pageIndex: 79,
  body: `Comment ${id}`, authorName: 'Alice', authorAvatarUrl: null, createdAt: '2026-12-29T12:00:00.000Z', canDelete: true });
const page = (items = [item()], changes = {}) => ({ projectId: 'project-a', items, totalCount: items.length, nextCursor: null, ...changes });
function setup(kind = 'list', projectId = 'project-a') {
  const requests = [], auth = { user: { id: 'alice' }, loginSession: {} };
  const changes = sourceModule('src/features/media-interactions/projectPageCommentChanges.ts');
  const name = kind === 'list' ? 'useProjectPageComments' : 'useProjectPageCommentDeletion';
  const hook = hookHarness(new URL(`../src/features/media-interactions/${name}.ts`, import.meta.url), name, {}, auth, [projectId], undefined, {
    './projectPageCommentChanges': changes,
    './mediaInteractionRequest': { mediaInteractionRequest(path, init, required, account) {
      const response = deferred(); requests.push({ path, init, required, account, ...response }); return response.promise;
    } },
  }, { URLSearchParams });
  return { hook, auth, changes, requests };
}

test('project-page list is silent for a null/public target and uses the authorized read transport', async () => {
  const h = setup('list', null);
  try {
    await h.hook.flush(); h.hook.value.reload(); h.hook.value.loadMore(); await h.hook.flush();
    assert.equal(h.requests.length, 0); assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.totalCount, null);
    h.hook.options(['project-a']); await h.hook.flush();
    assert.equal(h.requests.length, 1); assert.equal(h.requests[0].path, '/api/media-interactions/project-comments?projectId=project-a');
    assert.equal(h.requests[0].init, undefined); assert.equal(h.requests[0].required, false); assert.equal(h.requests[0].account, 'alice');
    h.requests[0].resolve(page()); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.items[0].attachmentId, 'document');
    assert.equal(h.hook.value.items[0].pageIndex, 79); assert.equal(h.hook.value.totalCount, 1);
  } finally { h.hook.dispose(); }
});

test('list pagination locks duplicate requests, preserves existing rows and removes overlap by stable comment id', async () => {
  const h = setup();
  try {
    await h.hook.flush(); h.requests[0].resolve(page([item('first')], { totalCount: 3, nextCursor: 'opaque+cursor' })); await h.hook.flush();
    const loadMore = h.hook.value.loadMore; loadMore(); loadMore(); await h.hook.flush();
    assert.equal(h.requests.length, 2); assert.equal(h.hook.value.isLoadingMore, true); assert.equal(h.hook.value.items.length, 1);
    const url = new URL(h.requests[1].path, 'https://test.invalid'); assert.equal(url.searchParams.get('cursor'), 'opaque+cursor');
    h.requests[1].resolve(page([item('first'), item('second'), item('third')], { totalCount: 3 })); await h.hook.flush();
    assert.deepEqual(Array.from(h.hook.value.items, row => row.id), ['first', 'second', 'third']);
    assert.equal(h.hook.value.hasMore, false); assert.equal(h.hook.value.isLoadingMore, false);
    h.hook.value.loadMore(); assert.equal(h.requests.length, 2);
  } finally { h.hook.dispose(); }
});

for (const boundary of ['project', 'account', 'login', 'null', 'unmount']) {
  test(`list responses and retained callbacks cannot cross the ${boundary} boundary`, async () => {
    const h = setup();
    try {
      await h.hook.flush(); const oldReload = h.hook.value.reload;
      if (boundary === 'project') h.hook.options(['project-b']);
      if (boundary === 'account') { h.auth.user = { id: 'bob' }; h.hook.rerender(); }
      if (boundary === 'login') { h.auth.loginSession = {}; h.hook.rerender(); }
      if (boundary === 'null') h.hook.options([null]);
      if (boundary === 'unmount') h.hook.dispose();
      await h.hook.flush(); oldReload();
      assert.equal(h.requests.length, ['null', 'unmount'].includes(boundary) ? 1 : 2);
      h.requests[0].resolve(page([item('stale')])); await h.hook.flush();
      assert.ok(h.hook.value.items.every(row => row.id !== 'stale'));
      if (!['null', 'unmount'].includes(boundary)) {
        const id = boundary === 'project' ? 'project-b' : 'project-a';
        h.requests[1].resolve(page([item('current', id)], { projectId: id })); await h.hook.flush();
        assert.equal(h.hook.value.items[0].id, 'current');
      }
    } finally { h.hook.dispose(); }
  });
}

test('load-more failures retain prior rows and the same cursor for a deliberate retry', async () => {
  const h = setup();
  try {
    await h.hook.flush(); h.requests[0].resolve(page([item('first')], { totalCount: 2, nextCursor: 'next' })); await h.hook.flush();
    h.hook.value.loadMore(); await h.hook.flush(); h.requests[1].reject(new Error('Offline')); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.error, 'Offline');
    assert.equal(h.hook.value.items.length, 1); assert.equal(h.hook.value.totalCount, 2); assert.equal(h.hook.value.hasMore, true);
    h.hook.value.loadMore(); await h.hook.flush(); assert.equal(h.requests[2].path, h.requests[1].path);
    h.requests[2].resolve(page([item('second')], { totalCount: 2 })); await h.hook.flush();
    assert.equal(h.hook.value.error, null); assert.equal(h.hook.value.items.length, 2);
  } finally { h.hook.dispose(); }
});

test('confirmed page changes reload only the matching project and discard an older pagination response', async () => {
  const h = setup();
  try {
    await h.hook.flush(); h.requests[0].resolve(page([item('first')], { totalCount: 2, nextCursor: 'next' })); await h.hook.flush();
    h.hook.value.loadMore(); await h.hook.flush();
    h.changes.notifyProjectPageCommentsChanged('other'); assert.equal(h.requests.length, 2);
    h.changes.notifyProjectPageCommentsChanged('project-a'); await h.hook.flush(); assert.equal(h.requests.length, 3);
    h.requests[2].resolve(page([item('new')])); await h.hook.flush();
    h.requests[1].resolve(page([item('old-more')])); await h.hook.flush();
    assert.deepEqual(Array.from(h.hook.value.items, row => row.id), ['new']);
    h.hook.dispose(); h.changes.notifyProjectPageCommentsChanged('project-a'); assert.equal(h.requests.length, 3);
  } finally { h.hook.dispose(); }
});

test('a confirmed new page comment remains in the project discussion beyond its first100 rows and deduplicates on pagination', async () => {
  const h = setup(), first = Array.from({ length: 100 }, (_, index) => item(`first-${index}`));
  const added = { ...item('confirmed-new'), createdAt: '2026-12-30T12:00:00.000Z' };
  try {
    await h.hook.flush(); h.requests[0].resolve(page(first, { totalCount: 101, nextCursor: 'more' })); await h.hook.flush();
    h.changes.notifyProjectPageCommentsChanged('project-a', { comment: added }); await h.hook.flush();
    assert.equal(h.hook.value.items.some(row => row.id === added.id), true, 'The confirmed row appears before the reload completes');
    h.requests[1].resolve(page(first, { totalCount: 102, nextCursor: 'more' })); await h.hook.flush();
    assert.equal(h.hook.value.items.length, 101); assert.equal(h.hook.value.totalCount, 102);
    assert.equal(h.hook.value.items.filter(row => row.id === added.id).length, 1);
    h.hook.value.loadMore(); await h.hook.flush();
    h.requests[2].resolve(page([item('last-old'), added], { totalCount: 102 })); await h.hook.flush();
    assert.equal(h.hook.value.items.length, 102); assert.equal(h.hook.value.items.filter(row => row.id === added.id).length, 1);
    assert.equal(h.hook.value.hasMore, false);
  } finally { h.hook.dispose(); }
});

test('a confirmed deletion immediately leaves the project discussion and stale page responses cannot resurrect it', async () => {
  const h = setup(), first = Array.from({ length: 100 }, (_, index) => item(`row-${index}`));
  const removed = first[5];
  try {
    await h.hook.flush(); h.requests[0].resolve(page(first, { totalCount: 101, nextCursor: 'more' })); await h.hook.flush();
    h.hook.value.loadMore(); await h.hook.flush();
    h.changes.notifyProjectPageCommentsChanged('project-a', { deletedId: removed.id }); await h.hook.flush();
    assert.equal(h.hook.value.items.some(row => row.id === removed.id), false);
    h.requests[2].resolve(page(first.filter(row => row.id !== removed.id), { totalCount: 100, nextCursor: 'more' })); await h.hook.flush();
    h.requests[1].resolve(page([removed, item('tail')], { totalCount: 101 })); await h.hook.flush();
    assert.equal(h.hook.value.items.some(row => row.id === removed.id), false); assert.equal(h.hook.value.totalCount, 100);
    h.hook.value.loadMore(); await h.hook.flush();
    h.requests[3].resolve(page([removed, item('tail')], { totalCount: 100 })); await h.hook.flush();
    assert.equal(h.hook.value.items.some(row => row.id === removed.id), false); assert.equal(h.hook.value.items.length, 100);
  } finally { h.hook.dispose(); }
});

for (const boundary of ['project', 'account', 'login', 'null']) test(`confirmed project-discussion payloads cannot cross the ${boundary} scope`, async () => {
  const h = setup(), first = Array.from({ length: 100 }, (_, index) => item(`row-${index}`));
  try {
    await h.hook.flush(); h.requests[0].resolve(page(first, { totalCount: 101, nextCursor: 'more' })); await h.hook.flush();
    const added = item('old-scope-confirmed');
    h.changes.notifyProjectPageCommentsChanged('project-a', { comment: added }); await h.hook.flush();
    assert.ok(h.hook.value.items.some(row => row.id === added.id));
    if (boundary === 'project') h.hook.options(['project-b']);
    if (boundary === 'account') { h.auth.user = { id: 'bob' }; h.hook.rerender(); }
    if (boundary === 'login') { h.auth.loginSession = {}; h.hook.rerender(); }
    if (boundary === 'null') h.hook.options([null]);
    await h.hook.flush(); assert.equal(h.hook.value.items.some(row => row.id === added.id), false);
    h.requests[1].resolve(page([added])); await h.hook.flush();
    assert.equal(h.hook.value.items.some(row => row.id === added.id), false, 'The old refresh cannot restore its confirmed cache');
    if (boundary !== 'null') {
      h.requests[2].resolve(page([], { projectId: boundary === 'project' ? 'project-b' : 'project-a' })); await h.hook.flush();
      assert.equal(h.hook.value.items.length, 0); assert.equal(h.hook.value.totalCount, 0);
    }
  } finally { h.hook.dispose(); }
});

for (const malformed of [page([], { projectId: 'other' }), page([item('wrong', 'other')]), page([{ ...item(), pageIndex: -1 }]), page([item()], { totalCount: -1 }), page([item()], { nextCursor: '' })]) {
  test('list rejects a malformed or wrongly scoped response without exposing its rows', async () => {
    const h = setup();
    try {
      await h.hook.flush(); h.requests[0].resolve(malformed); await h.hook.flush();
      assert.equal(h.hook.value.phase, 'error'); assert.equal(h.hook.value.items.length, 0); assert.equal(h.hook.value.totalCount, null);
    } finally { h.hook.dispose(); }
  });
}

test('deletion makes no read, requires an author-scoped item and sends only its canonical page target', async () => {
  const h = setup('delete'); let changed = 0, change;
  const unsubscribe = h.changes.subscribeProjectPageCommentChanges('project-a', value => { changed++; change = value; });
  try {
    await h.hook.flush(); assert.equal(h.requests.length, 0);
    assert.equal(await h.hook.value.deleteComment({ ...item(), canDelete: false }), false);
    assert.equal(await h.hook.value.deleteComment(item('other', 'other-project')), false);
    assert.equal(h.requests.length, 0);
    const deleting = h.hook.value.deleteComment(item('opaque/id'));
    const duplicate = h.hook.value.deleteComment(item('opaque/id')); await h.hook.flush();
    assert.equal(await duplicate, false); assert.equal(h.requests.length, 1); assert.equal(h.hook.value.deletingId, 'opaque/id');
    assert.equal(h.requests[0].path, '/api/media-interactions/comments/opaque%2Fid');
    assert.equal(h.requests[0].init.method, 'DELETE'); assert.equal(h.requests[0].required, true); assert.equal(h.requests[0].account, 'alice');
    assert.deepEqual(JSON.parse(h.requests[0].init.body), { projectId: 'project-a', attachmentId: 'document', pageIndex: 79 });
    assert.equal(changed, 0); h.requests[0].resolve({ comments: [] }); assert.equal(await deleting, true); await h.hook.flush();
    assert.equal(changed, 1); assert.equal(h.hook.value.deletingId, null); assert.equal(h.hook.value.error, null);
    assert.deepEqual(JSON.parse(JSON.stringify(change)), { deletedId: 'opaque/id' });
  } finally { unsubscribe(); h.hook.dispose(); }
});

test('failed deletion keeps an error for confirmation retry and does not emit a successful change', async () => {
  const h = setup('delete'); let changed = 0;
  const unsubscribe = h.changes.subscribeProjectPageCommentChanges('project-a', () => changed++);
  try {
    await h.hook.flush(); const first = h.hook.value.deleteComment(item()); await h.hook.flush();
    h.requests[0].reject(new Error('Permission revoked')); assert.equal(await first, false); await h.hook.flush();
    assert.equal(h.hook.value.error, 'Permission revoked'); assert.equal(changed, 0);
    h.hook.value.clearError(); await h.hook.flush(); assert.equal(h.hook.value.error, null);
    const retry = h.hook.value.deleteComment(item()); await h.hook.flush();
    h.requests[1].resolve({ comments: [] }); assert.equal(await retry, true); await h.hook.flush(); assert.equal(changed, 1);
  } finally { unsubscribe(); h.hook.dispose(); }
});

for (const boundary of ['project', 'account', 'login', 'null', 'unmount']) {
  test(`deletion confirmation cannot update or notify after the ${boundary} boundary`, async () => {
    const h = setup('delete'); let changed = 0;
    const unsubscribe = h.changes.subscribeProjectPageCommentChanges('project-a', () => changed++);
    try {
      await h.hook.flush(); const oldDelete = h.hook.value.deleteComment, deleting = oldDelete(item()); await h.hook.flush();
      if (boundary === 'project') h.hook.options(['project-b']);
      if (boundary === 'account') { h.auth.user = { id: 'bob' }; h.hook.rerender(); }
      if (boundary === 'login') { h.auth.loginSession = {}; h.hook.rerender(); }
      if (boundary === 'null') h.hook.options([null]);
      if (boundary === 'unmount') h.hook.dispose();
      await h.hook.flush(); assert.equal(await oldDelete(item()), false); assert.equal(h.requests.length, 1);
      h.requests[0].resolve({ comments: [] }); assert.equal(await deleting, false); await h.hook.flush();
      assert.equal(changed, 0); assert.equal(h.hook.value.error, null);
    } finally { unsubscribe(); h.hook.dispose(); }
  });
}
