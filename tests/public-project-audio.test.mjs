import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';
import * as core from '../public/portalink-media-core.js';

const { handlePublicProjectAudio } = sourceModule('src/server/publicProjectAudio.ts', {
  '../../public/portalink-media-core.js': core,
}, { fetch, Request, Response, Headers, URL, URLSearchParams, AbortController, AbortSignal, TextDecoder });
const projectId = '11111111-1111-4111-8111-111111111111';
const profileId = '22222222-2222-4222-8222-222222222222';
const categoryId = '33333333-3333-4333-8333-333333333333';
const draftId = '44444444-4444-4444-8444-444444444444';
const objectId = '55555555-5555-4555-8555-555555555555';
const path = `${profileId}/${draftId}/${objectId}-world-above.wav${core.MANIFEST_SUFFIX}`;
const origin = 'https://fixture.supabase.co';
const json = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
const byteAt = position => position % 251;

function fixture({ size = core.PART_BYTES + 19, changeRow, sign, media } = {}) {
  let visible = true;
  const calls = [], canceled = [];
  const row = {
    id: path, project_id: projectId, kind: 'audio', status: 'ready', file_name: 'World above.wav', mime_type: 'audio/wav',
    size_bytes: size, storage_path: path, metadata: { multipart: core.multipartSpec(size) },
    project: { id: projectId, profile_id: profileId, category_id: categoryId, is_hidden: false,
      profile: { id: profileId, is_private: false }, category: { id: categoryId, profile_id: profileId, is_hidden: false } },
  };
  changeRow?.(row);
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    assert.equal(url.origin, origin, 'All upstream traffic stays on the configured service');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'manual');
    assert.equal(Object.hasOwn(init, 'cache'), false);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('authorization'), null);
    assert.equal(headers.get('cookie'), null);
    assert.equal(headers.get('x-forwarded-for'), null);
    assert.equal(headers.get('user-agent'), null);
    if (url.pathname === '/rest/v1/project_attachments') {
      assert.equal(init.method, undefined);
      assert.equal(headers.get('apikey'), 'sb_publishable_fixture');
      assert.equal(url.searchParams.get('id'), `eq.${path}`);
      assert.equal(url.searchParams.get('project_id'), `eq.${projectId}`);
      assert.equal(url.searchParams.get('kind'), 'eq.audio');
      assert.equal(url.searchParams.get('status'), 'eq.ready');
      for (const key of ['project.is_hidden', 'project.profile.is_private', 'project.category.is_hidden']) assert.equal(url.searchParams.get(key), 'eq.false');
      assert.equal((url.searchParams.get('select').match(/!inner/g) ?? []).length, 3);
      return json(visible ? [row] : []);
    }
    if (url.pathname === '/storage/v1/object/sign/project-media') {
      assert.equal(init.method, 'POST');
      assert.equal(headers.get('apikey'), 'sb_publishable_fixture');
      const body = JSON.parse(init.body);
      assert.equal(body.expiresIn, 21600);
      assert.ok(body.paths.length <= 100);
      const result = body.paths.map(part => ({ path: part, signedURL: `/object/sign/project-media/${part}?token=fixture-token`, error: null }));
      return sign ? sign(result, body) : json(result);
    }
    const index = Number(/\.parts\/(\d{6})$/.exec(url.pathname)?.[1]);
    assert.ok(Number.isInteger(index));
    assert.equal(url.pathname, `/storage/v1/object/sign/project-media/${core.partPath(path, index)}`);
    assert.equal(url.searchParams.get('token'), 'fixture-token');
    assert.equal(headers.get('apikey'), null, 'Media GET needs only its validated signed URL');
    assert.equal(init.referrerPolicy, 'no-referrer');
    const partSize = Math.min(core.PART_BYTES, size - index * core.PART_BYTES);
    const range = core.byteRange(headers.get('range'), partSize);
    assert.ok(range);
    if (media) return media({ index, range, partSize, init, canceled });
    assert.ok(range.end - range.start < 1024, 'Tests never allocate a whole large part');
    const bytes = Uint8Array.from({ length: range.end - range.start + 1 }, (_, offset) => byteAt(index * core.PART_BYTES + range.start + offset));
    return new Response(bytes, { status: 206, headers: {
      'content-range': `bytes ${range.start}-${range.end}/${partSize}`, 'content-length': String(bytes.length),
    } });
  };
  const options = { supabaseUrl: origin, publishableKey: 'sb_publishable_fixture', fetch: fetcher };
  const request = (headers = {}, changes = {}) => new Request('https://portalink.example/api/public-project-audio?' + new URLSearchParams({ project: projectId, attachment: path }), {
    headers: { authorization: 'Bearer visitor-secret', cookie: 'private-session', 'x-forwarded-for': 'private-ip', ...headers }, ...changes,
  });
  return { calls, canceled, options, request, row, revoke() { visible = false; },
    serve: (headers, changes) => handlePublicProjectAudio(request(headers, changes), options) };
}

