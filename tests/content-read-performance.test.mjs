import { sourceModule } from './helpers/source-module.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const text = ['contentServices', 'contentReaders', 'projectReaders'].map(name => readFileSync(new URL(`../src/services/supabase/${name}.ts`, import.meta.url), 'utf8')).join('\n');
const source = ts.createSourceFile('content.ts', text, ts.ScriptTarget.Latest, true);
const fn = name => source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name).getText(source);
const methods = (service, names) => source.statements.flatMap(n => ts.isVariableStatement(n) ? [...n.declarationList.declarations] : []).filter(n => [service, service.replace('Service', 'ReadService')].includes(n.name.getText(source))).flatMap(n => n.initializer.properties).filter(n => names.includes(n.name?.getText(source))).map(n => n.getText(source)).join(',\n');
const plain = value => JSON.parse(JSON.stringify(value));
function contentFixture({ hiddenCategory = false, owner = false, blocked = [] } = {}) {
  const queries = [], hydration = [], signals = [];
  let current = true, blockedReads = 0, hydrationWait = null, featuredWait = null;
  const rows = {
    projects: ['a', 'b'].map(id => ({ published_at: '2026-09-01T00:00:00Z', id, profile_id: 'creator', category_id: id === 'a' ? 'category' : 'other', title: id, summary: 'Design', topic_keys: ['design'], design: { typefaceId: id } })),
    profiles: [{ id: 'creator', name: 'Creator', headline: 'Bio', location: 'City', avatar_url: 'avatar' }],
    portfolio_categories: [{ id: 'category', label: 'Design' }, { id: 'other', label: 'Other' }].filter(row => row.id !== 'category' || !hiddenCategory || owner),
    project_attachments: [{ project_id: 'a', id: 'attachment-a' }, { project_id: 'b', id: 'attachment-b' }],
  };
  const client = {
    from(table) {
      const query = { table, filters: [], columns: '*', single: false };
      const builder = {
        select(columns) { query.columns = columns; return builder; },
        in(key, values) { query.filters.push(row => values.includes(row[key])); return builder; },
        eq(key, value) { query.filters.push(row => row[key] === value); return builder; },
        order() { return builder; },
        single() { query.single = true; return builder; },
        then(resolve, reject) {
          queries.push({ table, columns: query.columns });
          const result = rows[table].filter(row => query.filters.every(filter => filter(row)));
          return Promise.resolve({ data: query.single ? result[0] : result, error: query.single && !result[0] ? { message: 'not found' } : null }).then(resolve, reject);
        },
      };
      return builder;
    },
    rpc: async (name, input) => { signals.push({ name, input }); return { error: null }; },
  };
  const exports = {};
  const publicReaders = source.statements.flatMap(n => ts.isVariableStatement(n) ? [...n.declarationList.declarations] : [])
    .find(n => n.name.getText(source) === 'supabasePublicProjectReadService').initializer.getText(source);
  const program = `${fn('loadRequestedProjectViews')}\n${fn('loadProjectView')}\n${fn('loadProjectDesigns')}\nconst projects={${methods('supabaseProjectService', ['getProject', 'getProjectView', 'listProjectViews', 'getProjectDesign', 'listProjectDesigns'])}}; const supabaseProjectReadService=projects; const publicProjects=${publicReaders}; const discovery={${methods('supabaseDiscoveryService', ['recordProjectSignal'])}}; exports.projects=projects;exports.publicProjects=publicProjects;exports.discovery=discovery;`;
  vm.runInNewContext(ts.transpileModule(program, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, requireSupabase: () => client, ProjectMutationError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    ProfileServiceError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    readBlockedProfileIds: async () => { blockedReads++; return new Set(blocked); },
    assertProfileBlockReadCurrent() { if (!current) throw new Error('Your account or block settings changed. Try again.'); },
    throwProfileError: error => { throw new Error(error.message); }, asDesign: value => value,
    readFeaturedPortals: async () => { await featuredWait; return new Map(); },
    hydrateProjects: async (projects, categories, attachments, mode, featured, publicAudio) => { hydration.push(plain({ projects, attachments, publicAudio })); await hydrationWait; return new Map(projects.map(row => [row.id, { id: row.id, design: row.design }])); },
    deriveProjectRelevance: input => ({ topicKeys: [...input.stored.topicKeys, input.categoryLabel.toLowerCase()] }),
    isMissingDiscoveryTable: () => false,
  });
  return { ...exports, queries, hydration, signals, rows, get blockedReads() { return blockedReads; },
    invalidate() { current = false; }, holdHydration(promise) { hydrationWait = promise; }, holdFeatured(promise) { featuredWait = promise; } };
}

