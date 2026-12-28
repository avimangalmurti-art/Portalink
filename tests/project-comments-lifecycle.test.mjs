import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';
import { sourceModule } from './helpers/source-module.mjs';

const domain = sourceModule('src/types/comments.ts');
const plain = value => JSON.parse(JSON.stringify(value));
const comment = (id, projectId = 'a', parentId = null) => ({
  id, projectId, parentId, rootId: parentId, body: `Body ${id}`,
  author: { profileId: 'author', name: 'Author', initials: 'A' },
  createdAt: '2026-12-28T12:00:00Z', canDelete: false,
});
const conversation = (projectId, rows = []) => ({ projectId, totalCount: rows.length,
  threads: rows.filter(row => row.parentId === null).map(root => ({
    comment: root, replies: rows.filter(row => row.rootId === root.id),
  })),
});

function fixture({ guest = false } = {}) {
  const rows = [comment('root-a'), comment('other-a'), comment('root-b', 'b')];
  const writes = [], reads = [], gates = [];
  let read = async projectId => conversation(projectId, rows.filter(row => row.projectId === projectId));
  let create = async (projectId, body, parentId) => {
    const posted = { ...comment(`posted-${writes.length}`, projectId, parentId), body: body.trim() };
    rows.push(posted);
    return posted;
  };
  const auth = { isAuthenticated: !guest, user: guest ? null : { id: 'account-a' },
    requestAuthenticatedDestination: intent => gates.push(intent) };
  const service = {
    listComments(projectId) { reads.push(projectId); return read(projectId); },
    createComment(projectId, body) { writes.push({ projectId, body, parentId: null }); return create(projectId, body, null); },
    createReply(projectId, parentId, body) { writes.push({ projectId, body, parentId }); return create(projectId, body, parentId); },
    async deleteComment() {},
  };
  const hook = hookHarness(new URL('../src/features/comments/useProjectComments.ts', import.meta.url),
    'useProjectComments', { comments: service }, auth, ['a'], undefined, {
      '../../types/comments': domain,
      '../auth/interactionIntent': { interactionIntent: label => ({ path: '/project', label }) },
    });
  return { hook, auth, rows, writes, reads, gates,
    setRead(next) { read = next; }, setCreate(next) { create = next; },
    changeScope(kind) {
      if (kind === 'project') hook.options(['b']);
      else { auth.user = { id: 'account-b' }; hook.rerender(); }
    },
  };
}

test('a confirmed post is revealed only after its canonical row is ready, with a distinct sequence per post', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  const write = deferred(), list = deferred(); h.setCreate(() => write.promise);
  h.hook.value.setBody('  Exact draft\ntext  '); await h.hook.flush();
  h.hook.value.submit(); h.hook.value.submit(); await h.hook.flush();
  assert.equal(h.writes.length, 1);
  assert.equal(h.hook.value.lastPosted, null);
  assert.equal(h.hook.value.pending[0].body, 'Exact draft\ntext');
  h.setRead(() => list.promise); write.resolve(comment('confirmed')); await h.hook.flush();
  assert.equal(h.hook.value.phase, 'loading');
  assert.equal(h.hook.value.composer.body, '');
  assert.equal(h.hook.value.lastPosted, null);
  list.resolve(conversation('a', h.rows)); await h.hook.flush();
  assert.equal(h.hook.value.phase, 'ready');
  assert.equal(h.hook.value.lastPosted, null, 'An acknowledgement cannot reveal a row missing from the canonical list');
  h.rows.push(comment('confirmed'));
  h.setRead(async projectId => conversation(projectId, h.rows.filter(row => row.projectId === projectId)));
  h.hook.value.reload(); await h.hook.flush();
  const first = plain(h.hook.value.lastPosted);
  assert.deepEqual(first, { projectId: 'a', commentId: 'confirmed', sequence: 1 });
  h.hook.rerender(); await h.hook.flush(); assert.deepEqual(plain(h.hook.value.lastPosted), first);
  h.setCreate(async projectId => { const row = comment('confirmed-2', projectId); h.rows.push(row); return row; });
  h.hook.value.setBody('Second post'); await h.hook.flush(); h.hook.value.submit(); await h.hook.flush();
  assert.deepEqual(plain(h.hook.value.lastPosted), { projectId: 'a', commentId: 'confirmed-2', sequence: 2 });
});

