import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const { linkVideoSoundtrack } = sourceModule('src/components/media/videoSoundtrackPlayback.ts');
const { createModelResourceResolver, modelResourcePath } = sourceModule('src/components/media/modelResourceUrls.ts');

function playback({ active = true, start = 30, videoDuration = 130, audioDuration = 190 } = {}) {
  class Media extends EventTarget {
    paused = true; ended = false; error = null; seeking = false; currentTime = 0; playbackRate = 1; muted = false; defaultMuted = false; volume = 1;
    duration = 0; plays = 0;
    play() { this.plays++; this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    emit(name, values = {}) { Object.assign(this, values); this.dispatchEvent(new Event(name)); }
  }
  const video = new Media(), audio = new Media(), errors = [];
  video.duration = videoDuration; audio.duration = audioDuration;
  const stop = linkVideoSoundtrack(video, audio, start, active, message => errors.push(message));
  return { video, audio, errors, stop, async settle() { await Promise.resolve(); await Promise.resolve(); } };
}

test('replacement soundtrack uses the video clock and chosen offset, and the original video stays muted', async () => {
  const h = playback(); assert.equal(h.audio.currentTime, 30); assert.equal(h.audio.plays, 0);
  assert.equal(h.video.muted, true);
  h.video.emit('play', { paused: false }); await h.settle(); assert.equal(h.audio.paused, false);
  h.video.emit('timeupdate', { currentTime: 48 }); assert.equal(h.audio.currentTime, 78);
  h.video.emit('volumechange', { muted: false }); assert.equal(h.video.muted, true);
  h.video.emit('pause', { paused: true }); assert.equal(h.audio.paused, true); h.stop();
});

test('seeking and playback-rate changes synchronize while video buffering and ending stop the soundtrack', async () => {
  const h = playback(); h.video.emit('play', { paused: false }); await h.settle();
  h.video.emit('seeking', { seeking: true, currentTime: 60 }); assert.equal(h.audio.currentTime, 90); assert.equal(h.audio.paused, true);
  h.video.emit('seeked', { seeking: false }); await h.settle(); assert.equal(h.audio.paused, false);
  h.video.emit('ratechange', { playbackRate: 1.5 }); assert.equal(h.audio.playbackRate, 1.5);
  h.video.emit('waiting'); assert.equal(h.audio.paused, true);
  h.video.emit('playing'); await h.settle(); assert.equal(h.audio.paused, false);
  h.video.emit('ended', { ended: true }); assert.equal(h.audio.paused, true); h.stop();
});

test('inactive and disposed transports never restart media, including delayed play settlement', async () => {
  const inactive = playback({ active: false }); inactive.video.emit('play', { paused: false }); assert.equal(inactive.audio.plays, 0); inactive.stop();
  const h = playback(); h.video.emit('play', { paused: false }); h.stop(); await h.settle();
  assert.equal(h.audio.paused, true); assert.equal(h.video.paused, true);
  const calls = h.audio.plays; h.video.emit('playing', { paused: false }); assert.equal(h.audio.plays, calls);
});

test('short or failed soundtrack stops the picture and exposes an actionable error', () => {
  const short = playback({ audioDuration: 140 }); assert.match(short.errors[0], /complete video/); assert.equal(short.video.paused, true); short.stop();
  const h = playback(); h.audio.emit('error', { error: { code: 3 } }); assert.match(h.errors[0], /soundtrack/); assert.equal(h.video.paused, true); h.stop();
});

test('soundtrack buffering stops the picture rather than allowing audible drift', () => {
  const h = playback(); h.video.emit('play', { paused: false }); h.audio.emit('waiting');
  assert.equal(h.video.paused, true); assert.equal(h.audio.paused, true); assert.match(h.errors[0], /buffering/); h.stop();
});

test('paused or inactive soundtrack preload does not report a playback failure', () => {
  for (const active of [false, true]) {
    const h = playback({ active }); h.audio.emit('waiting'); assert.deepEqual(h.errors, []); assert.equal(h.audio.plays, 0); h.stop();
  }
});

const model = (sourceUrl = 'https://storage.test/private/id.gltf?token=example') => ({ fileName: 'arc.gltf', sourceUrl,
  metadata: { relativePath: 'arc.gltf', modelResourceUris: ['arc.bin', 'textures/base%20color.png'] } });
const resources = [
  { id: 'buffer', fileName: 'arc.bin', sourceUrl: 'https://storage.test/private/opaque-buffer', metadata: { relativePath: 'arc.bin' } },
  { id: 'texture', fileName: 'base color.png', sourceUrl: 'https://storage.test/private/opaque-texture', metadata: { relativePath: 'textures/base color.png' } },
];

test('GLTF references bind by preserved relative paths while signed original URLs remain intact', () => {
  const main = model(), original = JSON.stringify(resources), resolve = createModelResourceResolver(main, resources);
  assert.equal(resolve(main.sourceUrl), main.sourceUrl);
  assert.equal(resolve('https://storage.test/private/arc.bin'), resources[0].sourceUrl);
  assert.equal(resolve('textures/base%20color.png'), resources[1].sourceUrl);
  assert.equal(JSON.stringify(resources), original);
});

test('local blob previews resolve the same GLTF resource roles', () => {
  const main = model('blob:https://portalink.test/model-local'), resolve = createModelResourceResolver(main, resources);
  assert.equal(resolve('blob:https://portalink.test/arc.bin'), resources[0].sourceUrl);
  assert.equal(resolve('data:image/png;base64,AA=='), 'data:image/png;base64,AA==');
});

test('missing, ambiguous and outside-project resource references fail before network loading', () => {
  assert.throws(() => createModelResourceResolver(model(), resources.slice(0, 1)), /Missing or ambiguous/);
  assert.throws(() => createModelResourceResolver(model(), [...resources, resources[0]]), /Missing or ambiguous/);
  const resolve = createModelResourceResolver(model(), resources);
  assert.throws(() => resolve('https://outside.test/texture.png'), /outside/);
  for (const value of ['https://outside.test/x', '//outside.test/x', '../x', '%2E%2E/x', 'bad%00name']) assert.equal(modelResourcePath(value), null, value);
});
