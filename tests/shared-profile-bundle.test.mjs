import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { pgliteModulePath, replaySupabaseSchema } from './support/replay-supabase-schema.mjs';
import { sourceModule } from './helpers/source-module.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const journey = {};
vm.runInNewContext(ts.transpileModule(read('../src/features/journey/journey.ts'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText, {exports:journey});
const exports = {};
vm.runInNewContext(ts.transpileModule(read('../src/services/supabase/sharedProfileBundle.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports, require: name => {
  if (name === '../../features/profile/bannerFraming') return sourceModule('src/features/profile/bannerFraming.ts');
  assert.equal(name, '../../features/journey/journey'); return journey;
} });
const { parseSharedProfileBundle, readSharedProfileBundle, isMissingSharedProfileBundleRpc } = exports;
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const clone = value => JSON.parse(JSON.stringify(value));
function fixture() {
  return {
    profile: { id: id(11), account_id: id(1), name: 'Public', handle: 'public', headline: '', location: '', avatar_url: '', nav_heading: 'Projects', stats: [], social_links: {}, links: [], is_private: false },
    categories: [{ id: id(21), profile_id: id(11), label: 'Projects', icon_name: 'grid', format: 'grid', blurb: '', position: 0, is_hidden: false }],
    projects: [{ id: id(31), profile_id: id(11), category_id: id(21), title: 'Work', summary: '', design: {}, position: 0, is_hidden: false, is_pinned: false, published_at: '2026-09-01T00:00:00Z', revision: id(99), cover_thumbnail: null, page_count: 7, kind: 'document' }],
    attachments: [{ id: 'legacy/path/cover.pdf', project_id: id(31), kind: 'document', file_name: 'cover.pdf', display_name: 'Cover', extension: 'pdf', mime_type: 'application/pdf', size_bytes: 1, type_label: 'PDF', storage_path: 'cover.pdf', status: 'ready', is_cover: true, position: 0, metadata: { pageCount: 7 } }],
  };
}

test('bundle parser keeps public fields and text attachment IDs, with page count independent of hydration', () => {
  const result = parseSharedProfileBundle(fixture(), id(11));
  assert.equal(result.profile.account_id, undefined);
  assert.equal(result.projects[0].page_count, 7);
  assert.equal(result.projects[0].kind, 'document');
  const emptyKind = fixture(); emptyKind.projects[0].kind = null;
  assert.equal(parseSharedProfileBundle(emptyKind, id(11)).projects[0].kind, null);
  assert.equal(result.attachments[0].id, 'legacy/path/cover.pdf');
  assert.equal(parseSharedProfileBundle(null, id(11)), null);
});

test('the public bundle explicitly carries one optional saved banner without admitting private fields', () => {
  const url = 'https://configured.example/storage/v1/object/public/avatars/account/revision-banner.webp';
  const value = fixture(); value.profile.banner_url = url; value.profile.private_banner_draft = 'local-only';
  const parsed = parseSharedProfileBundle(value, id(11));
  assert.equal(parsed.profile.banner_url, url);
  assert.equal(parsed.profile.account_id, undefined);
  assert.equal(parsed.profile.private_banner_draft, undefined);
  for (const banner of [undefined, null, '']) {
    value.profile.banner_url = banner;
    assert.equal(parseSharedProfileBundle(value, id(11)).profile.banner_url, null);
  }
  for (const banner of [true, {}, 42]) {
    value.profile.banner_url = banner;
    assert.throws(() => parseSharedProfileBundle(value, id(11)), /response is invalid/);
  }
});

test('public bundle framing is source-bound, bounded, and stripped of unrecognized nested data', () => {
  const value = fixture(), sourceUrl = 'https://configured.example/original-banner.gif';
  value.profile.banner_url = sourceUrl;
  const frame = { sourceUrl, x: 0.1, y: 0.9, zoom: 2.5 };
  value.profile.banner_framing = frame;
  assert.deepEqual(clone(parseSharedProfileBundle(value, id(11)).profile.banner_framing), frame);
  for (const malformed of [undefined, null, {}, [], { ...frame, sourceUrl: 'another-banner' },
    { ...frame, y: -1 }, { ...frame, zoom: Infinity }, { ...frame, privateFutureKey: 'excluded' }]) {
    value.profile.banner_framing = malformed;
    assert.equal(parseSharedProfileBundle(value, id(11)).profile.banner_framing, null);
  }
  value.profile.banner_framing = frame; value.profile.banner_url = null;
  assert.equal(parseSharedProfileBundle(value, id(11)).profile.banner_framing, null);
});

test('bundle rejects mixed-profile, hidden, duplicate, foreign, unbounded and malformed rows', () => {
  const mutations = [
    value => { value.profile.id = id(12); }, value => { value.profile.is_private = true; },
    value => { value.categories[0].profile_id = id(12); }, value => { value.categories[0].is_hidden = true; },
    value => { value.categories.push(clone(value.categories[0])); },
    value => { value.projects[0].category_id = id(22); }, value => { value.projects[0].is_hidden = true; },
    value => { delete value.projects[0].cover_thumbnail; }, value => { value.projects[0].page_count = -1; },
    value => { value.projects[0].kind = 'invalid'; },
    value => { value.projects[0].revision = 'bad'; }, value => { value.projects[0].published_at = 'bad'; },
    value => { value.attachments[0].project_id = id(32); },
    value => { value.attachments.push({ ...value.attachments[0] }); },
    value => { value.attachments.push({ ...value.attachments[0], id: 'b' }, { ...value.attachments[0], id: 'c' }); },
  ];
  for (const mutate of mutations) { const value = fixture(); mutate(value); assert.throws(() => parseSharedProfileBundle(value, id(11)), /response is invalid/); }
});

test('only a missing shared_profile_bundle RPC permits the legacy reader', async () => {
  for (const error of [
    { code: 'PGRST202', message: 'Could not find the function public.shared_profile_bundle(profile_id) in the schema cache' },
    { code: '42883', message: 'function public.shared_profile_bundle(uuid) does not exist' },
  ]) {
    assert.equal(isMissingSharedProfileBundleRpc(error), true);
    assert.equal((await readSharedProfileBundle({ rpc: async () => ({ data: null, error }) }, id(11))).status, 'unsupported');
  }
  for (const error of [
    { code: '42501', message: 'permission denied for function shared_profile_bundle(uuid)' },
    { code: '42883', message: 'function public.some_dependency(uuid) does not exist' },
    { code: '42883', message: 'function public.some_dependency(uuid) does not exist; context function public.shared_profile_bundle(uuid)' },
    { code: 'PGRST202', message: 'Could not find the function public.other_rpc(profile_id) in the schema cache' },
    { code: 'PGRST301', message: 'JWT expired' }, { message: 'Network failed' },
  ]) {
    assert.equal(isMissingSharedProfileBundleRpc(error), false);
    await assert.rejects(readSharedProfileBundle({ rpc: async () => ({ data: null, error }) }, id(11)), new RegExp(error.message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  await assert.rejects(readSharedProfileBundle({ rpc: async () => ({ data: {}, error: null }) }, id(11)), /response is invalid/);
  let called = false;
  await assert.rejects(readSharedProfileBundle({ rpc: async () => { called = true; } }, 'invalid'), /valid profile ID/);
  assert.equal(called, false);
  const available = await readSharedProfileBundle({ rpc: async (name, args) => {
    assert.equal(name, 'shared_profile_bundle'); assert.equal(args.profile_id, id(11)); return { data: null, error: null };
  } }, id(11));
  assert.equal(available.status, 'available'); assert.equal(available.bundle, null);
});

test('isolated SQL covers public-account normalization, immutable cover paths, revisions and hidden-content guards', { skip: !pgliteModulePath }, async () => {
  const { db } = await replaySupabaseSchema();
  const setRole = async (role, account = null) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({
      role, sub: account ? id(account) : null, session_id: account ? id(account + 100) : null,
    })]);
    await db.exec(`set role ${role}`);
  };
  const bundle = async profile => (await db.query('select public.shared_profile_bundle($1) as value', [id(profile)])).rows[0].value;
  const revision = async () => (await db.query('select revision from projects where id=$1', [id(31)])).rows[0].revision;
  const manifest = (bucket = 'project-media', hash = 'a'.repeat(64)) => ({ version: 1, bucket, sourceAttachmentId: 'legacy/cover.pdf', sourceKey: 'b'.repeat(64), frameBaked: true,
    variants: [200, 400, 800].map(size => ({ size, path: `${id(11)}/${id(31)}/${hash}/${size}.webp`, width: size, height: size / 2 })) });
  const persist = async (value, expected) => (await db.query('select public.set_project_cover_thumbnail($1,$2,$3) as revision', [id(31), expected ?? await revision(), value])).rows[0].revision;
  const insertVariants = async value => { for (const variant of value.variants) await db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [value.bucket, variant.path]); };
  try {
    for (const n of [1, 2]) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `bundle${n}@example.test`]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [id(n + 100), id(n)]);
      await db.query('insert into profiles(id,account_id,name,handle,is_private) values($1,$2,$3,$4,$5)', [id(n + 10), id(n), `Profile ${n}`, `bundle.${n}`, n === 2]);
      await db.query("insert into portfolio_categories(id,profile_id,label) values($1,$2,'Projects')", [id(n + 20), id(n + 10)]);
    }
    await db.query("insert into portfolio_categories(id,profile_id,label,is_hidden) values($1,$2,'Hidden',true)", [id(23), id(11)]);
    for (const [project, profile, category, hidden] of [[31, 11, 21, false], [32, 12, 22, false], [33, 11, 21, true], [34, 11, 23, false]]) {
      await db.query("insert into projects(id,profile_id,category_id,title,summary,is_hidden) values($1,$2,$3,'Work','Existing',$4)", [id(project), id(profile), id(category), hidden]);
    }
    const metadata = { coverPageNumber: 2, pageCount: 7, privateFutureKey: 'excluded', coverFrame: { x: 0.5, y: 0.5, zoom: 1 }, renderedPages: [1, 2, 3].map(n => ({ attachmentId: 'legacy/cover.pdf', withinDocumentIndex: n, storagePath: `page-${n}.webp` })) };
    for (const [attachment, kind, selected, position] of [['legacy/cover.pdf', 'document', true, 0], ['fallback-image', 'image', false, 1], ['extra-image', 'image', false, 2]]) {
      await db.query("insert into project_attachments(id,project_id,kind,file_name,display_name,extension,mime_type,size_bytes,type_label,storage_path,status,is_cover,position,metadata) values($1,$2,$3,'cover','Cover','','application/octet-stream',1,'File',$4,'ready',$5,$6,$7)", [attachment, id(31), kind, `${id(11)}/${attachment}`, selected, position, kind === 'document' ? metadata : {}]);
    }
    await setRole('anon');
    const publicBundle = await bundle(11);
    assert.equal(publicBundle.profile.account_id, undefined);
    assert.deepEqual(publicBundle.projects.map(row => row.id), [id(31)]);
    assert.equal(publicBundle.projects[0].page_count, 7);
    assert.equal(publicBundle.projects[0].kind, 'document');
    assert.deepEqual(publicBundle.attachments.map(row => row.id), ['legacy/cover.pdf', 'fallback-image']);
    assert.equal(publicBundle.attachments[0].metadata.privateFutureKey, undefined);
    assert.deepEqual(publicBundle.attachments[0].metadata.renderedPages.map(page => page.withinDocumentIndex), [2]);
    assert.equal(parseSharedProfileBundle(publicBundle, id(11)).projects.length, 1);
    const normalizedBundle = await bundle(12);
    assert.equal(normalizedBundle.profile.id, id(12));
    assert.equal(normalizedBundle.profile.is_private, false, 'Stale private input creates a public account');
    assert.equal(normalizedBundle.profile.show_journey, true);
    assert.deepEqual(normalizedBundle.projects.map(row => row.id), [id(32)]);
    await assert.rejects(persist(manifest(), id(99)), /permission denied/);
    await setRole('authenticated', 2);
    assert.equal((await bundle(12)).profile.id, id(12), 'Owners receive the same public bundle');
    await assert.rejects(persist(manifest(), id(99)), /not owner/);

    await setRole('authenticated', 1);
    const privateCover = manifest(); await insertVariants(privateCover);
    for (const value of [[], 1, {}, { ...privateCover, variants: {} }, { ...privateCover, bucket: null },
      { ...privateCover, variants: [1, 2, 3] }, { ...privateCover, sourceKey: 'not-a-fingerprint' }]) {
      assert.equal((await db.query('select project_cover_manifest_valid($1,$2,$3) as valid', [value, id(11), id(31)])).rows[0].valid, false);
    }
    const before = await revision(); const next = await persist(privateCover, before); assert.notEqual(next, before);
    await assert.rejects(persist(privateCover, before), /revision conflict/);
    for (const mutate of [
      value => { delete value.bucket; }, value => { value.sourceAttachmentId = 'foreign'; },
      value => { value.variants[0].path = value.variants[0].path.replace(id(11), id(12)); },
      value => { value.variants[0].width = 199; }, value => { value.variants[1].size = 200; },
      value => { value.variants[0].path = value.variants[0].path.replace('a'.repeat(64), 'c'.repeat(64)); },
    ]) { const value = clone(privateCover); mutate(value); await assert.rejects(persist(value), /invalid cover thumbnail manifest|cover source does not belong/); }
    await db.query("insert into storage.objects(bucket_id,name) values('project-media',$1)", [`${id(11)}/${id(31)}/${'c'.repeat(64)}/200.webp`]);
    await setRole('anon');
    assert.equal((await db.query("select name from storage.objects where bucket_id='project-media'")).rows.length, 3, 'Only manifest-referenced private covers can be read');
    await setRole('authenticated', 1);
    await db.query('update profiles set is_private=true,show_journey=false where id=$1', [id(11)]);
    await setRole('anon');
    assert.equal((await bundle(11)).profile.is_private, false, 'Retired privacy writes cannot hide an account');
    assert.equal((await bundle(11)).profile.show_journey, true);
    assert.equal((await db.query("select name from storage.objects where bucket_id='project-media'")).rows.length, 3,
      'Public project covers remain readable after stale account-privacy writes');
    await setRole('authenticated', 1);

    const stable = await revision();
    await db.query("update project_attachments set status='ready',metadata=metadata || '{\"renderedPages\":[],\"processingError\":\"temporary\"}'::jsonb where id='legacy/cover.pdf'");
    assert.equal(await revision(), stable, 'Processing metadata does not invalidate framing');
    await db.query("update project_attachments set metadata=metadata || '{\"coverPageNumber\":3}'::jsonb where id='legacy/cover.pdf'");
    assert.notEqual(await revision(), stable);
    assert.equal((await db.query('select cover_thumbnail from projects where id=$1', [id(31)])).rows[0].cover_thumbnail, null);
    await persist(privateCover);
    await db.query("update project_attachments set is_cover=true,position=-1 where id='fallback-image'");
    assert.equal((await db.query('select cover_thumbnail from projects where id=$1', [id(31)])).rows[0].cover_thumbnail, null, 'New effective cover invalidates baked art');
    await db.query("update project_attachments set is_cover=false,position=1 where id='fallback-image'");
    await persist(privateCover);
    await db.query("update project_attachments set metadata=metadata || '{\"coverFrame\":{\"x\":0.2,\"y\":0.5,\"zoom\":2}}'::jsonb where id='legacy/cover.pdf'");
    assert.equal((await db.query('select cover_thumbnail from projects where id=$1', [id(31)])).rows[0].cover_thumbnail, null);

    const publicCover = manifest('project-covers'); await insertVariants(publicCover); await persist(publicCover);
    for (const query of [
      "update projects set is_hidden=true where id=$1", "delete from projects where id=$1",
    ]) await assert.rejects(db.query(query, [id(31)]), /Remove public cover thumbnails/);
    await assert.rejects(db.query('update projects set category_id=$1 where id=$2', [id(23), id(31)]), /Remove public cover thumbnails/);
    await assert.rejects(db.query('update portfolio_categories set is_hidden=true where id=$1', [id(21)]), /Remove public cover thumbnails/);
    const publicCoverRevision = await revision();
    await db.query('update profiles set is_private=true,show_journey=false where id=$1', [id(11)]);
    assert.equal((await bundle(11)).profile.is_private, false);
    assert.equal((await bundle(11)).profile.show_journey, true);
    assert.equal(await revision(), publicCoverRevision, 'Normalizing retired preferences leaves the cover revision intact');
    assert.deepEqual((await db.query('select cover_thumbnail from projects where id=$1', [id(31)])).rows[0].cover_thumbnail, publicCover);
    await setRole('anon'); assert.equal((await db.query("select name from storage.objects where bucket_id='project-covers'")).rows.length, 3);
    await setRole('authenticated', 2);
    await assert.rejects(insertVariants(manifest('project-covers', 'd'.repeat(64))), /owned public project/);
    await setRole('service_role'); await persist(publicCover);
    await assert.rejects(db.query("insert into storage.objects(bucket_id,name) values('project-covers',$1)", [`${id(11)}/${id(34)}/${'d'.repeat(64)}/200.webp`]), /owned public project/,
      'Service-role uploads still reject a project inside a hidden Portal');
    await setRole('authenticated', 1);
    await db.query("delete from storage.objects where bucket_id='project-covers'");
    await persist(null); await db.query('update projects set is_hidden=true where id=$1', [id(31)]);
    await assert.rejects(insertVariants(publicCover), /owned public project/);
    await setRole('service_role'); await assert.rejects(persist(publicCover), /require public content/);
    await setRole('authenticated', 1); await db.query('update projects set is_hidden=false where id=$1', [id(31)]);
    await persist(privateCover); await db.query("delete from project_attachments where id='legacy/cover.pdf'");
    assert.equal((await db.query('select cover_thumbnail from projects where id=$1', [id(31)])).rows[0].cover_thumbnail, null, 'Deleting the source invalidates the manifest atomically');
    await db.query("insert into projects(id,profile_id,category_id,title,summary) values($1,$2,$3,'Empty work','Existing')", [id(35), id(11), id(21)]);
    await setRole('anon');
    assert.equal((await bundle(11)).projects.find(project => project.id === id(35)).kind, null, 'An attachment-free project has no invented media kind');
  } finally { await db.close(); }
});