test('a reply reveals its exact nested row, clears only its submitted draft, and preserves the root draft', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  h.hook.value.setBody('Unposted root draft'); h.hook.value.resumeReply('root-a'); await h.hook.flush();
  h.hook.value.setReplyBody('Reply draft'); await h.hook.flush(); h.hook.value.submitReply(); await h.hook.flush();
  assert.deepEqual(plain(h.hook.value.lastPosted), { projectId: 'a', commentId: 'posted-1', sequence: 1 });
  assert.equal(h.hook.value.threads[0].replies[0].id, 'posted-1');
  assert.equal(h.hook.value.composer.body, 'Unposted root draft');
  assert.equal(h.hook.value.replyingToId, null);
  h.hook.value.resumeReply('root-a'); await h.hook.flush(); assert.equal(h.hook.value.replyComposer.body, '');
});

for (const returned of [undefined, comment('wrong-scope', 'b')]) {
  test(`an ${returned ? 'incorrect-project' : 'older undefined'} acknowledgement never emits a reveal`, async t => {
    const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
    h.setCreate(async () => returned);
    h.hook.value.setBody('A post'); await h.hook.flush(); h.hook.value.submit(); await h.hook.flush();
    assert.equal(h.writes.length, 1); assert.equal(h.hook.value.composer.body, '');
    assert.equal(h.hook.value.phase, 'ready'); assert.equal(h.hook.value.lastPosted, null);
  });
}

test('an acknowledged post waits through a failed canonical read until explicit reload succeeds', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  h.setRead(async () => { throw new domain.CommentServiceError('network', 'List unavailable'); });
  h.hook.value.setBody('Post before read failure'); await h.hook.flush(); h.hook.value.submit(); await h.hook.flush();
  assert.equal(h.hook.value.phase, 'error'); assert.equal(h.hook.value.lastPosted, null);
  assert.equal(h.hook.value.composer.body, '', 'The write itself was acknowledged');
  h.setRead(async projectId => conversation(projectId, h.rows.filter(row => row.projectId === projectId)));
  h.hook.value.reload(); await h.hook.flush();
  assert.equal(h.hook.value.lastPosted.commentId, 'posted-1'); assert.equal(h.writes.length, 1);
});

test('a failed post retains exact text and explicit retry cannot duplicate a pending or confirmed request', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  h.setCreate(async () => { throw new domain.CommentServiceError('network', 'Offline'); });
  const body = '  Preserve\nthis exactly  ';
  h.hook.value.setBody(body); await h.hook.flush(); h.hook.value.submit(); await h.hook.flush();
  assert.equal(h.hook.value.composer.body, body); assert.equal(h.hook.value.composer.error, 'Offline');
  assert.equal(h.hook.value.lastPosted, null); assert.equal(h.hook.value.pending.length, 0);
  const retry = h.hook.value.composer.retry, write = deferred(); h.setCreate(() => write.promise);
  retry(); retry(); await h.hook.flush(); assert.equal(h.writes.length, 2);
  assert.equal(h.hook.value.composer.isSubmitting, true);
  const posted = comment('retried'); h.rows.push(posted); write.resolve(posted); await h.hook.flush();
  assert.equal(h.hook.value.lastPosted.commentId, 'retried'); assert.equal(h.hook.value.composer.body, '');
  retry(); await h.hook.flush(); assert.equal(h.writes.length, 2, 'A retained retry cannot repeat an acknowledged write');
});

