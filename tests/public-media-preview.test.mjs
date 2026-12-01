import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { publicMediaPreviewPlugin } from '../scripts/public-media-preview.mjs';

function execute(path, require = () => ({})) {
  const exports = {};
  const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('import.meta.env.VITE_SUPABASE_URL', 'undefined');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, require, URL, Request, Response, Headers, AbortSignal, crypto, Uint8Array });
  return exports;
}
const urls = execute('src/features/media/publicMediaUrl.ts');
const handler = execute('src/server/publicMedia.ts', () => urls);

function harness(module = handler, audioModule) {
  let middleware, loaded = 0, passed = 0;
  const loadedPaths = [];
  const plugin = publicMediaPreviewPlugin({ supabaseUrl: 'https://fixture.supabase.co', publishableKey: 'sb_publishable_fixture' });
  plugin.configureServer({
    middlewares: { use(value) { middleware = value; } },
    async ssrLoadModule(path) {
      loaded++; loadedPaths.push(path);
      if (path === '/src/server/publicProjectAudio.ts') { assert.ok(audioModule); return audioModule; }
      assert.equal(path, '/src/server/publicMedia.ts'); return module;
    },
  });
  const start = (url, method = 'GET', headers = {}) => {
      const incoming = Object.assign(new EventEmitter(), { url, method, headers });
      const response = new PassThrough();
      const parts = [];
      response.headers = {};
      response.setHeader = (name, value) => { response.headers[name] = value; };
      response.on('data', chunk => parts.push(chunk));
      const completed = middleware(incoming, response, () => { passed++; response.end(); });
      return { incoming, response, parts, completed };
  };
  return { plugin, loadedPaths, start, get loaded() { return loaded; }, get passed() { return passed; },
    async request(url, method = 'GET', headers = {}) {
      const {response, parts, completed} = start(url, method, headers);
      await completed;
      return { status: response.statusCode, headers: response.headers, body: Buffer.concat(parts).toString() };
    },
  };
}

test('Vite media middleware preserves app/private-original routes and runs only in development', async () => {
  const h = harness();
  assert.equal(h.plugin.apply, 'serve');
  for (const path of ['/share/profile', '/assets/app.js', '/__portalink_media/original.pdf', '/api/media-interactions']) await h.request(path);
  assert.equal(h.passed, 4);
  assert.equal(h.loaded, 0);
});