test('bundle pair ignores the legacy Timeline flag and needs two visible projects; caption absence differs from a cleared caption', () => {
  const value=fixture(); value.profile.show_journey=true;
  value.projects.push({...value.projects[0],id:id(32)});
  value.profile.then_now={then:id(31),now:id(32)};
  let result=parseSharedProfileBundle(value,id(11));assert.equal(result.profile.then_now.now,id(32));
  assert.equal(Object.hasOwn(result.projects[0],'then_now_caption'),false);
  value.projects[0].then_now_caption=null; result=parseSharedProfileBundle(value,id(11));assert.equal(result.projects[0].then_now_caption,null);
  value.profile.show_journey=false;assert.equal(parseSharedProfileBundle(value,id(11)).profile.then_now.now,id(32));
  value.profile.show_journey=true;value.projects.pop();assert.equal(parseSharedProfileBundle(value,id(11)).profile.then_now,null);
});

test('bundle citation projection preserves permitted fields and rejects malformed events',()=>{
 const value=fixture();value.citations=[{id:id(50),direction:'incoming',item_id:'stable-page',label:'page 7',other_creator_name:'Creator',other_creator_handle:'creator.work',other_project_id:id(51),other_project_title:'Bridge',other_profile_id:id(52),other_category_id:id(53),citing_project_title:'Bridge',created_at:'2020-03-04T00:00:00Z',note:null,account_id:'private'}];
 const result=parseSharedProfileBundle(value,id(11));assert.equal(result.citations.length,1);assert.equal(result.citations[0].account_id,undefined);
 value.citations[0].created_at='bad';assert.throws(()=>parseSharedProfileBundle(value,id(11)),/invalid/);
});
