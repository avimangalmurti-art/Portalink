import assert from 'node:assert/strict';
import test from 'node:test';
import { hookHarness, deferred } from './helpers/hook-harness.mjs';

const receipt = { id: '10000000-0000-4000-8000-000000000001', createdAt: '2026-12-03T12:00:00.000Z', status: 'submitted' };
function fixture(overrides = {}, globals = {}) {
  const calls = { read: [], block: [], unblock: [], report: [], events: [] };
  const plan = { read: async () => false, block: async () => undefined, unblock: async () => undefined, report: async () => receipt };
  let ids = 0;
  const messaging = {
    isProfileBlocked(id) { calls.read.push(id); return plan.read(id); },
    blockProfile(id) { calls.block.push(id); return plan.block(id); },
    unblockParticipant(id) { calls.unblock.push(id); return plan.unblock(id); },
  };
  const profiles = { reportProfile(...args) { calls.report.push(args); return plan.report(...args); } };
  let options = { enabled: true, accountId: 'account-a', viewerProfileId: 'viewer-a', profileId: 'creator-a', messaging, profiles, ...overrides };
  const h = hookHarness(new URL('../src/features/profile/useProfileModeration.ts', import.meta.url), 'useProfileModeration', {}, {}, options, undefined, {}, {
    crypto: { randomUUID: () => `20000000-0000-4000-8000-${String(++ids).padStart(12, '0')}` },
    window: { dispatchEvent: event => calls.events.push(event) }, ...globals,
  });
  return { h, calls, plan, messaging, profiles, get ids() { return ids; }, set(patch) { options = { ...options, ...patch }; h.options(options); }, options: () => options };
}

test('only a real signed-in nonowner starts moderation and missing report capability remains unavailable', async () => {
  for (const options of [{ enabled: false }, { accountId: null }, { viewerProfileId: null }, { profileId: '' }, { viewerProfileId: 'creator-a' }]) {
    const f = fixture(options); await f.h.flush(); const value = f.h.value;
    assert.equal(value.canBlock, false); assert.equal(value.canReport, false); assert.equal(value.blocked, null); assert.equal(value.loadingBlock, false);
    value.openBlock(); value.openReport(); assert.equal(await value.confirmBlock(), false); assert.equal(await value.submitReport(), false);
    assert.equal(f.h.value.dialog, null); assert.deepEqual(f.calls.read, []); assert.deepEqual(f.calls.report, []); f.h.dispose();
  }
  const f = fixture({ profiles: {} }); await f.h.flush(); assert.equal(f.h.value.canBlock, true); assert.equal(f.h.value.canReport, false);
  f.h.value.openReport(); assert.equal(f.h.value.dialog, null); f.h.dispose();
});

test('unknown block state cannot mutate, while reporting stays independent of its pending or failed read', async () => {
  const f = fixture(), read = deferred(); f.plan.read = () => read.promise; await f.h.flush();
  assert.equal(f.h.value.blocked, null); assert.equal(f.h.value.loadingBlock, true); assert.equal(f.h.value.canBlock, true); assert.equal(f.h.value.canReport, true);
  f.h.value.openBlock(); assert.equal(f.h.value.dialog, 'block'); assert.equal(await f.h.value.confirmBlock(), false);
  f.h.value.openReport(); assert.equal(f.h.value.dialog, 'report'); f.h.value.close();
  read.reject(new Error('Unavailable')); await f.h.flush();
  assert.equal(f.h.value.loadingBlock, false); assert.equal(f.h.value.blocked, null); assert.ok(f.h.value.loadError); assert.equal(f.h.value.canBlock, true); assert.equal(f.h.value.canReport, true);
  f.h.value.openBlock(); assert.equal(f.h.value.dialog, 'block'); assert.equal(await f.h.value.confirmBlock(), false, 'Failed block reads keep recovery reachable but cannot mutate');
  f.h.value.openReport(); f.h.value.setReason('Unsafe profile'); assert.equal(await f.h.value.submitReport(), true);
  assert.equal(f.calls.report.length, 1); assert.deepEqual(f.calls.block, []); f.h.dispose();
});

