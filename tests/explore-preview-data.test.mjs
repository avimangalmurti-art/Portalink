import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = name => ts.createSourceFile(name, readFileSync(new URL(`../src/services/supabase/${name}.ts`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const services = source('contentServices'), readers = source('projectReaders');
const fn = (tree, name) => tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(tree);
function execute(code, globals) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, { exports, ...globals });
  return exports;
}

test('Explore chooses the bounded RPC while separate discovery retains its existing RPC', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return {
    data: [{ project: { id: 'one', published_at: '2026-12-01' } }, { project: { id: 'two', published_at: '2026-11-01' } }], error: null,
  }; } };
  const { read } = execute(`${fn(services, 'readFeedPage')}\nexports.read=readFeedPage;`, { requireSupabase: () => client });
  const cursor = { id: 'before', publishedAt: '2026-12-15' };
  const page = await read('global', cursor, 1, true);
  assert.equal(calls[0].name, 'project_feed_preview_page');
  assert.deepEqual({ ...calls[0].args }, { p_scope: 'global', p_before_date: cursor.publishedAt, p_before_id: cursor.id, p_limit: 2 });
  assert.equal(page.rows.length, 1);
  assert.deepEqual({ ...page.nextCursor }, { publishedAt: '2026-12-01', id: 'one' });
  await read('global');
  assert.equal(calls[1].name, 'project_feed_page');
});

test('only a missing preview RPC can use the preview-safe fallback; failures remain visible', async () => {
  let error = { code: 'PGRST202', message: 'not installed' };
  const { read } = execute(`${fn(services, 'readFeedPage')}\nexports.read=readFeedPage;`, {
    requireSupabase: () => ({ rpc: async () => ({ data: null, error }) }),
  });
  assert.equal(await read('global', undefined, 30, true), null);
  error = { code: '42883', message: 'not installed' };
  assert.equal(await read('global', undefined, 30, true), null);
  for (const code of ['42501', 'NETWORK', 'PGRST301']) {
    error = { code, message: 'Unable to read projects' };
    await assert.rejects(read('global', undefined, 30, true), /Unable to read projects/);
  }
});

test('legacy Explore fallback requests explicit project columns without summary; normal project reads still return full descriptions', async () => {
  const columns = readers.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => declaration.name.getText(readers) === 'PREVIEW_PROJECT_COLUMNS')).getText(readers);
  const calls = [], blocked = new Set();
  const project = { id: 'one', profile_id: 'creator', category_id: 'portal', title: 'Artwork', summary: 'A full description must remain available on the project page.' };
  const records = { projects: [project], profiles: [{ id: 'creator', name: 'Creator' }], portfolio_categories: [{ id: 'portal', label: 'Work' }], project_attachments: [] };
  const client = { from(table) {
    const query = {
      select(selected) { calls.push({ table, selected }); return query; }, in() { return query; }, order() { return query; },
      then(resolve, reject) { return Promise.resolve({ data: records[table], error: null }).then(resolve, reject); },
    };
    return query;
  } };
  const { read } = execute(`${columns}\n${fn(readers, 'loadRequestedProjectViews')}\nexports.read=loadRequestedProjectViews;`, {
    requireSupabase: () => client, readBlockedProfileIds: async () => blocked,
    assertProfileBlockReadCurrent: value => assert.equal(value, blocked),
    hydrateProjects: async projects => new Map(projects.map(row => [row.id, { id: row.id, summary: row.summary }])),
  });
  const previews = await read(['one'], false, false, undefined, true);
  assert.equal(previews[0].project.summary, '');
  assert.ok(!calls[0].selected.split(',').includes('summary'));
  assert.ok(!calls[0].selected.includes('*'));
  calls.length = 0;
  const full = await read(['one']);
  assert.equal(calls[0].selected, '*');
  assert.equal(full[0].project.summary, project.summary);
  assert.equal(project.summary, 'A full description must remain available on the project page.');
});

test('batched Explore fallback never invokes the full project reader and retains input ordering', async () => {
  const requested = [];
  const { read } = execute(`${fn(services, 'projectViewsForIds')}\nexports.read=projectViewsForIds;`, {
    loadRequestedProjectPreviewViews: async ids => { requested.push(ids); return [...ids].reverse().map(id => ({ project: { id } })); },
    supabaseProjectService: { listProjectViews: () => assert.fail('Full descriptions must not travel in Explore fallback') },
  });
  const ids = Array.from({ length: 503 }, (_, index) => `project-${index}`);
  const views = await read(ids, true);
  assert.deepEqual(Array.from(views, view => view.project.id), ids);
  assert.ok(requested.every(batch => batch.length <= 100));
  assert.equal(requested.length, 6);
});

const discovery = services.statements.find(node => ts.isVariableStatement(node)
  && node.declarationList.declarations.some(declaration => declaration.name.getText(services) === 'supabaseDiscoveryService'));
const matchMethod = discovery.declarationList.declarations[0].initializer.properties.find(node => node.name?.getText(services) === 'matchExploreProjects').getText(services);