test('Details reply suspension and target changes retain separate drafts without changing the root draft', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  h.hook.value.setBody('Root draft'); h.hook.value.resumeReply('root-a'); await h.hook.flush();
  h.hook.value.setReplyBody('  Reply A\ntext  '); await h.hook.flush();
  h.hook.value.resumeReply('other-a'); await h.hook.flush(); assert.equal(h.hook.value.replyComposer.body, '');
  h.hook.value.setReplyBody('Reply B'); await h.hook.flush(); h.hook.value.suspendReply(); await h.hook.flush();
  assert.equal(h.hook.value.replyingToId, null); assert.equal(h.hook.value.composer.body, 'Root draft');
  h.hook.value.resumeReply('root-a'); await h.hook.flush(); assert.equal(h.hook.value.replyComposer.body, '  Reply A\ntext  ');
  h.hook.value.resumeReply('root-a'); await h.hook.flush(); assert.equal(h.hook.value.replyComposer.body, '  Reply A\ntext  ');
  h.hook.value.resumeReply('other-a'); await h.hook.flush(); assert.equal(h.hook.value.replyComposer.body, 'Reply B');
});

test('a reply failure, target and retry survive Details suspension, while legacy cancellation discards them', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  h.setCreate(async () => { throw new domain.CommentServiceError('network', 'Reply offline'); });
  h.hook.value.resumeReply('root-a'); await h.hook.flush(); h.hook.value.setReplyBody('  Failed reply  ');
  await h.hook.flush(); h.hook.value.submitReply(); await h.hook.flush();
  const retry = h.hook.value.replyComposer.retry;
  h.hook.value.suspendReply(); await h.hook.flush(); h.hook.value.resumeReply('other-a'); await h.hook.flush();
  assert.equal(h.hook.value.replyComposer.error, null); retry(); await h.hook.flush();
  assert.equal(h.writes.length, 1, 'A hidden target cannot be retried through another target');
  h.hook.value.resumeReply('root-a'); await h.hook.flush();
  assert.equal(h.hook.value.replyingToId, 'root-a'); assert.equal(h.hook.value.replyComposer.body, '  Failed reply  ');
  assert.equal(h.hook.value.replyComposer.error, 'Reply offline'); assert.equal(h.hook.value.replyComposer.retry, retry);
  h.hook.value.cancelReply(); await h.hook.flush(); h.hook.value.resumeReply('root-a'); await h.hook.flush();
  assert.equal(h.hook.value.replyComposer.body, ''); assert.equal(h.hook.value.replyComposer.error, null);
  h.hook.value.setReplyBody('Discard on legacy start'); await h.hook.flush(); h.hook.value.startReply('root-a'); await h.hook.flush();
  assert.equal(h.hook.value.replyComposer.body, '');
});

test('Details cannot retarget or suspend a reply while its request is pending', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  const write = deferred(); h.setCreate(() => write.promise);
  h.hook.value.resumeReply('root-a'); await h.hook.flush(); h.hook.value.setReplyBody('Pending reply'); await h.hook.flush();
  h.hook.value.submitReply(); h.hook.value.resumeReply('other-a'); h.hook.value.suspendReply(); await h.hook.flush();
  assert.equal(h.hook.value.replyingToId, 'root-a'); assert.equal(h.hook.value.replyComposer.body, 'Pending reply');
  write.reject(new domain.CommentServiceError('validation', 'Reply refused')); await h.hook.flush();
  assert.equal(h.hook.value.replyComposer.retry, null); assert.equal(h.hook.value.lastPosted, null);
});

for (const scope of ['project', 'account']) for (const kind of ['comment', 'reply']) for (const outcome of ['success', 'failure']) {
  test(`a late ${kind} ${outcome} cannot affect a replacement ${scope}`, async t => {
    const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
    const write = deferred(); h.setCreate(() => write.promise);
    if (kind === 'reply') { h.hook.value.resumeReply('root-a'); await h.hook.flush(); h.hook.value.setReplyBody('Old reply'); }
    else h.hook.value.setBody('Old root');
    await h.hook.flush(); h.hook.value[kind === 'reply' ? 'submitReply' : 'submit'](); await h.hook.flush();
    h.changeScope(scope); await h.hook.flush();
    h.hook.value.setBody('New root draft'); h.hook.value.resumeReply('new-target'); await h.hook.flush();
    h.hook.value.setReplyBody('New reply draft'); await h.hook.flush();
    const reads = h.reads.length;
    if (outcome === 'success') write.resolve(comment('old-post', 'a', kind === 'reply' ? 'root-a' : null));
    else write.reject(new domain.CommentServiceError('network', 'Old failure'));
    await h.hook.flush();
    assert.equal(h.hook.value.lastPosted, null); assert.equal(h.hook.value.pending.length, 0);
    assert.equal(h.hook.value.composer.body, 'New root draft'); assert.equal(h.hook.value.composer.error, null);
    assert.equal(h.hook.value.replyingToId, 'new-target'); assert.equal(h.hook.value.replyComposer.body, 'New reply draft');
    assert.equal(h.hook.value.replyComposer.error, null); assert.equal(h.reads.length, reads);
  });
}

