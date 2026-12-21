import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function fixture({ active = true, playing = false, videoDuration = 20, loop = true } = {}) {
  const document = new EventTarget(); document.visibilityState = 'visible';
  class Media extends EventTarget {
    paused = true; ended = false; error = null; seeking = false;
    currentTime = 0; duration = videoDuration; playbackRate = 1; muted = false; defaultMuted = false;
    playCalls = 0; pauseCalls = 0;
    play() { this.playCalls++; this.paused = false; return Promise.resolve(); }
    pause() { this.pauseCalls++; this.paused = true; }
    emit(name, patch = {}) { Object.assign(this, patch); this.dispatchEvent(new Event(name)); }
  }
  const audio = new Media(), video = new Media(); audio.paused = !playing;
  const { linkAudioVisualPlayback } = sourceModule('src/components/media/useAudioVisualPlayback.ts', { react: {} }, { document });
  const blocked = [];
  const stop = linkAudioVisualPlayback(audio, video, active, value => blocked.push(value), loop);
  return { audio, video, document, stop, blocked, link: linkAudioVisualPlayback, async settled() { await Promise.resolve(); await Promise.resolve(); } };
}

test('a paused audio track never starts its muted visual or the audio itself', () => {
  const h = fixture();
  assert.equal(h.video.playCalls, 0); assert.equal(h.audio.playCalls, 0);
  assert.equal(h.video.muted, true); assert.equal(h.video.defaultMuted, true); h.stop();
});

test('explicit non-looping artwork freezes at its end while the original audio continues', async () => {
  const h = fixture({ loop: false });
  h.audio.emit('play', { paused: false, currentTime: 10 }); await h.settled(); assert.equal(h.video.paused, false);
  h.audio.emit('timeupdate', { currentTime: 49 }); assert.equal(h.video.currentTime, 20); assert.equal(h.video.paused, true);
  assert.equal(h.audio.paused, false); assert.equal(h.audio.playCalls, 0);
  h.audio.emit('seeked', { currentTime: 3 }); await h.settled(); assert.equal(h.video.currentTime, 3); assert.equal(h.video.paused, false); h.stop();
});

test('audio play and pause own the visual, with full-video modulo looping across a long track', async () => {
  const h = fixture();
  h.audio.emit('play', { paused: false, currentTime: 3601 }); await h.settled();
  assert.equal(h.video.paused, false); assert.equal(h.video.currentTime, 1);
  h.audio.emit('timeupdate', { currentTime: 3647 }); assert.equal(h.video.currentTime, 7);
  h.audio.emit('pause', { paused: true }); assert.equal(h.video.paused, true);
  assert.equal(h.audio.playCalls, 0); h.stop();
});

test('seeking while playing pauses the visual until the audio seek completes', async () => {
  const h = fixture({ playing: true }); await h.settled();
  h.audio.emit('seeking', { seeking: true, currentTime: 83 });
  assert.equal(h.video.paused, true); assert.equal(h.video.currentTime, 3);
  h.audio.emit('seeked', { seeking: false }); await h.settled();
  assert.equal(h.video.paused, false); assert.equal(h.video.currentTime, 3); h.stop();
});

test('seeking a paused audio track updates the visual frame without starting either file', () => {
  const h = fixture(); h.audio.emit('seeked', { currentTime: 49 });
  assert.equal(h.video.currentTime, 9); assert.equal(h.video.playCalls, 0); assert.equal(h.audio.playCalls, 0); h.stop();
});

test('waiting audio freezes the visual and playing resumes from the audio clock', async () => {
  const h = fixture({ playing: true }); await h.settled();
  h.audio.emit('waiting'); assert.equal(h.video.paused, true);
  h.audio.emit('timeupdate', { currentTime: 27 }); assert.equal(h.video.paused, true);
  h.audio.emit('playing'); await h.settled();
  assert.equal(h.video.paused, false); assert.equal(h.video.currentTime, 7); h.stop();
});

