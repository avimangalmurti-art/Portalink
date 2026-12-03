import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PGLITE_MODULE_PATH ?? process.env.PGLITE_MODULE;
const id = value => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const source = name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const proposal = readFileSync(new URL('../supabase/pending/profile_reports.sql', import.meta.url), 'utf8');

function existingFunction(sql, name) {
  const pattern = new RegExp(`create (?:or replace )?function public\\.${name}\\(`, 'i');
  const start = sql.search(pattern), end = sql.indexOf('$$;', start);
  assert.ok(start >= 0 && end > start, `Expected existing ${name} definition`);
  return sql.slice(start, end + 3);
}

test('profile reports enforce actual PostgreSQL roles, RLS, column grants, receipts and retained-case cleanup', { skip: !modulePath, timeout: 60000 }, async t => {
  const { PGlite } = await import(pathToFileURL(modulePath).href);
  const db = new PGlite();
  const account = n => id(n), profile = n => id(n + 10), session = n => id(n + 1000);
  const reason = 'This profile is impersonating someone.';
  let expectedActor = null;
  const actor = async (number, extra = {}, role = 'authenticated') => {
    expectedActor = number ? profile(number) : null;
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ role, sub: number ? account(number) : null, session_id: number ? session(number) : null, is_anonymous: false, ...extra })]);
    await db.exec(`set role ${role}`);
  };
  const admin = () => db.exec('reset role');
  const submit = (target, text, key, expected = expectedActor) => db.query('select * from public.submit_profile_report($1, $2, $3, $4)', [target, text, key, expected]);
  const ownRows = async () => (await db.query('select * from public.profile_reports order by created_at, id')).rows;
  let first;

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
      $$;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub', '')::uuid $$;
      create table auth.users(id uuid primary key);
      create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id) on delete cascade, not_after timestamptz);
      create table public.profiles(id uuid primary key, account_id uuid not null unique references auth.users(id) on delete cascade, is_private boolean not null default false);
      create table public.profile_follows(target_profile_id uuid references public.profiles(id) on delete cascade, follower_account_id uuid references auth.users(id) on delete cascade, status text not null);
      alter table public.profiles enable row level security;
      grant usage on schema public, auth to anon, authenticated;
      grant select on public.profiles to anon, authenticated;
      alter default privileges in schema public grant all on tables to anon, authenticated;
    `);
    await db.exec(existingFunction(source('202609280006_messaging_read_identity.sql'), 'current_profile_id'));
    await db.exec('revoke all on function public.current_profile_id() from public, anon, authenticated; grant execute on function public.current_profile_id() to authenticated;');
    await db.exec(existingFunction(source('202609130001_private_content_boundary.sql'), 'can_view_profile'));
    await db.exec(existingFunction(source('202610120002_immediate_account_session_revocation.sql'), 'is_account_session_active'));
    await db.exec('revoke all on function public.is_account_session_active() from public; grant execute on function public.is_account_session_active() to anon, authenticated;');
    await db.exec('create policy profiles_read on public.profiles for select to anon, authenticated using (public.can_view_profile(id));');
    await db.exec(proposal);
    for (let n = 1; n <= 5; n++) {
      await db.query('insert into auth.users values ($1)', [account(n)]);
      await db.query('insert into auth.sessions values ($1,$2,null)', [session(n), account(n)]);
      if (n < 5) await db.query('insert into public.profiles values ($1,$2,$3)', [profile(n), account(n), n === 4]);
    }

    await t.test('the public RPC is an invoker and default table grants cannot grant clients administrative writes', async () => {
      const fn = (await db.query("select prosecdef, proconfig from pg_proc where oid='public.submit_profile_report(uuid,text,uuid,uuid)'::regprocedure")).rows[0];
      assert.equal(fn.prosecdef, false);
      assert.ok(fn.proconfig.some(value => /^search_path=(?:"")?$/.test(value)));
      const privileges = (await db.query(`select
        has_function_privilege('anon','public.submit_profile_report(uuid,text,uuid,uuid)','execute') as anon_execute,
        has_function_privilege('authenticated','public.submit_profile_report(uuid,text,uuid,uuid)','execute') as account_execute,
        has_table_privilege('authenticated','public.profile_reports','update') as can_update,
        has_table_privilege('authenticated','public.profile_reports','delete') as can_delete,
        has_column_privilege('authenticated','public.profile_reports','status','insert') as can_set_status,
        has_column_privilege('authenticated','public.profile_reports','id','insert') as can_set_id,
        has_column_privilege('authenticated','public.profile_reports','created_at','insert') as can_set_time,
        has_column_privilege('authenticated','public.profile_reports','reason','insert') as can_set_reason
      `)).rows[0];
      assert.deepEqual(privileges, { anon_execute: false, account_execute: true, can_update: false, can_delete: false, can_set_status: false, can_set_id: false, can_set_time: false, can_set_reason: true });
      assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.profile_reports'::regclass")).rows[0].relrowsecurity, true);
      assert.equal((await db.query("select to_regprocedure('public.submit_profile_report(uuid,text,uuid)') as obsolete")).rows[0].obsolete, null, 'No actor-unbound overload is installed');
    });

    await t.test('an authenticated caller gets only a confirmed server-authored receipt and exact retries keep one row', async () => {
      await actor(1);
      first = (await submit(profile(2), ` \t${reason}\n`, id(2001))).rows[0];
      assert.deepEqual(Object.keys(first).sort(), ['created_at', 'id', 'status']);
      assert.match(first.id, /^[0-9a-f-]{36}$/);
      assert.equal(first.status, 'submitted');
      assert.ok(Number.isFinite(new Date(first.created_at).getTime()));
      const repeated = (await submit(profile(2), reason, id(2001))).rows[0];
      assert.deepEqual(repeated, first);
      const rows = await ownRows();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].reporter_profile_id, profile(1));
      assert.equal(rows[0].reported_profile_id, profile(2));
      assert.equal(rows[0].reason, reason);
      assert.equal(rows[0].request_id, id(2001));
      await assert.rejects(submit(profile(3), reason, id(2001)), /already been used/);
      await assert.rejects(submit(profile(2), 'Different claim', id(2001)), /already been used/);
      assert.equal((await ownRows()).length, 1);
    });

    await t.test('guests, anonymous sessions, revoked sessions and accounts without profiles cannot write or read receipts', async () => {
      await actor(null, {}, 'anon');
      await assert.rejects(submit(profile(2), reason, id(2002)), /permission denied/);
      await assert.rejects(db.query('select * from public.profile_reports'), /permission denied/);
      await actor(1, { is_anonymous: true });
      await assert.rejects(submit(profile(2), reason, id(2002)), /Sign in/);
      await assert.rejects(db.query('insert into public.profile_reports(reporter_profile_id,reported_profile_id,request_id,reason) values ($1,$2,$3,$4)', [profile(1), profile(2), id(2002), reason]), /row-level security/);
      assert.equal((await ownRows()).length, 0);
      await actor(1, { session_id: id(99999) });
      await assert.rejects(submit(profile(2), reason, id(2002)), /Sign in/);
      assert.equal((await ownRows()).length, 0);
      await admin();
      await db.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1", [session(1)]);
      await actor(1);
      await assert.rejects(submit(profile(2), reason, id(2002)), /Sign in/);
      assert.equal((await ownRows()).length, 0);
      await admin();
      await db.query('update auth.sessions set not_after=null where id=$1', [session(1)]);
      await actor(null);
      await assert.rejects(submit(profile(2), reason, id(2002)), /Sign in/);
      await actor(5);
      await assert.rejects(submit(profile(2), reason, id(2002)), /Create your profile/);
      assert.equal((await ownRows()).length, 0);
    });

    await t.test('new submissions reject self, invisible or missing targets and invalid reasons without creating a chat', async () => {
      await actor(1);
      await assert.rejects(submit(profile(1), reason, id(2003)), /Choose a profile/);
      for (const target of [profile(4), id(9999)]) await assert.rejects(submit(target, reason, id(2003)), /not available/);
      for (const text of [null, '', ' \t\n\r', 'x'.repeat(501)]) await assert.rejects(submit(profile(2), text, id(2003)), /1 to 500/);
      await assert.rejects(submit(null, reason, id(2003)), /Choose a profile/);
      await assert.rejects(submit(profile(2), reason, null), /Choose a profile/);
      assert.equal((await ownRows()).length, 1);
      await admin();
      assert.equal((await db.query("select to_regclass('public.direct_conversations') as conversations")).rows[0].conversations, null, 'The actual report SQL works without any conversation table or messaging permission');
    });

    await t.test('column grants and RLS reject forged actors, status/id/time fields, hidden targets, updates and deletes', async () => {
      await actor(1);
      const insert = (reporter, target) => db.query('insert into public.profile_reports(reporter_profile_id,reported_profile_id,request_id,reason) values ($1,$2,$3,$4)', [reporter, target, id(2004), reason]);
      await assert.rejects(insert(profile(3), profile(2)), /row-level security/);
      await assert.rejects(insert(profile(1), profile(1)), /row-level security|check constraint/);
      await assert.rejects(insert(profile(1), profile(4)), /row-level security/);
      await assert.rejects(insert(profile(1), null), /row-level security/);
      for (const [column, expression] of [['status', "'submitted'"], ['id', `'${id(4000)}'`], ['created_at', 'now()']]) {
        await assert.rejects(db.query(`insert into public.profile_reports(reporter_profile_id,reported_profile_id,request_id,reason,${column}) values ($1,$2,$3,$4,${expression})`, [profile(1), profile(2), id(2004), reason]), /permission denied/);
      }
      await assert.rejects(db.query('update public.profile_reports set reason=$1 where id=$2', ['Changed', first.id]), /permission denied/);
      await assert.rejects(db.query('delete from public.profile_reports where id=$1', [first.id]), /permission denied/);
      assert.equal((await ownRows()).length, 1);
    });

    await t.test('receipt reads and idempotency are isolated to each reporter account', async () => {
      await actor(3);
      assert.equal((await ownRows()).length, 0);
      const other = (await submit(profile(2), reason, id(2001))).rows[0];
      assert.notEqual(other.id, first.id, 'The same client token belongs independently to each reporter');
      assert.deepEqual((await ownRows()).map(row => row.id), [other.id]);
      await actor(1);
      assert.deepEqual((await ownRows()).map(row => row.id), [first.id]);
    });

    await t.test('an A-initiated submission running as B rejects the expected-actor mismatch before fresh or existing retry-token lookup', async () => {
      await admin();
      const before = (await db.query('select * from public.profile_reports order by id')).rows;
      await actor(3);
      const ownBefore = await ownRows();
      assert.equal(ownBefore.length, 1, 'B already owns a separate receipt for the shared retry token');
      for (const [target, text, key] of [
        [profile(2), reason, id(2010)],
        [profile(2), reason, id(2001)],
        [profile(4), reason, id(2010)],
        [null, null, null],
      ]) {
        await assert.rejects(submit(target, text, key, profile(1)), error => error.code === '42501' && /account changed/.test(error.message));
      }
      await assert.rejects(submit(profile(2), reason, id(2010), null), error => error.code === '42501' && /account changed/.test(error.message));
      assert.deepEqual(await ownRows(), ownBefore, 'Mismatched calls neither return nor create/update B’s own receipts');
      await admin();
      assert.deepEqual((await db.query('select * from public.profile_reports order by id')).rows, before, 'Neither account gained a row or changed a retained case');
      await actor(1);
      await assert.rejects(submit(profile(2), reason, id(2001), profile(3)), error => error.code === '42501' && /account changed/.test(error.message));
      assert.deepEqual((await submit(profile(2), reason, id(2001), profile(1))).rows[0], first, 'The original actor can still confirm its exact accepted request');
    });

    await t.test('accepted followers can report a private target; retries do not create a new case after visibility changes', async () => {
      await admin();
      await db.query("insert into public.profile_follows values ($1,$2,'following')", [profile(4), account(1)]);
      await actor(1);
      const privateReceipt = (await submit(profile(4), reason, id(2005))).rows[0];
      await admin();
      await db.query('delete from public.profile_follows where target_profile_id=$1 and follower_account_id=$2', [profile(4), account(1)]);
      await actor(1);
      assert.deepEqual((await submit(profile(4), reason, id(2005))).rows[0], privateReceipt);
      await assert.rejects(submit(profile(4), reason, id(2006)), /not available/);
      assert.equal((await ownRows()).length, 2);
    });

    await t.test('an existing DM block does not prevent reporting the same otherwise visible profile', async () => {
      await admin();
      await db.exec('create table public.direct_message_blocks(blocker_profile_id uuid not null, blocked_profile_id uuid not null, primary key(blocker_profile_id,blocked_profile_id)); alter table public.direct_message_blocks enable row level security; revoke all on public.direct_message_blocks from public, anon, authenticated;');
      await db.query('insert into public.direct_message_blocks values ($1,$2)', [profile(1), profile(2)]);
      await actor(1);
      const blockedReceipt = (await submit(profile(2), reason, id(2008))).rows[0];
      assert.equal(blockedReceipt.status, 'submitted');
      assert.equal((await ownRows()).some(row => row.id === blockedReceipt.id), true);
    });

    await t.test('deleting target/reporter identities clears only their FKs and preserves the submitted case', async () => {
      await admin();
      const before = (await db.query('select * from public.profile_reports order by id')).rows;
      await db.query('delete from auth.users where id=$1', [account(2)]);
      const targetDeleted = (await db.query('select * from public.profile_reports order by id')).rows;
      assert.equal(targetDeleted.length, before.length);
      for (let i = 0; i < before.length; i++) {
        assert.equal(targetDeleted[i].id, before[i].id);
        assert.equal(targetDeleted[i].reason, before[i].reason);
        assert.equal(targetDeleted[i].status, before[i].status);
        assert.equal(targetDeleted[i].reported_profile_id, before[i].reported_profile_id === profile(2) ? null : before[i].reported_profile_id);
      }
      await actor(1);
      await assert.rejects(submit(profile(2), reason, id(2001)), /already been used/);
      await admin();
      await db.query('delete from auth.users where id=$1', [account(1)]);
      const after = (await db.query('select * from public.profile_reports order by id')).rows;
      assert.equal(after.length, before.length);
      assert.equal(after.find(row => row.id === first.id).reporter_profile_id, null);
      assert.equal(after.find(row => row.id === first.id).reported_profile_id, null);
      assert.equal(after.find(row => row.id === first.id).reason, reason);
      await actor(1);
      await assert.rejects(submit(profile(4), reason, id(2007)), /Sign in/);
      await actor(3);
      assert.equal((await ownRows()).some(row => row.id === first.id), false);
    });
  } finally {
    await db.close();
  }
});
