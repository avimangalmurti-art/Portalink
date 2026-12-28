// Disposable PostgreSQL only: no network, production credentials or user rows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';

const migrationName = '20261228071626_profile_banner.sql';
const laterFramingMigration = '20261228080304_profile_banner_framing.sql';
const migration = readFileSync(new URL(`../supabase/migrations/${migrationName}`, import.meta.url), 'utf8');
const id = n => `41000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const savedBanner = `https://images.example.test/storage/v1/object/public/avatars/${id(1)}/${id(101)}-banner.webp`;
const replacementBanner = `https://images.example.test/storage/v1/object/public/avatars/${id(1)}/${id(102)}-banner.png`;
const withoutBanner = bundle => bundle ? {
  ...bundle,
  profile: Object.fromEntries(Object.entries(bundle.profile).filter(([key]) => key !== 'banner_url')),
} : null;

test('the complete current schema includes the profile banner migration, owner grant and public projection',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema();
    t.after(() => db.close());
    assert.ok(files.length >= 68, 'Fresh replay includes every current numbered migration');
    assert.ok(files.includes(migrationName), 'The applied banner migration participates in the default replay');
    const account = id(901), profile = id(902), session = id(903);
    await db.query('insert into auth.users(id,email) values($1,$2)', [account, 'current-banner@example.test']);
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [session, account]);
    await db.query(`insert into public.profiles(id,account_id,name,handle) values($1,$2,'Current banner creator','currentbanner')`, [profile, account]);
    assert.deepEqual((await db.query('select banner_url from public.profiles where id=$1', [profile])).rows, [{ banner_url: null }]);
    assert.equal((await db.query("select has_column_privilege('authenticated','public.profiles','banner_url','update') as allowed")).rows[0].allowed, true);
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'authenticated', sub: account, session_id: session, is_anonymous: false })]);
    await db.exec('set role authenticated');
    const banner = `https://images.example.test/storage/v1/object/public/avatars/${account}/${id(904)}-banner.webp`;
    assert.deepEqual((await db.query('update public.profiles set banner_url=$1 where id=$2 returning banner_url', [banner, profile])).rows, [{ banner_url: banner }]);
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'anon' })]);
    await db.exec('set role anon');
    const shared = (await db.query('select public.shared_profile_bundle($1) as bundle', [profile])).rows[0].bundle;
    assert.equal(shared.profile.banner_url, banner);
    assert.equal(shared.profile.id, profile);
    assert.equal('account_id' in shared.profile, false);
    assert.deepEqual((await db.query('update public.profiles set banner_url=null where id=$1 returning id', [profile])).rows, []);
  });