test('failed or malformed block reads retry and unblock uses only the confirmed existing state', async () => {
  const f = fixture(); f.plan.read = async () => undefined; await f.h.flush(); assert.equal(f.h.value.blocked, null); assert.ok(f.h.value.loadError);
  f.h.value.openBlock(); assert.equal(f.h.value.dialog, 'block'); assert.equal(await f.h.value.confirmBlock(), false);
  const read = deferred(); f.plan.read = () => read.promise; f.h.value.retryBlockState(); f.h.value.retryBlockState();
  assert.equal(f.calls.read.length, 2, 'Retrying an already pending read does not duplicate it');
  read.resolve(true); await f.h.flush(); assert.equal(f.h.value.blocked, true); assert.equal(f.h.value.loadError, null);
  const mutation = deferred(); f.plan.unblock = () => mutation.promise;
  f.h.value.openBlock(); const promise = f.h.value.confirmBlock();
  assert.equal(f.h.value.pending, 'block'); assert.equal(f.h.value.blocked, true); assert.equal(f.h.value.success, null);
  mutation.resolve(); assert.equal(await promise, true); await f.h.flush();
  assert.deepEqual(f.calls.unblock, ['creator-a']); assert.deepEqual(f.calls.block, []); assert.equal(f.h.value.blocked, false); assert.equal(f.h.value.success, 'Profile unblocked.');
  assert.deepEqual(f.calls.events, [], 'The hook leaves acknowledged event delivery to the service'); f.h.dispose();
});

test('block confirmation is single-flight, cannot be canceled while pending and claims success only on acknowledgement', async () => {
  const f = fixture(), mutation = deferred(); await f.h.flush(); f.plan.block = () => mutation.promise;
  f.h.value.openBlock(); assert.equal(f.h.value.dialog, 'block');
  const first = f.h.value.confirmBlock(), second = f.h.value.confirmBlock(); assert.equal(first, second); assert.equal(f.calls.block.length, 1);
  f.h.value.close(); f.h.value.openReport(); f.h.value.retryBlockState(); assert.equal(f.h.value.dialog, 'block'); assert.equal(f.calls.read.length, 1);
  assert.equal(f.h.value.blocked, false); assert.equal(f.h.value.success, null); assert.equal(f.h.value.canBlock, true); assert.equal(f.h.value.canReport, false);
  mutation.resolve(); assert.equal(await first, true); await f.h.flush();
  assert.equal(f.h.value.blocked, true); assert.equal(f.h.value.pending, null); assert.equal(f.h.value.dialog, 'block'); assert.equal(f.h.value.success, 'Profile blocked.');
  assert.equal(await f.h.value.confirmBlock(), false); assert.deepEqual(f.calls.unblock, [], 'A repeated confirmation cannot reverse the acknowledged block');
  f.h.value.close(); assert.equal(f.h.value.success, null); f.h.dispose();
});

test('a rejected block preserves its known state and dialog for retry or cancellation', async () => {
  const f = fixture(); await f.h.flush(); f.plan.block = async () => { throw new Error('Refused'); };
  f.h.value.openBlock(); assert.equal(await f.h.value.confirmBlock(), false); await f.h.flush();
  assert.equal(f.h.value.blocked, false); assert.equal(f.h.value.dialog, 'block'); assert.ok(f.h.value.error); assert.equal(f.h.value.success, null); assert.equal(f.h.value.pending, null);
  f.plan.block = async () => undefined; assert.equal(await f.h.value.confirmBlock(), true); assert.equal(f.calls.block.length, 2);
  f.h.value.openBlock(); f.h.value.close(); assert.equal(f.h.value.dialog, null); assert.equal(f.calls.unblock.length, 0); f.h.dispose();
});

test('report validates trimmed length, creates no fake conversation and cancels without submitting', async () => {
  const f = fixture(); await f.h.flush(); f.h.value.openReport(); assert.equal(f.ids, 1);
  for (const reason of ['', '   ', 'x'.repeat(501)]) {
    f.h.value.setReason(reason); assert.equal(await f.h.value.submitReport(), false); assert.ok(f.h.value.error); assert.equal(f.calls.report.length, 0);
  }
  f.h.value.setReason('  ' + 'x'.repeat(500) + '  '); assert.equal(await f.h.value.submitReport(), true);
  assert.equal(f.calls.report[0][0], 'creator-a'); assert.equal(f.calls.report[0][1].length, 500); assert.equal(f.calls.report[0].length, 4);
  assert.equal(f.calls.report[0][3], 'viewer-a', 'The reporter is captured from the initiating scope');
  assert.equal(f.h.value.success, 'Report submitted.'); assert.equal(f.h.value.dialog, 'report'); assert.equal(f.h.value.reason, '');
  f.h.value.setReason('A late programmatic edit'); assert.equal(f.h.value.success, 'Report submitted.');
  assert.equal(await f.h.value.submitReport(), false); assert.equal(f.calls.report.length, 1, 'An acknowledged report cannot be resubmitted before Done');
  f.h.value.close(); assert.equal(f.h.value.dialog, null); assert.equal(f.h.value.success, null);
  f.h.value.openReport(); f.h.value.setReason('Cancel this draft'); f.h.value.close(); assert.equal(f.h.value.dialog, null); assert.equal(f.h.value.reason, ''); assert.equal(f.calls.report.length, 1); f.h.dispose();
});