test('audio end, error and source empty stop the visual without restarting audio', async () => {
  for (const name of ['ended', 'error', 'emptied']) {
    const h = fixture({ playing: true }); await h.settled();
    h.audio.emit(name, name === 'ended' ? { ended: true } : name === 'error' ? { error: { code: 3 } } : { paused: true });
    h.video.emit('canplay'); assert.equal(h.video.paused, true);
    assert.equal(h.audio.playCalls, 0); h.stop();
  }
});

test('queued stopping events cannot pause a newer resumed audio transport', async () => {
  const h = fixture({ playing: true }); await h.settled();
  for (const event of ['pause', 'ended', 'error', 'emptied']) {
    h.audio.emit(event); assert.equal(h.video.paused, false, event);
  }
  h.stop();
});

test('playback-rate changes follow the audio and missing video metadata never creates an invalid seek', async () => {
  const h = fixture({ playing: true, videoDuration: NaN }); await h.settled();
  h.audio.emit('ratechange', { playbackRate: 2, currentTime: 31 });
  assert.equal(h.video.playbackRate, 2); assert.equal(h.video.currentTime, 0);
  h.video.emit('loadedmetadata', { duration: 12 }); assert.equal(h.video.currentTime, 7); h.stop();
});

test('hidden and inactive views never play visuals; returning visible uses the current audio position', async () => {
  const inactive = fixture({ active: false, playing: true });
  inactive.audio.emit('playing'); assert.equal(inactive.video.playCalls, 0); inactive.stop();
  const h = fixture({ playing: true }); await h.settled();
  h.document.visibilityState = 'hidden'; h.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(h.video.paused, true);
  h.audio.currentTime = 68; h.document.visibilityState = 'visible'; h.document.dispatchEvent(new Event('visibilitychange'));
  await h.settled(); assert.equal(h.video.paused, false); assert.equal(h.video.currentTime, 8); h.stop();
});

test('the companion remains muted after an external volume change', () => {
  const h = fixture(); h.video.emit('volumechange', { muted: false });
  assert.equal(h.video.muted, true); h.stop();
});

test('cleanup removes events and a late play completion cannot revive a detached visual', async () => {
  const h = fixture(); let complete;
  h.video.play = () => new Promise(resolve => { complete = resolve; });
  h.audio.emit('play', { paused: false }); h.stop();
  h.audio.emit('playing', { currentTime: 9 }); h.video.emit('loadedmetadata', { duration: 5 });
  complete(); await h.settled(); assert.equal(h.video.paused, true); assert.equal(h.video.currentTime, 0);
});

test('a late play promise from a retired link cannot pause a new owner on the same video', async () => {
  const h = fixture(); let complete;
  h.video.play = () => new Promise(resolve => { complete = resolve; });
  h.audio.emit('play', { paused: false }); h.stop();
  h.video.play = function() { this.paused = false; return Promise.resolve(); };
  const stopNew = h.link(h.audio, h.video, true); await h.settled();
  complete(); await h.settled(); assert.equal(h.video.paused, false); stopNew();
});

test('an autoplay denial exposes gesture recovery without repeated background attempts or audio changes', async () => {
  const h = fixture(); let attempts = 0;
  h.video.play = () => { attempts++; return Promise.reject(Object.assign(new Error('gesture required'), { name: 'NotAllowedError' })); };
  h.audio.emit('play', { paused: false }); await h.settled();
  assert.deepEqual(h.blocked, [true]);
  h.audio.emit('timeupdate', { currentTime: 6 }); h.video.emit('canplay');
  assert.equal(attempts, 1); assert.equal(h.audio.playCalls, 0); assert.equal(h.audio.pauseCalls, 0);
  h.video.emit('playing', { paused: false }); assert.deepEqual(h.blocked, [true, false]); h.stop();
});

test('a rejected visual play never pauses or retries the audio', async () => {
  const h = fixture(); h.video.play = () => Promise.reject(new Error('Video unavailable'));
  h.audio.emit('play', { paused: false }); await h.settled();
  assert.equal(h.audio.paused, false); assert.equal(h.audio.pauseCalls, 0); assert.equal(h.audio.playCalls, 0); h.stop();
});
