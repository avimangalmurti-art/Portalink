import assert from 'node:assert/strict';
import test from 'node:test';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';

const id = value => `20000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

test('full Portal membership saves retain a home and preserve atomic owner/privacy/ordering contracts', { skip: !pgliteModulePath }, async t => {
  const { db } = await replaySupabaseSchema();
  t.after(() => db.close());
  const as = async (role, account = '') => {
    await db.exec(`reset role; set role ${role}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [account]);
  };
  let sequence = 0;
  const seed = async () => {
    await db.exec('reset role');
    const offset = ++sequence * 100;
    const f = {
      account: id(offset + 1), otherAccount: id(offset + 2), followerAccount: id(offset + 3),
      profile: id(offset + 11), otherProfile: id(offset + 12), followerProfile: id(offset + 13),
      original: id(offset + 21), second: id(offset + 22), third: id(offset + 23), foreign: id(offset + 24),
      project: id(offset + 31), otherProject: id(offset + 32),
    };
    await db.exec(`
      insert into auth.users (id) values ('${f.account}'), ('${f.otherAccount}'), ('${f.followerAccount}');
      insert into public.profiles (id, account_id, name, handle, headline) values
        ('${f.profile}', '${f.account}', 'Owner', 'membership${offset}', 'Owner'),
        ('${f.otherProfile}', '${f.otherAccount}', 'Other', 'membershipother${offset}', 'Other'),
        ('${f.followerProfile}', '${f.followerAccount}', 'Follower', 'membershipfollower${offset}', 'Follower');
      insert into public.portfolio_categories (id, profile_id, label) values
        ('${f.original}', '${f.profile}', 'Original'), ('${f.second}', '${f.profile}', 'Second'),
        ('${f.third}', '${f.profile}', 'Third'), ('${f.foreign}', '${f.otherProfile}', 'Foreign');
      insert into public.projects (id, profile_id, category_id, title, summary, published_at, is_pinned) values
        ('${f.project}', '${f.profile}', '${f.original}', 'Project', 'Same content', '2026-11-01', true),
        ('${f.otherProject}', '${f.profile}', '${f.original}', 'Unrelated', 'Untouched', '2026-11-02', false);
      update public.projects set position = -7 where id = '${f.project}';
      insert into public.project_attachments
        (id, project_id, kind, file_name, display_name, mime_type, size_bytes, type_label, storage_path, status)
      values ('attachment-${offset}', '${f.project}', 'audio', 'mix.wav', 'Mix', 'audio/wav', 1234,
        'Audio', '${f.profile}/${f.project}/mix.wav', 'ready');
      insert into public.profile_follows (follower_account_id, follower_profile_id, target_profile_id, status)
      values ('${f.followerAccount}', '${f.followerProfile}', '${f.profile}', 'following');
    `);
    f.owner = () => as('authenticated', f.account);
    f.save = async selected => (await db.query(
      'select public.set_project_portal_memberships($1::uuid, $2::uuid[]) as ids', [f.project, selected],
    )).rows[0].ids;
    f.legacy = selected => db.query('select public.set_project_featured_portals($1::uuid, $2::uuid[]) as ids', [f.project, selected]);
    f.state = async () => ({
      project: (await db.query(`select id, profile_id, category_id, title, summary, position,
        published_at::text, is_hidden, is_pinned from public.projects where id = $1`, [f.project])).rows[0],
      extra: (await db.query('select category_id from public.project_portal_features where project_id = $1 order by category_id', [f.project])).rows.map(row => row.category_id),
      ranks: (await db.query('select category_id, position from public.portal_project_positions where project_id = $1 order by category_id', [f.project])).rows,
      attachments: (await db.query('select * from public.project_attachments where project_id = $1 order by id', [f.project])).rows,
    });
    await f.owner();
    return f;
  };

  await t.test('keep primary when selected; promote first selected Portal and preserve retained ranks/media/wall slots', async () => {
    const f = await seed();
    const before = await f.state();
    const otherBefore = (await db.query('select * from public.projects where id = $1', [f.otherProject])).rows;
    assert.deepEqual(await f.save([f.third, f.original, f.second, f.third]), [f.third, f.original, f.second]);
    assert.equal((await f.state()).project.category_id, f.original, 'input order does not move a selected primary');
    await db.exec('reset role');
    await db.query(`insert into public.portal_project_positions (project_id, category_id, position)
      values ($1, $2, 2), ($1, $3, 4), ($1, $4, 8)`, [f.project, f.original, f.second, f.third]);
    await f.owner();
    assert.deepEqual(await f.save([f.third, f.second, f.third]), [f.third, f.second]);
    const moved = await f.state();
    assert.deepEqual(moved.project, { ...before.project, category_id: f.third });
    assert.deepEqual(moved.extra, [f.second]);
    assert.deepEqual(moved.ranks, [{ category_id: f.second, position: 4 }, { category_id: f.third, position: 8 }],
      'promotion restores the former feature rank, removal deletes only the old home rank');
    assert.deepEqual(moved.attachments, before.attachments);
    assert.deepEqual((await db.query('select * from public.projects where id = $1', [f.otherProject])).rows, otherBefore);
    assert.deepEqual(await f.save([f.second]), [f.second], 'one selected Portal is a valid complete replacement');
    assert.equal((await f.state()).project.category_id, f.second);
    assert.deepEqual((await f.state()).extra, []);
  });

  await t.test('non-default array bounds normalize into the same ordered full selection', async () => {
    const f = await seed();
    assert.deepEqual((await db.query('select public.set_project_portal_memberships($1, $2::uuid[]) as ids',
      [f.project, `[0:2]={${f.second},${f.third},${f.second}}`])).rows[0].ids, [f.second, f.third]);
    assert.equal((await f.state()).project.category_id, f.second);
    assert.deepEqual((await f.state()).extra, [f.third]);
  });

  await t.test('invalid selections fail before mutation; last membership cannot be removed', async () => {
    const f = await seed();
    await f.save([f.original, f.second]);
    const before = await f.state();
    for (const invalid of [null, [], [null], [f.second, null], [f.second, f.foreign], [id(999999)]]) {
      await assert.rejects(f.save(invalid), { code: '22023' });
      assert.deepEqual(await f.state(), before);
    }
    await assert.rejects(db.query('select public.set_project_portal_memberships($1, $2::uuid[])',
      [f.project, `{{${f.original},${f.second}}}`]), { code: '22023' });
    await db.exec('reset role');
    await db.query('delete from public.portfolio_categories where id = $1', [f.third]);
    await f.owner();
    await assert.rejects(f.save([f.third]), { code: '22023' });
    assert.deepEqual(await f.state(), before);
  });

  await t.test('only authenticated owners mutate; capability probe grants no table or anonymous access', async () => {
    const f = await seed();
    const before = await f.state();
    assert.equal((await db.query('select public.project_portal_memberships_available() as ready')).rows[0].ready, true);
    await as('anon');
    await assert.rejects(db.query('select public.project_portal_memberships_available()'), { code: '42501' });
    await assert.rejects(f.save([f.second]), { code: '42501' });
    await as('authenticated', f.otherAccount);
    await assert.rejects(f.save([f.second]), { code: '42501' });
    await assert.rejects(db.query('select public.set_project_portal_memberships($1, $2)', [id(999998), [f.second]]), { code: '42501' });
    await as('authenticated');
    await assert.rejects(f.save([f.second]), { code: '42501' });
    await f.owner();
    await assert.rejects(db.query('insert into public.project_portal_features (project_id, category_id) values ($1, $2)', [f.project, f.third]), { code: '42501' });
    await assert.rejects(db.query('delete from public.portal_project_positions where project_id = $1', [f.project]), { code: '42501' });
    assert.deepEqual(await f.state(), before);
  });

  await t.test('revoked/expired sessions fail even on direct RPC calls; a live owner session succeeds', async () => {
    const f = await seed();
    const session = id(999997);
    const before = await f.state();
    await db.query("select set_config('request.jwt.claims', $1, false)",
      [JSON.stringify({ role: 'authenticated', sub: f.account, session_id: session })]);
    try {
      await assert.rejects(f.save([f.second]), { code: 'PT401' });
      await db.exec('reset role');
      assert.deepEqual(await f.state(), before, 'a missing/revoked session cannot bypass RLS via the definer');
      await db.query("insert into auth.sessions (id, user_id, not_after) values ($1, $2, now() + interval '1 hour')", [session, f.account]);
      await f.owner();
      assert.deepEqual(await f.save([f.second]), [f.second]);
      const validState = await f.state();
      await db.exec('reset role');
      await db.query("update auth.sessions set not_after = now() - interval '1 second' where id = $1", [session]);
      await f.owner();
      await assert.rejects(f.save([f.original]), { code: 'PT401' });
      await db.exec('reset role');
      assert.deepEqual(await f.state(), validState);
    } finally {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims', '', false)");
    }
  });

  await t.test('late insertion failure rolls back primary, placements and ranks together', async () => {
    const f = await seed();
    await f.save([f.original, f.second]);
    await db.exec('reset role');
    await db.query('insert into public.portal_project_positions (project_id, category_id, position) values ($1, $2, 3), ($1, $3, 7)', [f.project, f.original, f.second]);
    await db.exec(`create function public.reject_test_membership() returns trigger language plpgsql as $$
      begin raise exception 'membership insertion failed'; end; $$;
      create trigger reject_test_membership before insert on public.project_portal_features
      for each row execute function public.reject_test_membership();`);
    await f.owner();
    const before = await f.state();
    await assert.rejects(f.save([f.second, f.third]), /membership insertion failed/);
    assert.deepEqual(await f.state(), before);
    await db.exec('reset role; drop trigger reject_test_membership on public.project_portal_features; drop function public.reject_test_membership()');
  });

  await t.test('legacy extras-only RPC keeps its original behavior after full-selection saves', async () => {
    const f = await seed();
    await f.save([f.second, f.third]);
    await f.legacy([]);
    assert.equal((await f.state()).project.category_id, f.second);
    assert.deepEqual((await f.state()).extra, []);
    assert.deepEqual((await f.legacy([f.second, f.third])).rows[0].ids, [f.third]);
    assert.deepEqual((await f.state()).extra, [f.third]);
  });

  await t.test('hidden primary, public-account normalization and public-cover cleanup guards still apply', async () => {
    const f = await seed();
    await db.query('update public.portfolio_categories set is_hidden = true where id = $1', [f.second]);
    await f.save([f.second, f.third]);
    await as('anon');
    assert.equal((await db.query('select project_id from public.get_portal_project_arrangement($1, $2)', [f.profile, f.second])).rows.length, 0);
    assert.equal((await db.query('select category_id from public.project_portal_features where project_id = $1', [f.project])).rows.length, 0);
    await f.owner();
    await f.save([f.third]);
    await db.query('update public.profiles set is_private = true where id = $1', [f.profile]);
    assert.equal((await db.query('select is_private from public.profiles where id = $1', [f.profile])).rows[0].is_private, false);
    await as('anon');
    assert.equal((await db.query('select id from public.projects where id = $1', [f.project])).rows.length, 1,
      'Current public accounts stay readable after stale privacy updates');
    await as('authenticated', f.followerAccount);
    assert.equal((await db.query('select id from public.projects where id = $1', [f.project])).rows.length, 1);
    await f.owner();
    await db.exec('reset role');
    const publicCoverPath = `${f.profile}/${f.project}/${'a'.repeat(64)}/200.webp`;
    await db.query("insert into storage.objects (bucket_id, name) values ('project-covers', $1)", [publicCoverPath]);
    await f.owner();
    const before = await f.state();
    await assert.rejects(f.save([f.second]), { code: '23514', message: 'Remove public cover thumbnails before changing visibility or deleting this content.' });
    assert.deepEqual(await f.state(), before, 'a hidden destination cannot bypass public object cleanup');
    await db.exec('reset role');
    await db.query("delete from storage.objects where bucket_id = 'project-covers' and name = $1", [publicCoverPath]);
    await f.owner();
    assert.deepEqual(await f.save([f.second]), [f.second]);
  });

  await t.test('existing category-change curation cleanup remains; a same-primary save does not clear it', async () => {
    const f = await seed();
    await db.query('update public.profiles set show_journey = true, then_now = $2::jsonb, start_here_project_id = $3 where id = $1',
      [f.profile, JSON.stringify({ then: f.project, now: f.otherProject }), f.project]);
    await f.save([f.original, f.second]);
    assert.equal((await db.query('select start_here_project_id from public.profiles where id = $1', [f.profile])).rows[0].start_here_project_id, f.project);
    assert.equal((await db.query('select profile_id from public.profile_journey_pairs where profile_id = $1', [f.profile])).rows.length, 1);
    await f.save([f.second]);
    assert.deepEqual((await db.query('select start_here_project_id, then_now from public.profiles where id = $1', [f.profile])).rows[0],
      { start_here_project_id: null, then_now: null });
    assert.equal((await db.query('select profile_id from public.profile_journey_pairs where profile_id = $1', [f.profile])).rows.length, 0);
  });

  await t.test('catalog records prove fixed search paths, narrow execute grants and no RLS expansion', async () => {
    await db.exec('reset role');
    const rows = (await db.query(`select n.nspname as schema, p.proname as name, p.prosecdef as definer,
        p.provolatile as volatility, p.proconfig as config,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
        has_function_privilege('service_role', p.oid, 'EXECUTE') as service,
        exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
          where acl.grantee = 0 and acl.privilege_type = 'EXECUTE') as public
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname in ('public', 'portalink_private') and p.proname = 'set_project_portal_memberships')
        or (n.nspname = 'public' and p.proname = 'project_portal_memberships_available')
      order by n.nspname, p.proname`)).rows;
    assert.equal(rows.length, 3);
    for (const row of rows) {
      assert.equal(row.definer, row.schema === 'portalink_private');
      assert.deepEqual(row.config, ['search_path=""']);
      assert.equal(row.authenticated, true);
      assert.equal(row.anon, false);
      assert.equal(row.service, false);
      assert.equal(row.public, false);
      if (row.name === 'project_portal_memberships_available') assert.equal(row.volatility, 'i');
    }
    assert.deepEqual((await db.query(`select c.relname, c.relrowsecurity as rls,
      has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') as write
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('project_portal_features', 'portal_project_positions') order by c.relname`)).rows,
    [{ relname: 'portal_project_positions', rls: true, write: false }, { relname: 'project_portal_features', rls: true, write: false }]);
  });
});
