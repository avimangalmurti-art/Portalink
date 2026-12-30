// Disposable PostgreSQL only: no network, production credentials or user rows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';

const migrationName = '20261227210047_public_accounts_and_timelines.sql';
const migration = readFileSync(new URL(`../supabase/migrations/${migrationName}`, import.meta.url), 'utf8');
const id = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the complete current schema includes and enforces public accounts and Timelines on fresh profiles',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema();
    t.after(() => db.close());
    assert.ok(files.length >= 67, 'Fresh replay includes all current numbered migrations');
    assert.ok(files.includes(migrationName), 'The invariant participates in the default current-schema replay');
    const account = id(91), profile = id(92);
    await db.query('insert into auth.users(id,email) values($1,$2)', [account, 'current-public-rule@example.test']);
    await db.query(`insert into public.profiles(id,account_id,name,handle,is_private,show_journey)
      values($1,$2,'Current public creator','currentpublicrule',true,false)`, [profile, account]);
    const flags = (await db.query('select is_private,show_journey from public.profiles where id=$1', [profile])).rows[0];
    assert.deepEqual(flags, { is_private: false, show_journey: true });
    const invariant = (await db.query(`select convalidated from pg_constraint
      where conrelid='public.profiles'::regclass and conname='profiles_public_accounts_and_timelines'`)).rows[0];
    assert.equal(invariant?.convalidated, true);
    await db.exec('set role anon');
    const bundle = (await db.query('select public.shared_profile_bundle($1) as bundle', [profile])).rows[0].bundle;
    assert.equal(bundle.profile.id, profile);
    assert.equal(bundle.profile.is_private, false);
    assert.equal(bundle.profile.show_journey, true);
  });

