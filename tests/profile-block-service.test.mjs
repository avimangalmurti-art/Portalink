import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { createClient } from '@supabase/supabase-js';
import { sourceModule } from './helpers/source-module.mjs';

const viewerId = '11111111-1111-1111-1111-111111111111';
const creatorId = '22222222-2222-2222-2222-222222222222';
const secondViewerId = '33333333-3333-3333-3333-333333333333';
const anotherCreatorId = '44444444-4444-4444-4444-444444444444';
const plain = value => JSON.parse(JSON.stringify(value));

/** Exercise the real SDK request builder without contacting any backend. */
function productionFixture() {
  const requests = [], edges = new Set(), events = [];
  let viewer = viewerId, signedIn = true, profileAvailable = true, failure = null;
  const client = createClient('https://profile-block-fixture.supabase.co', 'fixture-publishable-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init = {}) => {
      const url = new URL(input), method = init.method ?? 'GET', headers = new Headers(init.headers);
      const body = init.body ? JSON.parse(init.body) : null;
      requests.push({ url, method, headers, body });
      const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.pathname === '/rest/v1/profiles') {
        assert.equal(method, 'GET'); assert.equal(url.searchParams.get('select'), 'id');
        assert.equal(url.searchParams.get('account_id'), `eq.account-${viewer}`);
        return profileAvailable ? json({ id: viewer }) : json({ message: 'No profile', code: 'PGRST116' }, 406);
      }
      assert.equal(url.pathname, '/rest/v1/direct_message_blocks', 'Profile blocking must not create a conversation, archive it, or read full identities');
      if (failure) return json({ message: 'private backend detail', code: '42501' }, 403);
      if (method === 'POST') {
        assert.equal(headers.get('Prefer'), 'resolution=ignore-duplicates', 'Only INSERT / ON CONFLICT DO NOTHING is authorized');
        assert.equal(url.searchParams.get('on_conflict'), 'blocker_profile_id,blocked_profile_id');
        assert.equal(url.searchParams.has('select'), false, 'A successful write must not depend on a subsequent read');
        assert.deepEqual(body, { blocker_profile_id: viewer, blocked_profile_id: creatorId });
        edges.add(`${body.blocker_profile_id}:${body.blocked_profile_id}`);
        return new Response(null, { status: 201 });
      }
      const blocker = url.searchParams.get('blocker_profile_id')?.slice(3);
      const blocked = url.searchParams.get('blocked_profile_id')?.slice(3);
      assert.equal(blocker, viewer, 'Every edge read/delete is scoped to the actual authenticated viewer');
      if (method === 'DELETE') {
        edges.delete(`${blocker}:${blocked}`);
        return new Response(null, { status: 204 });
      }
      assert.equal(method, 'GET'); assert.equal(url.searchParams.get('select'), 'blocked_profile_id');
      return json(edges.has(`${blocker}:${blocked}`) ? [{ blocked_profile_id: blocked }] : []);
    } },
  });
  client.auth.getSession = async () => ({ data: { session: signedIn ? { user: { id: `account-${viewer}` }, access_token: 'fixture-session-token' } : null }, error: null });
  const { supabaseMessagingService: service } = sourceModule('src/services/supabase/messagingService.ts', {
    './client': { requireSupabase: () => client }, '../../features/profile/profileBlockEvents': { notifyProfileBlockChanged: detail => events.push(plain(detail)) },
  });
  return { service, requests, edges, events, signOut: () => { signedIn = false; }, switchViewer: () => { viewer = secondViewerId; },
    missingProfile: () => { profileAvailable = false; }, fail: () => { failure = true; }, recover: () => { failure = null; } };
}

test('profile block uses an idempotent INSERT-only SDK request and reads the exact viewer edge', async () => {
  const h = productionFixture();
  assert.equal(await h.service.isProfileBlocked(creatorId), false);
  await Promise.all([h.service.blockProfile(creatorId), h.service.blockProfile(creatorId)]);
  await h.service.blockProfile(` ${creatorId.toUpperCase()} `);
  assert.equal(h.edges.size, 1);
  assert.equal(await h.service.isProfileBlocked(creatorId), true);
  assert.equal(await h.service.isProfileBlocked(anotherCreatorId), false);
  const writes = h.requests.filter(request => request.method === 'POST');
  assert.equal(writes.length, 3);
  assert.ok(writes.every(request => request.headers.get('Prefer') === 'resolution=ignore-duplicates'));
});

test('viewer changes never reuse another account’s block state; existing Unblock deletes only its own edge', async () => {
  const h = productionFixture();
  await h.service.blockProfile(creatorId);
  h.switchViewer();
  assert.equal(await h.service.isProfileBlocked(creatorId), false);
  await h.service.blockProfile(creatorId);
  await h.service.unblockParticipant(creatorId);
  await h.service.unblockParticipant(creatorId);
  assert.equal(await h.service.isProfileBlocked(creatorId), false);
  assert.deepEqual([...h.edges], [`${viewerId}:${creatorId}`]);
});

test('invalid, blank and self targets reject before block writes; guests and profile-less accounts fail closed', async () => {
  const h = productionFixture();
  for (const target of ['', '   ', 'not-a-profile', 'bad/id', null, undefined]) {
    await assert.rejects(h.service.isProfileBlocked(target), /valid creator/);
    await assert.rejects(h.service.blockProfile(target), /valid creator/);
  }
  assert.equal(h.requests.length, 0, 'Invalid input does not trigger account or data queries');
  await assert.rejects(h.service.isProfileBlocked(viewerId), /own profile/);
  await assert.rejects(h.service.blockProfile(viewerId), /own profile/);
  assert.ok(h.requests.every(request => request.url.pathname.endsWith('/profiles')));
  h.signOut();
  const before = h.requests.length;
  await assert.rejects(h.service.isProfileBlocked(creatorId), /Sign in/);
  await assert.rejects(h.service.blockProfile(creatorId), /Sign in/);
  assert.equal(h.requests.length, before);
  const missing = productionFixture(); missing.missingProfile();
  await assert.rejects(missing.service.blockProfile(creatorId), /Create your profile/);
  assert.equal(missing.requests.some(request => request.method === 'POST'), false);
});

