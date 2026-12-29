// Disposable PostgreSQL only; no live database or credential access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';

const migrationName = '20261228075959_project_card_summary.sql';
const previewMigrationName = '20261228080005_explore_card_previews.sql';
const proposal = readFileSync(new URL(`../supabase/migrations/${migrationName}`, import.meta.url), 'utf8');
const previews = readFileSync(new URL(`../supabase/migrations/${previewMigrationName}`, import.meta.url), 'utf8');
const id = n => `81000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the complete current schema includes card summaries and preview-only Explore transport',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema(); t.after(() => db.close());
    assert.ok(files.length >= 70, 'Fresh replay includes every current numbered migration');
    assert.ok(files.includes(migrationName), 'The applied Card summary migration participates in default replay');
    assert.ok(files.includes(previewMigrationName), 'The applied Explore preview migration participates in default replay');
    const account = id(901), profile = id(911), category = id(921), project = id(931), session = id(1901);
    const description = 'Complete current-schema project description. '.repeat(30) + 'unseen-tail-current';
    await db.query('insert into auth.users(id,email) values($1,$2)', [account, 'current-card-summary@example.test']);
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [session, account]);
    await db.query("insert into public.profiles(id,account_id,name,handle) values($1,$2,'Current card creator','currentcardsummary')", [profile, account]);
    await db.query("insert into public.portfolio_categories(id,profile_id,label) values($1,$2,'Projects')", [category, profile]);
    await db.query("insert into public.projects(id,profile_id,category_id,title,summary) values($1,$2,$3,'Current card project',$4)", [project, profile, category, description]);
    await db.query("insert into public.project_drafts(id,profile_id,category_id,title,summary) values($1,$2,$3,'Current draft','Full draft description')", [id(941), profile, category]);
    await db.query("insert into public.project_attachments(id,project_id,kind,file_name,display_name,mime_type,size_bytes,type_label,storage_path,status,is_cover,metadata) values('current-summary-image',$1,'image','image.png','Image','image/png',12,'Image',$2,'ready',true,'{}')", [project, `${profile}/${project}/image.png`]);
    assert.equal((await db.query('select card_summary from public.projects where id=$1', [project])).rows[0].card_summary, '');
    assert.equal((await db.query('select card_summary from public.project_drafts where id=$1', [id(941)])).rows[0].card_summary, '');
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'authenticated', sub: account, session_id: session, is_anonymous: false })]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [account]);
    await db.exec("select set_config('request.jwt.claim.role','authenticated',false); set role authenticated");
    await db.query('select public.update_project_card_fields($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [project, profile, 'Current card project', description, [{ id: 'current-summary-image', displayName: 'Image', order: 0, isCover: true }], [], null, null, null, 'Current schema card summary']);
    assert.deepEqual((await db.query('select card_summary,summary from public.projects where id=$1', [project])).rows,
      [{ card_summary: 'Current schema card summary', summary: description }]);
    assert.deepEqual((await db.query('select * from public.match_explore_project_previews($1,$2)', [[project], ['unseen-tail-current']])).rows,
      [{ match_explore_project_previews: project }], 'Current search retains text beyond the bounded preview');
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'anon' })]);
    await db.exec("select set_config('request.jwt.claim.sub','',false); select set_config('request.jwt.claim.role','anon',false); set role anon");
    const preview = (await db.query('select * from public.project_feed_preview_page()')).rows.find(row => row.project.id === project).project;
    assert.equal(preview.card_summary, 'Current schema card summary');
    assert.ok(preview.summary.length <= 240);
    assert.equal(preview.summary.includes('unseen-tail-current'), false);
    await assert.rejects(db.query('select * from public.match_explore_project_previews($1,$2)', [[project], ['unseen-tail-current']]), /permission denied/);
  });

test('card summaries preserve data and enforce owner-scoped atomic create/edit under PostgreSQL roles',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema({ excludeMigrations: [migrationName, previewMigrationName] }); t.after(() => db.close());
    assert.ok(files.length >= 68, 'Historical coverage includes every predecessor migration');
    assert.equal(files.includes(migrationName), false, 'Only the before/after fixture defers Card summary');
    assert.equal(files.includes(previewMigrationName), false, 'Only the before/after fixture defers Explore previews');
    const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    const admin = async () => { await db.exec('reset role'); await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'service_role' })]);
      await db.exec("select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claim.role','service_role',false)"); };
    const actor = async (role, n) => { await admin(); await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role,
      ...(n ? { sub: id(n), session_id: id(n + 1000), is_anonymous: false } : {}) })]);
      await db.query("select set_config('request.jwt.claim.role',$1,false)", [role]); await db.exec(`set role ${role}`); };
    await admin();
    for (const n of [1, 2]) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `card-summary-${n}@example.test`]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [id(n + 1000), id(n)]);
      await db.query('insert into public.profiles(id,account_id,name,handle) values($1,$2,$3,$4)', [id(n + 10), id(n), `Card creator ${n}`, `cardsummary${n}`]);
      await db.query("insert into public.portfolio_categories(id,profile_id,label) values($1,$2,'Projects')", [id(n + 20), id(n + 10)]);
    }
    const description = 'The complete original project description. '.repeat(100);
    await db.query('insert into public.projects(id,profile_id,category_id,title,summary) values($1,$2,$3,$4,$5)', [id(31), id(11), id(21), 'Original title', description]);
    await db.query("insert into public.project_drafts(id,profile_id,category_id,title,summary) values($1,$2,$3,'Draft title','Draft full description')", [id(41), id(11), id(21)]);
    await db.query("insert into public.project_attachments(id,project_id,kind,file_name,display_name,mime_type,size_bytes,type_label,storage_path,status,is_cover,metadata) values('summary-image',$1,'image','image.png','Image','image/png',12,'Image',$2,'ready',true,'{}')", [id(31), `${id(11)}/${id(31)}/image.png`]);
    await db.query("insert into storage.objects(bucket_id,name,owner_id) values('project-media',$1,$2)", [`${id(11)}/draft/image.png`, id(1)]);
    const tableRows = async table => (await db.query(`select to_jsonb(item)-'card_summary' as item from public.${table} item order by id`)).rows;
    const originalProjects = await tableRows('projects'), originalDrafts = await tableRows('project_drafts');
    const oldFunctions = (await db.query("select oid::regprocedure::text as id,pg_get_functiondef(oid) as body from pg_proc where pronamespace='public'::regnamespace order by id")).rows;
    const tableAccess = async () => (await db.query("select relname,relacl::text,relrowsecurity,relforcerowsecurity from pg_class where oid in ('public.projects'::regclass,'public.project_drafts'::regclass) order by relname")).rows;
    const columnAccess = async () => (await db.query("select attrelid::regclass::text as relation,attname,attacl::text from pg_attribute where attrelid in ('public.projects'::regclass,'public.project_drafts'::regclass) and attnum>0 and not attisdropped and attname<>'card_summary' order by relation,attname")).rows;
    const oldTables = await tableAccess(), oldColumns = await columnAccess();
    await db.exec(proposal); await db.exec(proposal); await db.exec(previews);
    assert.deepEqual(await tableRows('projects'), originalProjects);
    assert.deepEqual(await tableRows('project_drafts'), originalDrafts);
    for (const fn of oldFunctions) assert.equal(await scalar('select pg_get_functiondef($1::regprocedure)', [fn.id]), fn.body);
    assert.deepEqual(await tableAccess(), oldTables, 'No table-wide permissions or RLS changes');
    assert.deepEqual(await columnAccess(), oldColumns, 'Existing column permissions stay exact');
    assert.equal(await scalar("select has_column_privilege('authenticated','public.projects','card_summary','update')"), true);
    assert.equal(await scalar("select has_column_privilege('authenticated','public.project_drafts','card_summary','update')"), true);
    assert.equal(await scalar("select has_column_privilege('authenticated','public.project_drafts','card_summary','insert')"), true);
    for (const name of ['public.publish_project_card_fields(uuid,uuid,uuid,text,text,jsonb,text[],text,text,real,date,text,text)', 'public.update_project_card_fields(uuid,uuid,text,text,jsonb,jsonb,text,date,text,text)']) {
      assert.equal(await scalar("select has_function_privilege('authenticated',$1,'execute')", [name]), true);
      assert.equal(await scalar("select has_function_privilege('anon',$1,'execute')", [name]), false);
      assert.equal(await scalar("select has_function_privilege('service_role',$1,'execute')", [name]), false);
    }
    assert.equal(await scalar('select card_summary from public.projects where id=$1', [id(31)]), '');
    assert.equal(await scalar('select card_summary from public.project_drafts where id=$1', [id(41)]), '');
    const kept = [{ id: 'summary-image', displayName: 'Image', order: 0, isCover: true }];
    const edit = (text, title = 'Edited title', revision = null, owner = 11) => scalar(
      'select public.update_project_card_fields($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [id(31), id(owner), title, description, kept, [], revision, null, null, text]);
    await actor('authenticated', 1);
    await t.test('owner saves80Unicode characters without shortening the full description', async () => {
      await edit('😀'.repeat(80));
      assert.equal(await scalar('select card_summary from public.projects where id=$1', [id(31)]), '😀'.repeat(80));
      assert.equal(await scalar('select summary from public.projects where id=$1', [id(31)]), description.trim());
    });
    await t.test('invalid text refuses the entire edit and retains title, description and revision', async () => {
      const before = await scalar('select to_jsonb(p) from public.projects p where id=$1', [id(31)]);
      for (const text of ['x'.repeat(81), 'a\nb', 'a\rb', 'a\u0085b', 'a\u2028b', 'a\u2029b']) {
        await assert.rejects(edit(text, 'Must not commit'), /Card summary/);
        assert.deepEqual(await scalar('select to_jsonb(p) from public.projects p where id=$1', [id(31)]), before);
      }
      await assert.rejects(edit('Valid text', 'Must not commit', id(999)), /revision conflict/);
      assert.deepEqual(await scalar('select to_jsonb(p) from public.projects p where id=$1', [id(31)]), before);
    });
    await t.test('old update preserves new text and clearing restores fallback', async () => {
      await scalar('select public.update_project_citation_fields($1,$2,$3,$4,$5,$6)', [id(31), id(11), 'Legacy edit', description, kept, []]);
      assert.equal(await scalar('select card_summary from public.projects where id=$1', [id(31)]), '😀'.repeat(80));
      await edit('');
      assert.equal(await scalar('select card_summary from public.projects where id=$1', [id(31)]), '');
    });
    await t.test('draft persistence validates length and single-line constraints', async () => {
      await db.query('update public.project_drafts set card_summary=$1 where id=$2', ['Draft card text', id(41)]);
      assert.equal(await scalar('select card_summary from public.project_drafts where id=$1', [id(41)]), 'Draft card text');
      for (const text of ['x'.repeat(81), 'a\nb']) await assert.rejects(db.query('update public.project_drafts set card_summary=$1 where id=$2', [text, id(41)]), /project_drafts_card_summary_check/);
    });
    await t.test('other accounts and anonymous callers cannot write owner summaries', async () => {
      await actor('authenticated', 2); await assert.rejects(edit('Foreign change'), /owner/);
      assert.equal((await db.query('update public.project_drafts set card_summary=$1 where id=$2 returning id', ['Foreign draft', id(41)])).rows.length, 0);
      await actor('anon'); await assert.rejects(edit('Anonymous change'), /permission denied/);
      assert.equal(await scalar('select card_summary from public.projects where id=$1', [id(31)]), '');
      await actor('authenticated', 1);
    });
    const attachment = [{ id: 'summary-published-image', kind: 'image', fileName: 'image.png', displayName: 'Image', extension: 'png', mimeType: 'image/png', sizeBytes: 12, typeLabel: 'Image', storagePath: `${id(11)}/draft/image.png`, status: 'ready', isCover: true, order: 0, metadata: {} }];
    const publish = (text, access = 'public') => scalar('select public.publish_project_card_fields($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
      [id(41), id(11), id(21), 'Published summary project', description, attachment, [], '', 'location_independent', 0, null, access, text]);
    await t.test('failed publication retains its draft and creates no project', async () => {
      const count = await scalar('select count(*) from public.projects');
      await assert.rejects(publish('x'.repeat(81)), /Card summary/);
      assert.equal(await scalar('select count(*) from public.projects'), count);
      assert.equal(await scalar('select count(*) from public.project_drafts where id=$1', [id(41)]), 1);
    });
    let published;
    await t.test('publication atomically saves author text, full description, media and removes draft', async () => {
      published = await publish('A concise card summary');
      assert.equal(await scalar('select card_summary from public.projects where id=$1', [published]), 'A concise card summary');
      assert.equal(await scalar('select summary from public.projects where id=$1', [published]), description.trim());
      assert.equal(await scalar('select count(*) from public.project_drafts where id=$1', [id(41)]), 0);
      assert.equal(await scalar('select count(*) from public.project_attachments where project_id=$1', [published]), 1);
    });
    await t.test('Explore sends authored text and only a bounded description preview', async () => {
      const rows = (await db.query('select * from public.project_feed_preview_page()')).rows;
      const project = rows.find(row => row.project.id === published).project;
      assert.equal(project.card_summary, 'A concise card summary');
      assert.ok(project.summary.length <= 240);
      assert.ok(project.summary.length < description.length);
      assert.equal(await scalar('select summary from public.projects where id=$1', [published]), description.trim());
    });
  });
