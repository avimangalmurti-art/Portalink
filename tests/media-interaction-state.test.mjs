import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './helpers/reach-fixture.mjs';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';

const target = { projectId: 'project', attachmentId: 'attachment', pageIndex: 0, label: 'Page one' };
const comment = { id: 'comment', body: 'A comment', authorName: 'Alice', authorAvatarUrl: null, createdAt: '2026-09-28T00:00:00Z', canDelete: true };
const record = (changes = {}) => ({
  engaged: { like: false, save: false, repost: false },
  counts: { like: 0, save: 0, repost: 0 },
  comments: [comment],
  ...changes,
});

function setup({ enabled = true, window } = {}) {
  const reads = [], writes = [], changes = [];
  const auth = { isAuthenticated: true, user: { id: 'alice' } };
  const hook = hookHarness(new URL('../src/features/media-interactions/useMediaInteractions.ts', import.meta.url),
    'useMediaInteractions', {}, auth, [target, enabled], undefined, {
      '../reads/pageHeadings': loadModule('src/features/reads/pageHeadings.ts'),
      '../auth/registration': { readSharedReturnPath: () => undefined },
      './projectPageCommentChanges': { notifyProjectPageCommentsChanged: projectId => changes.push(projectId) },
      './mediaInteractionBatch': { readMediaInteraction(value, account) {
        const response = deferred(); reads.push({ value, account, ...response }); return response.promise;
      } },
      './mediaInteractionRequest': { mediaInteractionRequest(path, init, required, account) {
        const response = deferred(); writes.push({ path, init, required, account, ...response }); return response.promise;
      } },
    }, window ? { window } : {});
  return { hook, reads, writes, auth, changes };
}

for (const kind of ['post', 'delete']) for (const outcome of ['success', 'failure', 'stale']) {
  test(`${kind} comments notify the project count only after a current confirmed ${outcome}`, async () => {
    const s = setup();
    try {
      await s.hook.flush(); s.reads[0].resolve(record()); await s.hook.flush();
      const mutation = kind === 'post' ? s.hook.value.postComment('A new comment') : s.hook.value.deleteComment(comment.id);
      await s.hook.flush(); assert.deepEqual(s.changes, []);
      if (outcome === 'stale') {
        s.auth.user = { id: 'bob' }; s.hook.rerender(); await s.hook.flush();
        s.reads.at(-1).resolve(record()); await s.hook.flush();
      }
      if (outcome === 'failure') s.writes[0].reject(new Error('Offline'));
      else s.writes[0].resolve(record({ comments: kind === 'delete' ? [] : [comment] }));
      await mutation; await s.hook.flush();
      assert.deepEqual(s.changes, outcome === 'success' ? ['project'] : []);
    } finally { s.hook.dispose(); }
  });
}

for (const succeeds of [true, false]) {
  test(`deleting a comment ${succeeds ? 'successfully' : 'unsuccessfully'} during a pending retry clears loading and ignores the stale read`, async () => {
    const s = setup();
    try {
      await s.hook.flush();
      s.reads[0].resolve(record()); await s.hook.flush();
      const retry = s.hook.value.retry(); await s.hook.flush();
      assert.equal(s.hook.value.isLoading, true);

      const deletion = s.hook.value.deleteComment(comment.id); await s.hook.flush();
      assert.equal(s.hook.value.record.comments.length, 0);
      assert.equal(s.writes[0].path, '/api/media-interactions/comments/comment');
      assert.equal(s.writes[0].init.method, 'DELETE');
      assert.equal(s.writes[0].required, true);
      if (succeeds) s.writes[0].resolve(record({ comments: [] }));
      else s.writes[0].reject(new Error('Deletion failed'));
      await deletion; await s.hook.flush();

      assert.equal(s.hook.value.isLoading, false);
      assert.equal(s.hook.value.isResolvingEngagement, false);
      assert.equal(s.hook.value.record.comments.length, succeeds ? 0 : 1);
      assert.equal(s.hook.value.failure, succeeds ? null : 'Deletion failed');

      // The retry started before the write and must not resurrect the comment,
      // remove the failure message, or overwrite the current counts afterward.
      s.reads[1].resolve(record({ counts: { like: 99, save: 99, repost: 99 } }));
      await retry; await s.hook.flush();
      assert.equal(s.hook.value.isLoading, false);
      assert.equal(s.hook.value.record.comments.length, succeeds ? 0 : 1);
      assert.equal(s.hook.value.record.counts.like, 0);
      assert.equal(s.hook.value.failure, succeeds ? null : 'Deletion failed');
    } finally { s.hook.dispose(); }
  });
}