function portalMembershipFixture({ session = { user: { id: 'owner-account' } }, project = { id: 'work', profile_id: 'owner', category_id: 'primary' }, featured = ['second', 'primary', 'second'] } = {}) {
  const requests = [], calls = [];
  let reply = { data: true, error: null };
  const client = {
    auth: { getSession: async () => ({ data: { session } }) },
    rpc: async (name, args) => { calls.push(plain({ name, ...(args ? { args } : {}) })); return reply; },
    from(table) {
      const request = { table, filters: [] }; requests.push(request);
      const builder = {
        select(columns) { request.columns = columns; return builder; },
        eq(...filter) { request.filters.push(filter); return builder; },
        in(...filter) { request.filters.push(filter); return builder; },
        order() { return builder; }, range() { return builder; },
        maybeSingle: async () => ({ data: project, error: null }),
        then(done, reject) { return Promise.resolve({ error: null, data: table === 'project_portal_features'
          ? featured.map(category_id => ({ project_id: 'work', category_id }))
          : ['primary', 'second', 'third'].map(id => ({ id, label: id, format: 'mixed' })) }).then(done, reject); },
      };
      return builder;
    },
  };
  const { supabaseProjectPortalService } = sourceModule('src/services/supabase/projectPortalFeatures.ts', {
    './client': { requireSupabase: () => client },
  });
  return { service: supabaseProjectPortalService, requests, calls, reply: next => { reply = next; } };
}

test('Portal reassignment availability requires its additive RPC, not merely the existing placement table', async () => {
  const h = portalMembershipFixture(), probe = h.service.isPortalMembershipAvailable;
  assert.equal(await probe(), true);
  assert.deepEqual(h.calls, [{ name: 'project_portal_memberships_available' }]);
  assert.deepEqual(h.requests, [], 'An older installation can have the table without the reassignment RPC');
  for (const code of ['42883', 'PGRST202']) {
    h.reply({ error: { code, message: 'public.project_portal_memberships_available is missing' } });
    assert.equal(await probe(), false);
  }
  for (const failure of [
    { code: 'PGRST202', message: 'public.other_function is missing' },
    { code: '42501', message: 'Permission denied for project_portal_memberships_available' },
    { code: '57014', message: 'Request timed out' },
  ]) {
    h.reply({ error: failure });
    await assert.rejects(probe(), { message: failure.message });
  }
  for (const data of [null, false, [], 'true', { available: true }]) {
    h.reply({ data, error: null }); assert.equal(await probe(), false);
  }
  h.reply({ data: true, error: null });
  assert.equal(await probe(), true, 'A later call detects newly deployed schema');
});

test('Portal memberships read the complete primary-plus-featured union behind the existing account ownership query', async () => {
  const h = portalMembershipFixture(), result = await h.service.getPortalMemberships('work');
  assert.equal(result.primaryPortalId, 'primary');
  assert.deepEqual(plain(result.selectedPortalIds), ['primary', 'second']);
  assert.deepEqual(h.requests[0].filters, [['id', 'work'], ['profiles.account_id', 'owner-account']]);
  assert.deepEqual(h.requests.filter(request => request.table === 'portfolio_categories')[0].filters, [['profile_id', 'owner']]);
  const signedOut = portalMembershipFixture({ session: null });
  await assert.rejects(signedOut.service.getPortalMemberships('work'), /Sign in/);
  assert.deepEqual(signedOut.requests, []);
  await assert.rejects(portalMembershipFixture({ project: null }).service.getPortalMemberships('work'), /projects you own/);
});

