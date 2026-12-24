// Disposable PostgreSQL only: actual migrations, synthetic accounts, no Supabase connection.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';

if (!pgliteModulePath) throw new Error('PGLITE_MODULE_PATH is required for draft Portal policy coverage.');

const id = value => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const account = number => id(number);
const profile = number => id(number + 10);
const session = number => id(number + 1000);
const ownerDraft = id(31), foreignDraft = id(32);
const originalPortal = id(21), destinationPortal = id(22), foreignPortal = id(23);
const returnedColumns = 'id, profile_id, category_id, title, summary, created_at';

test('draft Portal updates retain originals and enforce the existing owner, destination and session policies', { timeout: 60000 }, async t => {
  const { db, files } = await replaySupabaseSchema();
  const actor = async (number, role = 'authenticated', extra = {}) => {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false),
      set_config('request.jwt.claim.role', '', false), set_config('request.jwt.claims', $1, false)`,
    [JSON.stringify({ role, sub: number ? account(number) : null, session_id: number ? session(number) : null, is_anonymous: false, ...extra })]);
    await db.exec(`set role ${role}`);
  };
  const snapshot = async () => {
    await db.exec('reset role');
    return (await db.query('select * from public.project_drafts order by id')).rows;
  };
  // Matches setDraftCategory's UPDATE and both identity filters; RETURNING also
  // exercises the draft SELECT policy used by PostgREST's confirmed response.
  const changePortal = (draftId, profileId, categoryId) => db.query(`update public.project_drafts
    set category_id = $1 where id = $2 and profile_id = $3 returning ${returnedColumns}`,
  [categoryId, draftId, profileId]);

  try {
    t.diagnostic(`Replayed ${files.length} existing numbered migrations unchanged`);
    for (const number of [1, 2]) {
      await db.query('insert into auth.users (id, email) values ($1, $2)', [account(number), `draft-owner-${number}@example.test`]);
      await db.query('insert into auth.sessions (id, user_id) values ($1, $2)', [session(number), account(number)]);
      await db.query('insert into public.profiles (id, account_id, name, handle) values ($1, $2, $3, $4)',
        [profile(number), account(number), `Draft owner ${number}`, `draftowner${number}`]);
    }
    for (const [categoryId, owner, label] of [[originalPortal, 1, 'Original'], [destinationPortal, 1, 'Destination'], [foreignPortal, 2, 'Other creator']]) {
      await db.query('insert into public.portfolio_categories (id, profile_id, label) values ($1, $2, $3)', [categoryId, profile(owner), label]);
    }
    for (const [draftId, owner, categoryId, title] of [[ownerDraft, 1, originalPortal, 'Original title'], [foreignDraft, 2, foreignPortal, 'Other draft']]) {
      await db.query('insert into public.project_drafts (id, profile_id, category_id, title, summary) values ($1, $2, $3, $4, $5)',
        [draftId, profile(owner), categoryId, title, `Retained details for ${title}`]);
    }

    await t.test('the real draft table retains ownership RLS and restrictive session protection', async () => {
      const table = (await db.query("select relrowsecurity from pg_class where oid = 'public.project_drafts'::regclass")).rows[0];
      assert.equal(table.relrowsecurity, true);
      const policies = (await db.query("select policyname, permissive from pg_policies where schemaname = 'public' and tablename = 'project_drafts'")).rows;
      assert.ok(policies.some(policy => policy.policyname === 'drafts_owner_all' && policy.permissive === 'PERMISSIVE'));
      assert.ok(policies.some(policy => policy.policyname === 'account_session_active' && policy.permissive === 'RESTRICTIVE'));
    });

    await t.test('an active owner moves within the same profile without replacing the draft or its metadata', async () => {
      const before = (await db.query(`select ${returnedColumns} from public.project_drafts where id = $1`, [ownerDraft])).rows[0];
      await actor(1);
      const changed = await changePortal(ownerDraft, profile(1), destinationPortal);
      assert.deepEqual(changed.rows, [{ ...before, category_id: destinationPortal }]);
      const all = await snapshot();
      assert.equal(all.length, 2);
      assert.equal(all.find(draft => draft.id === foreignDraft).category_id, foreignPortal);
    });

    await t.test('a mismatched profile filter cannot retarget an otherwise owned draft', async () => {
      const before = await snapshot();
      await actor(1);
      assert.deepEqual((await changePortal(ownerDraft, profile(2), destinationPortal)).rows, []);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('another authenticated creator cannot update a foreign draft even with its correct profile ID', async () => {
      const before = await snapshot();
      await actor(2);
      assert.deepEqual((await changePortal(ownerDraft, profile(1), foreignPortal)).rows, []);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('an owner cannot assign their draft to another profile’s publicly visible Portal', async () => {
      const before = await snapshot();
      await actor(1);
      assert.deepEqual((await db.query('select id from public.portfolio_categories where id = $1', [foreignPortal])).rows, [{ id: foreignPortal }]);
      await assert.rejects(changePortal(ownerDraft, profile(1), foreignPortal), error => error.code === '42501');
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('a guest cannot change a known draft ID or its Portal', async () => {
      const before = await snapshot();
      await actor(null, 'anon');
      const denied = await changePortal(ownerDraft, profile(1), originalPortal).then(result => ({ result }), error => ({ error }));
      if (denied.error) assert.equal(denied.error.code, '42501');
      else assert.deepEqual(denied.result.rows, []);
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('a revoked owner session cannot use a still-present JWT to move its draft', async () => {
      const before = await snapshot();
      await db.query('delete from auth.sessions where id = $1', [session(1)]);
      await actor(1);
      await assert.rejects(db.query('select public.require_active_account_session()'), error => error.code === 'PT401');
      assert.deepEqual((await changePortal(ownerDraft, profile(1), originalPortal)).rows, []);
      assert.deepEqual(await snapshot(), before);
    });
  } finally {
    await db.close();
  }
});
