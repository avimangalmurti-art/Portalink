// Disposable PostgreSQL only: no production credentials, network or real rows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';

const migrationName = '20261228080304_profile_banner_framing.sql';
const proposal = readFileSync(new URL(`../supabase/migrations/${migrationName}`, import.meta.url), 'utf8');
const id = n => `51000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const banner = n => `https://images.example.test/storage/v1/object/public/avatars/${id(1)}/${id(n)}-banner.webp`;
const originalBanner = banner(101), replacementBanner = banner(102);
const frame = (sourceUrl = originalBanner, patch = {}) => ({ sourceUrl, x: 0.2, y: 0.8, zoom: 1.75, ...patch });
const withoutFrame = bundle => bundle ? {
  ...bundle,
  profile: Object.fromEntries(Object.entries(bundle.profile).filter(([key]) => key !== 'banner_framing')),
} : null;

test('the complete current schema supports source-bound banner framing through owner and anonymous roles',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema();
    t.after(() => db.close());
    assert.ok(files.length >= 69, 'Fresh replay includes every current numbered migration');
    assert.ok(files.includes(migrationName), 'The approved framing migration participates in the default replay');
    const account = id(901), profile = id(902), session = id(903);
    await db.query('insert into auth.users(id,email) values($1,$2)', [account,'current-banner-framing@example.test']);
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [session,account]);
    await db.query(`insert into public.profiles(id,account_id,name,handle,banner_url) values($1,$2,'Current framed creator','currentframedcreator',$3)`,
      [profile,account,originalBanner]);
    assert.equal((await db.query('select banner_framing from public.profiles where id=$1',[profile])).rows[0].banner_framing,null);
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({role:'authenticated',sub:account,session_id:session,is_anonymous:false})]);
    await db.exec('set role authenticated');
    const position=frame(originalBanner,{x:0,y:1,zoom:3});
    assert.deepEqual((await db.query('update public.profiles set banner_framing=$1::jsonb where id=$2 returning banner_framing',
      [JSON.stringify(position),profile])).rows,[{banner_framing:position}]);
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({role:'anon'})]);
    await db.exec('set role anon');
    const bundle=(await db.query('select public.shared_profile_bundle($1) as bundle',[profile])).rows[0].bundle;
    assert.deepEqual(bundle.profile.banner_framing,position);assert.equal(bundle.profile.banner_url,originalBanner);
    assert.deepEqual((await db.query('update public.profiles set banner_framing=null where id=$1 returning id',[profile])).rows,[]);
  });

