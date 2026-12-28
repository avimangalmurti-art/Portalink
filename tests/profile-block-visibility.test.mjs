import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

class ProfileServiceError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };

function visibilityFixture() {
  let account = 'account-a', anonymous = false, profileAvailable = true, failure = null, blockGate = null, sessionGate = null;
  const authListeners = new Set(), calls = [], events = new EventTarget();
  const blocked = new Map([['viewer-a', ['creator']], ['viewer-b', ['other-creator']]]);
  const profiles = new Map([['account-a', 'viewer-a'], ['account-b', 'viewer-b']]);
  const session = () => account ? { user: { id: account, is_anonymous: anonymous } } : null;
  const client = {
    auth: {
      async getSession() {
        const current = session();
        await sessionGate?.promise;
        return { data: { session: current }, error: failure === 'auth' ? { message: 'sensitive auth error' } : null };
      },
      onAuthStateChange(callback) { authListeners.add(callback); return { data: { subscription: { unsubscribe: () => authListeners.delete(callback) } } }; },
    },
    from(table) {
      const filters = [], query = {
        select(columns) { assert.equal(columns, table === 'profiles' ? 'id' : 'blocked_profile_id'); return query; },
        eq(column, value) { filters.push([column, value]); return query; },
        async maybeSingle() {
          assert.equal(table, 'profiles'); calls.push({ table, filters });
          assert.deepEqual(filters, [['account_id', account]]);
          return { data: profileAvailable ? { id: profiles.get(account) } : null, error: failure === 'profile' ? { message: 'sensitive profile error' } : null };
        },
        then(resolve, reject) {
          assert.equal(table, 'direct_message_blocks'); calls.push({ table, filters });
          const viewer = filters[0][1];
          assert.deepEqual(filters, [['blocker_profile_id', profiles.get(account)]]);
          const data = (blocked.get(viewer) ?? []).map(blocked_profile_id => ({ blocked_profile_id }));
          const error = failure === 'blocks' ? { message: 'sensitive block error' } : null;
          return Promise.resolve(blockGate?.promise).then(() => ({ data, error })).then(resolve, reject);
        },
      };
      return query;
    },
  };
  let activeClient = client;
  const eventModule = sourceModule('src/features/profile/profileBlockEvents.ts', {}, { window: events, CustomEvent });
  const helper = sourceModule('src/services/supabase/profileBlockVisibility.ts', {
    './client': { requireSupabase: () => activeClient }, '../../types/profile': { ProfileServiceError },
    '../../features/profile/profileBlockEvents': eventModule,
  }, { window: events });
  return { ...helper, ...eventModule, calls, blocked, profiles, events, authListeners,
    setAccount(next, event = next ? 'SIGNED_IN' : 'SIGNED_OUT') { account = next; for (const listener of authListeners) listener(event, session()); },
    setAnonymous(value) { anonymous = value; }, missingProfile() { profileAvailable = false; }, fail(value) { failure = value; },
    replaceClient() { activeClient = { ...client }; },
    gate() { blockGate = deferred(); return blockGate; },
    gateSession() { sessionGate = deferred(); return sessionGate; },
  };
}

test('block visibility reads fresh outgoing edges only, excludes own profile, and never shares sets', async () => {
  const h = visibilityFixture();
  h.blocked.set('viewer-a', ['creator', 'viewer-a']);
  const first = await h.readBlockedProfileIds();
  assert.deepEqual([...first], ['creator']);
  h.blocked.set('viewer-a', ['second-creator']);
  const second = await h.readBlockedProfileIds();
  assert.deepEqual([...second], ['second-creator']);
  assert.notEqual(first, second);
  assert.deepEqual([...first], ['creator']);
  assert.equal(h.calls.filter(call => call.table === 'direct_message_blocks').length, 2);
});

test('guest, anonymous and profile-less accounts do not hide public work or read another viewer’s block edges', async () => {
  for (const mode of ['guest', 'anonymous', 'no-profile']) {
    const h = visibilityFixture();
    if (mode === 'guest') h.setAccount(null);
    if (mode === 'anonymous') h.setAnonymous(true);
    if (mode === 'no-profile') h.missingProfile();
    assert.deepEqual([...await h.readBlockedProfileIds()], []);
    assert.equal(h.calls.some(call => call.table === 'direct_message_blocks'), false);
    if (mode !== 'no-profile') assert.deepEqual(h.calls, []);
  }
});

for (const event of ['INITIAL_SESSION', 'TOKEN_REFRESHED', 'SIGNED_IN']) {
  test(`same-account ${event} preserves pending and returned block snapshots`, async () => {
    const h = visibilityFixture(), previous = await h.readBlockedProfileIds();
    const gate = h.gate(), pending = h.readBlockedProfileIds();
    await tick();
    h.setAccount('account-a', event);
    gate.resolve();
    const current = await pending;
    assert.deepEqual([...current], ['creator']);
    assert.doesNotThrow(() => h.assertProfileBlockReadCurrent(previous));
    assert.doesNotThrow(() => h.assertProfileBlockReadCurrent(current));
    assert.equal(h.calls.filter(call => call.table === 'direct_message_blocks').length, 2);
  });
}

