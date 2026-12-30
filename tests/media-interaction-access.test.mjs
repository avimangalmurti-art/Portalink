import assert from 'node:assert/strict';
import { publicOriginFixture, publicRedirectFixture } from './helpers/public-origin-fixture.mjs';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const base = '/api/media-interactions';
const target = (projectId = 'public', attachmentId = 'pdf', pageIndex = 0) => ({ projectId, attachmentId, pageIndex });
const document = (id = 'pdf', page_count = 3, position = 0) => ({ id, kind: 'document', page_count, position });
const image = (id, position) => ({ id, kind: 'image', page_count: null, position });

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(read('../drizzle/0000_media_interactions.sql'));
  sqlite.exec(read('../drizzle/0001_saved_media_read_index.sql'));
  const executions = [];
  const calls = [];
  const projects = new Map([
    ['public', { owner: 'alice', private: false, followers: new Set(), attachments: [document()] }],
    ['private', { owner: 'alice', private: true, followers: new Set(['carol']), attachments: [document('private-pdf')] }],
    ['hidden', { owner: 'alice', private: false, hidden: true, followers: new Set(), attachments: [document()] }],
    ['hidden-portal', { owner: 'alice', private: false, hiddenPortal: true, followers: new Set(), attachments: [document()] }],
  ]);
  let accessFailure;
  let authFailure;
  let sessionFailure;
  let countFailure;
  const binding = {
    prepare(sql) { let values = []; return {
      bind(...args) { values = args; return this; },
      async all() { executions.push({ kind: 'read', sql, values }); return { results: sqlite.prepare(sql).all(...values) }; },
      async first() { executions.push({ kind: 'read', sql, values }); if (countFailure && sql.includes('COUNT(*) AS count FROM media_comments')) throw new Error('secret database failure'); return sqlite.prepare(sql).get(...values) ?? null; },
      async run() { executions.push({ kind: 'write', sql, values }); return sqlite.prepare(sql).run(...values); },
    }; },
  };
  const source = read('../src/sites-worker.ts')
    .replaceAll('import.meta.env.VITE_SUPABASE_URL', "'https://test.supabase.co'")
    .replaceAll('import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY', "'test-publishable-key'");
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, URL, URLSearchParams, Response, Request, Headers, AbortSignal, crypto, btoa, atob,
    require: id => {
      if (id === './features/citations/publicOrigin') return publicOriginFixture;
      if (id === './server/publicOriginRedirect') return publicRedirectFixture;
      if(id==='./server/referenceResolver'||id==='./server/portfolioExport')return{};
      if (id === './server/privacyPolicy') return { privacyPolicyResponse: () => null };
      if (id === './server/publicProjectAudio') return { handlePublicProjectAudio: () => { throw new Error('Unexpected public audio route in unrelated worker fixture'); } };
      if (id === './server/citation') return { citationLicenseResponse: () => null, handleCitation: () => { throw new Error('Unexpected citation route in non-citation fixture'); } };
      if (id === './server/publicMedia') return { isPublicMediaRoute: () => false };
      if (id === './server/rum' || id === './server/rumOwner') return {};
      if (id === './server/projectReach') return { preparePageAction: async () => null, savePagePrivately: async (_db,statement) => statement.run() };
      if (id === './features/sharing/shareModel') return { handleFromPath:()=>null,isPublicSharePath:()=>false };
      if (id === './server/shareAddress') return {};
      assert.equal(id, './server/sharedPreview');
      return { isSharedPreviewPath: () => false, withSharedPreview: async response => response };
    },
    fetch: async (url, init) => {
      const parsed = new URL(url);
      const headers = new Headers(init.headers);
      calls.push({ url: parsed, headers });
      assert.equal(parsed.origin, 'https://test.supabase.co');
      assert.equal(headers.get('apikey'), 'test-publishable-key');
      const account = headers.get('authorization')?.replace('Bearer ', '') ?? null;
      if (parsed.pathname === '/auth/v1/user') {
        if (authFailure) return authFailure();
        return account === 'expired' ? Response.json({}, { status: 401 }) : Response.json({ id: account, user_metadata: { name: account } });
      }
      if (parsed.pathname === '/rest/v1/rpc/require_active_account_session') {
        assert.equal(init.method, 'POST'); assert.equal(init.body, '{}');
        return sessionFailure ? sessionFailure() : new Response(null, { status: 204 });
      }
      assert.equal(parsed.pathname, '/rest/v1/projects');
      assert.equal(init.method, undefined);
      assert.match(parsed.searchParams.get('select'), /^(?:profile_id,category_id,title,profile:profiles!projects_profile_id_fkey!inner\(account_id\),)?id,category:portfolio_categories!projects_category_id_fkey!inner\(id\),attachments:project_attachments\(id,kind,position,page_count:metadata->pageCount\)$/);
      assert.equal(parsed.searchParams.get('attachments.order'), 'position.asc');
      assert.equal(parsed.searchParams.get('attachments.limit'), '106');
      if (accessFailure) return accessFailure();
      // This fake models the response of the pre-existing project, category and
      // attachment SELECT policies. It is not a substitute for live RLS QA.
      const ids = JSON.parse(`[${parsed.searchParams.get('id').slice(4, -1)}]`);
      assert.ok(ids.length <= 20);
      assert.equal(parsed.searchParams.get('limit'), String(ids.length));
      return Response.json(ids.flatMap(id => {
        const project = projects.get(id);
        if (!project || (account !== project.owner && (project.hidden || project.hiddenPortal || (project.private && !project.followers.has(account))))) return [];
        return [{ id, title: id, profile_id: `profile-${project.owner}`, category_id: `portal-${id}`, profile: {account_id: project.owner}, category: { id: `portal-${id}` }, attachments: [...project.attachments].sort((a, b) => a.position - b.position) }];
      }));
    },
  });
  const request = (path, { account = null, method = 'GET', body } = {}) => exports.default.fetch(new Request(`https://site.test${path}`, {
    method, headers: { 'content-type': 'application/json', ...(account ? { authorization: `Bearer ${account}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { DB: binding, ASSETS: { fetch: async () => new Response('shell') } });
  const readTarget = (value = target(), account = null) => request(`${base}?${new URLSearchParams(value)}`, { account });
  const batch = (targets, account = null) => request(`${base}/batch`, { account, method: 'POST', body: { targets } });
  const countComments = (projectId = 'public', account = null) => request(`${base}/project-comment-count?${new URLSearchParams({ projectId })}`, { account });
  const listComments = (projectId = 'public', account = null, cursor) => request(`${base}/project-comments?${new URLSearchParams({ projectId, ...(cursor ? { cursor } : {}) })}`, { account });
  const listPageComments = (value = target(), account = null, cursor) => request(`${base}/project-comments?${new URLSearchParams({ ...value, ...(cursor ? { cursor } : {}) })}`, { account });
  const engage = (value = target(), account = 'alice', engaged = true) => request(`${base}/engagement`, { account, method: 'POST', body: { ...value, kind: 'save', engaged } });
  const comment = (value = target(), account = 'alice') => request(`${base}/comments`, { account, method: 'POST', body: { ...value, body: 'A real comment' } });
  const removeComment = (id, value = target(), account = 'alice') => request(`${base}/comments/${id}`, { account, method: 'DELETE', body: value });
  const seedSave = (account, value = target()) => sqlite.prepare('INSERT INTO media_engagements(account_id,project_id,attachment_id,page_index,kind) VALUES (?,?,?,?,?)')
    .run(account, value.projectId, value.attachmentId, value.pageIndex, 'save');
  const seedComment = (id, account, value = target()) => sqlite.prepare('INSERT INTO media_comments(id,account_id,project_id,attachment_id,page_index,author_name,body) VALUES (?,?,?,?,?,?,?)')
    .run(id, account, value.projectId, value.attachmentId, value.pageIndex, account, `Private body ${id}`);
  return { sqlite, projects, calls, executions, request, readTarget, batch, countComments, listComments, listPageComments, engage, comment, removeComment, seedSave, seedComment,
    failAccess(value) { accessFailure = value; }, failAuth(value) { authFailure = value; }, failSession(value) { sessionFailure = value; },
    failCount(value) { countFailure = value; },
    clear() { calls.length = 0; executions.length = 0; }, close() { sqlite.close(); } };
}

test('project comment pages list every row beyond 200 with stable cursors and canonical page identities', async () => {
  const s = setup();
  try {
    for (let index = 0; index < 237; index++) s.seedComment(`row-${String(index).padStart(3, '0')}`, index % 2 ? 'bob' : 'alice', target('public', 'pdf', index % 3));
    s.seedComment('removed-file', 'alice', target('public', 'removed'));
    s.seedComment('other-project', 'alice', target('private', 'private-pdf'));
    const items = []; let cursor;
    for (const expectedLength of [100, 100, 37]) {
      const response = await s.listComments('public', null, cursor);
      assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
      const page = await response.json();
      assert.equal(page.projectId, 'public'); assert.equal(page.totalCount, 237); assert.equal(page.items.length, expectedLength);
      items.push(...page.items); cursor = page.nextCursor;
    }
    assert.equal(cursor, null);
    assert.deepEqual(items.map(item => item.id), Array.from({ length: 237 }, (_, index) => `row-${String(index).padStart(3, '0')}`));
    assert.ok(items.every(item => item.projectId === 'public' && item.attachmentId === 'pdf' && item.pageIndex >= 0 && item.pageIndex < 3));
    assert.ok(items.every(item => item.canDelete === false && item.createdAt.endsWith('Z') && !Object.hasOwn(item, 'accountId') && !Object.hasOwn(item, 'account_id')));
    assert.ok(s.executions.every(entry => entry.kind === 'read')); assert.equal(s.executions.length, 6);
    const own = await (await s.listComments('public', 'alice')).json();
    assert.equal(own.items[0].canDelete, true); assert.equal(own.items[1].canDelete, false);
  } finally { s.close(); }
});

test('filtered document comments page all 237 rows with exact totals and exclude adjacent pages and attachments', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [document('pdf', 300), document('other-pdf', 300, 1)];
    const selected = target('public', 'pdf', 236);
    for (let index = 0; index < 237; index++) s.seedComment(`filtered-${String(index).padStart(3, '0')}`, index % 2 ? 'bob' : 'alice', selected);
    s.seedComment('adjacent', 'alice', target('public', 'pdf', 235));
    s.seedComment('different-file', 'alice', target('public', 'other-pdf', 236));
    const items = []; let cursor;
    for (const length of [100, 100, 37]) {
      const actual = await s.listPageComments(selected, null, cursor);
      assert.equal(actual.status, 200); assert.equal(actual.headers.get('cache-control'), 'no-store');
      const page = await actual.json(); assert.equal(page.totalCount, 237); assert.equal(page.items.length, length);
      assert.equal(page.projectId, 'public'); items.push(...page.items); cursor = page.nextCursor;
    }
    assert.equal(cursor, null);
    assert.deepEqual(items.map(item => item.id), Array.from({ length: 237 }, (_, index) => `filtered-${String(index).padStart(3, '0')}`));
    assert.ok(items.every(item => item.attachmentId === 'pdf' && item.pageIndex === 236 && item.canDelete === false));
    assert.ok(items.every(item => !Object.hasOwn(item, 'accountId') && !Object.hasOwn(item, 'account_id')));
    assert.ok(s.executions.every(entry => entry.kind === 'read'));
    assert.equal(s.executions.length, 6);
    const own = await (await s.listPageComments(selected, 'alice')).json();
    assert.equal(own.items[0].canDelete, true); assert.equal(own.items[1].canDelete, false);
  } finally { s.close(); }
});

test('filtered image comments retain historical ordinals for that exact image and delete with the stored target', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [image('first', 0), image('second', 1), document('pdf', 3, 2)];
    s.seedComment('current', 'alice', target('public', 'first', 0));
    s.seedComment('historical', 'alice', target('public', 'first', 17));
    s.seedComment('last-supported', 'alice', target('public', 'first', 10_000));
    s.seedComment('outside-supported', 'alice', target('public', 'first', 10_001));
    s.seedComment('other-image', 'alice', target('public', 'second', 0));
    s.seedComment('other-document', 'alice', target('public', 'pdf', 0));
    const page = await (await s.listPageComments(target('public', 'first', 0), 'alice')).json();
    assert.equal(page.totalCount, 3); assert.deepEqual(page.items.map(item => item.id), ['current', 'historical', 'last-supported']);
    assert.deepEqual(page.items.map(item => item.pageIndex), [0, 17, 10_000]);
    assert.equal((await s.removeComment('historical', target('public', 'first', 17), 'alice')).status, 200);
    const after = await (await s.listPageComments(target('public', 'first', 0), 'alice')).json();
    assert.equal(after.totalCount, 2); assert.equal(after.items.some(item => item.id === 'historical'), false);
    assert.equal(s.sqlite.prepare("SELECT count(*) AS n FROM media_comments WHERE id='other-image'").get().n, 1);
  } finally { s.close(); }
});

test('filtered comment cursors cannot cross page, attachment, project or aggregate scope and always recheck private access', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [document(), document('other-pdf', 3, 1)];
    for (let index = 0; index < 101; index++) {
      s.seedComment(`public-${String(index).padStart(3, '0')}`, 'alice');
      s.seedComment(`private-${String(index).padStart(3, '0')}`, 'alice', target('private', 'private-pdf'));
    }
    const first = await (await s.listPageComments()).json(); assert.ok(first.nextCursor);
    for (const next of [target('public', 'pdf', 1), target('public', 'other-pdf'), target('private', 'private-pdf')]) {
      s.clear(); const response = await s.listPageComments(next, 'alice', first.nextCursor);
      assert.equal(response.status, 400); assert.deepEqual(await response.json(), { error: 'Invalid project comments cursor.' });
      assert.equal(s.executions.length, 0); assert.equal(s.calls.length, 0);
    }
    s.clear(); assert.equal((await s.listComments('public', null, first.nextCursor)).status, 400); assert.equal(s.executions.length, 0);
    const aggregate = await (await s.listComments()).json();
    s.clear(); assert.equal((await s.listPageComments(target(), null, aggregate.nextCursor)).status, 400); assert.equal(s.executions.length, 0);
    const last = await (await s.listPageComments(target(), null, first.nextCursor)).json();
    assert.equal(last.totalCount, 101); assert.equal(last.items.length, 1); assert.equal(last.nextCursor, null);
    const privateFirst = await (await s.listPageComments(target('private', 'private-pdf'), 'carol')).json(); assert.ok(privateFirst.nextCursor);
    s.projects.get('private').followers.delete('carol'); s.clear();
    assert.equal((await s.listPageComments(target('private', 'private-pdf'), 'carol', privateFirst.nextCursor)).status, 404);
    assert.equal(s.executions.length, 0);
    for (const projectId of ['private', 'hidden', 'hidden-portal', 'missing']) {
      s.clear(); assert.equal((await s.listPageComments(target(projectId, projectId === 'private' ? 'private-pdf' : 'pdf'), 'bob')).status, 404);
      assert.equal(s.executions.length, 0);
    }
  } finally { s.close(); }
});

test('filtered comment reads reject malformed targets, unreadable pages and unavailable totals without writes or stale data', async () => {
  const s = setup();
  try {
    for (const filter of ['attachmentId=pdf', 'pageIndex=0', 'attachmentId=&pageIndex=0', ...['', '-1', '1.5', 'NaN', '10001', '1e1'].map(index => `attachmentId=pdf&pageIndex=${index}`)]) {
      s.clear(); const response = await s.request(`${base}/project-comments?projectId=public&${filter}`);
      assert.equal(response.status, 400); assert.deepEqual(await response.json(), { error: 'Invalid comment page.' });
      assert.equal(s.executions.length, 0); assert.equal(s.calls.length, 0);
    }
    for (const value of [target('public', 'removed'), target('public', 'pdf', 3)]) {
      s.clear(); const response = await s.listPageComments(value);
      assert.equal(response.status, 404); assert.deepEqual(await response.json(), { error: 'This page is not available.' });
      assert.equal(s.executions.length, 0);
    }
    s.seedComment('visible', 'alice'); s.failCount(true); s.clear();
    const unavailable = await s.listPageComments(); assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { error: 'The project page comments could not be loaded. Please try again.' });
    assert.ok(s.executions.every(entry => entry.kind === 'read'));
    s.failCount(false); s.clear(); assert.equal((await s.listPageComments(target(), 'expired')).status, 401); assert.equal(s.executions.length, 0);
  } finally { s.close(); }
});

test('project comment list uses the same current media and private-access boundaries as exact totals', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [image('second', 3), document(), image('first', 1)];
    const valid = [target(), target('public', 'pdf', 2), target('public', 'first', 0), target('public', 'second', 1), target('public', 'first', 1), target('public', 'second', 0)];
    const invalid = [target('public', 'pdf', 3), target('public', 'removed')];
    [...valid, ...invalid].forEach((value, index) => s.seedComment(`item-${index}`, 'alice', value));
    const page = await (await s.listComments()).json();
    assert.equal(page.totalCount, 6); assert.equal(page.items.length, 6);
    assert.deepEqual(page.items.map(item => item.id), ['item-0', 'item-1', 'item-2', 'item-3', 'item-4', 'item-5']);
    for (const projectId of ['private', 'hidden', 'hidden-portal', 'missing']) {
      s.clear(); assert.equal((await s.listComments(projectId, 'bob')).status, 404); assert.equal(s.executions.length, 0);
    }
    assert.equal((await s.listComments('private', 'carol')).status, 200);
    s.projects.get('private').followers.delete('carol'); s.clear();
    assert.equal((await s.listComments('private', 'carol')).status, 404); assert.equal(s.executions.length, 0);
    s.projects.get('public').attachments = []; s.clear();
    assert.deepEqual(await (await s.listComments()).json(), { projectId: 'public', items: [], totalCount: 0, nextCursor: null });
    assert.equal(s.executions.length, 0);
  } finally { s.close(); }
});

test('project comment cursors are bounded, project-specific and require fresh access on every page', async () => {
  const s = setup();
  try {
    for (const cursor of ['', 'not-base64', btoa(encodeURIComponent(JSON.stringify({ projectId: 'other', time: '2026-01-01', id: 'id' }))), 'x'.repeat(2049)]) {
      const response = await s.request(`${base}/project-comments?${new URLSearchParams({ projectId: 'public', cursor })}`);
      assert.equal(response.status, 400); assert.deepEqual(await response.json(), { error: 'Invalid project comments cursor.' });
    }
    assert.equal(s.executions.length, 0); assert.equal(s.calls.length, 0);
    assert.equal((await s.request(`${base}/project-comments?projectId=public`, { method: 'POST' })).status, 405);
    for (let index = 0; index < 101; index++) s.seedComment(`private-${String(index).padStart(3, '0')}`, 'alice', target('private', 'private-pdf'));
    const first = await (await s.listComments('private', 'carol')).json(); assert.ok(first.nextCursor);
    s.projects.get('private').followers.delete('carol'); s.clear();
    assert.equal((await s.listComments('private', 'carol', first.nextCursor)).status, 404);
    assert.equal(s.executions.length, 0);
    s.failAccess(() => new Response(null, { status: 500 }));
    assert.equal((await s.listComments()).status, 503); assert.equal(s.executions.length, 0);
    s.failAccess(null); s.failCount(true);
    const failure = await s.listComments(); assert.equal(failure.status, 503);
    assert.deepEqual(await failure.json(), { error: 'The project page comments could not be loaded. Please try again.' });
    assert.ok(s.executions.every(entry => entry.kind === 'read'));
  } finally { s.close(); }
});

test('reordered image history stays readable and deletable by its author without changing current POST targeting', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [image('first', 0), image('second', 1)];
    const saved = target('public', 'second', 1);
    s.seedComment('historical', 'alice', saved);
    s.projects.get('public').attachments = [image('second', 0), image('first', 1)];
    assert.deepEqual(await (await s.countComments()).json(), { projectId: 'public', count: 1 });
    const list = await (await s.listComments()).json();
    assert.equal(list.items[0].attachmentId, 'second'); assert.equal(list.items[0].pageIndex, 1);
    assert.equal((await s.comment(saved, 'alice')).status, 404);
    assert.equal((await s.removeComment('historical', saved, 'bob')).status, 200);
    assert.equal(s.sqlite.prepare("SELECT count(*) AS n FROM media_comments WHERE id='historical'").get().n, 1);
    assert.equal((await s.removeComment('historical', saved, 'alice')).status, 200);
    assert.equal(s.sqlite.prepare("SELECT count(*) AS n FROM media_comments WHERE id='historical'").get().n, 0);
    s.seedComment('removed-history', 'alice', saved);
    s.projects.get('public').attachments = [image('first', 1)]; s.clear();
    assert.equal((await s.removeComment('removed-history', saved, 'alice')).status, 404);
    assert.equal(s.executions.length, 0);
    assert.deepEqual(await (await s.listComments()).json(), { projectId: 'public', items: [], totalCount: 0, nextCursor: null });
    assert.equal(s.sqlite.prepare("SELECT count(*) AS n FROM media_comments WHERE id='removed-history'").get().n, 1);
  } finally { s.close(); }
});

test('project page-comment totals count beyond the page-list cap with a read-only response', async () => {
  const s = setup();
  try {
    for (let i = 0; i < 237; i++) s.seedComment(`comment-${i}`, 'alice');
    s.seedComment('last-page', 'bob', target('public', 'pdf', 2));
    s.seedComment('other-project', 'alice', target('private', 'private-pdf'));
    const page = await (await s.readTarget()).json();
    assert.equal(page.comments.length, 200);
    s.clear();
    const response = await s.countComments();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { projectId: 'public', count: 238 });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(s.calls.length, 1); assert.equal(s.calls[0].headers.get('authorization'), null);
    assert.equal(s.executions.length, 1); assert.equal(s.executions[0].kind, 'read');
    assert.equal(s.sqlite.prepare('SELECT count(*) AS count FROM media_comments').get().count, 239);
  } finally { s.close(); }
});

test('project totals retain readable image history and enforce local document bounds', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [image('second', 3), document(), image('first', 1), { id: 'audio', kind: 'audio', position: 2 }];
    const valid = [target(), target('public', 'pdf', 2), target('public', 'first', 0), target('public', 'second', 1), target('public', 'first', 1), target('public', 'second', 0)];
    const invalid = [target('public', 'pdf', 0.5), target('public', 'pdf', 3), target('public', 'removed', 0), target('public', 'audio', 0)];
    [...valid, ...invalid].forEach((value, index) => s.seedComment(`row-${index}`, 'alice', value));
    assert.deepEqual(await (await s.countComments()).json(), { projectId: 'public', count: 6 });
    s.projects.get('public').attachments = [];
    s.clear();
    assert.deepEqual(await (await s.countComments()).json(), { projectId: 'public', count: 0 });
    assert.equal(s.executions.length, 0);
    assert.equal(s.sqlite.prepare('SELECT count(*) AS count FROM media_comments').get().count, valid.length + invalid.length);
    for (const count of [null, 0, undefined]) {
      s.projects.get('public').attachments = [{ ...document('original'), page_count: count }];
      if (count === null) for (const [index, position] of [0, 10_000, 10_001].entries()) s.seedComment(`original-${index}`, 'alice', target('public', 'original', position));
      assert.deepEqual(await (await s.countComments()).json(), { projectId: 'public', count: 2 });
    }
  } finally { s.close(); }
});

test('project total access is rechecked through the existing policies before touching D1', async () => {
  const s = setup();
  try {
    for (const projectId of ['private', 'hidden', 'hidden-portal']) {
      s.seedComment(projectId, 'alice', target(projectId, projectId === 'private' ? 'private-pdf' : 'pdf'));
      assert.deepEqual(await (await s.countComments(projectId, 'alice')).json(), { projectId, count: 1 });
      for (const account of [null, 'bob']) {
        s.clear();
        assert.equal((await s.countComments(projectId, account)).status, 404);
        assert.equal(s.executions.length, 0);
      }
    }
    assert.equal((await s.countComments('private', 'carol')).status, 200);
    s.projects.get('private').followers.delete('carol'); s.clear();
    assert.equal((await s.countComments('private', 'carol')).status, 404);
    assert.equal(s.executions.length, 0);
    assert.equal(s.calls.at(-1).headers.get('authorization'), 'Bearer carol');
    assert.equal((await s.countComments('missing')).status, 404);
  } finally { s.close(); }
});

test('project count handles all 105 long-path files using two bound parameters', async () => {
  const s = setup();
  try {
    const attachments = Array.from({ length: 105 }, (_, index) => document(`profile/draft/${'作品'.repeat(90)}/${index}.pdf`, 1, index));
    s.projects.get('public').attachments = attachments;
    attachments.forEach((file, index) => s.seedComment(`long-${index}`, 'alice', target('public', file.id)));
    assert.deepEqual(await (await s.countComments()).json(), { projectId: 'public', count: 105 });
    assert.equal(s.executions.length, 1); assert.equal(s.executions[0].values.length, 2);
    assert.ok(s.executions.every(entry => entry.kind === 'read'));
  } finally { s.close(); }
});

test('project count failures reveal no stale total and never bypass access or active-session checks', async () => {
  const s = setup();
  try {
    for (const suffix of ['', '?projectId=', `?projectId=${'x'.repeat(161)}`]) {
      assert.equal((await s.request(`${base}/project-comment-count${suffix}`)).status, 400);
    }
    assert.equal((await s.request(`${base}/project-comment-count?projectId=public`, { method: 'POST' })).status, 405);
    assert.equal(s.calls.length, 0); assert.equal(s.executions.length, 0);
    assert.equal((await s.countComments('public', 'expired')).status, 401);
    s.failSession(() => new Response(null, { status: 403 }));
    assert.equal((await s.countComments('public', 'alice')).status, 401);
    assert.equal(s.executions.length, 0); s.failSession(null);
    s.failAccess(() => Response.json({ error: 'secret upstream' }, { status: 500 }));
    const denied = await s.countComments();
    assert.equal(denied.status, 503); assert.doesNotMatch(JSON.stringify(await denied.json()), /secret/);
    assert.equal(s.executions.length, 0); s.failAccess(null);
    s.failCount(true);
    const failed = await s.countComments();
    assert.equal(failed.status, 503);
    assert.deepEqual(await failed.json(), { error: 'The project comment count could not be loaded. Please try again.' });
    assert.ok(s.executions.every(entry => entry.kind === 'read'));
  } finally { s.close(); }
});

test('anonymous public reads use anonymous RLS and expose no account-specific state', async () => {
  const s = setup();
  try {
    s.seedSave('alice'); s.seedComment('a', 'alice');
    const response = await s.readTarget();
    assert.equal(response.status, 200);
    const record = await response.json();
    assert.equal(record.counts.save, 1); assert.equal(record.engaged.save, false);
    assert.equal(record.comments[0].canDelete, false);
    assert.equal(s.calls.length, 1); assert.equal(s.calls[0].headers.get('authorization'), null);
    assert.equal(s.executions.length, 2); assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await s.engage(target(), null)).status, 401);
    assert.equal((await s.comment(target(), null)).status, 401);
  } finally { s.close(); }
});

test('historical page reposts stay stored but never appear in single or batched interaction reads', async () => {
  const s = setup();
  try {
    const seed = s.sqlite.prepare('INSERT INTO media_engagements(account_id,project_id,attachment_id,page_index,kind) VALUES (?,?,?,?,?)');
    for (const [account, kind] of [['alice', 'repost'], ['bob', 'repost'], ['alice', 'like'], ['bob', 'save']]) {
      seed.run(account, 'public', 'pdf', 0, kind);
    }
    const record = await (await s.readTarget(target(), 'alice')).json();
    assert.deepEqual(record.counts, { like: 1, save: 1 });
    assert.deepEqual(record.engaged, { like: true, save: false });
    const batch = await (await s.batch([target()], 'alice')).json();
    assert.deepEqual(batch.items[0].record.counts, record.counts);
    assert.deepEqual(batch.items[0].record.engaged, record.engaged);
    assert.equal(s.sqlite.prepare("SELECT count(*) AS n FROM media_engagements WHERE kind='repost'").get().n, 2);
    assert.equal(s.executions.filter(entry => entry.kind === 'write').length, 0);
  } finally { s.close(); }
});

test('stale repost create and remove requests are rejected without changing historical page interactions', async () => {
  const s = setup();
  try {
    s.sqlite.prepare('INSERT INTO media_engagements(account_id,project_id,attachment_id,page_index,kind) VALUES (?,?,?,?,?)')
      .run('alice', 'public', 'pdf', 0, 'repost');
    for (const engaged of [true, false]) {
      const response = await s.request(`${base}/engagement`, { account: 'alice', method: 'POST', body: { ...target(), kind: 'repost', engaged } });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'Invalid engagement action.');
    }
    assert.equal(s.sqlite.prepare("SELECT count(*) AS n FROM media_engagements WHERE kind='repost'").get().n, 1);
    assert.equal(s.executions.filter(entry => entry.kind === 'write').length, 0);
    assert.equal((await s.request(`${base}/engagement`, { account: null, method: 'POST', body: { ...target(), kind: 'repost', engaged: true } })).status, 401);
  } finally { s.close(); }
});

test('private, hidden-project and hidden-portal access follows the verified caller policies', async () => {
  const s = setup();
  try {
    for (const [projectId, attachmentId] of [['private', 'private-pdf'], ['hidden', 'pdf'], ['hidden-portal', 'pdf']]) {
      const value = target(projectId, attachmentId);
      s.seedComment(projectId, 'alice', value);
      assert.equal((await s.readTarget(value, 'alice')).status, 200);
      for (const account of [null, 'bob']) {
        s.clear();
        for (const action of [() => s.readTarget(value, account), () => s.batch([value], account)]) {
          const denied = await action();
          assert.equal(denied.status, 404); assert.deepEqual(await denied.json(), { error: 'This page is not available.' });
        }
        assert.equal(s.executions.length, 0);
      }
    }
    assert.equal((await s.readTarget(target('private', 'private-pdf'), 'carol')).status, 200);
    assert.ok(s.calls.some(call => call.url.pathname === '/rest/v1/projects' && call.headers.get('authorization') === 'Bearer carol'));
  } finally { s.close(); }
});

test('revocation is checked afresh before every read or write, including comment deletion', async () => {
  const s = setup();
  try {
    const value = target('private', 'private-pdf');
    assert.equal((await s.comment(value, 'carol')).status, 201);
    const id = s.sqlite.prepare('SELECT id FROM media_comments').get().id;
    s.projects.get('private').followers.delete('carol');
    s.clear();
    for (const action of [() => s.readTarget(value, 'carol'), () => s.engage(value, 'carol'), () => s.engage(value, 'carol', false), () => s.comment(value, 'carol'), () => s.removeComment(id, value, 'carol')]) {
      assert.equal((await action()).status, 404);
    }
    assert.equal(s.calls.filter(call => call.url.pathname === '/rest/v1/projects').length, 5);
    assert.equal(s.executions.length, 0);
    assert.equal(s.sqlite.prepare('SELECT count(*) AS n FROM media_comments').get().n, 1);
    assert.equal(s.sqlite.prepare('SELECT count(*) AS n FROM media_engagements').get().n, 0);
  } finally { s.close(); }
});

test('attachment identity, project membership, current image ordinal and known PDF bounds are enforced', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [image('second', 3), document(), image('first', 1), { id: 'audio', kind: 'audio', position: 2 }];
    for (const value of [target('public', 'first', 0), target('public', 'second', 1), target('public', 'pdf', 2)]) assert.equal((await s.readTarget(value)).status, 200);
    for (const value of [target('missing'), target('public', 'private-pdf'), target('public', 'removed'), target('public', 'audio'), target('public', 'first', 1), target('public', 'second', 0), target('public', 'pdf', 3)]) {
      s.clear();
      assert.equal((await s.readTarget(value)).status, 404);
      assert.equal((await s.engage(value)).status, 404);
      assert.equal((await s.comment(value)).status, 404);
      assert.equal(s.executions.length, 0);
    }
    s.projects.get('public').attachments = [];
    assert.equal((await s.readTarget(target())).status, 404);
  } finally { s.close(); }
});

test('original documents without a recorded count retain their bounded browser-reader interactions', async () => {
  const s = setup();
  try {
    for (const count of [null, 0, undefined]) {
      s.projects.get('public').attachments = [{ ...document('original'), page_count: count }];
      assert.equal((await s.readTarget(target('public', 'original', 10_000))).status, 200);
    }
    for (const pageIndex of [-1, 1.1, 10_001, null, false, '0']) {
      assert.equal((await s.batch([target('public', 'original', pageIndex)])).status, 400);
    }
    assert.equal((await s.request(`${base}?projectId=public&attachmentId=original`)).status, 400);
    assert.equal((await s.request(`${base}?projectId=public&attachmentId=original&pageIndex=`)).status, 400);
  } finally { s.close(); }
});

test('a batch authorizes once, deduplicates targets, and denies the whole read if any target is forbidden', async () => {
  const s = setup();
  try {
    s.projects.get('public').attachments = [document('pdf', 25)];
    s.seedSave('alice'); s.seedSave('bob');
    const values = Array.from({ length: 19 }, (_, i) => target('public', 'pdf', i));
    const response = await s.batch([...values, values[0]], 'alice');
    assert.equal(response.status, 200);
    const { items } = await response.json();
    assert.equal(items.length, 19); assert.equal(items[0].record.counts.save, 2); assert.equal(items[0].record.engaged.save, true);
    assert.equal(s.calls.length, 3); assert.equal(s.executions.length, 2);
    s.clear();
    assert.equal((await s.batch([target(), target('private', 'private-pdf')], 'bob')).status, 404);
    assert.equal(s.executions.length, 0);
    assert.equal((await s.batch(Array.from({ length: 21 }, () => target()), 'alice')).status, 400);
  } finally { s.close(); }
});

test('upstream errors and malformed access responses fail closed without activity reads or writes', async () => {
  const s = setup();
  try {
    const failures = [
      () => Response.json({ error: 'secret upstream body' }, { status: 500 }),
      () => Response.json({}, { status: 401 }),
      () => { throw new Error('secret upstream URL'); },
      () => new Response('not JSON'),
      () => Response.json({ rows: [] }),
      () => Response.json([{ id: 'public', category: null, attachments: [document()] }]),
      () => Response.json([{ id: 'public', category: { id: 'portal' }, attachments: [document('pdf', -1)] }]),
      () => Response.json([{ id: 'public', category: { id: 'portal' }, attachments: Array.from({ length: 106 }, (_, i) => image(String(i), i)) }]),
    ];
    for (const failure of failures) {
      s.failAccess(failure); s.clear();
      for (const action of [() => s.readTarget(), () => s.batch([target()]), () => s.engage(), () => s.comment(), () => s.removeComment('a')]) {
        const response = await action(); assert.equal(response.status, 503);
        assert.deepEqual(await response.json(), { error: 'Page access could not be verified. Please try again.' });
      }
      assert.equal(s.executions.length, 0);
    }
  } finally { s.close(); }
});

test('expired, unavailable and malformed account verification never reaches D1 or the target query', async () => {
  const s = setup();
  try {
    assert.equal((await s.readTarget(target(), 'expired')).status, 401);
    for (const failure of [() => { throw new Error('secret auth error'); }, () => Response.json({}, { status: 500 }), () => Response.json({}), () => new Response('not JSON')]) {
      s.failAuth(failure);
      assert.equal((await s.engage()).status, 503);
    }
    assert.equal(s.executions.length, 0);
    assert.ok(s.calls.every(call => call.url.pathname === '/auth/v1/user'));
  } finally { s.close(); }
});

test('saved lists and unsave remain private and usable after content access is revoked', async () => {
  const s = setup();
  try {
    const value = target('private', 'private-pdf');
    s.seedSave('carol', value); s.seedSave('alice', value);
    s.projects.get('private').followers.clear();
    s.failAccess(() => { throw new Error('Access service is unavailable'); });
    const saved = await s.request(`${base}/saved?account_id=alice`, { account: 'carol' });
    assert.equal(saved.status, 200); assert.equal((await saved.json()).items.length, 1);
    const response = await s.request(`${base}/saved`, { account: 'carol', method: 'DELETE', body: { ...value, account_id: 'alice' } });
    assert.equal(response.status, 200); assert.deepEqual(await response.json(), { removed: true });
    assert.deepEqual(s.sqlite.prepare('SELECT account_id FROM media_engagements').all().map(row => row.account_id), ['alice']);
    assert.ok(s.calls.every(call => ['/auth/v1/user', '/rest/v1/rpc/require_active_account_session'].includes(call.url.pathname)));
  } finally { s.close(); }
});

test('a revoked JWT or unavailable session checker never reaches D1 even when Auth still accepts the user', async () => {
  const s = setup();
  try {
    for (const [failure, status] of [
      [() => Response.json({ code: 'PT401' }, { status: 401 }), 401],
      [() => new Response(null, { status: 403 }), 401],
      [() => new Response(null, { status: 500 }), 503],
      [() => new Response(null, { status: 404 }), 503],
      [() => { throw new Error('offline'); }, 503],
    ]) {
      s.failSession(failure); s.clear();
      for (const action of [() => s.engage(), () => s.comment(), () => s.request(`${base}/saved`, { account: 'alice' })]) {
        assert.equal((await action()).status, status);
      }
      assert.equal(s.executions.length, 0);
      assert.ok(s.calls.every(call => ['/auth/v1/user', '/rest/v1/rpc/require_active_account_session'].includes(call.url.pathname)));
    }
  } finally { s.close(); }
});

test('comment deletion is scoped to the verified author and authorized target, with no forbidden response leak', async () => {
  const s = setup();
  try {
    const hidden = target('private', 'private-pdf');
    s.seedComment('public-own', 'bob'); s.seedComment('public-other', 'alice'); s.seedComment('private-own', 'bob', hidden);
    assert.equal((await s.removeComment('public-other', target(), 'bob')).status, 200);
    assert.equal((await s.removeComment('private-own', target(), 'bob')).status, 200);
    assert.equal(s.sqlite.prepare('SELECT count(*) AS n FROM media_comments').get().n, 3);
    s.clear();
    const denied = await s.removeComment('private-own', hidden, 'bob');
    assert.equal(denied.status, 404); assert.deepEqual(await denied.json(), { error: 'This page is not available.' });
    assert.equal(s.executions.length, 0);
    assert.equal((await s.removeComment('public-own', target(), 'bob')).status, 200);
    assert.deepEqual(s.sqlite.prepare('SELECT id FROM media_comments ORDER BY id').all().map(row => row.id), ['private-own', 'public-other']);
  } finally { s.close(); }
});

test('attachment storage paths stay opaque, including long Unicode and PostgREST metacharacters', async () => {
  const s = setup();
  try {
    const id = `profile/draft/文${'x'.repeat(300)},"(file)\\.pdf`;
    s.projects.get('public').attachments = [document(id)];
    assert.equal((await s.batch([target('public', id)], 'alice')).status, 200);
    assert.ok(s.calls.filter(call => call.url.pathname === '/rest/v1/projects').every(call => !call.url.search.includes('file')));
  } finally { s.close(); }
});