test('Portal reassignment sends one complete deduplicated selection and accepts only its confirmed full receipt', async () => {
  const h = portalMembershipFixture();
  h.reply({ data: ['second', 'primary'], error: null });
  assert.deepEqual(plain(await h.service.setPortalMemberships('work', ['second', 'primary', 'second'])), ['second', 'primary']);
  assert.deepEqual(h.calls, [{ name: 'set_project_portal_memberships', args: { p_project_id: 'work', p_category_ids: ['second', 'primary'] } }]);
  assert.deepEqual(h.requests, [], 'The atomic write does not separately change the primary or feature rows');
  for (const data of [null, [], ['second'], ['second', 'foreign'], ['second', null], ['second', 'primary', 'primary']]) {
    h.reply({ data, error: null });
    await assert.rejects(h.service.setPortalMemberships('work', ['second', 'primary']), /could not be saved/);
  }
  for (const [code, message] of [['42501', /projects you own/], ['22023', /no longer available/], ['23503', /no longer available/], ['XX000', /could not be saved/], ['PGRST202', /could not be saved/]]) {
    h.reply({ data: ['second', 'primary'], error: { code, message: 'rejected' } });
    await assert.rejects(h.service.setPortalMemberships('work', ['second', 'primary']), message);
  }
  const before = h.calls.length;
  for (const ids of [[], null, undefined, [''], ['primary', null], ['   ']]) {
    await assert.rejects(h.service.setPortalMemberships('work', ids), /Select at least one Portal/);
  }
  assert.equal(h.calls.length, before, 'Invalid empty or malformed selections cannot invoke either write RPC');
});

test('Portal reassignment explains the existing public-cover privacy refusal without falling back to partial writes', async () => {
  const h = portalMembershipFixture();
  h.reply({ data: ['hidden'], error: { code: '23514', message: 'Remove public cover thumbnails before changing visibility or deleting this content.' } });
  await assert.rejects(h.service.setPortalMemberships('work', ['hidden']), {
    message: 'Remove public cover thumbnails from this project before moving it into a hidden Portal.',
  });
  h.reply({ data: ['hidden'], error: { code: '23514', message: 'Another constraint rejected the request.' } });
  await assert.rejects(h.service.setPortalMemberships('work', ['hidden']), /Portal selections could not be saved/);
  assert.deepEqual(h.calls, Array.from({ length: 2 }, () => ({ name: 'set_project_portal_memberships', args: { p_project_id: 'work', p_category_ids: ['hidden'] } })));
  assert.deepEqual(h.requests, [], 'Neither error triggers a table write or legacy placement retry');
});

