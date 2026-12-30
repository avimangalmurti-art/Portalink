import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const execute = (code, globals = {}) => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, { exports, ...globals });
  return exports;
};
const helper = execute(read('src/domain/projects/cardSummary.ts'));
const source = ts.createSourceFile('contentServices.ts', read('src/services/supabase/contentServices.ts'), ts.ScriptTarget.Latest, true);
const declaration = source.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(source) === 'supabaseProjectService')).declarationList.declarations[0];
const method = name => declaration.initializer.properties.find(node => node.name?.getText(source) === name).getText(source);
const fn = name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(source);
const errorType = class extends Error { constructor(code, message) { super(message); this.code = code; } };

function fixture() {
  const calls = [], writes = [];
  let replyError = null, draftError = null;
  const current = { id: 'project', title: 'Existing', summary: 'Long original description', cardSummary: 'Original card text', attachments: [] };
  const chain = { update(patch) { writes.push(patch); return chain; }, eq() { return chain; }, select() { return chain; },
    single: async () => writes.length ? { data: { id: 'draft', title: 'Title', summary: 'Description', card_summary: writes.at(-1).card_summary }, error: typeof draftError === 'function' ? draftError(writes.at(-1)) : draftError }
      : { data: { label: 'Work' }, error: null } };
  const { service } = execute(`exports.service={${['updateDraft', 'publishProject', 'updateProject'].map(method).join(',')}};`, {
    ...helper, PublishServiceError: errorType, ProjectMutationError: errorType,
    draftFromRow: row => row, withProjectLocation: value => value,
    readProjectPresentation: () => null, refreshProjectCoverThumbnail: async () => undefined,
    removeStoredMedia: async () => undefined,
    requireSupabase: () => ({ from: () => chain, rpc: async (name, args) => { calls.push({ name, args }); return { data: name.startsWith('publish') ? 'created-project' : {}, error: replyError }; } }),
  });
  service.getProject = async () => current;
  const input = { projectId: 'project', profileId: 'owner', categoryId: 'portal', draftId: 'draft',
    metadata: { title: 'Title', summary: ' Full description stays intact. ' }, attachments: [{ id: 'image' }],
    relevance: { topicKeys: [], contentGeography: null, geographicScope: 'location_independent', geographyConfidence: 0 } };
  return { service, input, current, calls, writes, rpcError: value => { replyError = value; }, draftError: value => { draftError = value; } };
}

test('author card text is sent atomically on publication while description remains separate', async () => {
  const h = fixture();
  await h.service.publishProject({ ...h.input, metadata: { ...h.input.metadata, cardSummary: ' A short card note. ' } });
  assert.equal(h.calls[0].name, 'publish_project_card_fields');
  assert.equal(h.calls[0].args.p_card_summary, 'A short card note.');
  assert.equal(h.calls[0].args.p_summary, 'Full description stays intact.');
  assert.equal(h.calls.length, 1);
});

test('older and empty-summary creation retain the established publication RPC', async () => {
  for (const cardSummary of [undefined, '', '   ']) {
    const h = fixture();
    await h.service.publishProject({ ...h.input, metadata: { ...h.input.metadata, cardSummary } });
    assert.equal(h.calls[0].name, 'publish_project_citation_fields');
    assert.equal('p_card_summary' in h.calls[0].args, false);
  }
});

test('project edits change or clear card text atomically and preserve it when omitted or unchanged', async () => {
  const h = fixture();
  for (const cardSummary of [undefined, 'Original card text']) {
    await h.service.updateProject({ ...h.input, metadata: { ...h.input.metadata, cardSummary } });
    assert.equal(h.calls.at(-1).name, 'update_project_citation_fields');
    assert.equal('p_card_summary' in h.calls.at(-1).args, false);
  }
  for (const cardSummary of ['New custom text', '']) {
    await h.service.updateProject({ ...h.input, metadata: { ...h.input.metadata, cardSummary } });
    assert.equal(h.calls.at(-1).name, 'update_project_card_fields');
    assert.equal(h.calls.at(-1).args.p_card_summary, cardSummary);
    assert.equal(h.calls.at(-1).args.p_summary, 'Full description stays intact.');
  }
  assert.equal(h.current.cardSummary, 'Original card text');
});

test('invalid card summaries stop draft, publish and project writes before transport', async () => {
  for (const cardSummary of ['x'.repeat(81), 'line\nbreak', 'line\rbreak', 'line\u2028break', 'line\u2029break']) {
    const h = fixture(), metadata = { ...h.input.metadata, cardSummary };
    for (const run of [() => h.service.updateDraft('draft', metadata),
      () => h.service.publishProject({ ...h.input, metadata }), () => h.service.updateProject({ ...h.input, metadata })]) {
      await assert.rejects(run(), error => error.code === 'invalid_metadata');
    }
    assert.equal(h.calls.length + h.writes.length, 0);
  }
  const h = fixture();
  await h.service.updateDraft('draft', { ...h.input.metadata, cardSummary: '😀'.repeat(80) });
  assert.equal(Array.from(h.writes[0].card_summary).length, 80);
});

