import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';
import { sourceModule } from './helpers/source-module.mjs';

const engagementTypes = sourceModule('src/types/engagement.ts');
const view = id => ({ project: { id, title: id }, creator: { id: `creator-${id}` } });
const ids = hook => Array.from(hook.value.items, item => item.project.id);

function collection({ list = async () => ['blocked', 'visible'], read = async id => view(id), known = { engaged: [], withdrawn: [] } } = {}) {
  const profileData = { scope: {} }, calls = { lists: [], projects: [] };
  const services = {
    engagement: { listEngagedProjectIds(kind) { calls.lists.push(kind); return list(kind); } },
    projects: { getProjectView(id) { calls.projects.push(id); return read(id); } },
  };
  const hook = hookHarness(new URL('../src/features/engagement/useActivityCollection.ts', import.meta.url), 'useActivityCollection', services, {}, ['save', true], profileData, {
    '../../types/engagement': engagementTypes,
    '../../contexts/EngagementContext': { useEngagementStore: () => ({ knownFor: () => known }) },
  });
  const visibilityChanged = () => { profileData.scope = {}; hook.rerender(); };
  return { hook, calls, profileData, known, visibilityChanged };
}

test('activity cards disappear on the first block render and revalidate unchanged saved IDs without deleting them', async () => {
  let blocked = false;
  const membership = ['blocked', 'visible'];
  const h = collection({ list: async () => membership, read: async id => {
    if (blocked && id === 'blocked') throw Error('You blocked this creator.');
    return view(id);
  } });
  try {
    await h.hook.flush(); assert.deepEqual(ids(h.hook), membership);
    const retainedRetry = h.hook.value.retry;
    blocked = true; h.visibilityChanged();
    assert.deepEqual(ids(h.hook), []);
    assert.equal(h.hook.value.phase, 'loading');
    retainedRetry();
    await h.hook.flush();
    assert.deepEqual(ids(h.hook), ['visible']);
    assert.equal(h.calls.lists.length, 2, 'A retained pre-block retry cannot start another membership read.');
    assert.deepEqual(membership, ['blocked', 'visible'], 'Visibility filtering never changes save membership.');
    blocked = false; h.visibilityChanged(); assert.deepEqual(ids(h.hook), []);
    await h.hook.flush(); assert.deepEqual(ids(h.hook), membership);
    assert.equal(h.calls.lists.length, 3);
  } finally { h.hook.dispose(); }
});

test('activity collections reject old membership and project responses across visibility A to B to A', async () => {
  const oldMembership = deferred(), oldProject = deferred();
  let listAttempt = 0;
  const h = collection({
    list: () => ++listAttempt === 1 ? Promise.resolve(['old']) : listAttempt === 2 ? oldMembership.promise : Promise.resolve(['current']),
    read: id => id === 'old' ? oldProject.promise : Promise.resolve(view(id)),
  });
  try {
    await h.hook.flush(); assert.deepEqual(h.calls.projects, ['old']);
    const original = h.profileData.scope;
    h.visibilityChanged(); await h.hook.flush();
    h.profileData.scope = original; h.hook.rerender();
    assert.deepEqual(ids(h.hook), []); await h.hook.flush();
    assert.deepEqual(ids(h.hook), ['current']);
    oldMembership.resolve(['old-membership']); oldProject.resolve(view('old')); await h.hook.flush();
    assert.deepEqual(ids(h.hook), ['current']);
    assert.deepEqual(h.calls.projects, ['old', 'current']);
  } finally { h.hook.dispose(); }
});

test('ordinary activity membership changes retain service order and resolve new cards without a list refresh', async () => {
  const h = collection();
  try {
    await h.hook.flush(); assert.deepEqual(ids(h.hook), ['blocked', 'visible']);
    h.known.engaged.push('new'); h.known.withdrawn.push('blocked'); h.hook.rerender(); await h.hook.flush();
    assert.deepEqual(ids(h.hook), ['new', 'visible']); assert.equal(h.calls.lists.length, 1);
    h.hook.options(['save', false]); assert.deepEqual(ids(h.hook), []); await h.hook.flush();
    assert.equal(h.hook.value.phase, 'ready'); assert.deepEqual(ids(h.hook), []);
    assert.equal(h.calls.lists.length, 1, 'Another creator’s collection cannot read the viewer’s save membership.');
  } finally { h.hook.dispose(); }
});

test('activity retry still recovers a failed read and cannot run after unmount', async () => {
  let fail = true;
  const h = collection({ list: async () => { if (fail) throw Error('Offline'); return ['visible']; } });
  await h.hook.flush(); assert.equal(h.hook.value.phase, 'error'); assert.equal(h.hook.value.error, 'Offline');
  fail = false; h.hook.value.retry(); await h.hook.flush(); assert.deepEqual(ids(h.hook), ['visible']);
  const retainedRetry = h.hook.value.retry; h.hook.dispose(); retainedRetry();
  assert.equal(h.calls.lists.length, 2);
});