function prototypeMembershipFixture() {
  const content = readFileSync(new URL('../src/services/mocks/index.ts', import.meta.url), 'utf8');
  const file = ts.createSourceFile('mocks.ts', content, ts.ScriptTarget.Latest, true);
  const service = file.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
    .find(node => node.name.getText(file) === 'mockProjectService');
  const methods = service.initializer.properties.filter(node => ['isPortalMembershipAvailable', 'getPortalMemberships', 'setPortalMemberships'].includes(node.name?.getText(file))).map(node => node.getText(file));
  const helpers = ['currentFollower', 'requireOwnProfile', 'findProjectOwner', 'projectArrangementKey'].map(name => file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(file));
  let session = { user: { id: 'owner-account', profileId: 'owner' } }, failUpdate = false;
  const project = { id: 'work', categoryId: 'primary', additionalPortalIds: ['second'], title: 'Keep title', attachments: ['keep media'] };
  const profiles = [{ id: 'owner', categories: ['primary', 'second', 'third'].map(id => ({ id })), projects: [project] }];
  const arrangements = new Map(['primary', 'second', 'third', 'unrelated'].map(id => [`owner:${id}`, { projectOrder: ['before', 'work'], hiddenProjectIds: ['work'], pinnedProjectIds: ['work'] }]));
  const updates = [], exports = {};
  vm.runInNewContext(ts.transpileModule(`${helpers.join('\n')}\nexports.service={${methods.join(',')}}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, profiles, savedProjectArrangements: arrangements, readPrototypeSession: () => session,
    SocialServiceError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    updatePrototypeProject(profileId, next) { if (failUpdate) throw new Error('Prototype update failed'); updates.push(plain({ profileId, next })); profiles[0].projects[0] = next; },
  });
  return { ...exports, profiles, arrangements, updates, session: next => { session = next; }, fail: () => { failUpdate = true; } };
}

test('prototype Portal reassignment atomically preserves or promotes the primary and cleans only removed memberships', async () => {
  const h = prototypeMembershipFixture();
  assert.equal(await h.service.isPortalMembershipAvailable(), true);
  assert.deepEqual(plain((await h.service.getPortalMemberships('work')).selectedPortalIds), ['primary', 'second']);
  const before = plain([...h.arrangements]);
  assert.deepEqual(plain(await h.service.setPortalMemberships('work', ['third', 'primary', 'third'])), ['third', 'primary']);
  assert.equal(h.updates.length, 1);
  assert.deepEqual(h.updates[0].next, { id: 'work', categoryId: 'primary', additionalPortalIds: ['third'], title: 'Keep title', attachments: ['keep media'] });
  assert.deepEqual(plain(h.arrangements.get('owner:second')), { projectOrder: ['before'], hiddenProjectIds: [], pinnedProjectIds: [] });
  for (const id of ['primary', 'third', 'unrelated']) assert.deepEqual(plain(h.arrangements.get(`owner:${id}`)), before.find(([key]) => key === `owner:${id}`)[1]);
  await h.service.setPortalMemberships('work', ['third']);
  assert.equal(h.updates.length, 2);
  assert.equal(h.profiles[0].projects[0].categoryId, 'third');
  assert.deepEqual(plain(h.profiles[0].projects[0].additionalPortalIds), []);
  assert.deepEqual(plain((await h.service.getPortalMemberships('work')).selectedPortalIds), ['third']);
  assert.deepEqual(plain(h.arrangements.get('owner:primary')), { projectOrder: ['before'], hiddenProjectIds: [], pinnedProjectIds: [] });
  assert.deepEqual(plain(h.arrangements.get('owner:third')), before.find(([key]) => key === 'owner:third')[1]);
});

test('prototype invalid, unauthenticated and failed reassignment never partially changes a project or its arrangements', async () => {
  const h = prototypeMembershipFixture(), before = plain({ profiles: h.profiles, arrangements: [...h.arrangements] });
  for (const ids of [[], null, [''], ['primary', null], ['primary', 'foreign']]) await assert.rejects(h.service.setPortalMemberships('work', ids));
  h.session(null); await assert.rejects(h.service.isPortalMembershipAvailable(), /Sign in/);
  await assert.rejects(h.service.getPortalMemberships('work'), /Sign in/);
  await assert.rejects(h.service.setPortalMemberships('work', ['third']), /Sign in/);
  h.session({ user: { id: 'other-account', profileId: 'other' } });
  await assert.rejects(h.service.setPortalMemberships('work', ['third']), /projects you own/);
  h.session({ user: { id: 'owner-account', profileId: 'owner' } }); h.fail();
  await assert.rejects(h.service.setPortalMemberships('work', ['third']), /Prototype update failed/);
  assert.deepEqual(plain({ profiles: h.profiles, arrangements: [...h.arrangements] }), before);
  assert.equal(h.updates.length, 0);
});

test('opening one project reads only that project and its attachments, not the creator portfolio', async () => {
  const h = contentFixture();
  assert.equal((await h.projects.getProjectView('a')).project.id, 'a');
  assert.deepEqual(h.hydration[0].projects.map(row => row.id), ['a']);
  assert.deepEqual(h.hydration[0].attachments.map(row => row.id), ['attachment-a']);
  assert.equal(h.queries.filter(row => row.table === 'projects').length, 1);
  assert.equal(h.queries.find(row => row.table === 'profiles').columns, 'id,name,headline,avatar_url,location,is_private');
});

test('public project reads select worker-free audio delivery without changing platform reads', async () => {
  const h = contentFixture();
  await h.projects.getProjectView('a');
  await h.publicProjects.getProjectView('a');
  await h.publicProjects.getProject('a');
  await h.publicProjects.listProjectViews(['a', 'b']);
  assert.deepEqual(h.hydration.map(read => read.publicAudio), [false, true, true, true]);
  assert.deepEqual(h.hydration.map(read => read.projects.map(project => project.id)), [['a'], ['a'], ['a'], ['a', 'b']]);
});

test('direct reads never sign hidden-category files for visitors, while owners retain access', async () => {
  const visitor = contentFixture({ hiddenCategory: true });
  await assert.rejects(visitor.projects.getProject('a'), /could not be found/);
  assert.equal(visitor.hydration[0].projects.length, 0);
  assert.equal(visitor.hydration[0].attachments.length, 0);
  assert.equal((await contentFixture({ hiddenCategory: true, owner: true }).projects.getProject('a')).id, 'a');
});

test('design reads and discovery signals do not fetch attachments or hydrate files', async () => {
  const h = contentFixture();
  assert.deepEqual(plain(await h.projects.listProjectDesigns(['a'])), { a: { typefaceId: 'a' } });
  await h.discovery.recordProjectSignal('a', 'interest');
  assert.equal(h.hydration.length, 0);
  assert.equal(h.queries.some(row => row.table === 'project_attachments'), false);
  assert.deepEqual(plain(h.signals[0].input), { p_topic_keys: ['design', 'design'], p_signal_kind: 'interest' });
  assert.ok(h.queries.some(row => row.columns === 'title,summary,topic_keys,category_id'));
});

test('minimal design and signal reads retain the readable category boundary', async () => {
  const h = contentFixture({ hiddenCategory: true });
  await assert.rejects(h.projects.getProjectDesign('a'), /could not be found/);
  await assert.rejects(h.discovery.recordProjectSignal('a', 'interest'), /could not be found/);
  assert.equal(h.signals.length, 0);
});

test('blocked direct projects and designs reject with a typed recovery path before creator/media hydration', async () => {
  for (const method of ['getProject', 'getProjectView', 'getProjectDesign']) {
    const h = contentFixture({ blocked: ['creator'] });
    await assert.rejects(h.projects[method]('a'), error => error.code === 'blocked' && /Messages → Blocked people/.test(error.message));
    assert.deepEqual(h.queries.map(query => query.table), ['projects']);
    assert.equal(h.hydration.length, 0);
  }
});

test('bulk platform project/design reads omit blocked creators before attachments are prepared and preserve other work', async () => {
  const h = contentFixture({ blocked: ['creator'] });
  h.rows.projects[1].profile_id = 'visible';
  h.rows.profiles.push({ ...h.rows.profiles[0], id: 'visible', name: 'Visible creator' });
  assert.deepEqual(Array.from(await h.projects.listProjectViews(['a', 'b']), view => view.project.id), ['b']);
  assert.deepEqual(h.hydration[0].projects.map(row => row.id), ['b']);
  assert.deepEqual(h.hydration[0].attachments.map(row => row.id), ['attachment-b']);
  assert.deepEqual(plain(await h.projects.listProjectDesigns(['a', 'b'])), { b: { typefaceId: 'b' } });
  const hidden = contentFixture({ blocked: ['creator'] });
  assert.deepEqual(Array.from(await hidden.projects.listProjectViews(['a'])), []);
  assert.deepEqual(plain(await hidden.projects.listProjectDesigns(['a'])), {});
  assert.equal(hidden.queries.some(query => query.table !== 'projects'), false);
});

test('explicit public project/design readers bypass viewer blocks and keep their public audio path', async () => {
  const h = contentFixture({ blocked: ['creator'] });
  assert.equal((await h.publicProjects.getProject('a')).id, 'a');
  assert.deepEqual(Array.from(await h.publicProjects.listProjectViews(['a', 'b']), view => view.project.id), ['a', 'b']);
  assert.deepEqual(plain(await h.publicProjects.getProjectDesign('a')), { typefaceId: 'a' });
  assert.deepEqual(plain(await h.publicProjects.listProjectDesigns(['a'])), { a: { typefaceId: 'a' } });
  assert.equal(h.blockedReads, 0);
  assert.ok(h.hydration.every(read => read.publicAudio === true));
});

test('a direct project already hydrating cannot return work after its visibility snapshot changes', async () => {
  const h = contentFixture();
  let release;
  h.holdHydration(new Promise(resolve => { release = resolve; }));
  const pending = h.projects.getProjectView('a');
  for (let index = 0; index < 12; index++) await Promise.resolve();
  assert.equal(h.hydration.length, 1);
  h.invalidate(); release();
  await assert.rejects(pending, /account or block settings changed/);
});

test('late featured-Portal metadata cannot let a completed project read return across a block change', async () => {
  const h = contentFixture();
  let release;
  h.holdFeatured(new Promise(resolve => { release = resolve; }));
  const pending = h.projects.getProjectView('a');
  for (let index = 0; index < 20; index++) await Promise.resolve();
  assert.equal(h.hydration.length, 1);
  h.invalidate(); release();
  await assert.rejects(pending, /account or block settings changed/);
  assert.equal(h.blockedReads, 1, 'The outer and inner checks share one fresh visibility request');
});

function mediaFixture() {
  let accountId = 'account-a', now = 0, callback, failure = false, deferred;
  const calls = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: accountId ? { user: { id: accountId } } : null }, error: null }),
      onAuthStateChange: cb => { callback = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    },
    storage: { from: bucket => ({ createSignedUrls: async (paths, seconds) => {
      calls.push({ bucket, paths, seconds }); const serial = calls.length;
      if (deferred) await deferred;
      return failure ? { error: { message: 'Denied' }, data: null } : { error: null, data: paths.map(path => ({ path, signedUrl: `signed/${serial}/${path}` })) };
    } }) },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/services/supabase/mediaUrlCache.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, require: () => ({ requireSupabase: () => client }), Date: { now: () => now },
  });
  return {
    ...exports, calls, advance: value => { now += value; }, fail: value => { failure = value; }, defer: value => { deferred = value; },
    change: (next, event = 'SIGNED_IN') => { accountId = next; callback?.(event, next ? { user: { id: next } } : null); },
  };
}

test('signed URLs reuse stable in-flight and completed results, renewing before expiry', async () => {
  const h = mediaFixture();
  const [one, two] = await Promise.all([h.signedMediaUrls('private', ['a', 'b']), h.signedMediaUrls('private', ['a'])]);
  assert.equal(h.calls.length, 1); assert.equal(one.get('a'), two.get('a'));
  assert.equal((await h.signedMediaUrls('private', ['a'])).get('a'), one.get('a'));
  h.advance(6 * 3600_000 - 4 * 60_000);
  assert.notEqual((await h.signedMediaUrls('private', ['a'])).get('a'), one.get('a'));
  assert.equal(h.calls.length, 2);
});

test('account changes and sign-out purge capabilities; token refresh alone keeps them', async () => {
  const h = mediaFixture();
  const first = (await h.signedMediaUrls('private', ['a'])).get('a');
  h.change('account-a', 'TOKEN_REFRESHED');
  assert.equal((await h.signedMediaUrls('private', ['a'])).get('a'), first);
  h.change('account-b');
  assert.notEqual((await h.signedMediaUrls('private', ['a'])).get('a'), first);
  h.change(null, 'SIGNED_OUT');
  await h.signedMediaUrls('private', ['a']);
  assert.equal(h.calls.length, 3);
});

test('new multipart registrations renew cached parts that would expire before their virtual URL', async () => {
  const h = mediaFixture();
  const first = (await h.signedMediaUrls('private', ['part'], 5 * 3600_000)).get('part');
  h.advance(2 * 3600_000);
  assert.equal((await h.signedMediaUrls('private', ['part'])).get('part'), first);
  assert.notEqual((await h.signedMediaUrls('private', ['part'], 5 * 3600_000)).get('part'), first);
});

test('a late signing result cannot cross an account boundary and failed signing can retry', async () => {
  const h = mediaFixture(); let release;
  h.defer(new Promise(resolve => { release = resolve; }));
  const pending = h.signedMediaUrls('private', ['a']);
  await new Promise(resolve => setImmediate(resolve));
  h.change('account-b'); release();
  await assert.rejects(pending, /session changed/);
  h.defer(null); h.fail(true);
  await assert.rejects(h.signedMediaUrls('private', ['a']), /Denied/);
  h.fail(false);
  assert.ok((await h.signedMediaUrls('private', ['a'])).get('a'));
});

test('long files are signed in bounded batches and multipart virtual URLs share the same scope', async () => {
  const h = mediaFixture();
  const urls = await h.signedMediaUrls('private', Array.from({ length: 4500 }, (_, index) => `page-${index}`));
  assert.equal(urls.size, 4500); assert.ok(h.calls.every(call => call.paths.length <= 100));
  let loads = 0;
  const load = async () => `virtual/${++loads}`;
  assert.equal(await h.cachedMediaSource('multipart', load, 5 * 3600_000), 'virtual/1');
  assert.equal(await h.cachedMediaSource('multipart', load, 5 * 3600_000), 'virtual/1');
  h.change('other');
  assert.equal(await h.cachedMediaSource('multipart', load, 5 * 3600_000), 'virtual/2');
});

test('feed page uses the stable cursor and only falls back when its prepared RPC is absent', async () => {
  let response = { data: Array.from({ length: 31 }, (_, i) => ({ project: { id: `p${i}`, published_at: '2026-09-01' } })), error: null };
  const calls = [], exports = {};
  vm.runInNewContext(ts.transpileModule(`${fn('readFeedPage')}\nexports.read=readFeedPage;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, requireSupabase: () => ({ rpc: async (name, args) => { calls.push({ name, args }); return response; } }),
  });
  const page = await exports.read('home', { id: 'cursor', publishedAt: '2026-09-02' });
  assert.equal(page.rows.length, 30);
  assert.deepEqual(plain(page.nextCursor), { id: 'p29', publishedAt: '2026-09-01' });
  assert.deepEqual(plain(calls[0]), { name: 'project_feed_page', args: { p_scope: 'home', p_before_date: '2026-09-02', p_before_id: 'cursor', p_limit: 31 } });
  response = { error: { code: 'PGRST202', message: 'not installed' } };
  assert.equal(await exports.read('home'), null);
  response = { error: { code: '42501', message: 'denied' } };
  await assert.rejects(exports.read('home'), /denied/);
});

