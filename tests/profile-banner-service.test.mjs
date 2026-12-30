import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';
import { sourceModule } from './helpers/source-module.mjs';

const source = ts.createSourceFile('contentServices.ts', readFileSync(new URL('../src/services/supabase/contentServices.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const helpers = ['assertPreparedBanner', 'uploadBanner'].map(name => source.statements
  .find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(source)).join('\n');
const declaration = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
  .find(node => node.name.getText(source) === 'supabaseProfileService');
const updateProfile = declaration.initializer.properties.find(node => node.name?.getText(source) === 'updateProfile').getText(source);
const { ProfileServiceError } = sourceModule('src/types/profile.ts');
const { validateBannerFile } = sourceModule('src/features/profile/bannerValidation.ts');
const { isValidBannerPosition, readBannerPosition } = sourceModule('src/features/profile/bannerFraming.ts');
const plain = value => JSON.parse(JSON.stringify(value));
const accountId = '10000000-0000-4000-8000-000000000001';
const profileId = '10000000-0000-4000-8000-000000000002';
const oldUrl = 'https://configured.example/storage/v1/object/public/avatars/old/banner.png';
const oldPosition = { x: 0.25, y: 0.75, zoom: 1.5 };
function selection(type = 'image/png', name = '../../original secret name.svg') {
  const file = new File(['selected image bytes'], name, { type });
  return { file, fileName: file.name, sizeBytes: file.size, widthPixels: 1600, heightPixels: 400 };
}
function fixture(options = {}) {
  const row = { id: profileId, account_id: options.foreign ? 'another-account' : accountId, name: 'Before', banner_url: oldUrl,
    banner_framing: { sourceUrl: oldUrl, ...oldPosition } };
  const events = [], uploads = [], writes = [], removals = [];
  let viewer = options.signedOut ? null : accountId;
  const bucket = {
    async upload(path, file, settings) {
      events.push('upload'); uploads.push({ path, file, settings });
      return { error: options.uploadError ? { message: 'Upload interrupted' } : null };
    },
    getPublicUrl(path) { return { data: { publicUrl: 'https://configured.example/storage/v1/object/public/avatars/' + path } }; },
    async remove(paths) { removals.push(paths); return { error: null }; },
  };
  const client = {
    auth: { async getSession() { return { data: { session: viewer ? { user: { id: viewer } } : null } }; } },
    storage: { from(name) { assert.equal(name, 'avatars'); return bucket; } },
    from(table) {
      assert.equal(table, 'profiles');
      let patch, columns;
      const filters = [];
      const query = {
        select(value) { columns = value; return query; },
        update(value) { patch = value; return query; },
        eq(key, value) { filters.push([key, value]); return query; },
        async single() {
          if (!patch) {
            events.push('preflight'); assert.equal(columns, 'id,account_id,banner_url,banner_framing');
            if (options.missingColumn) return { data: null, error: { code: '42703', message: 'column profiles.' + options.missingColumn + ' does not exist' } };
            if (options.preflightError) return { data: null, error: { code: 'NETWORK', message: 'Profile connection interrupted' } };
          } else {
            if (options.replaceBeforeUpdate) Object.assign(row, { banner_url: 'https://configured.example/newer-banner.png', banner_framing: null });
            events.push('update'); assert.equal(columns, 'id'); writes.push({ patch: plain(patch), filters: plain(filters) });
            if (options.updateError) return { data: null, error: { code: 'NETWORK', message: 'Save interrupted' } };
            if (options.lostOwner) return { data: null, error: { code: 'PGRST116', message: 'Expected one updated row; received zero' } };
          }
          if (!filters.every(([key, value]) => row[key] === value)) return { data: null, error: { code: 'PGRST116', message: 'Expected one row; received zero' } };
          if (patch) Object.assign(row, patch);
          if (patch && options.commitThenError) return { data: null, error: { code: 'NETWORK', message: 'Response lost after commit' } };
          return { data: plain(row), error: null };
        },
      };
      return query;
    },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(helpers + '\nexports.service={' + updateProfile + '};', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, crypto, ProfileServiceError, validateBannerFile, isValidBannerPosition, requireSupabase: () => client, AVATAR_BUCKET: 'avatars',
    throwProfileError(error) { throw new ProfileServiceError('network', error.message); },
    normalizePublicAppearance: value => value,
  });
  exports.service.getProfile = async id => {
    assert.equal(id, profileId); events.push('confirmed-read');
    if (options.readError) throw new Error('Confirmed profile read interrupted');
    return { id, name: row.name, bannerUrl: row.banner_url, bannerPosition: readBannerPosition(row.banner_framing, row.banner_url) };
  };
  return { service: exports.service, row, uploads, writes, removals, events, signOut() { viewer = null; } };
}

function mockFixture() {
  const tree = ts.createSourceFile('mocks.ts', readFileSync(new URL('../src/services/mocks/index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const service = tree.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
    .find(node => node.name.getText(tree) === 'mockProfileService');
  const method = service.initializer.properties.find(node => node.name?.getText(tree) === 'updateProfile').getText(tree);
  const row = { id: profileId, name: 'Before', handle: '@creator', initials: 'C', bannerUrl: oldUrl, bannerPosition: oldPosition };
  const writes = [], exports = {};
  vm.runInNewContext(ts.transpileModule('exports.service={' + method + '};', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, ProfileServiceError, isValidBannerPosition, resolve: async value => value,
    getProfileById: () => row, timelinePairOrders: new Map(),
    applyPrototypeProfileUpdate(id, patch) { assert.equal(id, profileId); writes.push(plain(patch)); return Object.assign(row, patch); },
  });
  return { service: exports.service, row, writes };
}

test('banner save checks owner/schema first and persists one immutable canonical upload URL', async () => {
  const h = fixture(), input = selection();
  const saved = await h.service.updateProfile(profileId, { banner: input, name: 'After' });
  assert.deepEqual(h.events, ['preflight', 'upload', 'update', 'confirmed-read']);
  assert.equal(h.uploads.length, 1);
  assert.match(h.uploads[0].path, new RegExp('^' + accountId + '/[a-f0-9-]{36}-banner[.]png$'));
  assert.equal(h.uploads[0].file, input.file);
  assert.deepEqual(plain(h.uploads[0].settings), { contentType: 'image/png', upsert: false });
  assert.deepEqual(h.writes[0].filters, [['id', profileId], ['account_id', accountId]]);
  assert.equal(saved.bannerUrl, h.row.banner_url); assert.equal(saved.name, 'After');
  assert.equal(saved.bannerPosition, null); assert.equal(h.row.banner_framing, null);
  assert.ok(!h.row.banner_url.includes('secret')); assert.deepEqual(h.removals, []);
});

test('banner MIME determines the stored extension, never the original filename', async () => {
  for (const [mime, extension] of [['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['image/gif', 'gif']]) {
    const h = fixture(); await h.service.updateProfile(profileId, { banner: selection(mime, 'wrong.svg') });
    assert.ok(h.uploads[0].path.endsWith('-banner.' + extension));
  }
});

test('omitted banner preserves the image and framing; null clears both without deleting storage', async () => {
  const keep = fixture(); await keep.service.updateProfile(profileId, { name: 'New name' });
  assert.equal(keep.row.banner_url, oldUrl); assert.equal(keep.uploads.length, 0);
  assert.deepEqual(keep.events, ['update', 'confirmed-read']); assert.ok(!('banner_url' in keep.writes[0].patch));
  assert.ok(!('banner_framing' in keep.writes[0].patch)); assert.deepEqual(keep.row.banner_framing, { sourceUrl: oldUrl, ...oldPosition });
  const remove = fixture(); const saved = await remove.service.updateProfile(profileId, { banner: null });
  assert.equal(saved.bannerUrl, null); assert.equal(saved.bannerPosition, null);
  assert.deepEqual(remove.writes[0].patch, { banner_url: null, banner_framing: null });
  assert.equal(remove.uploads.length, 0); assert.deepEqual(remove.removals, []);
});

test('foreign, signed-out and unavailable-schema attempts never upload or change profile data', async () => {
  for (const options of [{ foreign: true }, { signedOut: true }, { missingColumn: 'banner_url' }, { missingColumn: 'banner_framing' }, { preflightError: true }]) {
    const h = fixture(options), before = plain(h.row);
    await assert.rejects(h.service.updateProfile(profileId, { banner: selection(), name: 'Must not save' }));
    assert.equal(h.uploads.length, 0); assert.equal(h.writes.length, 0); assert.deepEqual(h.row, before);
    assert.deepEqual(h.removals, []);
  }
  const missing = fixture({ missingColumn: 'banner_framing' });
  await assert.rejects(missing.service.updateProfile(profileId, { banner: null }), /not enabled yet/);
  assert.equal(missing.writes.length, 0);
});

test('invalid prepared banner metadata or unsupported files are rejected before any request', async () => {
  for (const banner of [
    { ...selection(), widthPixels: 0 }, { ...selection(), heightPixels: Infinity },
    { ...selection(), sizeBytes: 0 }, { ...selection(), fileName: '' },
    selection('image/svg+xml'), selection('application/pdf'), { file: null },
  ]) {
    const h = fixture();
    await assert.rejects(h.service.updateProfile(profileId, { banner }), error => error.code === 'invalid_input');
    assert.deepEqual(h.events, []); assert.equal(h.uploads.length, 0); assert.equal(h.writes.length, 0);
  }
});

test('upload failure leaves the previous saved image and unrelated profile fields intact', async () => {
  const h = fixture({ uploadError: true });
  await assert.rejects(h.service.updateProfile(profileId, { banner: selection(), name: 'Must not save' }), /could not be uploaded/);
  assert.equal(h.row.banner_url, oldUrl); assert.equal(h.row.name, 'Before'); assert.equal(h.writes.length, 0);
  assert.deepEqual(h.removals, []);
});

test('failed or zero-row profile writes retain the previous reference and never delete immutable revisions', async () => {
  for (const options of [{ updateError: true }, { lostOwner: true }]) {
    const h = fixture(options);
    await assert.rejects(h.service.updateProfile(profileId, { banner: selection() }));
    assert.equal(h.row.banner_url, oldUrl); assert.equal(h.uploads.length, 1); assert.deepEqual(h.removals, []);
  }
});

test('lost commit response and post-save read failure never remove the newly referenced image', async () => {
  for (const options of [{ commitThenError: true }, { readError: true }]) {
    const h = fixture(options);
    await assert.rejects(h.service.updateProfile(profileId, { banner: selection() }));
    assert.notEqual(h.row.banner_url, oldUrl); assert.equal(h.uploads.length, 1); assert.deepEqual(h.removals, []);
  }
});

test('a new original and its framing are persisted in the same owner-scoped update', async () => {
  const h = fixture(), position = { x: 0, y: 1, zoom: 3 };
  const saved = await h.service.updateProfile(profileId, { banner: selection('image/gif'), bannerPosition: position });
  assert.equal(h.uploads.length, 1); assert.equal(h.writes.length, 1);
  assert.deepEqual(h.writes[0].patch, { banner_url: saved.bannerUrl, banner_framing: { sourceUrl: saved.bannerUrl, ...position } });
  assert.deepEqual(plain(saved.bannerPosition), position); assert.deepEqual(h.removals, []);
});

test('existing banner framing saves and resets without Storage writes, guarded by the original URL', async () => {
  for (const position of [{ x: 0.1, y: 0.9, zoom: 2.1 }, null]) {
    const h = fixture();
    const saved = await h.service.updateProfile(profileId, { bannerPosition: position, bannerSourceUrl: oldUrl });
    assert.deepEqual(h.events, ['preflight', 'update', 'confirmed-read']);
    assert.deepEqual(h.writes[0].filters, [['id', profileId], ['account_id', accountId], ['banner_url', oldUrl]]);
    assert.deepEqual(h.writes[0].patch, { banner_framing: position ? { sourceUrl: oldUrl, ...position } : null });
    assert.equal(saved.bannerUrl, oldUrl); assert.deepEqual(plain(saved.bannerPosition), position);
    assert.deepEqual(h.uploads, []); assert.deepEqual(h.removals, []);
  }
});

test('invalid positions or missing source expectations cannot upload or save any draft fields', async () => {
  for (const input of [
    { bannerPosition: { x: 0.5, y: 0.5, zoom: 1 } }, { bannerPosition: null },
    { bannerPosition: { x: 0, y: 0, zoom: 1 }, bannerSourceUrl: '' },
    ...[{ x: -1, y: 0, zoom: 1 }, { x: 0, y: Infinity, zoom: 1 }, { x: 0, y: 0, zoom: 4 },
      { x: 0, y: 0, zoom: 1, privateFutureKey: true }].map(bannerPosition => ({ banner: selection(), bannerPosition })),
  ]) {
    const h = fixture(), before = plain(h.row);
    await assert.rejects(h.service.updateProfile(profileId, { ...input, name: 'Must not save' }), error => error.code === 'invalid_input');
    assert.deepEqual(h.events, []); assert.deepEqual(h.row, before); assert.deepEqual(h.uploads, []); assert.deepEqual(h.writes, []);
  }
});

test('stale crop drafts cannot change a replacement image or any other profile fields before or during save', async () => {
  const stale = fixture();
  await assert.rejects(stale.service.updateProfile(profileId, { bannerPosition: oldPosition, bannerSourceUrl: 'old-draft-url', name: 'Must not save' }), /banner has changed/);
  assert.deepEqual(stale.events, ['preflight']); assert.equal(stale.row.name, 'Before'); assert.equal(stale.row.banner_url, oldUrl);
  const racing = fixture({ replaceBeforeUpdate: true });
  await assert.rejects(racing.service.updateProfile(profileId, { bannerPosition: oldPosition, bannerSourceUrl: oldUrl, name: 'Must not save' }), /banner has changed/);
  assert.equal(racing.row.banner_url, 'https://configured.example/newer-banner.png'); assert.equal(racing.row.banner_framing, null);
  assert.equal(racing.row.name, 'Before'); assert.deepEqual(racing.uploads, []);
});

test('a source expectation alone is not canonical data and an unavailable frame column blocks before upload', async () => {
  const h = fixture(); await h.service.updateProfile(profileId, { bannerSourceUrl: oldUrl });
  assert.deepEqual(h.events, ['confirmed-read']); assert.deepEqual(h.writes, []);
  const missing = fixture({ missingColumn: 'banner_framing' });
  await assert.rejects(missing.service.updateProfile(profileId, { banner: selection(), bannerPosition: oldPosition }), /not enabled yet/);
  assert.deepEqual(missing.uploads, []); assert.deepEqual(missing.writes, []);
});

test('prototype framing uses the same canonical position without saving source expectations or fabricating uploads', async () => {
  const h = mockFixture(), position = { x: 0.1, y: 0.9, zoom: 2.1 };
  const saved = await h.service.updateProfile(profileId, { bannerPosition: position, bannerSourceUrl: oldUrl });
  assert.equal(saved.bannerUrl, oldUrl); assert.deepEqual(plain(saved.bannerPosition), position);
  assert.ok(!('bannerSourceUrl' in h.row)); assert.ok(!('bannerSourceUrl' in h.writes[0]));
  position.x = 1; assert.equal(h.row.bannerPosition.x, 0.1);
  await h.service.updateProfile(profileId, { banner: null, bannerPosition: null });
  assert.equal(h.row.bannerUrl, null); assert.equal(h.row.bannerPosition, null);
  const refused = mockFixture();
  for (const input of [{ banner: selection() }, { bannerPosition: oldPosition },
    { bannerPosition: oldPosition, bannerSourceUrl: 'obsolete-banner' },
    { bannerPosition: { ...oldPosition, zoom: Infinity }, bannerSourceUrl: oldUrl }]) {
    await assert.rejects(refused.service.updateProfile(profileId, input));
    assert.deepEqual(refused.writes, []); assert.equal(refused.row.bannerUrl, oldUrl);
  }
});