for (const initiallyAnonymous of [true, false]) {
  test(`${initiallyAnonymous ? 'anonymous to authenticated' : 'authenticated to anonymous'} with the same UUID rejects old visibility snapshots`, async () => {
    const h = visibilityFixture();
    h.setAnonymous(initiallyAnonymous);
    const previous = await h.readBlockedProfileIds();
    const gate = h.gateSession(), pending = h.readBlockedProfileIds();
    await tick();
    h.setAnonymous(!initiallyAnonymous);
    h.setAccount('account-a', 'SIGNED_IN');
    gate.resolve();
    await assert.rejects(pending, /account or block settings changed/);
    assert.throws(() => h.assertProfileBlockReadCurrent(previous), /account or block settings changed/);
    const current = await h.readBlockedProfileIds();
    assert.deepEqual([...current], initiallyAnonymous ? ['creator'] : []);
    assert.doesNotThrow(() => h.assertProfileBlockReadCurrent(current));
  });
}

test('sign-out then return to the same account rejects the previous login lifetime', async () => {
  const h = visibilityFixture(), previous = await h.readBlockedProfileIds();
  const gate = h.gate(), pending = h.readBlockedProfileIds();
  await tick();
  h.setAccount(null, 'SIGNED_OUT');
  h.setAccount('account-a', 'SIGNED_IN');
  gate.resolve();
  await assert.rejects(pending, /account or block settings changed/);
  assert.throws(() => h.assertProfileBlockReadCurrent(previous), /account or block settings changed/);
  const current = await h.readBlockedProfileIds();
  assert.deepEqual([...current], ['creator']);
  assert.doesNotThrow(() => h.assertProfileBlockReadCurrent(current));
});

test('SIGNED_OUT retires even a null-account snapshot and pending read', async () => {
  const h = visibilityFixture();
  h.setAccount(null);
  const previous = await h.readBlockedProfileIds();
  const gate = h.gateSession(), pending = h.readBlockedProfileIds();
  await tick();
  h.setAccount(null, 'SIGNED_OUT');
  gate.resolve();
  await assert.rejects(pending, /account or block settings changed/);
  assert.throws(() => h.assertProfileBlockReadCurrent(previous), /account or block settings changed/);
  const current = await h.readBlockedProfileIds();
  assert.deepEqual([...current], []);
  assert.doesNotThrow(() => h.assertProfileBlockReadCurrent(current));
});

test('replacing the SDK client rejects old reads and snapshots for the same account', async () => {
  const h = visibilityFixture(), previous = await h.readBlockedProfileIds();
  const gate = h.gate(), pending = h.readBlockedProfileIds();
  await tick();
  h.replaceClient();
  const latest = h.readBlockedProfileIds();
  await tick();
  gate.resolve();
  await assert.rejects(pending, /account or block settings changed/);
  assert.throws(() => h.assertProfileBlockReadCurrent(previous), /account or block settings changed/);
  const current = await latest;
  assert.deepEqual([...current], ['creator']);
  assert.doesNotThrow(() => h.assertProfileBlockReadCurrent(current));
  assert.equal(h.authListeners.size, 1);
});

test('A→B→A rejects an old pending read and an old returned snapshot, while each new account reads its own edges', async () => {
  const h = visibilityFixture();
  const old = await h.readBlockedProfileIds();
  const gate = h.gate();
  const pending = h.readBlockedProfileIds();
  await tick();
  h.setAccount('account-b');
  h.setAccount('account-a');
  gate.resolve();
  await assert.rejects(pending, /account or block settings changed/);
  assert.throws(() => h.assertProfileBlockReadCurrent(old), /account or block settings changed/);
  assert.deepEqual([...await h.readBlockedProfileIds()], ['creator']);
  h.setAccount('account-b');
  assert.deepEqual([...await h.readBlockedProfileIds()], ['other-creator']);
});

test('confirmed block events invalidate matching pending/returned snapshots, including Unblock, without invalidating another viewer', async () => {
  const h = visibilityFixture();
  const ids = await h.readBlockedProfileIds();
  h.notifyProfileBlockChanged({ viewerProfileId: 'viewer-b', targetProfileId: 'other-creator', blocked: true });
  assert.doesNotThrow(() => h.assertProfileBlockReadCurrent(ids));
  const gate = h.gate(), pending = h.readBlockedProfileIds(); await tick();
  h.blocked.set('viewer-a', []);
  h.notifyProfileBlockChanged({ viewerProfileId: 'viewer-a', targetProfileId: 'creator', blocked: false });
  gate.resolve();
  await assert.rejects(pending, /account or block settings changed/);
  assert.throws(() => h.assertProfileBlockReadCurrent(ids), /account or block settings changed/);
  assert.deepEqual([...await h.readBlockedProfileIds()], []);
});

