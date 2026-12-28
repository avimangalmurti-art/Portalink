import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = async () => { for (let i = 0; i < 35; i++) await Promise.resolve(); };
const plain = value => JSON.parse(JSON.stringify(value));
const source = ts.createSourceFile('contentServices.ts', readFileSync(new URL('../src/services/supabase/contentServices.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const fn = name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(source);
const declaration = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []).find(node => node.name.getText(source) === 'supabaseDiscoveryService');
const methods = ['getHomeDiscovery', 'getDiscoverSections', 'listLocationProjects', 'listAccountsToExplore', 'searchAccounts'].map(name => declaration.initializer.properties.find(node => node.name?.getText(source) === name).getText(source)).join(',');
const profile = (id, index = 0) => ({ id, name: `Creator ${String(index).padStart(3, '0')}`, handle: id, headline: 'Design', avatar_url: '', location: 'City', is_private: false, created_at: '2026-12-03' });
const feedRow = (id, creatorId, index = 0) => ({ project: { id, published_at: new Date(Date.UTC(2026, 11, 3) - index * 1000).toISOString() }, creator: profile(creatorId, index), category: { id: 'portal', label: 'Design' }, cover: { id: `cover-${id}` } });
const portal = (id, creatorId, index = 0) => ({ id, profile_id: creatorId, label: `Portal ${String(index).padStart(3, '0')}`, icon_name: null, is_hidden: false, profiles: profile(creatorId, index) });

function fixture({ rows = [feedRow('own', 'viewer-a'), feedRow('blocked-work', 'blocked'), feedRow('allowed-work', 'allowed')], profiles = [profile('viewer-a'), profile('blocked', 1), profile('allowed', 2)], portals = [], blocked = ['blocked'], account = 'account-a', feedRpc = 'project_feed_preview_page' } = {}) {
  const calls = { queries: [], rpc: [], hydration: [], ranking: [], projectProfiles: [], fallback: [] };
  const events = new EventTarget(), authListeners = new Set(), blockers = new Map([['viewer-a', new Set(blocked)], ['viewer-b', new Set(['other'])]]);
  const viewerIds = new Map([['account-a', 'viewer-a'], ['account-b', 'viewer-b']]);
  let currentAccount = account;
  const plan = { feed: async () => rows, queryGate: () => undefined, hydrate: () => undefined, fallback: rows.map(row => ({ project: row.project, creator: row.creator })) };
  const session = () => currentAccount ? { user: { id: currentAccount, is_anonymous: false } } : null;
  const get = (row, field) => field.split('.').reduce((value, key) => value?.[key], row);
  const client = {
    auth: {
      getSession: async () => ({ data: { session: session() }, error: null }),
      getUser: async () => ({ data: { user: session()?.user ?? null }, error: null }),
      onAuthStateChange(listener) { authListeners.add(listener); return { data: { subscription: { unsubscribe: () => authListeners.delete(listener) } } }; },
    },
    rpc: async (name, params) => { assert.equal(name, feedRpc); calls.rpc.push(params); const data = await plan.feed(params); return data === null ? { data: null, error: { code: 'PGRST202' } } : { data, error: null }; },
    from(table) {
      let columns = '', start = 0, end = Infinity;
      const filters = [], operations = [], orders = [];
      const query = {
        select(value) { columns = value; return query; },
        eq(field, value) { operations.push(['eq', field, value]); filters.push(row => get(row, field) === value); return query; },
        in(field, values) { operations.push(['in', field, values]); filters.push(row => values.includes(get(row, field))); return query; },
        gt(field, value) { operations.push(['gt', field, value]); filters.push(row => get(row, field) > value); return query; },
        not(field, operator, value) { assert.equal(operator, 'in'); operations.push(['not', field, operator, value]); const ids = value.slice(1, -1).split(','); filters.push(row => !ids.includes(get(row, field))); return query; },
        or(value) { operations.push(['or', value]); return query; }, ilike(field, value) { operations.push(['ilike', field, value]); return query; },
        order(field, options) { orders.push([field, options?.ascending !== false]); return query; },
        limit(size) { operations.push(['limit', size]); end = size; return query; },
        range(first, last) { operations.push(['range', first, last]); start = first; end = last + 1; return query; },
        maybeSingle() { return query.then(result => ({ ...result, data: result.data[0] ?? null })); },
        then(resolve, reject) {
          const record = { table, columns, operations: [...operations] }; calls.queries.push(record);
          let candidates;
          if (table === 'profiles' && operations.some(op => op[0] === 'eq' && op[1] === 'account_id')) candidates = [...viewerIds].map(([account_id, id]) => ({ ...profile(id), account_id }));
          else if (table === 'profiles') candidates = profiles;
          else if (table === 'direct_message_blocks') candidates = [...blockers].flatMap(([blocker_profile_id, ids]) => [...ids].map(blocked_profile_id => ({ blocker_profile_id, blocked_profile_id })));
          else if (table === 'portfolio_categories') candidates = portals;
          else if (table === 'discovery_preferences') candidates = [{ home_mode: 'latest' }];
          else if (['profile_follows', 'project_engagement', 'discovery_signals'].includes(table)) candidates = [];
          else assert.fail(`Unexpected SDK table ${table}`);
          const data = candidates.filter(row => filters.every(filter => filter(row))).sort((a, b) => { for (const [field, ascending] of orders) { const left = get(a, field), right = get(b, field); if (left < right) return ascending ? -1 : 1; if (left > right) return ascending ? 1 : -1; } return 0; }).slice(start, end);
          return Promise.resolve(plan.queryGate(record)).then(() => ({ data, error: null })).then(resolve, reject);
        },
      };
      return query;
    },
  };
  class ProfileServiceError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const eventModule = sourceModule('src/features/profile/profileBlockEvents.ts', {}, { window: events, CustomEvent });
  const visibility = sourceModule('src/services/supabase/profileBlockVisibility.ts', { './client': { requireSupabase: () => client }, '../../types/profile': { ProfileServiceError }, '../../features/profile/profileBlockEvents': eventModule }, { window: events });
  const { requireDirectoryAccount } = sourceModule('src/services/supabase/requireDirectoryAccount.ts', { './client': { requireSupabase: () => client } });
  const publicPortals = sourceModule('src/services/supabase/publicPortalDirectory.ts', { './client': { requireSupabase: () => client }, './requireDirectoryAccount': { requireDirectoryAccount }, './profileBlockVisibility': visibility, '../../utils/publicAppearance': { normalizePublicAppearance: () => undefined } });
  const exports = {};
  vm.runInNewContext(ts.transpileModule([fn('readFeedPage'), fn('feedViews'), fn('discoveryContext'), `exports.service={${methods}};`].join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, requireSupabase: () => client, ...visibility, requireDirectoryAccount,
    hydrateProjects: async (projects, categories, attachments) => { const call = { ids: projects.map(project => project.id), covers: attachments.map(item => item.id) }; calls.hydration.push(call); await plan.hydrate(call); return new Map(projects.map(project => [project.id, { ...project, hydrated: true }])); },
    allPublicProjectIds: async () => { calls.fallback.push('all'); return plan.fallback.map(view => view.project.id); }, latestProjectIds: async () => { calls.fallback.push('latest'); return plan.fallback.map(view => view.project.id); },
    projectViewsForIds: async ids => plan.fallback.filter(view => ids.includes(view.project.id)),
    projectIdsForProfiles: async ids => { calls.projectProfiles.push([...ids]); return plan.fallback.filter(view => ids.includes(view.creator.id)).map(view => view.project.id); },
    locationDirectory: { resolve: async () => ({ name: 'City', legacy: false }) }, profileMatchesPlace: location => location === 'City', creatorLocationMatches: location => location === 'City',
    isMissingDiscoveryTable: () => false, asHomeFeedMode: value => value, fallbackHomeFeedMode: 'balanced',
    buildUserContentSphere: sphere => sphere,
    rankHomeProjects: (projects, sphere) => { calls.ranking.push({ kind: 'home', projects, sphere }); return { projects }; },
    rankDiscoverProjects: (projects, sphere, mode) => { calls.ranking.push({ kind: 'discover', projects, sphere, mode }); return { yourWorld: projects, adjacent: [], outside: [] }; },
    throwProfileError: error => { throw new Error(error.message); },
  });
  return { service: exports.service, listPublicPortals: publicPortals.listPublicPortals, visibility, calls, plan, blockers,
    account(next, event = next ? 'SIGNED_IN' : 'SIGNED_OUT') { currentAccount = next; for (const listener of authListeners) listener(event, session()); },
    acknowledgedBlock(target, value = true) { const viewer = viewerIds.get(currentAccount), ids = blockers.get(viewer) ?? new Set(); if (value) ids.add(target); else ids.delete(target); blockers.set(viewer, ids); eventModule.notifyProfileBlockChanged({ viewerProfileId: viewer, targetProfileId: target, blocked: value }); },
  };
}

test('Home filters before cover hydration/ranking and preserves own and permitted creators', async () => {
  const h = fixture({ blocked: ['blocked', 'viewer-a'] }); const result = await h.service.getHomeDiscovery();
  assert.deepEqual(plain(result.projects.map(view => view.project.id)), ['own', 'allowed-work']);
  assert.deepEqual(plain(h.calls.hydration), [{ ids: ['own', 'allowed-work'], covers: ['cover-own', 'cover-allowed-work'] }]);
  assert.deepEqual(plain(h.calls.ranking[0].sphere.availableProjects.map(view => view.creator.id)), ['viewer-a', 'allowed']);
});

test('an all-blocked raw page advances to permitted work without hydrating blocked covers or losing its raw cursor', async () => {
  const h = fixture(), blockedRows = Array.from({ length: 31 }, (_, i) => feedRow(`blocked-${i}`, 'blocked', i));
  const next = [feedRow('permitted', 'allowed', 32)]; h.plan.feed = async params => params.p_before_id ? next : blockedRows;
  const result = await h.service.getHomeDiscovery(); assert.deepEqual(plain(result.projects.map(view => view.project.id)), ['permitted']);
  assert.equal(h.calls.rpc.length, 2); assert.equal(h.calls.rpc[1].p_before_id, 'blocked-29'); assert.equal(h.calls.rpc[1].p_before_date, blockedRows[29].project.published_at);
  assert.deepEqual(plain(h.calls.hydration.map(call => call.ids)), [['permitted']]); assert.equal(result.nextCursor, null);
});

test('mixed raw-page pagination uses the raw boundary rather than the last visible project', async () => {
  const rows = Array.from({ length: 31 }, (_, i) => feedRow(`row-${i}`, i === 0 ? 'allowed' : 'blocked', i)), h = fixture({ rows });
  const result = await h.service.getHomeDiscovery(); assert.deepEqual(plain(result.projects.map(view => view.project.id)), ['row-0']);
  assert.equal(result.nextCursor.id, 'row-29'); assert.equal(result.nextCursor.publishedAt, rows[29].project.published_at); assert.equal(h.calls.rpc.length, 1);
});

test('repeated blocked raw cursors fail bounded instead of looping or exposing work', async () => {
  const rows = Array.from({ length: 31 }, (_, i) => feedRow(`blocked-${i}`, 'blocked', i)), h = fixture({ rows });
  await assert.rejects(h.service.getHomeDiscovery(), /Projects could not be loaded/); assert.equal(h.calls.rpc.length, 2); assert.deepEqual(h.calls.hydration, []);
});

test('block acknowledgement while raw paging rejects the old snapshot before cover hydration', async () => {
  const h = fixture(), gate = deferred(), rows = Array.from({ length: 31 }, (_, i) => feedRow(`blocked-${i}`, 'blocked', i));
  h.plan.feed = params => params.p_before_id ? gate.promise : Promise.resolve(rows);
  const pending = h.service.getHomeDiscovery(); await tick(); assert.equal(h.calls.rpc.length, 2); h.acknowledgedBlock('allowed'); gate.resolve([feedRow('allowed', 'allowed')]);
  await assert.rejects(pending, /account or block settings changed/); assert.deepEqual(h.calls.hydration, []);
});

test('discover excludes blocked creators from ranking and the second selected-cover hydration', async () => {
  const h = fixture({ feedRpc: 'project_feed_page' }), result = await h.service.getDiscoverSections('balanced');
  assert.deepEqual(plain(result.yourWorld.map(view => view.project.id)), ['own', 'allowed-work']);
  assert.deepEqual(plain(h.calls.hydration), [{ ids: ['own', 'allowed-work'], covers: [] }, { ids: ['own', 'allowed-work'], covers: ['cover-own', 'cover-allowed-work'] }]);
  assert.equal(h.calls.ranking[0].projects.some(view => view.creator.id === 'blocked'), false);
});

for (const mode of ['home', 'discover']) for (const event of ['INITIAL_SESSION', 'TOKEN_REFRESHED', 'SIGNED_IN']) {
  test(`${mode} finishes delayed cover preparation after same-account ${event}`, async () => {
    const h = fixture({ feedRpc: mode === 'home' ? 'project_feed_preview_page' : 'project_feed_page' });
    const gate = deferred();
    h.plan.hydrate = call => call.covers.length ? gate.promise : undefined;
    const pending = mode === 'home' ? h.service.getHomeDiscovery() : h.service.getDiscoverSections('balanced');
    await tick();
    assert.ok(h.calls.hydration.some(call => call.covers.length), 'The auth event must race real pending cover preparation');
    h.account('account-a', event);
    gate.resolve();
    const result = await pending, projects = mode === 'home' ? result.projects : result.yourWorld;
    assert.deepEqual(plain(projects.map(view => view.project.id)), ['own', 'allowed-work']);
    assert.ok(h.calls.hydration.every(call => !call.ids.includes('blocked-work')));
    assert.ok(h.calls.ranking.every(call => call.projects.every(view => view.creator.id !== 'blocked')));
    assert.equal(h.calls.rpc.length, 1, 'A duplicate auth notification must not restart the completed account query');
  });
}

test('sign-out and return to the same account rejects Home and discover from the prior login lifetime', async () => {
  for (const mode of ['home', 'discover']) {
    const h = fixture({ feedRpc: mode === 'home' ? 'project_feed_preview_page' : 'project_feed_page' });
    const gate = deferred();
    h.plan.hydrate = call => call.covers.length ? gate.promise : undefined;
    const pending = mode === 'home' ? h.service.getHomeDiscovery() : h.service.getDiscoverSections('balanced');
    await tick();
    assert.ok(h.calls.hydration.some(call => call.covers.length));
    h.account(null, 'SIGNED_OUT');
    h.account('account-a', 'SIGNED_IN');
    gate.resolve();
    await assert.rejects(pending, /account or block settings changed/);
    const result = mode === 'home' ? await h.service.getHomeDiscovery() : await h.service.getDiscoverSections('balanced');
    assert.deepEqual(plain((mode === 'home' ? result.projects : result.yourWorld).map(view => view.project.id)), ['own', 'allowed-work']);
  }
});

test('late block/account changes reject Home and discover after long cover preparation', async () => {
  for (const mode of ['home-block', 'home-account', 'discover-block', 'discover-account']) {
    const h = fixture({ feedRpc: mode.startsWith('home') ? 'project_feed_preview_page' : 'project_feed_page' }), gate = deferred(); h.plan.hydrate = call => call.covers.length ? gate.promise : undefined;
    const pending = mode.startsWith('home') ? h.service.getHomeDiscovery() : h.service.getDiscoverSections('balanced');
    await tick(); assert.ok(h.calls.hydration.some(call => call.covers.length));
    if (mode.endsWith('block')) h.acknowledgedBlock('allowed'); else { h.account('account-b'); h.account('account-a'); }
    gate.resolve(); await assert.rejects(pending, /account or block settings changed/);
  }
});

test('the missing feed-RPC fallback filters hydrated creator views and fresh unblock reads restore work', async () => {
  const h = fixture(); h.plan.feed = async () => null;
  const first = await h.service.getHomeDiscovery(); assert.deepEqual(plain(first.projects.map(view => view.project.id)), ['own', 'allowed-work']);
  h.acknowledgedBlock('blocked', false); const next = await h.service.getHomeDiscovery();
  assert.deepEqual(plain(next.projects.map(view => view.project.id)), ['own', 'blocked-work', 'allowed-work']); assert.deepEqual(h.calls.fallback, ['all', 'all']);
});

test('city lookup excludes blocked profile IDs before project hydration and applies a final scope guard', async () => {
  const h = fixture(); const result = await h.service.listLocationProjects('city');
  assert.deepEqual(plain(h.calls.projectProfiles), [['allowed', 'viewer-a']]); assert.deepEqual(plain(result.map(view => view.project.id)), ['own', 'allowed-work']);
  const delayed = fixture(), gate = deferred(); delayed.plan.queryGate = record => record.table === 'profiles' && record.operations.some(op => op[0] === 'eq' && op[1] === 'is_private') ? gate.promise : undefined;
  const pending = delayed.service.listLocationProjects('city'); await tick(); delayed.account('account-b'); gate.resolve();
  await assert.rejects(pending, /account or block settings changed/);
});

test('account exploration and search filter in the SDK query before limits/offsets, preserving full permitted pages', async () => {
  const blocked = Array.from({ length: 25 }, (_, i) => `blocked-${i}`), profiles = [...blocked.map((id, i) => profile(id, i)), ...Array.from({ length: 40 }, (_, i) => profile(`allowed-${i}`, i + 25))];
  const h = fixture({ blocked, profiles }), explore = await h.service.listAccountsToExplore(), search = await h.service.searchAccounts('Creator', 30);
  assert.equal(explore.length, 20); assert.equal(explore.every(row => row.id.startsWith('allowed-')), true); assert.equal(search.length, 10); assert.equal(search[0].id, 'allowed-30');
  const requests = h.calls.queries.filter(query => query.table === 'profiles' && query.columns.includes('name'));
  assert.equal(requests.length, 2); assert.ok(requests.every(query => query.operations.some(op => op[0] === 'not' && op[1] === 'id' && op[2] === 'in')));
});

test('public portal directory filters blocked creators before sentinel pagination and guards late acknowledgements', async () => {
  const portals = [...Array.from({ length: 10 }, (_, i) => portal(`hidden-${i}`, 'blocked', i)), ...Array.from({ length: 49 }, (_, i) => portal(`visible-${i}`, 'allowed', i + 10))], h = fixture({ portals });
  const first = await h.listPublicPortals(), last = await h.listPublicPortals('', first.nextOffset);
  assert.equal(first.items.length, 48); assert.equal(first.nextOffset, 48); assert.deepEqual(plain(last.items.map(item => item.id)), ['visible-48']); assert.equal(last.nextOffset, null);
  assert.ok(h.calls.queries.filter(query => query.table === 'portfolio_categories').every(query => query.operations.some(op => op[0] === 'not' && op[1] === 'profile_id')));
  const delayed = fixture({ portals }), gate = deferred(); delayed.plan.queryGate = record => record.table === 'portfolio_categories' ? gate.promise : undefined;
  const pending = delayed.listPublicPortals(); await tick(); delayed.acknowledgedBlock('allowed'); gate.resolve(); await assert.rejects(pending, /account or block settings changed/);
});

test('directory/account reads reject old account snapshots and guest access remains denied before tables', async () => {
  for (const method of ['listAccountsToExplore', 'searchAccounts']) {
    const h = fixture(), gate = deferred(); h.plan.queryGate = record => record.table === 'profiles' && record.columns.includes('name') ? gate.promise : undefined;
    const pending = h.service[method]('Creator'); await tick(); h.account('account-b'); gate.resolve(); await assert.rejects(pending, /account or block settings changed/);
  }
  const guest = fixture({ account: null });
  for (const read of [() => guest.service.getHomeDiscovery(), () => guest.service.getDiscoverSections('balanced'), () => guest.service.listLocationProjects('city'), () => guest.service.listAccountsToExplore(), () => guest.service.searchAccounts('Creator'), () => guest.listPublicPortals()]) await assert.rejects(read(), /account or sign in/);
  assert.deepEqual(guest.calls.queries, []); assert.deepEqual(guest.calls.rpc, []);
});