for (const scope of ['project', 'account']) {
  test(`a ${scope} change clears saved reply drafts and success signals, and revokes retained retries`, async t => {
    const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
    h.hook.value.resumeReply('root-a'); await h.hook.flush(); h.hook.value.setReplyBody('Retained old reply');
    await h.hook.flush(); h.hook.value.suspendReply(); h.hook.value.setBody('Confirmed post'); await h.hook.flush();
    h.hook.value.submit(); await h.hook.flush(); assert.ok(h.hook.value.lastPosted);
    h.setCreate(async () => { throw new domain.CommentServiceError('network', 'Old failed post'); });
    h.hook.value.setBody('Old retry body'); await h.hook.flush(); h.hook.value.submit(); await h.hook.flush();
    const retry = h.hook.value.composer.retry, writes = h.writes.length;
    h.changeScope(scope); await h.hook.flush();
    assert.equal(h.hook.value.lastPosted, null); assert.equal(h.hook.value.composer.body, '');
    h.hook.value.resumeReply('root-a'); await h.hook.flush(); assert.equal(h.hook.value.replyComposer.body, '');
    retry(); await h.hook.flush(); assert.equal(h.writes.length, writes); assert.equal(h.hook.value.lastPosted, null);
  });
}

test('guest gating and validation never send or reveal a post', async t => {
  const h = fixture({ guest: true }); t.after(() => h.hook.dispose()); await h.hook.flush();
  h.hook.value.setBody('Guest draft'); await h.hook.flush(); h.hook.value.submit(); h.hook.value.resumeReply('root-a');
  await h.hook.flush(); assert.equal(h.writes.length, 0); assert.equal(h.gates.length, 2);
  assert.equal(h.hook.value.canWrite, false); assert.equal(h.hook.value.composer.body, 'Guest draft');
  assert.equal(h.hook.value.replyingToId, null); assert.equal(h.hook.value.lastPosted, null);
  h.auth.isAuthenticated = true; h.auth.user = { id: 'account-a' }; h.hook.rerender(); await h.hook.flush();
  assert.equal(h.writes.length, 0, 'Sign-in never replays the guest draft');
  h.hook.value.submit(); await h.hook.flush(); assert.equal(h.hook.value.composer.errorCode, 'validation');
  assert.equal(h.hook.value.composer.retry, null); assert.equal(h.writes.length, 0);
});

test('unmount and a disabled project revoke late writes and stale conversation reads', async t => {
  const h = fixture(); t.after(() => h.hook.dispose()); await h.hook.flush();
  const write = deferred(); h.setCreate(() => write.promise); h.hook.value.setBody('Old mount draft');
  await h.hook.flush(); h.hook.value.submit(); await h.hook.flush(); h.hook.remount(['a']); await h.hook.flush();
  h.hook.value.setBody('New mount draft'); await h.hook.flush(); write.resolve(comment('old-mount')); await h.hook.flush();
  assert.equal(h.hook.value.composer.body, 'New mount draft'); assert.equal(h.hook.value.lastPosted, null);
  const list = deferred(); h.setRead(() => list.promise); h.hook.value.reload(); await h.hook.flush();
  h.hook.options([null]); await h.hook.flush(); list.resolve(conversation('a', [comment('late-list')])); await h.hook.flush();
  assert.deepEqual(plain(h.hook.value.threads), []); assert.equal(h.hook.value.lastPosted, null);
});
