import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';

const view = id => ({ project: { id }, creator: { id: `creator-${id}` } });
function resolver(read) {
  const profileData = { scope: {} }, calls = [], opened = [];
  const services = { projects: { getProjectView(id) { calls.push(id); return read(id); } } };
  const hook = hookHarness(new URL('../src/features/projects/useProjectResolution.ts', import.meta.url), 'useProjectResolution', services, {}, [], profileData);
  return { hook, profileData, calls, opened, open: item => opened.push(item.project.id), change() { profileData.scope = {}; hook.rerender(); } };
}

test('project resolution cannot navigate a pre-block project or reuse its resolve callback after visibility changes', async () => {
  const stale = deferred(), current = deferred();
  const h = resolver(id => id === 'stale' ? stale.promise : current.promise);
  try {
    const oldResolve = h.hook.value.resolveProject;
    oldResolve('stale', h.open); assert.equal(h.hook.value.resolution.projectId, 'stale');
    h.change(); assert.equal(h.hook.value.resolution, null); assert.equal(h.hook.value.retry, null);
    oldResolve('retained', h.open); assert.deepEqual(h.calls, ['stale']);
    h.hook.value.resolveProject('current', h.open); stale.resolve(view('stale')); await h.hook.flush();
    assert.deepEqual(h.opened, []); assert.equal(h.hook.value.resolution.projectId, 'current');
    current.resolve(view('current')); await h.hook.flush(); assert.deepEqual(h.opened, ['current']);
  } finally { h.hook.dispose(); }
});

test('old retries and cancellations cannot affect a new project resolution, including visibility A to B to A', async () => {
  const current = deferred();
  const h = resolver(id => id === 'failed' ? Promise.reject(Error('Offline')) : current.promise);
  try {
    const original = h.profileData.scope;
    h.hook.value.resolveProject('failed', h.open); await h.hook.flush();
    assert.equal(h.hook.value.resolution.state, 'error');
    const oldRetry = h.hook.value.retry, oldCancel = h.hook.value.cancel;
    h.change(); assert.equal(h.hook.value.retry, null);
    h.profileData.scope = original; h.hook.rerender(); assert.equal(h.hook.value.resolution, null);
    h.hook.value.resolveProject('current', h.open); oldRetry(); oldCancel();
    assert.deepEqual(h.calls, ['failed', 'current']); assert.equal(h.hook.value.resolution.projectId, 'current');
    current.resolve(view('current')); await h.hook.flush(); assert.deepEqual(h.opened, ['current']);
  } finally { h.hook.dispose(); }
});

test('project resolution preserves latest-navigation, retry, missing-project and explicit cancel behavior', async () => {
  const first = deferred(); let failed = false;
  const h = resolver(id => {
    if (id === 'first') return first.promise;
    if (id === 'missing') return Promise.reject(Error('Project not found'));
    if (id === 'retry' && !failed) { failed = true; return Promise.reject(Error('Offline')); }
    return Promise.resolve(view(id));
  });
  try {
    h.hook.value.resolveProject('first', h.open); h.hook.value.resolveProject('second', h.open);
    await h.hook.flush(); first.resolve(view('first')); await h.hook.flush(); assert.deepEqual(h.opened, ['second']);
    h.hook.value.resolveProject('retry', h.open); await h.hook.flush(); assert.equal(h.hook.value.resolution.state, 'error');
    h.hook.value.retry(); await h.hook.flush(); assert.deepEqual(h.opened, ['second', 'retry']);
    h.hook.value.resolveProject('missing', h.open); await h.hook.flush();
    assert.equal(h.hook.value.resolution.state, 'not-found'); assert.equal(h.hook.value.retry, null);
    h.hook.value.dismiss(); assert.equal(h.hook.value.resolution, null);
  } finally { h.hook.dispose(); }
});

test('project resolution cannot navigate or start a new read after unmount', async () => {
  const flight = deferred(), h = resolver(() => flight.promise);
  h.hook.value.resolveProject('stale', h.open);
  const retainedResolve = h.hook.value.resolveProject; h.hook.dispose();
  retainedResolve('after-unmount', h.open); flight.resolve(view('stale')); await h.hook.flush();
  assert.deepEqual(h.calls, ['stale']); assert.deepEqual(h.opened, []);
});