test('engagement waits for the initial account read and an earlier retry cannot overwrite its optimistic or confirmed state', async () => {
  const s = setup();
  try {
    await s.hook.flush();
    assert.equal(s.hook.value.isResolvingEngagement, true);
    s.hook.value.toggle('save'); await s.hook.flush();
    assert.equal(s.writes.length, 0);
    s.reads[0].resolve(record()); await s.hook.flush();
    assert.equal(s.hook.value.isResolvingEngagement, false);

    const retry = s.hook.value.retry(); await s.hook.flush();
    s.hook.value.toggle('save'); await s.hook.flush();
    assert.equal(s.writes.length, 1);
    assert.equal(s.hook.value.record.engaged.save, true);
    assert.equal(s.hook.value.record.counts.save, 1);
    assert.deepEqual(JSON.parse(s.writes[0].init.body), { ...target, kind: 'save', engaged: true, shareWithCreator: false });

    s.reads[1].resolve(record()); await retry; await s.hook.flush();
    assert.equal(s.hook.value.record.engaged.save, true);
    assert.equal(s.hook.value.record.counts.save, 1);
    assert.equal(s.hook.value.pendingKind, 'save');
    s.writes[0].resolve(record({ engaged: { like: false, save: true }, counts: { like: 0, save: 7 } }));
    await s.hook.flush();
    assert.equal(s.hook.value.record.engaged.save, true);
    assert.equal(s.hook.value.record.counts.save, 7);
    assert.equal(s.hook.value.pendingKind, null);
    assert.equal(s.hook.value.isLoading, false);
    assert.equal(s.hook.value.isResolvingEngagement, false);
  } finally { s.hook.dispose(); }
});

test('stale repost toggles are ignored before authentication, optimistic changes and writes', async () => {
  const s = setup(), gates = [];
  try {
    s.auth.isAuthenticated = false; s.auth.user = null;
    s.auth.requestAuthenticatedDestination = intent => gates.push(intent);
    await s.hook.flush();
    s.hook.value.toggle('repost'); await s.hook.flush();
    assert.equal(gates.length, 0); assert.equal(s.writes.length, 0); assert.equal(s.hook.value.pendingKind, null);
    s.auth.isAuthenticated = true; s.auth.user = { id: 'alice' }; s.hook.rerender(); await s.hook.flush();
    s.reads.at(-1).resolve(record()); await s.hook.flush();
    const before = s.hook.value.record;
    s.hook.value.toggle('repost'); await s.hook.flush();
    assert.equal(s.hook.value.record, before); assert.equal(s.writes.length, 0); assert.equal(s.hook.value.pendingKind, null);
  } finally { s.hook.dispose(); }
});

test('a queued legacy page repost is discarded after sign-in and cannot replay a write', async () => {
  const stored = new Map([['portalink.pendingMediaAction', JSON.stringify({ targetKey: 'project:attachment:0', action: 'repost' })]]);
  const window = { location: new URL('https://portalink.test/p/creator/c/category/project'), sessionStorage: {
    getItem: key => stored.get(key) ?? null, removeItem: key => stored.delete(key), setItem: (key, value) => stored.set(key, value),
  } };
  const s = setup({ window });
  try {
    await s.hook.flush();
    assert.equal(stored.size, 0); assert.equal(s.writes.length, 0); assert.equal(s.hook.value.pendingKind, null);
    s.reads[0].resolve(record()); await s.hook.flush();
    s.hook.value.toggle('save'); await s.hook.flush();
    assert.equal(s.writes.length, 1); assert.equal(JSON.parse(s.writes[0].init.body).kind, 'save');
    s.writes[0].resolve(record({ engaged: { like: false, save: true } })); await s.hook.flush();
    assert.equal(s.hook.value.record.engaged.save, true);
  } finally { s.hook.dispose(); }
});

