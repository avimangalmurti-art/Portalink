// Disposable actual-role PostgreSQL; never a hosted database or real media.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';
const migrationName = '20261228193446_whole_project_citations.sql';
const migration = readFileSync(new URL(`../supabase/migrations/${migrationName}`, import.meta.url), 'utf8');
const changed = new Set(['citation_target','resolve_citation_item','validate_citation_insert','public_cited_in','public_profile_citations','notify_visible_citation']);
const id = n => `92000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const target = n => `project:${id(n)}`;
async function setup(db) {
  const scalar = async (sql,args=[]) => Object.values((await db.query(sql,args)).rows[0])[0];
  const admin = async () => { await db.exec('reset role'); await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({role:'service_role'})]);
    await db.exec("select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claim.role','service_role',false)"); };
  const actor = async (n,extra={}) => { await admin(); await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{role:'authenticated',sub:id(n),session_id:id(n+1000),is_anonymous:false,...extra}:{role:'anon'})]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[n?id(n):'']); await db.query("select set_config('request.jwt.claim.role',$1,false)",[n?'authenticated':'anon']); await db.exec(`set role ${n?'authenticated':'anon'}`); };
  await admin();
  for(const n of [1,2,3]) {
    await db.query('insert into auth.users(id,email) values($1,$2)',[id(n),`project-citation-${n}@example.test`]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[id(n+1000),id(n)]);
    await db.query('insert into public.profiles(id,account_id,name,handle) values($1,$2,$3,$4)',[id(n+10),id(n),`Creator ${n}`,`projectcite${n}`]);
    await db.query("insert into public.portfolio_categories(id,profile_id,label) values($1,$2,'Projects')",[id(n+20),id(n+10)]);
    await db.query('insert into public.projects(id,profile_id,category_id,title,summary,made_on) values($1,$2,$3,$4,$5,$6)',[id(n+30),id(n+10),id(n+20),`Work ${n}`,'Full original description. '.repeat(90),'2020-03-04']);
  }
  await db.query("insert into public.projects(id,profile_id,category_id,title,summary,is_hidden) values($1,$2,$3,'Unpublished citing work','Private draft',true)",[id(34),id(12),id(22)]);
  await db.query("insert into public.projects(id,profile_id,category_id,title,summary) values($1,$2,$3,'No media project','A whole project without an image or page')",[id(35),id(11),id(21)]);
  await db.query("insert into public.project_attachments(id,project_id,kind,file_name,display_name,mime_type,size_bytes,type_label,storage_path,status,is_cover,metadata) values('cite-image',$1,'image','image.png','Image','image/png',12,'Image',$2,'ready',true,'{}')",[id(31),`${id(11)}/${id(31)}/image.png`]);
  await db.query("insert into public.project_attachments(id,project_id,kind,file_name,display_name,mime_type,size_bytes,type_label,storage_path,status,is_cover,metadata) values('cite-doc',$1,'document','report.pdf','Report','application/pdf',12,'PDF',$2,'ready',false,$3)",[id(31),`${id(11)}/${id(31)}/report.pdf`,{pageCount:2,renderedPages:[{withinDocumentIndex:1,storagePath:'safe/page1.webp'}]}]);
  const imageId=await scalar("select citation_id::text from public.project_attachments where id='cite-image'");
  const pageId=await scalar("select id::text from public.project_pages where attachment_id='cite-doc' and source_page_number=1");
  return {db,scalar,admin,actor,imageId,pageId,
    insert:(project,item,source='app')=>scalar('insert into public.citations(citing_project_id,cited_item_id,citing_creator_id,cited_creator_id,source) values($1,$2,$3,$4,$5) returning id',[id(project),item,id(999),id(998),source]),
    resolve:(item,citable=false)=>scalar('select public.resolve_citation_item($1,$2)',[item,citable]),
    projectId:n=>scalar('select public.resolve_public_project_id($1)',[id(n)]),
    citedIn:item=>scalar('select public.public_cited_in($1)',[item]),
    profile:n=>scalar('select public.public_profile_citations($1)',[id(n)]),
  };
}
test('project migration preserves predecessor data, media output, grants, RLS and unrelated functions',
  {skip:!pgliteModulePath,timeout:120000},async t=>{
    const{db,files}=await replaySupabaseSchema({excludeMigrations:[migrationName]});t.after(()=>db.close());assert.ok(files.length>=71);assert.equal(files.includes(migrationName),false);
    const h=await setup(db);await h.actor(2);await h.insert(32,h.imageId);await h.insert(32,h.pageId);await h.actor(null);
    const oldImage=await h.resolve(h.imageId),oldPage=await h.resolve(h.pageId),oldCited=await h.citedIn(h.imageId),oldEvents=await h.profile(11);await h.admin();
    const data=async()=>{const tables=(await db.query("select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','storage','auth','deletion_private') and c.relkind='r' order by n.nspname,c.relname")).rows;
      return Promise.all(tables.map(async({nspname,relname})=>({table:`${nspname}.${relname}`,rows:(await db.query(`select to_jsonb(item) as item from ${nspname}.${relname} item order by to_jsonb(item)::text`)).rows})));};
    const access=async()=>(await db.query("select n.nspname,c.relname,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','storage') and c.relkind='r' order by n.nspname,c.relname")).rows;
    const policies=async()=>(await db.query("select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname")).rows;
    const functions=async()=>(await db.query("select p.oid::regprocedure::text as signature,p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text,p.prosecdef,p.provolatile,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' order by signature")).rows;
    const beforeData=await data(),beforeAccess=await access(),beforePolicies=await policies(),beforeFunctions=await functions();await db.exec(migration);
    assert.deepEqual(await data(),beforeData,'No existing content, citation, notification or Storage row changes');assert.deepEqual(await access(),beforeAccess);assert.deepEqual(await policies(),beforePolicies);
    const after=await functions();for(const old of beforeFunctions){const current=after.find(item=>item.signature===old.signature);assert.ok(current);assert.deepEqual({...current,definition:undefined},{...old,definition:undefined});if(!changed.has(old.proname))assert.equal(current.definition,old.definition);}
    await h.actor(null);assert.deepEqual(await h.resolve(h.imageId),oldImage);assert.deepEqual(await h.resolve(h.pageId),oldPage);assert.deepEqual(await h.citedIn(h.imageId),oldCited);assert.deepEqual(await h.profile(11),oldEvents);
    await assert.rejects(db.query('select * from public.citation_target($1)',[target(31)]),/permission denied/);
    for(const role of ['anon','authenticated'])assert.equal(await h.scalar("select has_function_privilege($1,'public.resolve_public_project_id(uuid)','execute')",[role]),true);
    assert.equal(await h.scalar("select has_function_privilege('service_role','public.resolve_public_project_id(uuid)','execute')"),false);
  });
test('complete schema supports project attribution and privacy through actual PostgreSQL roles',
  {skip:!pgliteModulePath,timeout:120000},async t=>{
    const{db,files}=await replaySupabaseSchema();t.after(()=>db.close());assert.ok(files.length>=72);assert.ok(files.includes(migrationName));const h=await setup(db);
    await t.test('whole-project metadata is public without media and does not grant AI opt-in',async()=>{
      for(const actor of [null,1,2,3]){await h.actor(actor);assert.equal(await h.projectId(31),target(31));assert.equal(await h.projectId(35),target(35));const item=await h.resolve(target(31));
        assert.equal(item.id,target(31));assert.equal(item.kind,'project');for(const key of ['attachmentId','number','storagePath','coverThumbnail'])assert.equal(item[key],null);
        assert.equal(item.projectId,id(31));assert.equal(item.creatorId,id(11));assert.equal(item.creator,'Creator 1');assert.equal(item.categoryId,id(21));assert.equal(item.madeOn,'2020-03-04');assert.equal(item.projectSummary,'Full original description. '.repeat(90));assert.equal(item.citable,false);assert.equal(await h.resolve(target(31),true),null);
        for(const invalid of ['project:invalid',target(999),id(31),'project:'])assert.equal(await h.resolve(invalid),null);}
      await h.admin();await db.query('update public.projects set citation_permitted=true where id=$1',[id(31)]);await h.actor(null);assert.equal((await h.resolve(target(31),true)).id,target(31));await h.admin();await db.query('update public.projects set citation_permitted=false where id=$1',[id(31)]);
    });let citation;
    await t.test('human attribution derives creators, deduplicates, protects notes and rejects self/foreign/nonhuman writes',async()=>{
      await h.actor(2);citation=await h.insert(32,target(31));const saved=await h.scalar('select to_jsonb(c) from public.citations c where id=$1',[citation]);assert.equal(saved.citing_creator_id,id(12));assert.equal(saved.cited_creator_id,id(11));await assert.rejects(h.insert(32,target(31)),/unique/);
      await db.query('update public.citations set note=$1 where id=$2',['x'.repeat(140),citation]);await assert.rejects(db.query('update public.citations set note=$1 where id=$2',['x'.repeat(141),citation]),/check/);await assert.rejects(db.query('update public.citations set cited_item_id=$1 where id=$2',[target(35),citation]),/permission denied/);
      await h.actor(3);assert.equal((await db.query('delete from public.citations where id=$1 returning id',[citation])).rows.length,0);assert.equal((await db.query("update public.citations set note='Foreign' where id=$1 returning id",[citation])).rows.length,0);await assert.rejects(h.insert(32,target(35)),/unavailable/);
      await h.actor(1);await assert.rejects(h.insert(35,target(31)),/unavailable/);await h.actor(2);await assert.rejects(h.insert(32,target(35),'external'),/unavailable/);await h.actor(2,{is_anonymous:true});await assert.rejects(h.insert(32,target(35)),/unavailable/);await h.actor(null);await assert.rejects(h.insert(32,target(35)),/permission denied/);
    });
    await t.test('public lists and one notification use whole-project attribution text',async()=>{
      await h.actor(null);assert.equal((await h.citedIn(target(31))).length,1);for(const[n,direction]of [[11,'incoming'],[12,'outgoing']]){const event=(await h.profile(n)).find(item=>item.item_id===target(31));assert.equal(event.label,'project');assert.equal(event.direction,direction);}
      await h.admin();const notice=await h.scalar('select to_jsonb(n) from public.notifications n where citation_id=$1',[citation]);assert.equal(notice.body,'Creator 2 cited "Work 1" in "Work 2".');assert.equal(notice.kind,'citation');assert.equal(notice.account_id,id(1));assert.equal(notice.target_path,`/p/${id(12)}/c/${id(22)}/${id(32)}`);
    });
    await t.test('hidden/deleting/unknown work and inactive sessions reveal nothing, including to its owner',async()=>{
      for(const[table,n,field]of [['projects',31,'is_hidden'],['portfolio_categories',21,'is_hidden'],['projects',31,'pending_deletion_at'],['profiles',11,'pending_deletion_at'],['portfolio_categories',21,'pending_deletion_at']]){
        await h.admin();await db.query(`update public.${table} set ${field}=${field==='is_hidden'?'true':'now()'} where id=$1`,[id(n)]);for(const actor of [null,1,2]){await h.actor(actor);assert.equal(await h.projectId(31),null);assert.equal(await h.resolve(target(31)),null);}await h.admin();await db.query(`update public.${table} set ${field}=${field==='is_hidden'?'false':'null'} where id=$1`,[id(n)]);}
      await h.admin();const job=await h.scalar('insert into deletion_private.jobs(account_id,profile_id) values($1,$2) returning id',[id(1),id(11)]);await h.actor(2);assert.equal(await h.projectId(31),null);await h.admin();await db.query("update deletion_private.jobs set status='cancelled' where id=$1",[job]);await h.actor(2);assert.equal(await h.projectId(31),target(31));await h.actor(2,{session_id:id(9999)});assert.equal(await h.projectId(31),null);
    });
    await t.test('both block directions stop new writes and hide project relationships',async()=>{
      for(const[blocker,blocked]of [[12,11],[11,12]]){await h.admin();await db.query('insert into public.direct_message_blocks(blocker_profile_id,blocked_profile_id) values($1,$2)',[id(blocker),id(blocked)]);await h.actor(2);assert.equal(await h.projectId(31),null);await assert.rejects(h.insert(32,target(31)),/unavailable/);await h.actor(null);assert.equal(await h.projectId(31),target(31));assert.deepEqual(await h.citedIn(target(31)),[]);assert.equal((await h.profile(11)).some(item=>item.item_id===target(31)),false);await h.admin();await db.query('delete from public.direct_message_blocks where blocker_profile_id=$1 and blocked_profile_id=$2',[id(blocker),id(blocked)]);}
    });
    await t.test('private citing projects defer notifications until publication and deleting citing work is not public',async()=>{
      await h.actor(2);const hidden=await h.insert(34,target(35));await h.admin();assert.equal(await h.scalar('select count(*) from public.notifications where citation_id=$1',[hidden]),0);await h.actor(null);assert.deepEqual(await h.citedIn(target(35)),[]);await h.admin();await db.query('update public.projects set is_hidden=false where id=$1',[id(34)]);assert.equal(await h.scalar('select count(*) from public.notifications where citation_id=$1',[hidden]),1);await db.query('update public.projects set is_hidden=false where id=$1',[id(34)]);assert.equal(await h.scalar('select count(*) from public.notifications where citation_id=$1',[hidden]),1);await db.query('update public.projects set pending_deletion_at=now() where id=$1',[id(34)]);await h.actor(null);assert.deepEqual(await h.citedIn(target(35)),[]);await h.admin();await db.query('update public.projects set pending_deletion_at=null where id=$1',[id(34)]);
    });
    await t.test('project identity survives rename, reorder and removal of all media',async()=>{
      await h.admin();await db.query("update public.projects set title='Renamed whole work' where id=$1",[id(31)]);await db.query("update public.project_attachments set position=20 where id='cite-image'");assert.equal(await h.scalar("select citation_id::text from public.project_attachments where id='cite-image'"),h.imageId);assert.equal(await h.scalar("select id::text from public.project_pages where attachment_id='cite-doc' and source_page_number=1"),h.pageId);await db.query('delete from public.project_attachments where project_id=$1',[id(31)]);await h.actor(null);assert.equal(await h.projectId(31),target(31));assert.equal((await h.resolve(target(31))).projectTitle,'Renamed whole work');await h.actor(2);assert.equal(await h.scalar('select count(*) from public.citations where id=$1',[citation]),1);
    });
    await t.test('cited-project cleanup and direct citation deletion preserve unrelated notifications',async()=>{
      await h.admin();const unrelated=await h.scalar("insert into public.notifications(account_id,body,kind) values($1,'Unrelated system notice','system') returning id",[id(1)]);await h.actor(1);await db.query('delete from public.projects where id=$1',[id(31)]);await h.admin();assert.equal(await h.scalar('select count(*) from public.citations where cited_item_id=$1',[target(31)]),0);assert.equal(await h.scalar('select count(*) from public.notifications where citation_id=$1',[citation]),0);assert.equal(await h.scalar('select count(*) from public.notifications where id=$1',[unrelated]),1);await h.actor(null);assert.equal(await h.projectId(31),null);assert.equal(await h.resolve(target(31)),null);await h.actor(2);const direct=await h.insert(32,target(35));await db.query('delete from public.citations where id=$1',[direct]);await h.admin();assert.equal(await h.scalar('select count(*) from public.notifications where citation_id=$1',[direct]),0);await h.actor(2);await db.query('delete from public.projects where id=$1',[id(34)]);await h.admin();assert.equal(await h.scalar('select count(*) from public.citations where citing_project_id=$1',[id(34)]),0);assert.equal(await h.scalar('select count(*) from public.notifications where id=$1',[unrelated]),1);
    });
  });
test('legacy private creators cannot resolve projects through owner or follower exceptions',
  {skip:!pgliteModulePath,timeout:120000},async t=>{
    const{db}=await replaySupabaseSchema({excludeMigrations:['20261227210047_public_accounts_and_timelines.sql']});t.after(()=>db.close());const h=await setup(db);await h.admin();await db.query('update public.profiles set is_private=true where id=$1',[id(11)]);await db.query("insert into public.profile_follows(follower_account_id,follower_profile_id,target_profile_id,status) values($1,$2,$3,'following')",[id(2),id(12),id(11)]);for(const actor of [null,1,2,3]){await h.actor(actor);assert.equal(await h.projectId(31),null);assert.equal(await h.resolve(target(31)),null);}
  });