test('visibility read failures fail closed with retry copy rather than silently returning an empty set', async () => {
  for (const failure of ['auth', 'profile', 'blocks']) {
    const h = visibilityFixture(); h.fail(failure);
    await assert.rejects(h.readBlockedProfileIds(), error => error.code === 'network' && error.message === 'Blocked creators could not be checked. Try again.');
    h.fail(null);
    assert.deepEqual([...await h.readBlockedProfileIds()], ['creator']);
  }
});

const readerSource = ts.createSourceFile('contentReaders.ts', readFileSync(new URL('../src/services/supabase/contentReaders.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const functions = ['deriveInitials', 'asStringRecord', 'asStats', 'asLinks', 'loadProfiles'].map(name => readerSource.statements
  .find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(readerSource)).join('\n');
const declaration = readerSource.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
  .find(node => node.name.getText(readerSource) === 'supabaseProfileReadService');

function readerFixture({ blocked = ['creator'], gate = null } = {}) {
  const calls = [], blockedIds = new Set(blocked);
  let current = true;
  const profiles = [
    { id: 'viewer', account_id: 'account', name: 'Your profile', handle: 'you', is_private: true },
    { id: 'creator', account_id: 'other-account', name: 'Blocked creator', handle: 'creator', is_private: false },
    { id: 'visible', account_id: 'visible-account', name: 'Visible creator', handle: 'visible', is_private: false },
  ].map(row => ({ headline: '', location: '', avatar_url: '', nav_heading: '', stats: [], links: [], social_links: {}, ...row }));
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'account' } } } }) },
    from(table) {
      const filters = [], query = {
        select() { return query; }, order() { return query; },
        eq(key, value) { filters.push({ key, value }); return query; },
        in(key, values) { filters.push({ key, values: [...values] }); return query; },
        async maybeSingle() { return { data: profiles.find(row => filters.every(filter => row[filter.key] === filter.value)) ?? null }; },
        then(resolve, reject) {
          calls.push({ table, filters });
          const data = table === 'profiles' ? profiles.filter(row => filters.every(filter => row[filter.key] === filter.value)) : [];
          return Promise.resolve(table === 'projects' ? gate?.promise : null).then(() => ({ data, error: null })).then(resolve, reject);
        },
      }; return query;
    },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(`${functions}\nconst ${declaration.getText(readerSource)}; exports.service=supabaseProfileReadService;`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, requireSupabase: () => client, ProfileServiceError,
    readBlockedProfileIds: async () => { calls.push({ helper: 'blocked' }); return blockedIds; },
    assertProfileBlockReadCurrent() { if (!current) throw new ProfileServiceError('network', 'Your account or block settings changed. Try again.'); },
    requireDirectoryAccount: async () => { calls.push({ helper: 'directory' }); },
    hydrateProjects: async () => new Map(), readCoverThumbnail: () => null, readFeaturedPortals: async () => new Map(),
    readPortalParents: async () => new Map(), attachPortalParents: (_id, rows) => rows,
    readEmployerFields: () => ({}), readThenNow: () => null, readBannerPosition: () => null, normalizePublicAppearance: () => undefined,
    normalizeProjectGridColumns: () => 3, readSharedProfileBundle: async () => ({ status: 'unsupported' }),
  });
  return { service: exports.service, calls, invalidate() { current = false; } };
}

test('direct profile and overview reject blocked creators before loading their work', async () => {
  const h = readerFixture();
  for (const method of ['getProfile', 'getProfileOverview']) {
    await assert.rejects(h.service[method]('creator'), error => error.code === 'blocked' && /Messages → Blocked people/.test(error.message));
  }
  assert.deepEqual(h.calls, [{ helper: 'blocked' }, { helper: 'blocked' }]);
});

test('profile directory removes blocked IDs before media hydration and always preserves the current owner', async () => {
  const h = readerFixture({ blocked: ['creator', 'viewer'] });
  const rows = await h.service.listProfiles();
  assert.deepEqual(Array.from(rows, row => row.id), ['viewer', 'visible']);
  for (const request of h.calls.filter(call => ['projects', 'portfolio_categories'].includes(call.table))) {
    assert.deepEqual(plain(request.filters), [{ key: 'profile_id', values: ['viewer', 'visible'] }]);
  }
});

test('public catalogue access bypasses viewer blocks, and unblocked/own profile reads retain their existing content', async () => {
  const h = readerFixture();
  assert.equal((await h.service.getSharedProfile('creator')).id, 'creator');
  assert.equal(h.calls.some(call => call.helper === 'blocked'), false);
  assert.equal((await h.service.getProfile('viewer')).id, 'viewer');
  assert.equal((await h.service.getProfileOverview('visible')).id, 'visible');
});

test('profile content already loading is never returned after its block/account snapshot becomes stale', async () => {
  const gate = deferred(), h = readerFixture({ blocked: [], gate });
  const pending = h.service.getProfileOverview('creator'); await tick();
  h.invalidate(); gate.resolve();
  await assert.rejects(pending, /account or block settings changed/);
});
