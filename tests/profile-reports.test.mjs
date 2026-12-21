import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

const target = '00000000-0000-4000-8000-000000000012';
const reporter = '00000000-0000-4000-8000-000000000011';
const request = '00000000-0000-4000-8000-000000002001';
const receipt = { id: '00000000-0000-4000-8000-000000003001', created_at: '2026-12-03T11:24:45.123+00:00', status: 'submitted' };
const profileErrors = sourceModule('src/types/profile.ts');
const matchesCode = code => error => error instanceof profileErrors.ProfileServiceError && error.code === code;

function harness({ session, sessionError = null, readSession, rpcPlan, responses = [{ data: [receipt], error: null }] } = {}) {
  const calls = [], authCalls = [];
  let clients = 0;
  const userSession = session === undefined ? { user: { id: '00000000-0000-4000-8000-000000000001', is_anonymous: false } } : session;
  const client = {
    auth: { async getSession() { authCalls.push('session'); return readSession ? readSession() : { data: { session: userSession }, error: sessionError }; } },
    async rpc(name, args) {
      calls.push({ name, args });
      if (rpcPlan) return rpcPlan(name, args);
      const response = responses.shift();
      assert.notEqual(response, undefined, 'No unexpected extra mutation is permitted');
      if (response instanceof Error) throw response;
      return response;
    },
  };
  const { profileReporting } = sourceModule('src/services/supabase/profileReporting.ts', {
    './client': { requireSupabase() { clients++; return client; } },
    '../../types/profile': profileErrors,
  });
  return { service: profileReporting, calls, authCalls, get clients() { return clients; } };
}

test('actual reporting adapter binds the initiating reporter with target/reason/request and maps the server receipt', async () => {
  for (const data of [[receipt], receipt]) {
    const h = harness({ responses: [{ data, error: null }] });
    const actual = await h.service.reportProfile(target, ' \tImpersonation\n', request, reporter);
    assert.deepEqual(JSON.parse(JSON.stringify(actual)), { id: receipt.id, createdAt: receipt.created_at, status: 'submitted' });
    assert.deepEqual(h.authCalls, ['session']);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [{ name: 'submit_profile_report', args: { p_reported_profile_id: target, p_reason: 'Impersonation', p_request_id: request, p_expected_reporter_profile_id: reporter } }]);
    assert.deepEqual(Object.keys(actual).sort(), ['createdAt', 'id', 'status'], 'No private reporter identity or reason is returned as a receipt');
  }
});

test('invalid targets, retry IDs, expected reporters and empty/oversized reasons fail before opening a client or mutating', async () => {
  for (const [profileId, reason, requestId, expectedReporter = reporter] of [
    ['', 'reason', request], ['not-a-profile', 'reason', request], [target, 'reason', 'invalid'],
    [target, '', request], [target, '\t\r\n ', request], [target, null, request],
    [target, undefined, request], [target, 'x'.repeat(501), request], [target, 'reason', null],
    [target, 'reason', request, null], [target, 'reason', request, ''], [target, 'reason', request, 'not-a-profile'],
  ]) {
    const h = harness();
    await assert.rejects(h.service.reportProfile(profileId, reason, requestId, expectedReporter), matchesCode('invalid_input'));
    assert.equal(h.clients, 0);
    assert.equal(h.authCalls.length, 0);
    assert.equal(h.calls.length, 0);
  }
  const h = harness();
  await h.service.reportProfile(target, 'x'.repeat(500), request, reporter);
  assert.equal(h.calls[0].args.p_reason.length, 500);
  const missing = harness();
  await assert.rejects(missing.service.reportProfile(target, 'Reason', request), matchesCode('invalid_input'));
  assert.equal(missing.clients, 0);
});

test('missing, anonymous and failed session reads never reach the report RPC', async () => {
  for (const options of [
    { session: null }, { session: {} }, { session: { user: null } },
    { session: { user: { id: 'anonymous', is_anonymous: true } } },
    { sessionError: { message: 'session expired' } },
  ]) {
    const h = harness(options);
    await assert.rejects(h.service.reportProfile(target, 'Reason', request, reporter), matchesCode('permission_denied'));
    assert.equal(h.calls.length, 0);
  }
});

test('database refusal or an unavailable RPC produces an actionable failure without reporting success', async () => {
  for (const error of [
    { code: '42501', message: 'private internal policy details' },
    { code: 'PGRST202', message: 'function not installed' },
    { code: '22023', message: 'request already used' },
  ]) {
    const h = harness({ responses: [{ data: null, error }] });
    await assert.rejects(h.service.reportProfile(target, 'Reason', request, reporter), error => matchesCode('network')(error) && /Try again or cancel/.test(error.message) && !/internal policy|function not installed/.test(error.message));
    assert.equal(h.calls.length, 1);
  }
  const h = harness({ responses: [new Error('offline')] });
  await assert.rejects(h.service.reportProfile(target, 'Reason', request, reporter), /offline/);
  assert.equal(h.calls.length, 1);
});

test('no missing, duplicated or malformed database receipt can become a submitted success', async () => {
  for (const data of [
    null, [], [receipt, receipt], [null], {},
    [{ ...receipt, id: '' }], [{ ...receipt, id: 'not-an-id' }],
    [{ ...receipt, status: 'queued' }], [{ ...receipt, status: null }],
    [{ ...receipt, created_at: '' }], [{ ...receipt, created_at: 'not-a-date' }],
    [{ ...receipt, created_at: 1234 }], [{ id: receipt.id, status: 'submitted' }],
  ]) {
    const h = harness({ responses: [{ data, error: null }] });
    await assert.rejects(h.service.reportProfile(target, 'Reason', request, reporter), error => matchesCode('network')(error) && /could not be confirmed/.test(error.message));
    assert.equal(h.calls.length, 1);
  }
});

test('a user retry preserves the same explicit idempotency key and only accepts the final stored receipt', async () => {
  const h = harness({ responses: [{ data: null, error: { message: 'connection interrupted' } }, { data: [receipt], error: null }] });
  await assert.rejects(h.service.reportProfile(target, ' Reason ', request, reporter), matchesCode('network'));
  const result = await h.service.reportProfile(target, 'Reason', request, reporter);
  assert.equal(result.id, receipt.id);
  assert.equal(h.calls.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])), JSON.parse(JSON.stringify(h.calls[1])), 'Retry must not invent a new report or change its accepted payload');
});

test('an account switch during the Auth read keeps expected A in the RPC so authoritative B rejects without a write or receipt', async () => {
  const sessionRead = deferred();
  let authoritativeViewer = reporter, writes = 0;
  const h = harness({
    readSession: () => sessionRead.promise,
    rpcPlan(_name, args) {
      if (args.p_expected_reporter_profile_id !== authoritativeViewer) return { data: null, error: { code: '42501', message: 'Your account changed.' } };
      writes++;
      return { data: [receipt], error: null };
    },
  });
  const submission = h.service.reportProfile(target, 'Original account concern', request, reporter);
  assert.deepEqual(h.authCalls, ['session']); assert.equal(h.calls.length, 0);
  authoritativeViewer = '00000000-0000-4000-8000-000000000022';
  sessionRead.resolve({ data: { session: { user: { id: '00000000-0000-4000-8000-000000000002', is_anonymous: false } } }, error: null });
  await assert.rejects(submission, matchesCode('network'));
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].args.p_expected_reporter_profile_id, reporter, 'The adapter never substitutes the newly signed-in profile for the initiating reporter');
  assert.equal(h.calls[0].args.p_reported_profile_id, target);
  assert.equal(writes, 0, 'Only the database-derived current actor may authorize an accepted report');
});