test('report retries and duplicate submissions reuse one payload key, while a changed attempted payload rotates it', async () => {
  const f = fixture(); await f.h.flush(); const firstAttempt = deferred(); f.plan.report = () => firstAttempt.promise;
  f.h.value.openReport(); f.h.value.setReason('  Unsafe content  ');
  const first = f.h.value.submitReport(), duplicate = f.h.value.submitReport(); assert.equal(first, duplicate); assert.equal(f.calls.report.length, 1);
  const originalKey = f.calls.report[0][2];
  f.h.value.close(); f.h.value.setReason('Changed during pending'); assert.equal(f.h.value.reason, '  Unsafe content  '); assert.equal(f.h.value.dialog, 'report');
  firstAttempt.reject(new Error('Network interrupted')); assert.equal(await first, false); await f.h.flush();
  assert.equal(f.h.value.reason, '  Unsafe content  '); assert.ok(f.h.value.error); assert.equal(f.h.value.success, null);
  f.plan.report = async () => { throw new Error('Again'); }; f.h.value.setReason('Unsafe content'); assert.equal(await f.h.value.submitReport(), false);
  assert.equal(f.calls.report[1][2], originalKey); assert.equal(f.ids, 1);
  f.h.value.setReason('Different concern'); assert.equal(f.ids, 2); f.plan.report = async () => receipt;
  assert.equal(await f.h.value.submitReport(), true); assert.notEqual(f.calls.report[2][2], originalKey); assert.equal(f.calls.report[2][1], 'Different concern'); f.h.dispose();
});

test('only a valid submitted report receipt can show confirmation and wait for Done', async () => {
  for (const invalid of [undefined, null, {}, { ...receipt, id: '' }, { ...receipt, createdAt: 'invalid' }, { ...receipt, status: 'pending' }]) {
    const f = fixture(); await f.h.flush(); f.plan.report = async () => invalid; f.h.value.openReport(); f.h.value.setReason('Concern');
    assert.equal(await f.h.value.submitReport(), false); await f.h.flush(); assert.equal(f.h.value.dialog, 'report'); assert.equal(f.h.value.reason, 'Concern'); assert.ok(f.h.value.error); assert.equal(f.h.value.success, null);
    const key = f.calls.report[0][2]; f.plan.report = async () => receipt; assert.equal(await f.h.value.submitReport(), true); assert.equal(f.calls.report[1][2], key);
    assert.equal(f.h.value.dialog, 'report'); assert.equal(f.h.value.success, 'Report submitted.'); assert.equal(await f.h.value.submitReport(), false); assert.equal(f.calls.report.length, 2);
    f.h.value.close(); assert.equal(f.h.value.dialog, null); f.h.dispose();
  }
});

test('unavailable secure UUID generation fails honestly at dialog open without a weak request key', async () => {
  for (const crypto of [undefined, {}, { randomUUID() { throw new Error('Unavailable'); } }]) {
    const f = fixture({}, { crypto }); await f.h.flush(); f.h.value.openReport();
    assert.equal(f.h.value.dialog, 'report'); assert.ok(f.h.value.error); f.h.value.setReason('Concern'); assert.equal(await f.h.value.submitReport(), false);
    assert.equal(f.calls.report.length, 0); assert.equal(f.h.value.success, null); f.h.value.close(); assert.equal(f.h.value.dialog, null); f.h.dispose();
  }
});

test('A-to-B-to-A reads use distinct generations and discard both old identities', async () => {
  const f = fixture(), a = deferred(), b = deferred(), nextA = deferred(), reads = [a, b, nextA];
  f.plan.read = () => reads.shift().promise; await f.h.flush();
  f.set({ profileId: 'creator-b' }); assert.equal(f.h.value.blocked, null); await f.h.flush();
  f.set({ profileId: 'creator-a' }); await f.h.flush(); a.resolve(true); b.reject(new Error('Old B error')); await f.h.flush();
  assert.equal(f.h.value.blocked, null); assert.equal(f.h.value.loadingBlock, true); assert.equal(f.h.value.loadError, null);
  nextA.resolve(false); await f.h.flush(); assert.equal(f.h.value.blocked, false); assert.equal(f.h.value.loadError, null); f.h.dispose();
});