test('full-description search returns matching supplied IDs only, with bounded batches and existing term normalization', async () => {
  const calls = [], blocked = new Set();
  const { service } = execute(`const service={${matchMethod}};exports.service=service;`, {
    requireDirectoryAccount: async () => undefined,
    readBlockedProfileIds: async () => blocked, assertProfileBlockReadCurrent: value => assert.equal(value, blocked),
    requireSupabase: () => ({ rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: [...args.p_project_ids].reverse().filter((_, index) => index % 2 === 0).concat('not-requested'), error: null };
    } }),
  });
  const ids = Array.from({ length: 205 }, (_, index) => `project-${index}`);
  const matches = await service.matchExploreProjects(ids.concat(ids[0]), '  Texture\n CREATOR\t%_  ');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.name === 'match_explore_project_previews' && call.args.p_project_ids.length <= 100));
  assert.deepEqual(Array.from(calls[0].args.p_terms), ['texture', 'creator', '%_']);
  assert.ok(matches.length > 0 && matches.every(id => ids.includes(id)));
  assert.deepEqual(Array.from(matches), ids.filter(id => matches.includes(id)), 'Results retain current feed order');
  calls.length = 0;
  assert.equal((await service.matchExploreProjects([], 'term')).length, 0);
  assert.equal((await service.matchExploreProjects(ids, ' \n ')).length, 0);
  assert.equal(calls.length, 0);
});

test('unavailable or failed server search never silently returns partial preview matches', async () => {
  let error = { code: 'PGRST202', message: 'not installed' }, current = true;
  const { service } = execute(`const service={${matchMethod}};exports.service=service;`, {
    requireDirectoryAccount: async () => undefined, readBlockedProfileIds: async () => new Set(),
    assertProfileBlockReadCurrent: () => { if (!current) throw Error('Your account changed'); },
    requireSupabase: () => ({ rpc: async () => ({ data: ['one'], error }) }),
  });
  await assert.rejects(service.matchExploreProjects(['one'], 'tail of a description'), /Explore search is unavailable/);
  error = { code: '42501', message: 'private internal error' };
  await assert.rejects(service.matchExploreProjects(['one'], 'tail of a description'), /Explore search could not be completed/);
  error = null; current = false;
  await assert.rejects(service.matchExploreProjects(['one'], 'tail of a description'), /Your account changed/);
});

function inlineMediaFixture({ blocked = false, hiddenCategory = false } = {}) {
  const columns = readers.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => declaration.name.getText(readers) === 'PREVIEW_PROJECT_COLUMNS')).getText(readers);
  const declaration = readers.statements.find(node => ts.isVariableStatement(node)
    && node.declarationList.declarations.some(item => item.name.getText(readers) === 'supabaseProjectReadService'));
  const methods = declaration.declarationList.declarations[0].initializer.properties.filter(node => ['getProjectView', 'getProjectPreviewView'].includes(node.name?.getText(readers))).map(node => node.getText(readers)).join(',');
  const calls = [], snapshot = new Set(blocked ? ['creator'] : []);
  let current = true;
  const project = { id: 'one', profile_id: 'creator', category_id: 'portal', title: 'Artwork', summary: 'Complete project description retained for explicit opening.' };
  const attachments = [{ id: 'cover', project_id: 'one', kind: 'image' }, { id: 'page-two', project_id: 'one', kind: 'document' }];
  const records = { projects: [project], profiles: [{ id: 'creator', name: 'Creator' }],
    portfolio_categories: hiddenCategory ? [] : [{ id: 'portal', label: 'Work' }], project_attachments: attachments };
  const client = { from(table) {
    const query = {
      select(selected) { calls.push({ table, selected }); return query; }, in() { return query; }, order() { return query; },
      then(resolve, reject) { return Promise.resolve({ data: records[table], error: null }).then(resolve, reject); },
    };
    return query;
  } };
  const loaded = execute(`${columns}\n${fn(readers, 'loadRequestedProjectViews')}\n${fn(readers, 'loadProjectView')}\nconst service={${methods}};exports.service=service;`, {
    requireSupabase: () => client, readBlockedProfileIds: async () => snapshot,
    assertProfileBlockReadCurrent: value => { assert.equal(value, snapshot); if (!current) throw Error('Account or blocks changed'); },
    readFeaturedPortals: async () => new Map([['one', ['portal', 'featured']]]),
    ProjectMutationError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    ProfileServiceError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    hydrateProjects: async (projects, categories, media) => new Map(projects.map(row => [row.id, { id: row.id, categoryId: row.category_id,
      summary: row.summary, attachments: media.filter(attachment => attachment.project_id === row.id) }])),
  });
  return { ...loaded, calls, attachments, invalidate() { current = false; } };
}

test('inline Explore preview reads every media page without requesting a full description and retains featured Portal identity', async () => {
  const h = inlineMediaFixture();
  const preview = await h.service.getProjectPreviewView('one');
  assert.equal(preview.project.summary, '');
  assert.ok(!h.calls.find(call => call.table === 'projects').selected.split(',').includes('summary'));
  assert.deepEqual(Array.from(preview.project.attachments, item => item.id), ['cover', 'page-two']);
  assert.deepEqual(Array.from(preview.project.additionalPortalIds), ['featured']);
  h.calls.length = 0;
  const full = await h.service.getProjectView('one');
  assert.equal(h.calls.find(call => call.table === 'projects').selected, '*');
  assert.equal(full.project.summary, 'Complete project description retained for explicit opening.');
});

test('inline preview media keeps blocked, hidden-category and changing-account refusal before returning content', async () => {
  const blocked = inlineMediaFixture({ blocked: true });
  await assert.rejects(blocked.service.getProjectPreviewView('one'), error => error.code === 'blocked');
  assert.equal(blocked.calls.some(call => call.table === 'project_attachments'), false);
  const hidden = inlineMediaFixture({ hiddenCategory: true });
  await assert.rejects(hidden.service.getProjectPreviewView('one'), /could not be found/);
  const changed = inlineMediaFixture();
  changed.invalidate();
  await assert.rejects(changed.service.getProjectPreviewView('one'), /Account or blocks changed/);
});