test('a failed initial read keeps engagement blocked until an explicit retry establishes account state', async () => {
  const s = setup();
  try {
    await s.hook.flush();
    s.reads[0].reject(new Error('Offline')); await s.hook.flush();
    assert.equal(s.hook.value.isLoading, false);
    assert.equal(s.hook.value.isResolvingEngagement, true);
    assert.equal(s.hook.value.failure, 'Offline');
    s.hook.value.toggle('save'); await s.hook.flush();
    assert.equal(s.writes.length, 0);

    const retry = s.hook.value.retry(); await s.hook.flush();
    s.reads[1].resolve(record({ engaged: { like: false, save: true, repost: false }, counts: { like: 0, save: 1, repost: 0 } }));
    await retry; await s.hook.flush();
    assert.equal(s.hook.value.isResolvingEngagement, false);
    assert.equal(s.hook.value.failure, null);
    s.hook.value.toggle('save'); await s.hook.flush();
    assert.equal(JSON.parse(s.writes[0].init.body).engaged, false);
    s.writes[0].resolve(record()); await s.hook.flush();
  } finally { s.hook.dispose(); }
});

test('deferred page activity starts on visibility and an account change invalidates the older account read', async () => {
  const s = setup({ enabled: false });
  try {
    await s.hook.flush(); assert.equal(s.reads.length, 0);
    s.hook.options([target, true]); await s.hook.flush();
    assert.equal(s.reads.length, 1);
    assert.equal(s.reads[0].account, 'alice');
    s.auth.user = { id: 'bob' }; s.hook.rerender(); await s.hook.flush();
    assert.equal(s.reads.length, 2);
    assert.equal(s.reads[1].account, 'bob');
    s.reads[0].resolve(record({ engaged: { like: false, save: true, repost: false } })); await s.hook.flush();
    assert.equal(s.hook.value.isResolvingEngagement, true);
    assert.equal(s.hook.value.record.engaged.save, false);
    s.reads[1].resolve(record()); await s.hook.flush();
    assert.equal(s.hook.value.isResolvingEngagement, false);
    assert.equal(s.hook.value.record.engaged.save, false);
    assert.equal(s.hook.value.isLoading, false);
  } finally { s.hook.dispose(); }
});


test('save toggle stays private and unsave does not create a save event', async () => {
  const s=setup();try {
    await s.hook.flush();s.reads[0].resolve(record());await s.hook.flush();
    s.hook.value.toggle('save');await s.hook.flush();
    assert.equal(JSON.parse(s.writes[0].init.body).shareWithCreator,false);
    s.writes[0].resolve(record({engaged:{like:false,save:true,repost:false}}));await s.hook.flush();
    s.hook.value.toggle('save');await s.hook.flush();
    const body=JSON.parse(s.writes[1].init.body);
    assert.equal(body.engaged,false);assert.equal(body.shareWithCreator,undefined);
    s.writes[1].resolve(record());await s.hook.flush();
  } finally {s.hook.dispose();}
});

test('named save stays with the initiating account and a late result cannot overwrite a switched account', async () => {
  const s=setup();try {
    await s.hook.flush();s.reads[0].resolve(record());await s.hook.flush();
    const save=s.hook.value.saveWithCreator();await s.hook.flush();
    assert.equal(s.writes[0].account,'alice');assert.equal(JSON.parse(s.writes[0].init.body).shareWithCreator,false);
    s.auth.user={id:'bob'};s.hook.rerender();await s.hook.flush();
    s.reads.at(-1).resolve(record({engaged:{like:false,save:false,repost:false}}));await s.hook.flush();
    s.writes[0].resolve(record({engaged:{like:false,save:true,repost:false}}));await save;await s.hook.flush();
    assert.equal(s.hook.value.record.engaged.save,false);
  } finally {s.hook.dispose();}
});