test('block read/write failures remain truthful, retryable and free of backend details', async () => {
  const h = productionFixture(); h.fail();
  await assert.rejects(h.service.isProfileBlocked(creatorId), { message: 'Block status could not be loaded. Try again.' });
  await assert.rejects(h.service.blockProfile(creatorId), { message: 'This creator could not be blocked. Try again.' });
  assert.equal(h.edges.size, 0);
  h.recover(); await h.service.blockProfile(creatorId);
  assert.equal(await h.service.isProfileBlocked(creatorId), true);
  assert.deepEqual(h.events, [{ viewerProfileId: viewerId, targetProfileId: creatorId, blocked: true }]);
});

test('successful Unblock publishes its viewer-scoped change and a legacy archive failure still publishes its confirmed block', async () => {
  const h = productionFixture();
  await h.service.blockProfile(creatorId);
  await h.service.unblockParticipant(creatorId);
  assert.deepEqual(h.events.at(-1), { viewerProfileId: viewerId, targetProfileId: creatorId, blocked: false });
  const events = [], order = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'account' } } } }) },
    from(table) {
      if (table === 'profiles') return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: viewerId } }) }) }) };
      return { upsert: async () => {
        order.push(table);
        return { error: table === 'direct_conversation_states' ? { message: 'archive failed' } : null };
      } };
    },
  };
  const { supabaseMessagingService: service } = sourceModule('src/services/supabase/messagingService.ts', {
    './client': { requireSupabase: () => client }, '../../features/profile/profileBlockEvents': {
      notifyProfileBlockChanged(detail) { order.push('confirmed'); events.push(plain(detail)); },
    },
  });
  service.getConversation = async () => ({ participant: { id: creatorId } });
  await assert.rejects(service.blockParticipant('chat'), /was blocked, but the conversation could not be hidden/);
  assert.deepEqual(order, ['direct_message_blocks', 'confirmed', 'direct_conversation_states']);
  assert.deepEqual(events, [{ viewerProfileId: viewerId, targetProfileId: creatorId, blocked: true }]);
});

function prototypeFixture() {
  const source = readFileSync(new URL('../src/services/mocks/index.ts', import.meta.url), 'utf8');
  const start = source.indexOf('const prototypeProfileBlocks ='), end = source.indexOf('/** Joined sessions', start);
  assert.ok(start >= 0 && end > start);
  let session = { user: { id: 'account-one', profileId: 'viewer' } };
  const people = new Map([['creator', { id: 'creator', name: 'Creator', handle: 'creator', avatar: '/cover.png' }]]);
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source.slice(start, end), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, readPrototypeSession: () => session, findProfileById: id => people.get(id), resolve: value => Promise.resolve(value), notifyProfileBlockChanged() {},
  });
  return { service: exports.mockMessagingService, people, setSession: next => { session = next; } };
}

test('prototype block state is session-only, viewer-scoped, idempotent and shared with Blocked people/Unblock', async () => {
  const h = prototypeFixture();
  assert.equal(await h.service.isProfileBlocked('creator'), false);
  await h.service.blockProfile('creator'); await h.service.blockProfile('creator');
  assert.equal(await h.service.isProfileBlocked('creator'), true);
  assert.deepEqual(plain(await h.service.listBlockedPeople()), [{ id: 'creator', name: 'Creator', handle: 'creator', avatar: '/cover.png' }]);
  h.setSession({ user: { id: 'account-two', profileId: 'second-viewer' } });
  assert.equal(await h.service.isProfileBlocked('creator'), false);
  assert.deepEqual(plain(await h.service.listBlockedPeople()), []);
  await h.service.unblockParticipant('creator');
  h.setSession({ user: { id: 'account-one', profileId: 'viewer' } });
  assert.equal(await h.service.isProfileBlocked('creator'), true);
  h.people.delete('creator');
  assert.deepEqual(plain(await h.service.listBlockedPeople()), [{ id: 'creator', name: 'Blocked person', handle: '', avatar: '' }]);
  await h.service.unblockParticipant('creator'); await h.service.unblockParticipant('creator');
  assert.equal(await h.service.isProfileBlocked('creator'), false);
  assert.equal(await prototypeFixture().service.isProfileBlocked('creator'), false, 'Reloading the prototype loses its in-memory state');
});

test('prototype block methods require the actual session and profile, and reject self/invalid/nonexistent writes', async () => {
  const h = prototypeFixture();
  for (const target of ['', '  ', 'bad/id', null, undefined, 'viewer']) {
    await assert.rejects(h.service.isProfileBlocked(target));
    await assert.rejects(h.service.blockProfile(target));
  }
  await assert.rejects(h.service.blockProfile('missing'), /could not be blocked/);
  h.setSession(null);
  for (const run of [() => h.service.isProfileBlocked('creator'), () => h.service.blockProfile('creator'),
    () => h.service.listBlockedPeople(), () => h.service.unblockParticipant('creator')]) await assert.rejects(run(), /Sign in/);
  h.setSession({ user: { id: 'account', profileId: '' } });
  await assert.rejects(h.service.blockProfile('creator'), /Create your profile/);
});