test('native ranges stream across canonical parts with correct WAV headers and no visitor credentials', async () => {
  const h = fixture(), start = core.PART_BYTES - 4, end = core.PART_BYTES + 6;
  const response = await h.serve({ range: `bytes=${start}-${end}` });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-type'), 'audio/wav');
  assert.equal(response.headers.get('accept-ranges'), 'bytes');
  assert.equal(response.headers.get('content-range'), `bytes ${start}-${end}/${h.row.size_bytes}`);
  assert.equal(response.headers.get('content-length'), '11');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(response.headers.get('content-disposition'), /inline; filename\*=UTF-8''World%20above.wav/);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], Array.from({ length: 11 }, (_, index) => byteAt(start + index)));
  assert.equal(h.calls.filter(call => call.url.pathname.includes('/object/sign/project-media/')).length, 2);
});

test('HEAD returns native metadata without signing or fetching bytes, and unsatisfied ranges never sign', async () => {
  for (const headers of [{}, { range: 'bytes=0-1' }]) {
    const h = fixture(), response = await h.serve(headers, { method: 'HEAD' });
    assert.equal(response.status, headers.range ? 206 : 200);
    assert.equal(await response.text(), '');
    assert.equal(response.headers.get('content-length'), headers.range ? '2' : String(h.row.size_bytes));
    assert.equal(h.calls.length, 1);
  }
  for (const range of ['bytes=999999999999-', 'bytes=10-2', 'bytes=0-1,3-4', 'nonsense']) {
    const h = fixture(), response = await h.serve({ range });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get('content-range'), `bytes */${h.row.size_bytes}`);
    assert.equal(h.calls.length, 1);
  }
});

test('hosted fetch compatibility preserves HEAD and native byte ranges without unsupported request options', async () => {
  const h = fixture(), upstream = h.options.fetch, attempts = [];
  h.options.fetch = async (input, init = {}) => {
    attempts.push(init);
    // Model older Workers rejecting unsupported options before contacting the origin.
    if (init.redirect === 'error') throw new TypeError('Unsupported redirect mode');
    if (Object.hasOwn(init, 'cache')) throw new TypeError('Unsupported cache option');
    return upstream(input, init);
  };
  const head = await h.serve({}, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(h.row.size_bytes));
  assert.equal(await head.text(), '');
  assert.equal(attempts.length, 1, 'HEAD only revalidates anonymous metadata');
  const start = core.PART_BYTES - 2, response = await h.serve({ range: `bytes=${start}-${start + 4}` });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], Array.from({ length: 5 }, (_, index) => byteAt(start + index)));
  assert.equal(attempts.length, 5, 'Range fetch validates metadata, signs and streams the two bounded parts');
});

test('manual redirects at metadata, signing and byte fetches fail closed without following their destination', async () => {
  for (const stage of ['metadata', 'signing', 'media']) {
    const h = fixture(), upstream = h.options.fetch, calls = [];
    h.options.fetch = async (input, init = {}) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      assert.equal(url.origin, origin, 'Redirect destinations must never receive a request');
      assert.equal(init.redirect, 'manual');
      assert.equal(Object.hasOwn(init, 'cache'), false);
      assert.equal(new Headers(init.headers).get('cache-control'), 'no-store');
      const currentStage = url.pathname.startsWith('/rest/') ? 'metadata'
        : init.method === 'POST' ? 'signing' : 'media';
      return currentStage === stage ? new Response(null, { status: 302, headers: { location: 'https://evil.example/private?token=secret' } })
        : upstream(input, init);
    };
    const response = await h.serve({ range: 'bytes=0-1' });
    assert.equal(response.status, 502, stage);
    assert.equal(await response.text(), 'Audio unavailable.');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('location'), null);
    assert.equal(calls.length, ['metadata', 'signing', 'media'].indexOf(stage) + 1);
  }
});