test('unsupported public-media prefixes return 404, never the SPA fallback', async () => {
  const h = harness();
  for (const path of ['/media/project-media/private.pdf', '/media', '/media/covers-not/file']) {
    const response = await h.request(path);
    assert.equal(response.status, 404);
    assert.equal(response.body, '');
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  assert.equal(h.passed, 0);
});

test('development uses the real worker validation without contacting Storage', async () => {
  const h = harness();
  for (const path of ['/media/covers/not-a-cover.webp', '/media/avatars/%252e%252e/private']) {
    const response = await h.request(path);
    assert.equal(response.status, 400);
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  assert.equal((await h.request('/media/covers/invalid', 'POST')).status, 405);
  assert.equal(h.passed, 0);
});

test('the response bridge streams bytes and passes only public image request headers', async () => {
  let input, options;
  const h = harness({ ...handler, async handlePublicMedia(request, config) {
    input = request; options = config;
    return new Response('fixture image', { headers: { 'content-type': 'image/webp', 'x-portalink-media-cache': 'BYPASS' } });
  } });
  const result = await h.request('/media/covers/fixture', 'GET', { accept: 'image/webp', 'if-none-match': '"old"', authorization: 'Bearer secret', cookie: 'secret=value' });
  assert.equal(result.status, 200);
  assert.equal(result.body, 'fixture image');
  assert.equal(result.headers['x-portalink-media-cache'], 'BYPASS');
  assert.deepEqual([...input.headers], [['accept', 'image/webp'], ['if-none-match', '"old"']]);
  assert.equal(options.supabaseUrl, 'https://fixture.supabase.co');
  assert.equal(options.publishableKey, undefined, 'The public image module keeps its existing options contract');
});

test('public audio loads only its real handler module and streams native ranges without private request headers', async () => {
  let input, options, body;
  const started = Promise.withResolvers();
  const h = harness(handler, { async handlePublicProjectAudio(request, config) {
    input = request; options = config;
    started.resolve();
    return new Response(new ReadableStream({ start(controller) { body = controller; controller.enqueue(new TextEncoder().encode('RIFF')); } }), {
      status: 206, headers: {'content-type': 'audio/wav', 'content-range': 'bytes 0-7/100', 'content-length': '8', 'accept-ranges': 'bytes', 'cache-control': 'private, no-store'},
    });
  } });
  const transfer = h.start('/api/public-project-audio?project=public&attachment=track', 'GET', {
    range: 'bytes=0-7', accept: 'text/html', 'if-none-match': 'private-cache', authorization: 'Bearer secret', cookie: 'secret=value', 'x-forwarded-for': 'private-ip',
  });
  await started.promise; await setImmediate();
  assert.equal(Buffer.concat(transfer.parts).toString(), 'RIFF', 'The first audio bytes arrive without buffering the whole response');
  transfer.incoming.emit('close');
  assert.equal(input.signal.aborted, false, 'A finished GET request must not cancel its still-streaming response');
  body.enqueue(new TextEncoder().encode('WAVE')); body.close();
  await transfer.completed;
  assert.equal(transfer.response.statusCode, 206);
  assert.equal(Buffer.concat(transfer.parts).toString(), 'RIFFWAVE');
  assert.equal(transfer.response.headers['content-range'], 'bytes 0-7/100');
  assert.equal(transfer.response.headers['content-type'], 'audio/wav');
  assert.equal(transfer.response.headers['accept-ranges'], 'bytes');
  assert.deepEqual([...input.headers], [['range', 'bytes=0-7']]);
  assert.deepEqual(options, {supabaseUrl: 'https://fixture.supabase.co', publishableKey: 'sb_publishable_fixture'});
  assert.deepEqual(h.loadedPaths, ['/src/server/publicProjectAudio.ts']);
  assert.equal(h.passed, 0);
  assert.equal(input.signal.aborted, false, 'Successful response completion must not mark the request aborted');
  assert.equal(transfer.incoming.listenerCount('aborted'), 0);
});

test('audio HEAD preserves native metadata without a body and lookalike routes remain outside this middleware', async () => {
  let input;
  const h = harness(handler, { async handlePublicProjectAudio(request) {
    input = request;
    return new Response(null, {status: 206, headers: {'content-type': 'audio/wav', 'content-range': 'bytes 0-1/100', 'content-length': '2'}});
  } });
  const result = await h.request('/api/public-project-audio?project=public&attachment=track', 'HEAD', {range: 'bytes=0-1', authorization: 'Bearer secret'});
  assert.equal(input.method, 'HEAD'); assert.equal(input.signal.aborted, false);
  assert.deepEqual([...input.headers], [['range', 'bytes=0-1']]);
  assert.equal(result.status, 206); assert.equal(result.body, '');
  assert.equal(result.headers['content-length'], '2');
  await h.request('/api/public-project-audio/other');
  assert.equal(h.passed, 1); assert.equal(h.loaded, 1);
});

test('disconnecting a native audio response aborts the handler request and cancels the streamed body', async () => {
  let input, canceled = 0;
  const started = Promise.withResolvers();
  const h = harness(handler, { async handlePublicProjectAudio(request) {
    input = request; started.resolve();
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array([1, 2, 3, 4])); },
      cancel() { canceled++; },
    }), {status: 206, headers: {'content-type': 'audio/wav'}});
  } });
  const transfer = h.start('/api/public-project-audio?project=public&attachment=track');
  await started.promise; await setImmediate();
  assert.equal(input.signal.aborted, false);
  transfer.response.destroy();
  await transfer.completed;
  assert.equal(input.signal.aborted, true);
  assert.equal(canceled, 1);
  assert.equal(transfer.incoming.listenerCount('aborted'), 0);
});

test('canceling an incoming audio request aborts pending handler work before response streaming', async () => {
  let input;
  const started = Promise.withResolvers();
  const h = harness(handler, { async handlePublicProjectAudio(request) {
    input = request; started.resolve();
    await new Promise((resolve, reject) => request.signal.addEventListener('abort', () => reject(new Error('Canceled')), {once: true}));
    assert.fail('Aborted metadata must not produce a response body');
  } });
  const transfer = h.start('/api/public-project-audio?project=public&attachment=track');
  await started.promise; transfer.incoming.emit('aborted');
  await transfer.completed;
  assert.equal(input.signal.aborted, true);
  assert.equal(transfer.response.statusCode, 502);
  assert.equal(transfer.incoming.listenerCount('aborted'), 0);
});