test('profile banner framing preserves the predecessor schema and source-bound public presentation through actual PostgreSQL roles',
  { skip: !pgliteModulePath, timeout: 120000 }, async t => {
    const { db, files } = await replaySupabaseSchema({ excludeMigrations:[migrationName] });
    t.after(() => db.close());
    assert.ok(files.length >= 68, 'Every existing numbered migration precedes this proposal');
    assert.equal(files.includes(migrationName),false,'Only this historical before/after fixture defers the framing migration');
    const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    const admin = async () => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: 'service_role' })]);
      await db.exec("select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claim.role','service_role',false)");
    };
    const actor = async (role, n) => {
      await admin();
      await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role,
        ...(n ? { sub: id(n), session_id: id(n + 1000), is_anonymous: false } : {}),
      })]);
      await db.query("select set_config('request.jwt.claim.role',$1,false)", [role]);
      await db.exec(`set role ${role}`);
    };
    const rows = async table => (await db.query(`select to_jsonb(item) as value from ${table} item order by to_jsonb(item)::text`)).rows;
    const bundle = async profile => scalar('select public.shared_profile_bundle($1)', [profile]);
    const policies = async () => (await db.query(`select schemaname,tablename,policyname,roles,cmd,qual,with_check
      from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname`)).rows;
    const tableAccess = async () => (await db.query(`select n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','storage') and c.relkind in ('r','p') order by n.nspname,c.relname`)).rows;
    const priorColumnAccess = async () => (await db.query(`select attname,attacl::text from pg_attribute
      where attrelid='public.profiles'::regclass and attnum>0 and not attisdropped and attname<>'banner_framing' order by attname`)).rows;
    const functions = async () => (await db.query(`select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition,p.proacl::text
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','portalink_private') and p.prokind='f'
        and p.proname not in ('shared_profile_bundle','clear_replaced_profile_banner_framing') order by signature`)).rows;
    const triggers = async () => (await db.query(`select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition,t.tgenabled
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where not t.tgisinternal and n.nspname in ('public','storage') and t.tgname<>'profiles_clear_replaced_banner_framing'
      order by n.nspname,c.relname,t.tgname`)).rows;
    const priorConstraints = async () => (await db.query(`select conname,pg_get_constraintdef(oid) as definition,convalidated
      from pg_constraint where conrelid='public.profiles'::regclass and conname<>'profiles_banner_framing_valid' order by conname`)).rows;
    const sharedAccess = async () => (await db.query(`select prosecdef,provolatile,proconfig,proacl::text,
      has_function_privilege('anon',oid,'execute') as anonymous,has_function_privilege('authenticated',oid,'execute') as signed_in
      from pg_proc where oid='public.shared_profile_bundle(uuid)'::regprocedure`)).rows;
    const sharedBody = async () => scalar("select prosrc from pg_proc where oid='public.shared_profile_bundle(uuid)'::regprocedure");
    const setFrame = async value => db.query('update public.profiles set banner_framing=$1::jsonb where id=$2 returning banner_framing',
      [value === null ? null : JSON.stringify(value), id(11)]);

    await admin();
    for (let n = 1; n <= 4; n++) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `framing-db-${n}@example.test`]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [id(n + 1000), id(n)]);
      if (n < 4) await db.query(`insert into public.profiles(id,account_id,name,handle,headline,location,banner_url)
        values($1,$2,$3,$4,'Synthetic framing creator','Example City',$5)`,
      [id(n + 10), id(n), `Framing creator ${n}`, `framingdb${n}`, n === 1 ? originalBanner : null]);
    }
    await db.exec(`
      update public.profiles set contact_email='private-contact@example.test',contact_email_public=false,
        show_outgoing_citations=true,show_incoming_citations=true where id='${id(11)}';
      insert into public.portfolio_categories(id,profile_id,label,is_hidden) values
        ('${id(21)}','${id(11)}','Visible framing work',false), ('${id(22)}','${id(11)}','Hidden framing Portal',true),
        ('${id(23)}','${id(12)}','Other creator work',false);
      insert into public.projects(id,profile_id,category_id,title,summary,is_hidden) values
        ('${id(31)}','${id(11)}','${id(21)}','Public framing project','Visible original work',false),
        ('${id(32)}','${id(11)}','${id(21)}','Hidden framing project','Private project metadata',true),
        ('${id(33)}','${id(11)}','${id(22)}','Hidden Portal project','Private Portal metadata',false),
        ('${id(34)}','${id(11)}','${id(21)}','Second public project','Visible newer work',false),
        ('${id(35)}','${id(12)}','${id(23)}','Other public project','Visible cited work',false),
        ('${id(36)}','${id(12)}','${id(23)}','Later hidden citing project','Draft citation',false);
      insert into public.project_attachments(id,project_id,kind,file_name,display_name,mime_type,size_bytes,type_label,storage_path,status,is_cover,metadata) values
        ('framing-owner-image','${id(31)}','image','owner.png','Owner image','image/png',12,'Image','${id(11)}/${id(31)}/owner.png','ready',true,'{"widthPixels":1600,"heightPixels":400,"privateProbe":"do not project"}'),
        ('framing-other-image','${id(35)}','image','other.png','Other image','image/png',12,'Image','${id(12)}/${id(35)}/other.png','ready',true,'{}');
      insert into storage.objects(bucket_id,name,owner_id) values
        ('avatars','${id(1)}/${id(101)}-banner.webp','${id(1)}'),
        ('project-media','${id(11)}/${id(31)}/owner.png','${id(1)}');
    `);
    const ownerImageId = await scalar("select citation_id::text from public.project_attachments where id='framing-owner-image'");
    const otherImageId = await scalar("select citation_id::text from public.project_attachments where id='framing-other-image'");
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
    const retainedTables = ['public.projects','public.portfolio_categories','public.project_attachments','public.citations',
      'public.notifications','storage.buckets','storage.objects'];
    const retainedRows = Object.fromEntries(await Promise.all(retainedTables.map(async table => [table, await rows(table)])));
    const originalPolicies = await policies(), originalAccess = await tableAccess(), originalFunctions = await functions();
    const originalTriggers = await triggers(), originalConstraints = await priorConstraints();
    const originalColumnAccess = await priorColumnAccess(), originalSharedAccess = await sharedAccess(), originalBody = await sharedBody();
    const originalAnonUpdate = await scalar("select has_table_privilege('anon','public.profiles','update')");
    const originalBundles = {};
    for (const [label, role, n] of [['anonymous','anon'],['owner','authenticated',1],['visitor','authenticated',2]]) {
      await actor(role, n); originalBundles[label] = await bundle(id(11));
    }
    await admin();
    await db.exec(proposal);

    await t.test('the new nullable JSONB field does not change existing banners or other rows', async () => {
      assert.deepEqual((await db.query(`select data_type,is_nullable,column_default from information_schema.columns
        where table_schema='public' and table_name='profiles' and column_name='banner_framing'`)).rows,
      [{ data_type: 'jsonb', is_nullable: 'YES', column_default: null }]);
      for (const before of originalProfiles) {
        const after = await scalar('select to_jsonb(p) from public.profiles p where id=$1', [before.value.id]);
        assert.equal(after.banner_framing, null);
        assert.deepEqual(Object.fromEntries(Object.entries(after).filter(([key]) => key !== 'banner_framing')), before.value);
      }
      for (const table of retainedTables) assert.deepEqual(await rows(table), retainedRows[table], table);
      await db.exec('begin');
      try {
        await db.query(`insert into public.profiles(id,account_id,name,handle) values($1,$2,'No framing creator','framingdb4')`, [id(14), id(4)]);
        assert.equal(await scalar('select banner_framing from public.profiles where id=$1', [id(14)]), null);
      } finally { await db.exec('rollback'); }
    });

    await t.test('existing access rules/functions/storage stay intact and the compatibility helper is not callable', async () => {
      assert.deepEqual(await policies(), originalPolicies); assert.deepEqual(await tableAccess(), originalAccess);
      assert.deepEqual(await priorColumnAccess(), originalColumnAccess); assert.deepEqual(await functions(), originalFunctions);
      assert.deepEqual(await triggers(), originalTriggers); assert.deepEqual(await priorConstraints(), originalConstraints);
      assert.deepEqual(await sharedAccess(), originalSharedAccess);
      assert.equal(await scalar("select has_column_privilege('authenticated','public.profiles','banner_framing','update')"), true);
      assert.equal(await scalar("select has_column_privilege('anon','public.profiles','banner_framing','update')"), originalAnonUpdate,
        'Preserve the old table grant; anonymous denial remains enforced by RLS');
      const helper = (await db.query(`select prosecdef,proconfig,
        has_function_privilege('anon',oid,'execute') as anonymous,
        has_function_privilege('authenticated',oid,'execute') as signed_in,
        has_function_privilege('service_role',oid,'execute') as service
        from pg_proc where oid='portalink_private.clear_replaced_profile_banner_framing()'::regprocedure`)).rows[0];
      assert.equal(helper.prosecdef, false);
      assert.deepEqual(helper.proconfig, ['search_path=pg_catalog']);
      assert.deepEqual([helper.anonymous,helper.signed_in,helper.service], [false,false,false]);
      assert.equal(await scalar("select count(*)::int from pg_trigger where tgname='profiles_clear_replaced_banner_framing' and tgenabled='O'"), 1);
      assert.equal(await scalar("select count(*)::int from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_banner_framing_valid' and convalidated"), 1);
    });

    await t.test('the shared reader adds only framing while retaining its exact body, access and privacy', async () => {
      const body = await sharedBody();
      const addedPair = ",'banner_framing',u.banner_framing";
      assert.equal(body.split(addedPair).length, 2, 'Only one new shared profile field');
      assert.equal(body.replace(addedPair, '').replaceAll('\r\n', '\n'), originalBody.replaceAll('\r\n', '\n'));
      for (const [label, role, n] of [['anonymous','anon'],['owner','authenticated',1],['visitor','authenticated',2]]) {
        await actor(role,n);const current = await bundle(id(11));
        assert.equal(current.profile.banner_framing,null);
        assert.deepEqual(withoutFrame(current), originalBundles[label]);
      }
      await admin();
    });

    await t.test('the owner can save/reopen the full inclusive bounds without uploading or rewriting the image', async () => {
      const before = await scalar('select to_jsonb(p) from public.profiles p where id=$1', [id(11)]);
      await actor('authenticated',1);
      for (const position of [frame(originalBanner,{x:0,y:1,zoom:1}),frame(originalBanner,{x:1,y:0,zoom:3}),frame()]) {
        assert.deepEqual((await setFrame(position)).rows, [{ banner_framing:position }]);
        assert.equal(await scalar('select banner_url from public.profiles where id=$1',[id(11)]), originalBanner);
      }
      await admin();
      const after = await scalar('select to_jsonb(p) from public.profiles p where id=$1',[id(11)]);
      const unchanged = value => Object.fromEntries(Object.entries(value).filter(([key])=>!['banner_framing','updated_at'].includes(key)));
      assert.deepEqual(unchanged(after),unchanged(before));
      assert.deepEqual(await rows('storage.objects'),retainedRows['storage.objects']);
    });

    await t.test('malformed, partial, extra-key, nonnumeric and out-of-range framing is rejected atomically', async () => {
      const invalid = [true,false,[],'position',frame(originalBanner,{sourceUrl:null}),frame(originalBanner,{sourceUrl:1}),
        frame(originalBanner,{sourceUrl:''}),frame(replacementBanner),frame(originalBanner,{x:'0.2'}),frame(originalBanner,{y:null}),
        frame(originalBanner,{zoom:'2'}),frame(originalBanner,{x:-0.001}),frame(originalBanner,{x:1.001}),
        frame(originalBanner,{y:-0.001}),frame(originalBanner,{y:1.001}),frame(originalBanner,{zoom:0.999}),
        frame(originalBanner,{zoom:3.001}),frame(originalBanner,{probe:'not allowed'}),frame(originalBanner,{x:{value:0.2}})];
      for(const key of ['sourceUrl','x','y','zoom']){const value=frame();delete value[key];invalid.push(value);}
      await actor('authenticated',1);
      const saved = await scalar('select banner_framing from public.profiles where id=$1',[id(11)]);
      for(const value of invalid) {
        await assert.rejects(setFrame(value),{code:'23514'},JSON.stringify(value));
        assert.deepEqual(await scalar('select banner_framing from public.profiles where id=$1',[id(11)]),saved);
      }
      await assert.rejects(db.query('update public.profiles set banner_framing=$1::jsonb where id=$2',['null',id(11)]),{code:'23514'});
      await actor('authenticated',2);
      await assert.rejects(db.query('update public.profiles set banner_framing=$1::jsonb where id=$2',[JSON.stringify(frame()),id(12)]),{code:'23514'},
        'A profile without a banner cannot acquire source-less framing');
      await admin();
    });

    await t.test('anonymous and other accounts cannot change/clear the frame or reassign ownership', async () => {
      for(const [role,n]of[['anon'],['authenticated',2]]) {
        await actor(role,n);
        assert.deepEqual((await db.query('update public.profiles set banner_framing=null where id=$1 returning id',[id(11)])).rows,[]);
        assert.deepEqual(await scalar('select banner_framing from public.profiles where id=$1',[id(11)]),frame());
      }
      await actor('authenticated',1);
      await assert.rejects(db.query('update public.profiles set account_id=$1,banner_framing=null where id=$2',[id(2),id(11)]),{code:'42501'});
      await admin();
    });

    await t.test('all readers receive identical source-bound framing and the existing public filters still apply', async () => {
      const snapshots=[];
      for(const[label,role,n]of[['anonymous','anon'],['owner','authenticated',1],['visitor','authenticated',2]]) {
        await actor(role,n);const current=await bundle(id(11));
        assert.deepEqual(current.profile.banner_framing,frame());assert.equal(current.profile.banner_url,originalBanner);
        assert.deepEqual(withoutFrame(current),originalBundles[label]);
        assert.equal(current.profile.contact_email,null);assert.equal(current.profile.contact_email_public,false);
        for(const key of ['account_id','pending_deletion_at','created_at','updated_at'])assert.equal(key in current.profile,false);
        assert.deepEqual(current.projects.map(p=>p.id).sort(),[id(31),id(34)]);
        assert.equal(current.categories.some(c=>c.id===id(22)),false);
        assert.deepEqual(current.citations.map(c=>c.note).sort(),['Incoming public citation','Outgoing public citation']);
        assert.equal(current.attachments.some(a=>a.metadata.privateProbe),false);
        snapshots.push(current);
      }
      assert.deepEqual(snapshots[0],snapshots[1]);assert.deepEqual(snapshots[0],snapshots[2]);
      await actor('anon');assert.equal(await bundle(id(13)),null);
      await actor('authenticated',1);
      await db.query("update public.profiles set contact_email='public-contact@example.test',contact_email_public=true,show_outgoing_citations=false where id=$1",[id(11)]);
      await actor('anon');const changed=await bundle(id(11));
      assert.equal(changed.profile.contact_email,'public-contact@example.test');
      assert.deepEqual(changed.citations.map(c=>c.direction),['incoming']);
      await actor('authenticated',1);
      await db.query('update public.profiles set contact_email_public=false,show_outgoing_citations=true where id=$1',[id(11)]);
      await admin();
    });

    await t.test('legacy URL replacement and removal clear an unchanged old frame', async () => {
      await actor('authenticated',1);
      await db.query('update public.profiles set banner_url=$1 where id=$2',[replacementBanner,id(11)]);
      assert.equal(await scalar('select banner_framing from public.profiles where id=$1',[id(11)]),null);
      await setFrame(frame(replacementBanner));
      await db.query('update public.profiles set banner_url=null where id=$1',[id(11)]);
      assert.equal(await scalar('select banner_framing from public.profiles where id=$1',[id(11)]),null);
      await actor('anon');const current=await bundle(id(11));
      assert.equal(current.profile.banner_url,null);assert.equal(current.profile.banner_framing,null);
      await admin();
    });

    await t.test('atomic new-image framing remains intact even when its coordinates equal the old frame', async () => {
      await actor('authenticated',1);
      await db.query('update public.profiles set banner_url=$1,banner_framing=$2::jsonb where id=$3',[originalBanner,JSON.stringify(frame()),id(11)]);
      await db.query('update public.profiles set banner_url=$1,banner_framing=$2::jsonb where id=$3',[replacementBanner,JSON.stringify(frame(replacementBanner)),id(11)]);
      assert.deepEqual(await scalar('select banner_framing from public.profiles where id=$1',[id(11)]),frame(replacementBanner));
      const mismatched=frame(originalBanner,{x:0.3});
      await assert.rejects(setFrame(mismatched),{code:'23514'});
      await admin();
    });

    await t.test('a stale source compare-and-set cannot frame a replacement image', async () => {
      await actor('authenticated',1);
      const changed=await db.query('update public.profiles set banner_framing=$1::jsonb where id=$2 and banner_url=$3 returning id',
        [JSON.stringify(frame()),id(11),originalBanner]);
      assert.deepEqual(changed.rows,[]);
      assert.equal(await scalar('select banner_url from public.profiles where id=$1',[id(11)]),replacementBanner);
      assert.deepEqual(await scalar('select banner_framing from public.profiles where id=$1',[id(11)]),frame(replacementBanner));
      await admin();
    });

    await t.test('reset uses SQL null and unrelated profile edits retain the original frame', async () => {
      await actor('authenticated',1);
      await db.query("update public.profiles set name='Edited framing creator' where id=$1",[id(11)]);
      assert.deepEqual(await scalar('select banner_framing from public.profiles where id=$1',[id(11)]),frame(replacementBanner));
      await setFrame(null);
      assert.equal(await scalar('select banner_url from public.profiles where id=$1',[id(11)]),replacementBanner);
      await actor('anon');assert.equal((await bundle(id(11))).profile.banner_framing,null);
      await admin();
    });

    await t.test('idempotent reapplication preserves saved framing, image revisions and existing access', async () => {
      await actor('authenticated',1);await setFrame(frame(replacementBanner));await admin();
      const before=Object.fromEntries(await Promise.all(['public.profiles',...retainedTables].map(async table=>[table,await rows(table)])));
      await db.exec(proposal);
      for(const[table,value]of Object.entries(before))assert.deepEqual(await rows(table),value,table);
      assert.deepEqual(await policies(),originalPolicies);assert.deepEqual(await tableAccess(),originalAccess);
      assert.deepEqual(await priorColumnAccess(),originalColumnAccess);assert.deepEqual(await functions(),originalFunctions);
      assert.deepEqual(await triggers(),originalTriggers);assert.deepEqual(await sharedAccess(),originalSharedAccess);
      await actor('anon');assert.deepEqual((await bundle(id(11))).profile.banner_framing,frame(replacementBanner));
    });
  });