test('full small audio and suffix seeking use real media; only requested parts are signed', async () => {
  const small = fixture({ size: 23 }), full = await small.serve();
  assert.equal(full.status, 200);
  assert.equal((await full.arrayBuffer()).byteLength, 23);
  const large = fixture(), tail = await large.serve({ range: 'bytes=-5' });
  assert.equal(tail.status, 206);
  assert.equal((await tail.arrayBuffer()).byteLength, 5);
  const signed = large.calls.find(call => call.init.method === 'POST');
  assert.deepEqual(JSON.parse(signed.init.body).paths, [core.partPath(path, 1)]);
});

test('known audio extensions retain native playback when the browser persists an empty or generic MIME', async () => {
  for (const mime of ['', 'application/octet-stream', ' Application/Octet-Stream; original=true ', ' Audio/WAV; codecs=pcm ']) {
    const h = fixture({ size: 23, changeRow: row => { row.mime_type = mime; row.file_name = 'World above.WAV'; } });
    const response = await h.serve();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.equal((await response.arrayBuffer()).byteLength, 23);
  }
  for (const mime of ['', 'application/octet-stream', 'text/html', 'image/png']) {
    const h = fixture({ changeRow: row => { row.mime_type = mime; row.file_name = mime.startsWith('application') || !mime ? 'unknown.bin' : 'World above.wav'; } });
    assert.equal((await h.serve({ range: 'bytes=0-1' })).status, 404);
    assert.equal(h.calls.length, 1);
  }
});

test('valid declared audio formats use the device native support rather than a second codec allowlist', async () => {
  for (const mime of ['audio/aiff', 'audio/x-caf', 'audio/vnd.wave']) {
    const h = fixture({ size: 23, changeRow: row => { row.mime_type = mime; } });
    const response = await h.serve();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), mime);
    assert.equal((await response.arrayBuffer()).byteLength, 23);
  }
  for (const mime of ['audio/*', 'audio/', 'audio/ bad', 'text/html', 'image/png']) {
    const h = fixture({ changeRow: row => { row.mime_type = mime; } });
    assert.equal((await h.serve({ range: 'bytes=0-1' })).status, 404);
    assert.equal(h.calls.length, 1);
  }
});

test('missing, private, hidden, mismatched or non-ready audio fails closed before signing', async () => {
  const changes = [
    row => { row.kind = 'video'; }, row => { row.status = 'processing'; },
    row => { row.id = 'other'; }, row => { row.project_id = categoryId; },
    row => { row.project.id = categoryId; }, row => { row.project.is_hidden = true; },
    row => { row.project.profile.is_private = true; }, row => { row.project.profile.id = categoryId; },
    row => { row.project.category.is_hidden = true; }, row => { row.project.category.id = draftId; },
    row => { row.project.category.profile_id = categoryId; }, row => { row.project.profile = null; },
  ];
  for (const changeRow of changes) {
    const h = fixture({ changeRow }), response = await h.serve({ range: 'bytes=0-1' });
    assert.equal(response.status, 404);
    assert.equal(await response.text(), 'Audio unavailable.');
    assert.equal(h.calls.length, 1);
  }
  const h = fixture(); h.revoke();
  assert.equal((await h.serve()).status, 404);
});

test('storage identity, multipart size, media type and filename are validated independently of RLS', async () => {
  for (const changeRow of [
    row => { row.storage_path = row.storage_path.replace(profileId, categoryId); },
    row => { row.storage_path = row.storage_path.replace(draftId, '..'); },
    row => { row.storage_path = row.storage_path.replace(draftId, '%2e%2e'); },
    row => { row.storage_path = row.storage_path.replace(draftId, 'draft'); },
    row => { row.storage_path = row.storage_path.replace(objectId, 'file'); },
    row => { row.storage_path = row.storage_path.replace(core.MANIFEST_SUFFIX, ''); },
    row => { row.metadata = {}; }, row => { row.metadata.multipart.partCount++; },
    row => { row.size_bytes++; }, row => { row.metadata.multipart = core.multipartSpec(core.PART_BYTES * 10_001); row.size_bytes = row.metadata.multipart.sizeBytes; },
    row => { row.mime_type = 'text/html'; }, row => { row.file_name = 'file\r\nx-secret: value'; },
  ]) {
    const h = fixture({ changeRow });
    assert.equal((await h.serve({ range: 'bytes=0-1' })).status, 404);
    assert.equal(h.calls.length, 1);
  }
});