test('profile banner migration preserves the predecessor schema and shared visibility through actual PostgreSQL roles',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema({ excludeMigrations: [migrationName,laterFramingMigration] });
    t.after(() => db.close());
    assert.ok(files.length >= 67, 'Historical coverage includes every predecessor migration');
    assert.equal(files.includes(migrationName), false, 'Only this historical fixture defers the banner migration and its framing successor');
    assert.equal(files.includes(laterFramingMigration),false,'Framing depends on the deferred banner URL column');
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
    const bundle = async profile => scalar('select public.shared_profile_bundle($1)', [profile]);
    const policies = async () => (await db.query(`select schemaname,tablename,policyname,roles,cmd,qual,with_check
      from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname`)).rows;
    const tableAccess = async () => (await db.query(`select n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','storage') and c.relkind in ('r','p') order by n.nspname,c.relname`)).rows;
    const existingColumnAccess = async () => (await db.query(`select a.attname,a.attacl::text
      from pg_attribute a where a.attrelid='public.profiles'::regclass and a.attnum>0 and not a.attisdropped
      and a.attname <> 'banner_url' order by a.attname`)).rows;
    const functions = async () => (await db.query(`select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','portalink_private') and p.proname <> 'shared_profile_bundle' order by signature`)).rows;
    const triggers = async () => (await db.query(`select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition,t.tgenabled
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where not t.tgisinternal and n.nspname in ('public','storage') order by n.nspname,c.relname,t.tgname`)).rows;
    const sharedFunctionAccess = async () => (await db.query(`select p.prosecdef,p.provolatile,p.proconfig,p.proacl::text,
      has_function_privilege('anon',p.oid,'execute') as anonymous,
      has_function_privilege('authenticated',p.oid,'execute') as signed_in
      from pg_proc p where p.oid='public.shared_profile_bundle(uuid)'::regprocedure`)).rows;

    await admin();
    for (let n = 1; n <= 4; n++) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `banner-db-${n}@example.test`]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [id(n + 1000), id(n)]);
      if (n < 4) await db.query(`insert into public.profiles(id,account_id,name,handle,headline,location)
        values($1,$2,$3,$4,'Synthetic banner creator','Example City')`, [id(n + 10), id(n), `Banner creator ${n}`, `bannerdb${n}`]);
    }
    await db.exec(`
      update public.profiles set contact_email='private-contact@example.test',contact_email_public=false,
        show_outgoing_citations=true,show_incoming_citations=true where id='${id(11)}';
      insert into public.portfolio_categories(id,profile_id,label,is_hidden) values
        ('${id(21)}','${id(11)}','Visible banner work',false), ('${id(22)}','${id(11)}','Hidden banner Portal',true),
        ('${id(23)}','${id(12)}','Other creator work',false);
      insert into public.projects(id,profile_id,category_id,title,summary,is_hidden) values
        ('${id(31)}','${id(11)}','${id(21)}','Public banner project','Visible original work',false),
        ('${id(32)}','${id(11)}','${id(21)}','Hidden banner project','Private project metadata',true),
        ('${id(33)}','${id(11)}','${id(22)}','Hidden Portal project','Private Portal metadata',false),
        ('${id(34)}','${id(11)}','${id(21)}','Second public project','Visible newer work',false),
        ('${id(35)}','${id(12)}','${id(23)}','Other public project','Visible cited work',false),
        ('${id(36)}','${id(12)}','${id(23)}','Later hidden citing project','Draft citation',false);
      insert into public.project_attachments(id,project_id,kind,file_name,display_name,mime_type,size_bytes,type_label,storage_path,status,is_cover,metadata) values
        ('banner-owner-image','${id(31)}','image','owner.png','Owner image','image/png',12,'Image','${id(11)}/${id(31)}/owner.png','ready',true,'{"widthPixels":1200,"heightPixels":600,"privateProbe":"do not project"}'),
        ('banner-other-image','${id(35)}','image','other.png','Other image','image/png',12,'Image','${id(12)}/${id(35)}/other.png','ready',true,'{}');
      insert into storage.objects(bucket_id,name,owner_id) values
        ('avatars','${id(1)}/${id(101)}-banner.webp','${id(1)}'),
        ('project-media','${id(11)}/${id(31)}/owner.png','${id(1)}');
    `);
    const ownerImageId = await scalar("select citation_id::text from public.project_attachments where id='banner-owner-image'");
    const otherImageId = await scalar("select citation_id::text from public.project_attachments where id='banner-other-image'");
    await actor('authenticated', 2);
    await db.query(`insert into public.citations(citing_project_id,cited_item_id,cited_creator_id,citing_creator_id,note)
      values($1,$2,$3,$4,'Incoming public citation')`, [id(35), ownerImageId, id(11), id(12)]);
    await db.query(`insert into public.citations(citing_project_id,cited_item_id,cited_creator_id,citing_creator_id,note)
      values($1,$2,$3,$4,'Must remain hidden')`, [id(36), ownerImageId, id(11), id(12)]);
    await actor('authenticated', 1);
    await db.query(`insert into public.citations(citing_project_id,cited_item_id,cited_creator_id,citing_creator_id,note)
      values($1,$2,$3,$4,'Outgoing public citation')`, [id(34), otherImageId, id(12), id(11)]);
    await admin();
    await db.query('update public.projects set is_hidden=true where id=$1', [id(36)]);
    await db.query('update public.profiles set pending_deletion_at=now() where id=$1', [id(13)]);

    const originalProfiles = await rows('public.profiles');
    const retainedTables = ['public.projects', 'public.portfolio_categories', 'public.project_attachments', 'public.citations',
      'public.notifications', 'storage.buckets', 'storage.objects'];
    const retainedRows = Object.fromEntries(await Promise.all(retainedTables.map(async table => [table, await rows(table)])));
    const originalPolicies = await policies(), originalAccess = await tableAccess(), originalFunctions = await functions();
    const originalTriggers = await triggers(), originalSharedAccess = await sharedFunctionAccess();
    const originalColumnAccess = await existingColumnAccess();
    const originalAnonymousTableUpdate = await scalar("select has_table_privilege('anon','public.profiles','update')");
    const originalBundles = {};
    for (const [label, role, n] of [['anonymous', 'anon'], ['owner', 'authenticated', 1], ['other', 'authenticated', 2]]) {
      await actor(role, n);
      originalBundles[label] = await bundle(id(11));
    }
    await actor('anon');
    const pendingDeletionBundle = await bundle(id(13));
    assert.equal(pendingDeletionBundle, null);
    await admin();
    await db.exec(migration);

    await t.test('the nullable text column adds no banner or placeholder to existing and new profiles', async () => {
      const column = (await db.query(`select data_type,is_nullable,column_default from information_schema.columns
        where table_schema='public' and table_name='profiles' and column_name='banner_url'`)).rows[0];
      assert.deepEqual(column, { data_type: 'text', is_nullable: 'YES', column_default: null });
      for (const before of originalProfiles) {
        const after = (await db.query('select to_jsonb(p) as value from public.profiles p where id=$1', [before.value.id])).rows[0].value;
        assert.equal(after.banner_url, null);
        assert.deepEqual(Object.fromEntries(Object.entries(after).filter(([key]) => key !== 'banner_url')), before.value);
      }
      await db.exec('begin');
      try {
        await db.query(`insert into public.profiles(id,account_id,name,handle) values($1,$2,'No banner creator','bannerdb4')`, [id(14), id(4)]);
        assert.equal(await scalar('select banner_url from public.profiles where id=$1', [id(14)]), null);
      } finally {
        await db.exec('rollback');
      }
    });
    await t.test('the proposal preserves all existing policies, grants, triggers, buckets and unrelated functions/data', async () => {
      assert.deepEqual(await policies(), originalPolicies);
      assert.deepEqual(await tableAccess(), originalAccess);
      assert.deepEqual(await functions(), originalFunctions);
      assert.deepEqual(await triggers(), originalTriggers);
      assert.deepEqual(await sharedFunctionAccess(), originalSharedAccess);
      assert.deepEqual(await existingColumnAccess(), originalColumnAccess);
      assert.equal(await scalar("select has_column_privilege('authenticated','public.profiles','banner_url','update')"), true);
      assert.equal(await scalar("select has_column_privilege('anon','public.profiles','banner_url','update')"), originalAnonymousTableUpdate,
        'The proposal neither adds nor removes the pre-existing anonymous table grant; RLS still denies writes');
      for (const table of retainedTables) assert.deepEqual(await rows(table), retainedRows[table], table);
    });
    await t.test('null banners add exactly one field to the prior public bundle for every reader', async () => {
      for (const [label, role, n] of [['anonymous', 'anon'], ['owner', 'authenticated', 1], ['other', 'authenticated', 2]]) {
        await actor(role, n);
        const current = await bundle(id(11));
        assert.equal(current.profile.banner_url, null);
        assert.deepEqual(withoutBanner(current), originalBundles[label]);
      }
      await admin();
    });
    await t.test('the active owner can save and replace the banner without changing other profile fields', async () => {
      const before = (await db.query('select to_jsonb(p) as value from public.profiles p where id=$1', [id(11)])).rows[0].value;
      await actor('authenticated', 1);
      assert.deepEqual((await db.query('update public.profiles set banner_url=$1 where id=$2 returning id,banner_url', [savedBanner, id(11)])).rows,
        [{ id: id(11), banner_url: savedBanner }]);
      assert.equal(await scalar('select banner_url from public.profiles where id=$1', [id(11)]), savedBanner);
      await db.query('update public.profiles set banner_url=$1 where id=$2', [replacementBanner, id(11)]);
      assert.equal(await scalar('select banner_url from public.profiles where id=$1', [id(11)]), replacementBanner);
      await admin();
      const after = (await db.query('select to_jsonb(p) as value from public.profiles p where id=$1', [id(11)])).rows[0].value;
      const stableFields = value => Object.fromEntries(Object.entries(value).filter(([key]) => !['banner_url', 'updated_at'].includes(key)));
      assert.deepEqual(stableFields(after), stableFields(before));
    });
    await t.test('another account and anonymous readers cannot write or clear the saved banner', async () => {
      for (const [role, n] of [['authenticated', 2], ['anon']]) {
        await actor(role, n);
        assert.deepEqual((await db.query('update public.profiles set banner_url=null where id=$1 returning id', [id(11)])).rows, []);
        assert.equal(await scalar('select banner_url from public.profiles where id=$1', [id(11)]), replacementBanner);
      }
      await actor('authenticated', 1);
      await assert.rejects(db.query('update public.profiles set account_id=$1,banner_url=null where id=$2', [id(2), id(11)]), { code: '42501' });
      await admin();
      assert.equal(await scalar('select banner_url from public.profiles where id=$1', [id(11)]), replacementBanner);
    });
    await t.test('the same canonical image is returned to owner, visitor and anonymous readers without private metadata', async () => {
      const snapshots = [];
      for (const [label, role, n] of [['anonymous', 'anon'], ['owner', 'authenticated', 1], ['other', 'authenticated', 2]]) {
        await actor(role, n);
        const current = await bundle(id(11));
        assert.equal(current.profile.banner_url, replacementBanner);
        assert.deepEqual(withoutBanner(current), originalBundles[label]);
        assert.equal(current.profile.contact_email_public, false);
        assert.equal(current.profile.contact_email, null);
        for (const privateField of ['account_id', 'pending_deletion_at', 'created_at', 'updated_at']) assert.equal(privateField in current.profile, false);
        assert.deepEqual(current.projects.map(project => project.id).sort(), [id(31), id(34)]);
        assert.equal(current.categories.some(portal => portal.id === id(22)), false);
        assert.deepEqual(current.citations.map(citation => citation.note).sort(), ['Incoming public citation', 'Outgoing public citation']);
        assert.equal(current.attachments.some(attachment => attachment.metadata.privateProbe), false);
        snapshots.push(current);
      }
      assert.deepEqual(snapshots[0], snapshots[1]);
      assert.deepEqual(snapshots[0], snapshots[2]);
      await actor('anon');
      assert.equal(await bundle(id(13)), null, 'A new public banner field does not remove the pending-deletion fence');
      await admin();
    });
    await t.test('existing public-contact and citation presentation switches still control the shared projection', async () => {
      await actor('authenticated', 1);
      await db.query("update public.profiles set contact_email='public-contact@example.test',contact_email_public=true,show_outgoing_citations=false where id=$1", [id(11)]);
      await actor('anon');
      const current = await bundle(id(11));
      assert.equal(current.profile.banner_url, replacementBanner);
      assert.equal(current.profile.contact_email, 'public-contact@example.test');
      assert.deepEqual(current.citations.map(citation => citation.direction), ['incoming']);
      await actor('authenticated', 1);
      await db.query('update public.profiles set contact_email_public=false,show_outgoing_citations=true where id=$1', [id(11)]);
      await admin();
    });
    await t.test('the existing image bucket remains owner-scoped without a new upload policy', async () => {
      const ownPath = `${id(1)}/${id(103)}-banner.gif`;
      await actor('authenticated', 1);
      await db.query('insert into storage.objects(bucket_id,name,owner_id) values($1,$2,$3)', ['avatars', ownPath, id(1)]);
      await assert.rejects(db.query('insert into storage.objects(bucket_id,name,owner_id) values($1,$2,$3)',
        ['avatars', `${id(2)}/${id(104)}-banner.webp`, id(1)]), { code: '42501' });
      await actor('authenticated', 2);
      assert.deepEqual((await db.query('update storage.objects set name=$1 where bucket_id=$2 and name=$3 returning id',
        [`${id(2)}/${id(103)}-banner.gif`, 'avatars', ownPath])).rows, []);
      await actor('anon');
      await assert.rejects(db.query('insert into storage.objects(bucket_id,name,owner_id) values($1,$2,$3)',
        ['avatars', `${id(1)}/${id(105)}-banner.png`, id(1)]), { code: '42501' });
      await admin();
      assert.deepEqual(await policies(), originalPolicies);
      assert.deepEqual(await rows('storage.buckets'), retainedRows['storage.buckets']);
    });
    await t.test('owner removal clears the canonical banner on both read paths and leaves unrelated fields intact', async () => {
      await actor('authenticated', 1);
      await db.query('update public.profiles set banner_url=null where id=$1', [id(11)]);
      assert.equal(await scalar('select banner_url from public.profiles where id=$1', [id(11)]), null);
      const owner = await bundle(id(11));
      await actor('anon');
      const shared = await bundle(id(11));
      assert.equal(owner.profile.banner_url, null);
      assert.equal(shared.profile.banner_url, null);
      assert.deepEqual(owner, shared);
      assert.deepEqual(withoutBanner(shared), originalBundles.anonymous);
      await admin();
    });
    await t.test('reapplying the proposal preserves saved banners, data and the original function permissions', async () => {
      await actor('authenticated', 1);
      await db.query('update public.profiles set banner_url=$1 where id=$2', [savedBanner, id(11)]);
      await admin();
      const before = Object.fromEntries(await Promise.all(['public.profiles', ...retainedTables].map(async table => [table, await rows(table)])));
      await db.exec(migration);
      for (const [table, original] of Object.entries(before)) assert.deepEqual(await rows(table), original, table);
      assert.deepEqual(await sharedFunctionAccess(), originalSharedAccess);
      assert.deepEqual(await policies(), originalPolicies);
      assert.deepEqual(await tableAccess(), originalAccess);
      assert.deepEqual(await existingColumnAccess(), originalColumnAccess);
      assert.deepEqual(await functions(), originalFunctions);
      await actor('anon');
      assert.equal((await bundle(id(11))).profile.banner_url, savedBanner);
    });
  });
