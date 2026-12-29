import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';
import { sourceModule } from './helpers/source-module.mjs';

function setup(projectId = 'project-a') {
  const requests = [];
  const auth = { user: { id: 'alice' }, loginSession: {} };
  const changes = sourceModule('src/features/media-interactions/projectPageCommentChanges.ts');
  const hook = hookHarness(new URL('../src/features/media-interactions/useProjectPageCommentCount.ts', import.meta.url),
    'useProjectPageCommentCount', {}, auth, [projectId], undefined, {
      './projectPageCommentChanges': changes,
      './mediaInteractionRequest': { mediaInteractionRequest(path, init, required, account) {
        const response = deferred(); requests.push({ path, init, required, account, ...response }); return response.promise;
      } },
    }, { URLSearchParams });
  return { hook, auth, requests, changes };
}

test('refresh subscribers cannot turn a confirmed page comment into a failed action', () => {
  const changes = sourceModule('src/features/media-interactions/projectPageCommentChanges.ts'), calls = [];
  const removeFailure = changes.subscribeProjectPageCommentChanges('project', () => { throw new Error('Subscriber failed'); });
  const removeOther = changes.subscribeProjectPageCommentChanges('project', () => calls.push('updated'));
  assert.doesNotThrow(() => changes.notifyProjectPageCommentsChanged('project'));
  assert.deepEqual(calls, ['updated']);
  removeFailure(); removeOther(); changes.notifyProjectPageCommentsChanged('project');
  assert.deepEqual(calls, ['updated']);
});

test('page-count hook is silent for null/public scope and reads the exact project through existing transport', async () => {
  const h = setup(null);
  try {
    await h.hook.flush(); h.hook.value.reload(); await h.hook.flush();
    assert.equal(h.requests.length, 0); assert.equal(h.hook.value.count, null);
    assert.equal(h.hook.value.isLoading, false); assert.equal(h.hook.value.error, null);
    h.hook.options(['project-a']); await h.hook.flush();
    assert.equal(h.requests.length, 1); assert.equal(h.requests[0].path, '/api/media-interactions/project-comment-count?projectId=project-a');
    assert.equal(h.requests[0].init, undefined); assert.equal(h.requests[0].required, false); assert.equal(h.requests[0].account, 'alice');
    assert.equal(h.hook.value.count, null); assert.equal(h.hook.value.isLoading, true);
    h.requests[0].resolve({ projectId: 'project-a', count: 253 }); await h.hook.flush();
    assert.equal(h.hook.value.count, 253); assert.equal(h.hook.value.isLoading, false);
  } finally { h.hook.dispose(); }
});

for (const boundary of ['project', 'account', 'login', 'null', 'unmount']) {
  test(`page-count hook discards late reads after ${boundary} changes`, async () => {
    const h = setup();
    try {
      await h.hook.flush(); const oldReload = h.hook.value.reload;
      if (boundary === 'project') h.hook.options(['project-b']);
      if (boundary === 'account') { h.auth.user = { id: 'bob' }; h.hook.rerender(); }
      if (boundary === 'login') { h.auth.loginSession = {}; h.hook.rerender(); }
      if (boundary === 'null') h.hook.options([null]);
      if (boundary === 'unmount') h.hook.dispose();
      await h.hook.flush();
      oldReload(); assert.equal(h.requests.length, ['null', 'unmount'].includes(boundary) ? 1 : 2);
      h.requests[0].resolve({ projectId: 'project-a', count: 777 }); await h.hook.flush();
      assert.notEqual(h.hook.value.count, 777);
      if (!['null', 'unmount'].includes(boundary)) {
        const projectId = boundary === 'project' ? 'project-b' : 'project-a';
        h.requests[1].resolve({ projectId, count: 0 }); await h.hook.flush();
        assert.equal(h.hook.value.count, 0); assert.equal(h.hook.value.error, null);
      }
    } finally { h.hook.dispose(); }
  });
}

test('confirmed page changes refresh only their project and invalidate a preceding count request', async () => {
  const h = setup();
  try {
    await h.hook.flush();
    h.changes.notifyProjectPageCommentsChanged('other-project'); assert.equal(h.requests.length, 1);
    h.changes.notifyProjectPageCommentsChanged('project-a'); await h.hook.flush();
    assert.equal(h.requests.length, 2);
    h.requests[1].resolve({ projectId: 'project-a', count: 5 }); await h.hook.flush();
    h.requests[0].resolve({ projectId: 'project-a', count: 4 }); await h.hook.flush();
    assert.equal(h.hook.value.count, 5);
    h.hook.dispose(); h.changes.notifyProjectPageCommentsChanged('project-a');
    assert.equal(h.requests.length, 2);
  } finally { h.hook.dispose(); }
});

for (const result of [{ projectId: 'wrong-project', count: 12 }, { projectId: 'project-a', count: -1 }, { projectId: 'project-a', count: 1.5 }, { projectId: 'project-a', count: '8' }]) {
  test(`page-count rejects malformed totals ${JSON.stringify(result)}`, async () => {
    const h = setup();
    try {
      await h.hook.flush(); h.requests[0].resolve(result); await h.hook.flush();
      assert.equal(h.hook.value.count, null); assert.equal(h.hook.value.isLoading, false);
      assert.equal(h.hook.value.error, 'The project comment count could not be loaded.');
    } finally { h.hook.dispose(); }
  });
}

test('a failed count has an explicit retry and never presents a stale or empty successful total', async () => {
  const h = setup();
  try {
    await h.hook.flush(); h.requests[0].resolve({ projectId: 'project-a', count: 7 }); await h.hook.flush();
    h.hook.value.reload(); await h.hook.flush(); assert.equal(h.hook.value.count, null);
    h.requests[1].reject(new Error('Offline')); await h.hook.flush();
    assert.equal(h.hook.value.error, 'Offline'); assert.equal(h.hook.value.count, null);
    h.hook.value.reload(); await h.hook.flush();
    h.requests[2].resolve({ projectId: 'project-a', count: 8 }); await h.hook.flush();
    assert.equal(h.hook.value.error, null); assert.equal(h.hook.value.count, 8);
  } finally { h.hook.dispose(); }
});