test('public accounts and Timelines preserve existing data and enforce the rule through actual PostgreSQL roles',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema({ excludeMigrations: [migrationName] });
    t.after(() => db.close());
    assert.ok(files.length >= 66, 'Replay the complete predecessor schema before the approved transaction');
    assert.equal(files.includes(migrationName), false, 'Only this before/after fixture defers the visibility migration');
    const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    const admin = async () => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ role: 'service_role' })]);
      await db.exec("select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claim.role', 'service_role', false)");
    };
    const actor = async (role, n) => {
      await admin();
      await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ role,
        ...(n ? { sub: id(n), session_id: id(n + 1000), is_anonymous: false } : {}),
      })]);
      await db.query("select set_config('request.jwt.claim.role', $1, false)", [role]);
      await db.exec(`set role ${role}`);
    };
    const rows = async table => (await db.query(`select to_jsonb(item) as value from ${table} item order by to_jsonb(item)::text`)).rows;
    const flags = async n => (await db.query('select is_private, show_journey from public.profiles where id=$1', [id(n + 10)])).rows[0];

    await admin();
    for (let n = 1; n <= 7; n++) {
      await db.query('insert into auth.users(id, email) values($1,$2)', [id(n), `public-rule-${n}@example.test`]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [id(n + 1000), id(n)]);
      if (n <= 4) await db.query(`insert into public.profiles
        (id,account_id,name,handle,headline,is_private,show_journey,show_outgoing_citations,show_incoming_citations)
        values($1,$2,$3,$4,'Synthetic profile',$5,$6,false,false)`,
      [id(n + 10), id(n), `Synthetic ${n}`, `publicrule${n}`, n === 1 || n === 4, n === 3]);
    }
    await db.exec(`
      insert into public.portfolio_categories(id,profile_id,label,is_hidden) values
        ('${id(21)}','${id(11)}','Visible work',false), ('${id(22)}','${id(11)}','Hidden work',true);
      insert into public.projects(id,profile_id,category_id,title,summary,is_hidden) values
        ('${id(31)}','${id(11)}','${id(21)}','Then','Retained original work',false),
        ('${id(32)}','${id(11)}','${id(21)}','Now','Retained newer work',false),
        ('${id(33)}','${id(11)}','${id(21)}','Hidden project','Hidden work',true),
        ('${id(34)}','${id(11)}','${id(22)}','Hidden Portal project','Hidden Portal work',false);
      insert into public.project_attachments(id,project_id,kind,file_name,display_name,mime_type,size_bytes,type_label,storage_path,status)
        values ('public-rule-attachment','${id(31)}','image','image.png','Image','image/png',12,'Image','${id(11)}/${id(31)}/image.png','ready');
      insert into storage.objects(bucket_id,name) values('project-media','${id(11)}/${id(31)}/image.png');
      insert into public.profile_follows(follower_account_id,follower_profile_id,target_profile_id,status) values
        ('${id(2)}','${id(12)}','${id(11)}','pending'), ('${id(3)}','${id(13)}','${id(11)}','following');
      insert into public.direct_conversations(id,participant_one_profile_id,participant_two_profile_id,status,initiator_profile_id,request_message_sent_at)
        values ('${id(61)}','${id(11)}','${id(12)}','request','${id(11)}',now());
      insert into public.direct_message_blocks(blocker_profile_id,blocked_profile_id) values('${id(11)}','${id(13)}');
      update public.profiles set pending_deletion_at=now() where id='${id(14)}';
    `);
    const pair = { then: id(31), now: id(32), thenCover: { x: .2, y: .7, zoom: 2 }, nowCover: { x: .8, y: .1, zoom: 1.5 } };
    await db.query('update public.profiles set then_now=$1,show_journey=false where id=$2', [pair, id(11)]);
    await db.query(`insert into public.profile_timeline_pairs(id,profile_id,then_project_id,now_project_id,then_cover,now_cover)
      values($1,$2,$3,$4,$5,$6)`, [id(41), id(11), id(32), id(31), { ...pair.nowCover, projectId: id(32) }, { ...pair.thenCover, projectId: id(31) }]);
    // Administrative historical fixtures can include hidden-side pairs. Public
    // RLS must still hide their metadata and saved positions after the backfill.
    await db.exec(`insert into public.profile_timeline_pairs(id,profile_id,then_project_id,now_project_id) values
      ('${id(42)}','${id(11)}','${id(31)}','${id(33)}'), ('${id(43)}','${id(11)}','${id(31)}','${id(34)}');`);
    await db.exec(`insert into public.profile_timeline_pair_order(profile_id,pair_id,position) values
      ('${id(11)}',null,1), ('${id(11)}','${id(41)}',2), ('${id(11)}','${id(42)}',3), ('${id(11)}','${id(43)}',4);`);
    const retainedTables = ['public.projects', 'public.portfolio_categories', 'public.project_attachments', 'storage.objects',
      'public.profile_follows', 'public.direct_conversations', 'public.direct_message_blocks', 'public.profile_journey_pairs',
      'public.profile_timeline_pairs', 'public.profile_timeline_pair_order'];
    const retainedRows = Object.fromEntries(await Promise.all(retainedTables.map(async table => [table, await rows(table)])));
    const policies = () => db.query(`select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies
      where schemaname in ('public','storage') order by schemaname,tablename,policyname`);
    const grants = () => db.query(`select n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','storage') and c.relkind in ('r','p') order by n.nspname,c.relname`);
    const functions = () => db.query(`select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
      ('can_view_profile','can_view_project','can_view_profile_identity','follow_status_for_target','shared_profile_bundle',
       'public_profile_citations','is_citation_project_public','validate_journey_pair','mirror_journey_pair','accept_followed_message_requests')
      order by signature`);
    const originalPolicies = (await policies()).rows, originalGrants = (await grants()).rows, originalFunctions = (await functions()).rows;
    const originalProfiles = await rows('public.profiles');

    await t.test('the pre-migration state contains private accounts and privately retained Timeline curation', async () => {
      assert.deepEqual(await flags(1), { is_private: true, show_journey: false });
      assert.equal(await scalar('select then_now from public.profiles where id=$1', [id(11)]), null);
      assert.deepEqual(await scalar('select pair from public.profile_journey_pairs where profile_id=$1', [id(11)]), pair);
      await actor('anon');
      assert.equal(await scalar('select count(*)::int from public.profiles where id=$1', [id(11)]), 0);
      assert.equal(await scalar('select count(*)::int from public.profile_timeline_pairs where profile_id=$1', [id(11)]), 0);
      await admin();
    });
    await db.exec(migration);

    await t.test('existing profiles become public and the installed mirror restores the exact saved pair and framing', async () => {
      for (let n = 1; n <= 4; n++) assert.deepEqual(await flags(n), { is_private: false, show_journey: true });
      assert.deepEqual(await scalar('select then_now from public.profiles where id=$1', [id(11)]), pair);
      for (const before of originalProfiles) {
        const after = (await db.query('select to_jsonb(p) as value from public.profiles p where id=$1', [before.value.id])).rows[0].value;
        const omitChanged = value => Object.fromEntries(Object.entries(value).filter(([key]) => !['is_private', 'show_journey', 'then_now', 'updated_at'].includes(key)));
        assert.deepEqual(omitChanged(after), omitChanged(before.value));
      }
      for (const table of retainedTables) assert.deepEqual(await rows(table), retainedRows[table], `${table} must not be rewritten`);
    });
    await t.test('visibility remains scoped to non-hidden work and retains pending-deletion safeguards', async () => {
      await actor('anon');
      assert.equal(await scalar('select count(*)::int from public.profiles where id=$1', [id(11)]), 1);
      const bundle = await scalar('select public.shared_profile_bundle($1)', [id(11)]);
      assert.deepEqual(bundle.projects.map(project => project.id).sort(), [id(31), id(32)]);
      assert.equal(bundle.categories.some(portal => portal.id === id(22)), false);
      assert.equal(bundle.profile.show_journey, true);
      assert.deepEqual(bundle.profile.then_now, pair);
      assert.equal(bundle.profile.show_outgoing_citations, false);
      assert.equal(bundle.profile.show_incoming_citations, false);
      assert.deepEqual(bundle.citations, []);
      assert.equal(await scalar('select count(*)::int from public.projects where id=$1', [id(33)]), 0);
      assert.equal(await scalar('select count(*)::int from public.portfolio_categories where id=$1', [id(22)]), 0);
      assert.equal(await scalar('select count(*)::int from public.profile_timeline_pairs where profile_id=$1', [id(11)]), 1);
      assert.equal(await scalar('select count(*)::int from public.profile_timeline_pair_order where profile_id=$1', [id(11)]), 2);
      assert.equal(await scalar('select count(*)::int from public.profiles where id=$1', [id(14)]), 0);
      assert.equal(await scalar('select public.is_citation_project_public($1)', [id(33)]), false);
      assert.equal(await scalar('select public.is_citation_project_public($1)', [id(34)]), false);
      await assert.rejects(db.query('select * from public.profile_journey_pairs'), { code: '42501' });
      await admin();
    });
    await t.test('new default and stale explicit profile inputs always produce public accounts and Timelines', async () => {
      await actor('authenticated', 5);
      await db.query(`insert into public.profiles(id,account_id,name,handle,headline) values($1,$2,'Default creator','publicrule5','Default profile')`, [id(15), id(5)]);
      assert.deepEqual(await flags(5), { is_private: false, show_journey: true });
      await actor('authenticated', 6);
      await db.query(`insert into public.profiles(id,account_id,name,handle,headline,is_private,show_journey)
        values($1,$2,'Stale creator','publicrule6','Stale profile',true,false)`, [id(16), id(6)]);
      assert.deepEqual(await flags(6), { is_private: false, show_journey: true });
      await db.query('update public.profiles set is_private=true,show_journey=false where id=$1', [id(16)]);
      assert.deepEqual(await flags(6), { is_private: false, show_journey: true });
      await admin();
    });
    await t.test('legacy combined pair and visibility saves validate before mirroring without losing order', async () => {
      await actor('authenticated', 1);
      await db.query('update public.profiles set then_now=$1,show_journey=false,is_private=true where id=$2', [pair, id(11)]);
      assert.deepEqual(await flags(1), { is_private: false, show_journey: true });
      assert.deepEqual(await scalar('select then_now from public.profiles where id=$1', [id(11)]), pair);
      assert.deepEqual(await rows('public.profile_timeline_pair_order'), retainedRows['public.profile_timeline_pair_order']);
      await assert.rejects(db.query('update public.profiles set then_now=$1 where id=$2', [{ then: id(31), now: id(33) }, id(11)]), { code: '23514' });
      assert.deepEqual(await scalar('select then_now from public.profiles where id=$1', [id(11)]), pair);
      await admin();
    });
    await t.test('ownership, anonymous denial and invoker function privileges remain enforced', async () => {
      await actor('authenticated', 2);
      assert.equal((await db.query('update public.profiles set name=$1 where id=$2 returning id', ['Not the owner', id(11)])).rows.length, 0);
      assert.equal((await db.query('update public.profile_timeline_pairs set then_project_id=$1 where id=$2 returning id', [id(33), id(41)])).rows.length, 0);
      await actor('anon');
      assert.equal((await db.query('update public.profiles set is_private=true where id=$1 returning id', [id(11)])).rows.length, 0);
      await assert.rejects(db.query(`insert into public.profiles(id,account_id,name,handle,headline)
        values($1,$2,'Anonymous creator','publicrule7','Not permitted')`, [id(17), id(7)]), { code: '42501' });
      await admin();
      const fn = (await db.query(`select prosecdef,proconfig from pg_proc
        where oid='portalink_private.enforce_public_account_and_timeline()'::regprocedure`)).rows[0];
      assert.equal(fn.prosecdef, false);
      assert.ok(fn.proconfig.some(value => /^search_path=(?:"")?$/.test(value)));
      for (const role of ['anon', 'authenticated', 'service_role']) assert.equal(await scalar(
        "select has_function_privilege($1,'portalink_private.enforce_public_account_and_timeline()','execute')", [role]), false);
      assert.deepEqual((await policies()).rows, originalPolicies);
      assert.deepEqual((await grants()).rows, originalGrants);
      assert.deepEqual((await functions()).rows, originalFunctions);
    });
    await t.test('pending follows and message consent remain unchanged while new follows resolve as public', async () => {
      await admin();
      assert.deepEqual(await rows('public.profile_follows'), retainedRows['public.profile_follows']);
      assert.deepEqual(await rows('public.direct_conversations'), retainedRows['public.direct_conversations']);
      assert.deepEqual(await rows('public.direct_message_blocks'), retainedRows['public.direct_message_blocks']);
      await actor('authenticated', 7);
      assert.equal(await scalar('select public.follow_status_for_target($1)', [id(11)]), 'following');
      await db.query(`insert into public.profiles(id,account_id,name,handle,headline)
        values($1,$2,'New follower','publicrule7','New follower')`, [id(17), id(7)]);
      await db.query(`insert into public.profile_follows(follower_account_id,follower_profile_id,target_profile_id,status)
        values($1,$2,$3,'following')`, [id(7), id(17), id(11)]);
      await assert.rejects(db.query(`insert into public.profile_follows(follower_account_id,follower_profile_id,target_profile_id,status)
        values($1,$2,$3,'pending')`, [id(7), id(17), id(12)]), { code: '42501' });
      await admin();
      assert.deepEqual(await rows('public.direct_conversations'), retainedRows['public.direct_conversations']);
    });
    await t.test('privileged writes remain available but cannot reintroduce retired visibility states', async () => {
      await actor('service_role');
      await db.query('update public.profiles set is_private=true,show_journey=false where id=$1', [id(12)]);
      assert.deepEqual(await flags(2), { is_private: false, show_journey: true });
      await admin();
      const definition = await scalar("select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_public_accounts_and_timelines'");
      assert.match(definition, /is_private = false/);
      assert.match(definition, /show_journey = true/);
    });
    await t.test('reapplying the approved transaction is idempotent and preserves Timeline curation', async () => {
      const before = Object.fromEntries(await Promise.all(['public.profiles', ...retainedTables].map(async table => [table, await rows(table)])));
      await db.exec(migration);
      for (const [table, values] of Object.entries(before)) assert.deepEqual(await rows(table), values, table);
      assert.deepEqual((await policies()).rows, originalPolicies);
      assert.deepEqual((await grants()).rows, originalGrants);
      assert.deepEqual((await functions()).rows, originalFunctions);
    });
  });