test('feed PDF covers sign only the selected rendered page while full viewers keep every page', async () => {
  const signed = [], multipart = [], exports = {};
  const program = ['renderedPagePaths', 'asMetadata', 'hydrateProjects'].map(fn).join('\n');
  vm.runInNewContext(ts.transpileModule(`${program}\nexports.hydrate=hydrateProjects;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, ...sourceModule('src/features/publishing/firstProject.ts'), ...sourceModule('src/features/journey/journey.ts'),
    signedUrls: async paths => { signed.push(paths); return new Map(paths.map(path => [path, `url/${path}`])); },
    readVideoPlayback: () => null, readMultipartSpec: value => value,
    readCoverThumbnail: () => undefined,
    multipartSource: async path => { multipart.push(path); return 'virtual-source'; },
    multipartPdfRangeReader: () => async () => assert.fail('Hydration must not open or download the PDF ranges'),
    normalizeProjectCoverFrame: value => value, resolveStoredMediaKind: kind => kind,
    deriveProjectRelevance: () => ({}), asDesign: value => value,
  });
  const row = { published_at: '2026-09-01T00:00:00Z', id: 'p', title: 'PDF', category_id: 'category' };
  const attachment = { id: 'pdf', project_id: 'p', kind: 'document', storage_path: 'original', is_cover: true, metadata: {
    multipart: { partCount: 20 }, coverPageNumber: 2,
    renderedPages: Array.from({ length: 300 }, (_, i) => ({ index: i, withinDocumentIndex: i + 1, attachmentId: 'pdf', storagePath: `page-${i + 1}`, width: 600, height: 800, aspectRatio: .75 })),
  } };
  const feed = (await exports.hydrate([row], [], [attachment], 'cover')).get('p');
  assert.deepEqual(Array.from(signed[0]), ['original', 'page-2']);
  assert.equal(feed.cover, 'url/page-2'); assert.equal(feed.coverKind, undefined);
  assert.equal(feed.coverAspectRatio, .75); assert.equal(multipart.length, 0);
  const full = (await exports.hydrate([row], [], [attachment])).get('p');
  assert.equal(signed[1].length, 301); assert.equal(multipart.length, 1);
  assert.equal(full.attachments[0].metadata.renderedPages.length, 300);
  assert.equal(full.coverKind, 'document'); assert.equal(full.cover, 'virtual-source');
});
