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
const plain = value => JSON.parse(JSON.stringify(value));
const accountId = '10000000-0000-4000-8000-000000000001';
const profileId = '10000000-0000-4000-8000-000000000002';
const oldUrl = 'https://configured.example/storage/v1/object/public/avatars/old/banner.png';
function selection(type = 'image/png', name = '../../original secret name.svg') {
  const file = new File(['selected image bytes'], name, { type });
  return { file, fileName: file.name, sizeBytes: file.size, widthPixels: 1600, heightPixels: 400 };
}
function fixture(options = {}) {
  const row = { id: profileId, account_id: options.foreign ? 'another-account' : accountId, name: 'Before', banner_url: oldUrl };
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
            events.push('preflight'); assert.equal(columns, 'id,account_id,banner_url');
            if (options.missingColumn) return { data: null, error: { code: '42703', message: 'column profiles.banner_url does not exist' } };
            if (options.preflightError) return { data: null, error: { code: 'NETWORK', message: 'Profile connection interrupted' } };
          } else {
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
    exports, crypto, ProfileServiceError, validateBannerFile, requireSupabase: () => client, AVATAR_BUCKET: 'avatars',
    throwProfileError(error) { throw new ProfileServiceError('network', error.message); },
    normalizePublicAppearance: value => value,
  });
  exports.service.getProfile = async id => {
    assert.equal(id, profileId); events.push('confirmed-read');
    if (options.readError) throw new Error('Confirmed profile read interrupted');
    return { id, name: row.name, bannerUrl: row.banner_url };
  };
  return { service: exports.service, row, uploads, writes, removals, events, signOut() { viewer = null; } };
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
  assert.ok(!h.row.banner_url.includes('secret')); assert.deepEqual(h.removals, []);
});

test('banner MIME determines the stored extension, never the original filename', async () => {
  for (const [mime, extension] of [['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['image/gif', 'gif']]) {
    const h = fixture(); await h.service.updateProfile(profileId, { banner: selection(mime, 'wrong.svg') });
    assert.ok(h.uploads[0].path.endsWith('-banner.' + extension));
  }
});

test('omitted banner leaves it untouched; null clears only the saved reference without deleting storage', async () => {
  const keep = fixture(); await keep.service.updateProfile(profileId, { name: 'New name' });
  assert.equal(keep.row.banner_url, oldUrl); assert.equal(keep.uploads.length, 0);
  assert.deepEqual(keep.events, ['update', 'confirmed-read']); assert.ok(!('banner_url' in keep.writes[0].patch));
  const remove = fixture(); const saved = await remove.service.updateProfile(profileId, { banner: null });
  assert.equal(saved.bannerUrl, null); assert.deepEqual(remove.writes[0].patch, { banner_url: null });
  assert.equal(remove.uploads.length, 0); assert.deepEqual(remove.removals, []);
});

test('foreign, signed-out and unavailable-schema attempts never upload or change profile data', async () => {
  for (const options of [{ foreign: true }, { signedOut: true }, { missingColumn: true }, { preflightError: true }]) {
    const h = fixture(options), before = plain(h.row);
    await assert.rejects(h.service.updateProfile(profileId, { banner: selection(), name: 'Must not save' }));
    assert.equal(h.uploads.length, 0); assert.equal(h.writes.length, 0); assert.deepEqual(h.row, before);
    assert.deepEqual(h.removals, []);
  }
  const missing = fixture({ missingColumn: true });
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