test('draft reads retain saved author text and older drafts remain compatible', () => {
  const { convert } = execute(`${fn('draftFromRow')}\nexports.convert=draftFromRow;`);
  const row = { id: 'draft', profile_id: 'owner', category_id: 'portal', title: 'Title', summary: 'Description', created_at: 'date' };
  assert.equal(convert(row).metadata.cardSummary, undefined);
  assert.equal(convert({ ...row, card_summary: 'Saved draft summary' }).metadata.cardSummary, 'Saved draft summary');
});

test('draft writes include only an explicit summary change and never silently discard a nonempty unsupported field', async () => {
  const h = fixture();
  await h.service.updateDraft('draft', h.input.metadata);
  assert.equal('card_summary' in h.writes[0], false);
  await h.service.updateDraft('draft', { ...h.input.metadata, cardSummary: ' New text ' });
  assert.equal(h.writes.at(-1).card_summary, 'New text');
  h.draftError({ code: 'PGRST204', message: 'Missing card_summary column' });
  await assert.rejects(h.service.updateDraft('draft', { ...h.input.metadata, cardSummary: 'Keep me' }), /not available yet/);
  assert.equal(h.writes.at(-1).card_summary, 'Keep me');
});

test('publication refuses unavailable summary persistence rather than publishing without requested text', async () => {
  const h = fixture(); h.rpcError({ code: 'PGRST202', message: 'function does not exist' });
  await assert.rejects(h.service.publishProject({ ...h.input, metadata: { ...h.input.metadata, cardSummary: 'Retain this draft' } }), /Card summaries are not available/);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].name, 'publish_project_card_fields');
});

test('an absent draft column can ignore an empty new field without silently losing authored text', async () => {
  const h = fixture(); h.draftError(patch => 'card_summary' in patch ? { code: 'PGRST204', message: 'Missing card_summary column' } : null);
  await h.service.updateDraft('draft', { ...h.input.metadata, cardSummary: '' });
  assert.equal(h.writes.length, 2);
  assert.equal('card_summary' in h.writes[1], false);
  h.writes.length = 0;
  await assert.rejects(h.service.updateDraft('draft', { ...h.input.metadata, cardSummary: 'Keep authored text' }), /not available yet/);
  assert.equal(h.writes.length, 1);
});

test('a missing atomic edit RPC keeps the requested text and never falls back to a partial project save', async () => {
  const h = fixture(); h.rpcError({ code: 'PGRST202', message: 'function does not exist' });
  await assert.rejects(h.service.updateProject({ ...h.input, metadata: { ...h.input.metadata, cardSummary: 'Keep this edit' } }), /Card summaries are not available/);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].name, 'update_project_card_fields');
  assert.equal(h.current.cardSummary, 'Original card text');
});

test('description-free media reads support both legacy schemas and the new field without hiding other errors', async () => {
  const reader = ts.createSourceFile('projectReaders.ts', read('src/services/supabase/projectReaders.ts'), ts.ScriptTarget.Latest, true);
  const columns = reader.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(reader) === 'PREVIEW_PROJECT_COLUMNS')).getText(reader);
  const load = reader.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'loadRequestedProjectViews').getText(reader);
  for (const errorCode of [null, '42703', '42501']) {
    const queries = [];
    const rows = { projects: [{ id: 'project', profile_id: 'owner', category_id: 'portal', card_summary: 'Authored note' }],
      profiles: [{ id: 'owner', name: 'Creator' }], portfolio_categories: [{ id: 'portal', label: 'Work' }], project_attachments: [] };
    const client = { from(table) { let selected; const chain = { select(value) { selected = value; queries.push({ table, selected }); return chain; }, in() { return chain; }, order() { return chain; },
      then(resolve, reject) { const error = errorCode && table === 'projects' && selected.includes('card_summary') ? { code: errorCode, message: 'card_summary read failed' } : null;
        return Promise.resolve({ data: error ? null : rows[table], error }).then(resolve, reject); } }; return chain; } };
    const { readRows } = execute(`${columns}\n${load}\nexports.readRows=loadRequestedProjectViews;`, { requireSupabase: () => client,
      hydrateProjects: async projects => new Map(projects.map(project => [project.id, { id: project.id, summary: project.summary, cardSummary: project.card_summary }])) });
    if (errorCode === '42501') {
      await assert.rejects(readRows(['project'], true, false, undefined, true), /read failed/);
      assert.equal(queries.length, 1, 'Permissions never permit a broader retry');
    } else {
      const result = await readRows(['project'], true, false, undefined, true);
      assert.equal(result[0].project.summary, '');
      assert.equal(result[0].project.cardSummary, 'Authored note');
      const projectQueries = queries.filter(query => query.table === 'projects');
      assert.equal(projectQueries.length, errorCode ? 2 : 1);
      assert.ok(projectQueries.every(query => !query.selected.split(',').includes('summary') && !query.selected.includes('*')));
    }
  }
});