test('all account/viewer/target changes clear scoped UI before old block acknowledgement can update it', async () => {
  for (const change of [{ accountId: 'account-b' }, { viewerProfileId: 'viewer-b' }, { profileId: 'creator-b' }, { accountId: null, viewerProfileId: null }]) {
    const f = fixture(), mutation = deferred(); await f.h.flush(); f.plan.block = () => mutation.promise;
    f.h.value.openBlock(); const stale = f.h.value, promise = stale.confirmBlock(); f.set(change);
    assert.equal(f.h.value.pending, null); assert.equal(f.h.value.dialog, null); assert.equal(f.h.value.error, null); assert.equal(f.h.value.success, null); assert.equal(f.h.value.blocked, null);
    await f.h.flush(); stale.openReport(); stale.openBlock(); mutation.resolve(); assert.equal(await promise, false); await f.h.flush();
    assert.equal(f.h.value.dialog, null); assert.equal(f.h.value.success, null); assert.deepEqual(f.calls.events, []); f.h.dispose();
  }
});

test('a stale report and its old callbacks cannot overwrite a new dialog after A-to-B-to-A', async () => {
  const f = fixture(), pending = deferred(); await f.h.flush(); f.plan.report = () => pending.promise;
  f.h.value.openReport(); f.h.value.setReason('Old concern'); const stale = f.h.value, promise = stale.submitReport();
  f.set({ profileId: 'creator-b' }); await f.h.flush(); f.set({ profileId: 'creator-a' }); await f.h.flush();
  f.h.value.openReport(); f.h.value.setReason('New concern'); stale.close(); stale.setReason('Stale edit'); stale.openBlock();
  pending.resolve(receipt); assert.equal(await promise, false); await f.h.flush();
  assert.equal(f.h.value.dialog, 'report'); assert.equal(f.h.value.reason, 'New concern'); assert.equal(f.h.value.pending, null); assert.equal(f.h.value.error, null); assert.equal(f.h.value.success, null); f.h.dispose();
});

test('report mutations retain their initiating reporter across account A-to-B-to-A and stale callbacks cannot resubmit', async () => {
  const f = fixture(), pendingA = deferred(); await f.h.flush();
  f.plan.report = async (_target, _reason, _request, reporter) => reporter === 'viewer-a' ? pendingA.promise : receipt;
  f.h.value.openReport(); f.h.value.setReason('Account A concern');
  const staleA = f.h.value, oldReport = staleA.submitReport(), oldKey = f.calls.report[0][2];
  assert.equal(f.calls.report[0][3], 'viewer-a');

  f.set({ accountId: 'account-b', viewerProfileId: 'viewer-b' }); await f.h.flush();
  f.h.value.openReport(); f.h.value.setReason('Account B concern');
  assert.equal(await f.h.value.submitReport(), true);
  assert.equal(f.calls.report[1][3], 'viewer-b'); assert.notEqual(f.calls.report[1][2], oldKey);

  f.set({ accountId: 'account-a', viewerProfileId: 'viewer-a' }); await f.h.flush();
  f.h.value.openReport(); f.h.value.setReason('A new current concern');
  assert.equal(await staleA.submitReport(), false); assert.equal(f.calls.report.length, 2);
  pendingA.resolve(receipt); assert.equal(await oldReport, false); await f.h.flush();
  assert.equal(f.h.value.reason, 'A new current concern'); assert.equal(f.h.value.success, null);
  f.plan.report = async () => receipt;
  assert.equal(await f.h.value.submitReport(), true);
  assert.deepEqual(f.calls.report.map(args => args[3]), ['viewer-a', 'viewer-b', 'viewer-a']);
  assert.notEqual(f.calls.report[2][2], oldKey, 'Returning to A starts a distinct request scope');
  f.h.dispose();
});

test('unmount and disabled-to-enabled remount retire pending reads and mutations', async () => {
  const f = fixture(), block = deferred(); await f.h.flush(); f.plan.block = () => block.promise; f.h.value.openBlock(); const promise = f.h.value.confirmBlock();
  f.h.dispose(); block.resolve(); assert.equal(await promise, false); assert.deepEqual(f.calls.events, []);
  const g = fixture(), read = deferred(); g.plan.read = () => read.promise; await g.h.flush(); g.set({ enabled: false }); await g.h.flush(); g.set({ enabled: true });
  g.plan.read = async () => false; await g.h.flush(); read.resolve(true); await g.h.flush(); assert.equal(g.h.value.blocked, false); assert.equal(g.h.value.success, null); g.h.dispose();
});