test('query/config validation rejects injection, duplicate/extra parameters and arbitrary service hosts before network', async () => {
  const h = fixture(), noFetch = { ...h.options, fetch: () => assert.fail('No network for invalid request') };
  for (const query of [
    'project=bad&attachment=file', `project=${projectId}&attachment=../file`, `project=${projectId}&attachment=bad%28eq.secret%29`,
    `project=${projectId}&attachment=file&project=${projectId}`, `project=${projectId}&attachment=file&url=https://evil.example`,
    `project=${projectId}&attachment=${'x'.repeat(1025)}`,
  ]) assert.equal((await handlePublicProjectAudio(new Request(`https://site.example/api/public-project-audio?${query}`), noFetch)).status, 400);
  for (const supabaseUrl of ['https://evil.example', 'http://fixture.supabase.co', origin + '/private', 'https://secret@fixture.supabase.co', origin + '?token=x']) {
    assert.equal((await handlePublicProjectAudio(h.request(), { ...noFetch, supabaseUrl })).status, 503);
  }
  const method = await handlePublicProjectAudio(h.request({}, { method: 'POST' }), noFetch);
  assert.equal(method.status, 405); assert.equal(method.headers.get('allow'), 'GET, HEAD');
});

test('missing, duplicate, foreign, redirected or malformed signed parts never become a media URL', async () => {
  for (const mutate of [
    () => [], values => [{ ...values[0], error: 'Private upstream reason with token' }],
    values => [{ ...values[0], path: 'other' }],
    values => [{ ...values[0], signedURL: 'https://evil.example/file?token=secret' }],
    values => [{ ...values[0], signedURL: `/object/sign/project-media/other?token=secret` }],
    values => [{ ...values[0], signedURL: values[0].signedURL + '&download=1' }],
    values => [{ ...values[0], signedURL: values[0].signedURL + '#secret' }],
  ]) {
    const h = fixture({ sign: values => json(mutate(values)) }), response = await h.serve({ range: 'bytes=0-1' });
    assert.equal(response.status, 502);
    assert.equal(await response.text(), 'Audio unavailable.');
    assert.equal(h.calls.length, 2);
  }
  const redirect = fixture({ sign: () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }) });
  assert.equal((await redirect.serve({ range: 'bytes=0-1' })).status, 502);
  const duplicate = fixture({ sign: values => json([values[0], values[0]]) });
  assert.equal((await duplicate.serve({ range: `bytes=${core.PART_BYTES - 1}-${core.PART_BYTES}` })).status, 502);
});

test('every new native request rechecks public visibility after privacy revocation and HEAD cannot bypass it', async () => {
  const h = fixture(), first = await h.serve({ range: 'bytes=0-1' });
  assert.equal(first.status, 206); await first.arrayBuffer();
  const signedBefore = h.calls.filter(call => call.init.method === 'POST').length;
  h.revoke();
  for (const method of ['GET', 'HEAD']) assert.equal((await h.serve({ range: 'bytes=2-3' }, { method })).status, 404);
  assert.equal(h.calls.filter(call => call.url.pathname.startsWith('/rest/')).length, 3);
  assert.equal(h.calls.filter(call => call.init.method === 'POST').length, signedBefore);
});

test('canceling playback cancels the active upstream body without loading later parts', async () => {
  let partSignal;
  const h = fixture({ media: ({ index, range, partSize, init, canceled }) => {
    partSignal = init.signal;
    return new Response(new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(8)); },
      cancel() { canceled.push(index); },
    }), { status: 206, headers: { 'content-range': `bytes ${range.start}-${range.end}/${partSize}`, 'content-length': String(range.end - range.start + 1) } });
  } });
  const response = await h.serve(), reader = response.body.getReader();
  assert.equal((await reader.read()).value.length, 8);
  await reader.cancel();
  assert.equal(partSignal.aborted, true);
  assert.deepEqual(h.canceled, [0]);
  assert.equal(h.calls.filter(call => call.url.pathname.includes('/object/sign/project-media/')).length, 1);
});

test('upstream failures and oversized metadata expose fixed failures rather than private storage errors', async () => {
  const h = fixture();
  for (const fetcher of [
    async () => new Response('private-secret-token', { status: 403 }),
    async () => json({ private: 'not a row array' }),
    async () => new Response('x'.repeat(256 * 1024 + 1)),
    async () => { throw new Error('signed URL secret'); },
  ]) {
    const response = await handlePublicProjectAudio(h.request(), { ...h.options, fetch: fetcher });
    assert.ok([404, 502].includes(response.status));
    assert.equal(await response.text(), 'Audio unavailable.');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
});
