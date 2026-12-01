import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const track = { key: 'creator/track', url: 'https://audio.test/track.m4a' };
const secondTrack = { key: 'creator/second-track', url: 'https://audio.test/second-track.m4a' };
const otherTrack = { key: 'another-creator/track', url: 'https://audio.test/another-track.m4a' };
const artwork = { avatar: 'https://images.test/swim-cover.png', title: 'Swim', artist: 'Tripolism' };

/** Run the actual component's queue projection before passing it to the real
 * playback manager. Profile identity is deliberately different from the song. */
function componentSources(tracks) {
  const source = ts.createSourceFile('ProfileAudio.tsx', readFileSync(new URL('../src/components/profile/ProfileAudio.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'ProfileAudio');
  const sources = component.body.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
    .find(node => node.name.getText(source) === 'sources');
  assert.ok(sources?.initializer, 'ProfileAudio must prepare the enabled playback queue');
  const exports = {};
  vm.runInNewContext(ts.transpileModule(`const sources = ${sources.initializer.getText(source)}; exports.sources = sources;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, tracks, useMemo: factory => factory(), profileName: 'Wrong profile name', artwork: 'https://images.test/wrong-profile-art.png' });
  return exports.sources;
}

function createPlayback({ autoplayAllowed = true, adjustableVolume = true, mediaSessionSupported = false, audioOutput } = {}) {
  let canPlay = autoplayAllowed;
  const players = [];
  const attempts = [];
  const outputs = [];
  const mediaSession = mediaSessionSupported ? { metadata: null } : undefined;

  class AudioFixture extends EventTarget {
    paused = true;
    currentTime = 0;
    duration = 180;
    error = null;
    ended = false;
    #volume = 1;
    #src;

    get src() { return this.#src; }
    set src(next) {
      this.#src = next;
      this.currentTime = 0;
      this.ended = false;
    }

    get volume() { return this.#volume; }
    set volume(next) {
      if (!adjustableVolume || this.#volume === next) return;
      this.#volume = next;
      this.dispatchEvent(new Event('volumechange'));
    }

    constructor() {
      super();
      players.push(this);
    }

    play() {
      attempts.push({ source: this.src, position: this.currentTime });
      if (!canPlay) return Promise.reject(new DOMException('User activation required', 'NotAllowedError'));
      this.paused = false;
      queueMicrotask(() => { if (!this.paused) this.dispatchEvent(new Event('playing')); });
      return Promise.resolve();
    }

    pause() {
      if (this.paused) return;
      this.paused = true;
      queueMicrotask(() => this.dispatchEvent(new Event('pause')));
    }

    removeAttribute(name) {
      if (name === 'src') this.src = '';
    }

    load() {
      this.currentTime = 0;
    }
  }

  if (audioOutput === 'sink') AudioFixture.prototype.setSinkId = async (id) => { outputs.push(id); };
  if (audioOutput === 'webkit') AudioFixture.prototype.webkitShowPlaybackTargetPicker = () => { outputs.push('webkit'); };
  const mediaDevices = audioOutput === 'sink' ? { selectAudioOutput: async () => ({ deviceId: 'selected-output' }) } : undefined;

  class MediaMetadataFixture {
    constructor({ title, artist, artwork: images }) {
      this.title = title;
      this.artist = artist;
      this.artwork = Array.from(images, ({ src }) => ({ src: new URL(src).href }));
    }
  }

  return {
    ...sourceModule('src/features/profile/profileAudioPlayback.ts', {}, {
      Audio: AudioFixture, DOMException, queueMicrotask,
      navigator: { mediaSession, mediaDevices }, MediaMetadata: mediaSessionSupported ? MediaMetadataFixture : undefined,
    }),
    attempts,
    players,
    mediaSession,
    mediaDevices,
    outputs,
    get player() { return players.find(player => player.preload === 'metadata'); },
    grantPlayback() { canPlay = true; },
  };
}

test('Now Playing uses the track cover and refreshes it without restarting playback', async () => {
  const playback = createPlayback({ mediaSessionSupported: true });
  playback.startProfileAudio(track);
  await setImmediate();
  assert.equal(playback.mediaSession.metadata, null);

  playback.startProfileAudio({ ...track, artwork });
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: artwork.avatar }]);
  assert.equal(playback.mediaSession.metadata.title, artwork.title);
  assert.equal(playback.mediaSession.metadata.artist, artwork.artist);
  const nextArtwork = { ...artwork, avatar: 'https://images.test/updated-cover.png' };
  playback.startProfileAudio({ ...track, artwork: nextArtwork });
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: nextArtwork.avatar }]);
  assert.equal(playback.attempts.length, 1);

  playback.toggleProfileAudio({ ...track, artwork: nextArtwork });
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: nextArtwork.avatar }]);
  playback.startProfileAudio(otherTrack);
  assert.equal(playback.mediaSession.metadata, null);
});

test('the legacy artwork helper remains profile-specific', () => {
  const customArtwork = 'https://portalink.test/assets/portalite-now-playing.png';
  const { profileAudioArtwork } = sourceModule('src/features/profile/profileAudio.ts', {
    './portalite-now-playing.png': customArtwork,
  });

  assert.equal(profileAudioArtwork('49e4e861-795a-47f2-b4a6-b071351c4d4b', artwork.avatar), customArtwork);
  assert.equal(profileAudioArtwork('another-creator', artwork.avatar), artwork.avatar);
  assert.equal(profileAudioArtwork('another-creator'), undefined);
});

test('an eligible first tap publishes Now Playing artwork, which yields to video and clears on profile exit', async () => {
  const playback = createPlayback({ autoplayAllowed: false, mediaSessionSupported: true });
  const source = { ...track, artwork };
  playback.startProfileAudio(source);
  await setImmediate();
  assert.equal(playback.mediaSession.metadata, null);
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, true);

  playback.grantPlayback();
  playback.retryProfileAudioOnGesture(source);
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: artwork.avatar }]);
  await setImmediate();

  const leaveVideo = playback.suspendProfileAudioForVideo();
  assert.equal(playback.mediaSession.metadata, null);
  const updatedArtwork = { ...artwork, avatar: 'https://images.test/avatar-during-video.png' };
  playback.startProfileAudio({ ...source, artwork: updatedArtwork });
  assert.equal(playback.mediaSession.metadata, null);
  leaveVideo();
  await setImmediate();
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: updatedArtwork.avatar }]);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);

  playback.clearProfileAudioForProfile('creator');
  assert.equal(playback.mediaSession.metadata, null);
});

test('Now Playing keeps the song title and artist when the track has no cover', async () => {
  const playback = createPlayback({ mediaSessionSupported: true });
  const { title, artist } = artwork;
  playback.startProfileAudio({ ...track, artwork: { title, artist } });
  await setImmediate();

  assert.equal(playback.mediaSession.metadata.title, 'Swim');
  assert.equal(playback.mediaSession.metadata.artist, 'Tripolism');
  assert.equal(playback.mediaSession.metadata.artwork.length, 0);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
});

test('the component queue publishes each playing track title, artist and cover, and removes stale art without restarting', async () => {
  const entries = [
    { sourceKey: track.key, track: { enabled: true, audioUrl: track.url, title: 'Swim', artist: 'Tripolism', coverUrl: artwork.avatar } },
    { sourceKey: secondTrack.key, track: { enabled: true, audioUrl: secondTrack.url, title: 'Second song', artist: 'Another artist', coverUrl: 'https://images.test/second-cover.png' } },
    { sourceKey: 'creator/disabled', track: { enabled: false, audioUrl: 'https://audio.test/disabled.m4a', title: 'Disabled', artist: 'Excluded' } },
    { sourceKey: 'creator/missing', track: { enabled: true, audioUrl: '', title: 'No audio file', artist: 'Excluded' } },
  ];
  const playback = createPlayback({ mediaSessionSupported: true });
  const sources = componentSources(entries);
  assert.equal(sources.length, 2);
  playback.setProfileAudioQueue('creator', sources, true);
  await setImmediate();
  assert.equal(playback.mediaSession.metadata.title, 'Swim');
  assert.equal(playback.mediaSession.metadata.artist, 'Tripolism');
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: artwork.avatar }]);

  playback.skipProfileAudioTrack('creator', 1);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().key, secondTrack.key);
  assert.equal(playback.mediaSession.metadata.title, 'Second song');
  assert.equal(playback.mediaSession.metadata.artist, 'Another artist');
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: entries[1].track.coverUrl }]);

  const player = playback.player, attempts = playback.attempts.length;
  playback.setProfileAudioQueue('creator', componentSources(entries.map((entry, index) => index === 1
    ? { ...entry, track: { ...entry.track, title: 'Updated song', coverUrl: null } } : entry)), true);
  assert.equal(playback.mediaSession.metadata.title, 'Updated song');
  assert.equal(playback.mediaSession.metadata.artist, 'Another artist');
  assert.deepEqual(playback.mediaSession.metadata.artwork, []);
  assert.equal(playback.player, player);
  assert.equal(playback.attempts.length, attempts);
});

test('track metadata edits during a project-media hold publish the latest song details only when playback resumes', async () => {
  const entry = { sourceKey: track.key, track: { enabled: true, audioUrl: track.url, title: 'Swim', artist: 'Tripolism', coverUrl: artwork.avatar } };
  const playback = createPlayback({ mediaSessionSupported: true });
  playback.setProfileAudioQueue('creator', componentSources([entry]), true);
  await setImmediate();
  const release = playback.suspendProfileAudioForMedia();
  assert.equal(playback.mediaSession.metadata, null);
  const updated = { ...entry, track: { ...entry.track, title: 'Updated title', artist: 'Updated artist', coverUrl: 'https://images.test/revised-cover.png' } };
  playback.setProfileAudioQueue('creator', componentSources([updated]), true);
  assert.equal(playback.mediaSession.metadata, null);
  release();
  await setImmediate();
  assert.equal(playback.mediaSession.metadata.title, updated.track.title);
  assert.equal(playback.mediaSession.metadata.artist, updated.track.artist);
  assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: updated.track.coverUrl }]);
});

test('unavailable Media Session and invalid artwork still allow playback', async () => {
  const unsupported = createPlayback();
  const invalid = createPlayback({ mediaSessionSupported: true });
  unsupported.startProfileAudio({ ...track, artwork });
  invalid.startProfileAudio({ ...track, artwork: { ...artwork, avatar: 'https://[' } });
  await setImmediate();
  assert.equal(unsupported.getProfileAudioSnapshot().playing, true);
  assert.equal(invalid.getProfileAudioSnapshot().playing, true);
  assert.equal(invalid.mediaSession.metadata, null);
});

test('volume support probes a separate source-free element without changing active playback', async () => {
  const playback = createPlayback();
  playback.startProfileAudio(track);
  await setImmediate();
  assert.equal(playback.supportsProfileAudioVolume(), true);
  assert.equal(playback.supportsProfileAudioVolume(), true);
  const probe = playback.players.find(player => player !== playback.player);
  assert.equal(playback.players.length, 2);
  assert.equal(probe.src, undefined);
  assert.equal(playback.player.volume, 1);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.equal(playback.attempts.length, 1);
});

test('volume is observable before playback and persists through playback interruptions', async () => {
  const playback = createPlayback();
  const reported = [];
  playback.subscribeProfileAudio(() => reported.push(playback.getProfileAudioSnapshot().volume));
  playback.setProfileAudioVolume(0.3);
  assert.deepEqual(reported, [0.3]);
  assert.equal(playback.attempts.length, 0);
  playback.startProfileAudio(track);
  await setImmediate();

  const leaveVideo = playback.suspendProfileAudioForVideo();
  playback.setProfileAudioVolume(0.6);
  leaveVideo();
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.equal(playback.getProfileAudioSnapshot().volume, 0.6);
  assert.equal(playback.player.volume, 0.6);
  assert.equal(playback.attempts.length, 2);

  playback.player.volume = 0.5;
  assert.equal(reported.at(-1), 0.5);
  playback.clearProfileAudio();
  assert.equal(playback.getProfileAudioSnapshot().volume, 0.5);
});

test('readback detects hardware-only volume and a setter cannot create a playback element', () => {
  const playback = createPlayback({ adjustableVolume: false });
  assert.equal(playback.supportsProfileAudioVolume(), false);
  playback.setProfileAudioVolume(0.2);
  assert.equal(playback.players.length, 1);
  assert.equal(playback.getProfileAudioSnapshot().volume, 1);
  assert.equal(playback.player, undefined);
  assert.equal(playback.attempts.length, 0);
});

test('profile entry starts audible playback once when autoplay is allowed', async () => {
  const playback = createPlayback();
  playback.startProfileAudio(track);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, false);

  playback.player.currentTime = 41;
  playback.player.dispatchEvent(new Event('timeupdate'));
  playback.startProfileAudio(track);
  await setImmediate();
  assert.deepEqual(playback.attempts, [{ source: track.url, position: 0 }]);
  assert.equal(playback.getProfileAudioSnapshot().position, 41);
});

test('browser policy denial retries the current track from an eligible gesture', async () => {
  const playback = createPlayback({ autoplayAllowed: false });
  playback.startProfileAudio(track);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, true);
  assert.equal(playback.getProfileAudioSnapshot().playing, false);

  playback.grantPlayback();
  playback.retryProfileAudioOnGesture(otherTrack);
  playback.startProfileAudio(track);
  await setImmediate();
  assert.equal(playback.attempts.length, 1, 'A stale gesture or repeated render must not retry autoplay');

  playback.retryProfileAudioOnGesture(track);
  await setImmediate();
  assert.deepEqual(playback.attempts.map(attempt => attempt.source), [track.url, track.url]);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, false);
});

test('manual Pause survives profile re-entry, gestures and a video round trip', async () => {
  const playback = createPlayback();
  playback.startProfileAudio(track);
  await setImmediate();
  playback.toggleProfileAudio(track);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, false);

  playback.startProfileAudio(track);
  playback.retryProfileAudioOnGesture(track);
  playback.suspendProfileAudioForVideo()();
  await setImmediate();
  assert.equal(playback.player.paused, true);
  assert.equal(playback.attempts.length, 1);
});

test('video holds defer entry playback until the final video closes', async () => {
  const playback = createPlayback();
  const leaveFirstVideo = playback.suspendProfileAudioForVideo();
  const leaveSecondVideo = playback.suspendProfileAudioForVideo();
  playback.startProfileAudio(track);
  playback.retryProfileAudioOnGesture(track);
  await setImmediate();
  assert.equal(playback.player.paused, true);
  assert.equal(playback.attempts.length, 0);

  leaveFirstVideo();
  await setImmediate();
  assert.equal(playback.attempts.length, 0);
  leaveSecondVideo();
  await setImmediate();
  assert.equal(playback.attempts.length, 1);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
});

test('a gesture during a video hold cannot retry blocked autoplay', async () => {
  const playback = createPlayback({ autoplayAllowed: false });
  playback.startProfileAudio(track);
  await setImmediate();
  const leaveVideo = playback.suspendProfileAudioForVideo();

  playback.grantPlayback();
  playback.retryProfileAudioOnGesture(track);
  await setImmediate();
  assert.equal(playback.attempts.length, 1);
  assert.equal(playback.player.paused, true);

  leaveVideo();
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, true);
  assert.equal(playback.attempts.length, 1, 'Ending a hold must not spend a gesture denied during the hold');

  playback.retryProfileAudioOnGesture(track);
  await setImmediate();
  assert.equal(playback.attempts.length, 2);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
});

test('manual Pause while a video holds playback cancels the scheduled resume', async () => {
  const playback = createPlayback();
  playback.startProfileAudio(track);
  await setImmediate();
  const leaveVideo = playback.suspendProfileAudioForVideo();
  playback.toggleProfileAudio(track);
  leaveVideo();
  await setImmediate();

  assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
  assert.equal(playback.player.paused, true);
  assert.equal(playback.attempts.length, 1);
});

test('project audio and video holds share one interruption and resume the same position and volume only after the last release', async () => {
  for (const audioClosesFirst of [true, false]) {
    const playback = createPlayback({ mediaSessionSupported: true });
    playback.startProfileAudio({ ...track, artwork });
    await setImmediate();
    const player = playback.player;
    player.currentTime = 41;
    player.dispatchEvent(new Event('timeupdate'));
    playback.setProfileAudioVolume(0.3);
    const leaveAudio = playback.suspendProfileAudioForMedia();
    const leaveVideo = playback.suspendProfileAudioForVideo();
    await setImmediate();
    assert.equal(player.paused, true);
    assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, true);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, true, 'Legacy interruption readers also observe project audio holds');
    assert.equal(playback.mediaSession.metadata, null);
    assert.equal(playback.getProfileAudioSnapshot().position, 41);

    const first = audioClosesFirst ? leaveAudio : leaveVideo;
    const last = audioClosesFirst ? leaveVideo : leaveAudio;
    first(); first();
    await setImmediate();
    assert.equal(playback.attempts.length, 1, 'A duplicated release cannot release the other player’s hold');
    assert.equal(player.paused, true);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, true);
    last(); last();
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, true, 'The final release waits for same-commit player handoffs');
    assert.equal(playback.attempts.length, 1);
    await setImmediate();
    assert.equal(playback.player, player);
    assert.deepEqual(playback.attempts, [{ source: track.url, position: 0 }, { source: track.url, position: 41 }]);
    assert.equal(player.volume, 0.3);
    assert.equal(playback.getProfileAudioSnapshot().volume, 0.3);
    assert.equal(playback.getProfileAudioSnapshot().position, 41);
    assert.equal(playback.getProfileAudioSnapshot().playing, true);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, false);
    assert.deepEqual(playback.mediaSession.metadata.artwork, [{ src: artwork.avatar }]);
    first(); last();
    await setImmediate();
    assert.equal(playback.attempts.length, 2);
  }
});

test('a project audio handoff in the final-release turn never briefly restarts the soundtrack', async () => {
  const playback = createPlayback();
  playback.startProfileAudio(track);
  await setImmediate();
  const leaveFirst = playback.suspendProfileAudioForMedia();
  leaveFirst();
  const leaveReplacement = playback.suspendProfileAudioForMedia();
  await setImmediate();
  assert.equal(playback.player.paused, true);
  assert.equal(playback.getProfileAudioSnapshot().videoOpen, true);
  assert.equal(playback.attempts.length, 1);
  leaveReplacement();
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.equal(playback.attempts.length, 2);
});

test('manual soundtrack Pause prevents resume both during a project audio hold and after its queued release', async () => {
  for (const pauseAfterRelease of [false, true]) {
    const playback = createPlayback();
    playback.startProfileAudio(track);
    await setImmediate();
    const leaveAudio = playback.suspendProfileAudioForMedia();
    if (pauseAfterRelease) leaveAudio();
    playback.toggleProfileAudio(track);
    if (!pauseAfterRelease) leaveAudio();
    await setImmediate();
    playback.startProfileAudio(track);
    playback.retryProfileAudioOnGesture(track);
    await setImmediate();
    assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, false);
    assert.equal(playback.player.paused, true);
    assert.equal(playback.attempts.length, 1);
  }
});

test('profile and account exit before a project audio release cannot revive the old soundtrack', async () => {
  for (const leaveAccount of [false, true]) {
    const playback = createPlayback({ mediaSessionSupported: true });
    playback.setProfileAudioAccount('account-a');
    playback.startProfileAudio({ ...track, artwork });
    await setImmediate();
    const leaveAudio = playback.suspendProfileAudioForMedia();
    leaveAudio();
    if (leaveAccount) playback.setProfileAudioAccount('account-b');
    else playback.clearProfileAudioForProfile('creator');
    await setImmediate();
    assert.equal(playback.getProfileAudioSnapshot().key, null);
    assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
    assert.equal(playback.getProfileAudioSnapshot().videoOpen, false);
    assert.equal(playback.player.paused, true);
    assert.equal(playback.player.src, '');
    assert.equal(playback.mediaSession.metadata, null);
    assert.equal(playback.attempts.length, 1);
  }
});

test('an active project audio hold survives account clearing until its original owner releases it', async () => {
  const playback = createPlayback();
  playback.setProfileAudioAccount('account-a');
  playback.startProfileAudio(track);
  await setImmediate();
  const leaveAudio = playback.suspendProfileAudioForMedia();
  playback.setProfileAudioAccount('account-b');
  playback.startProfileAudio(otherTrack);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().key, otherTrack.key);
  assert.equal(playback.getProfileAudioSnapshot().videoOpen, true);
  assert.equal(playback.player.paused, true);
  assert.equal(playback.attempts.length, 1);
  leaveAudio(); leaveAudio();
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.deepEqual(playback.attempts.map(attempt => attempt.source), [track.url, otherTrack.url]);
});

test('leaving a platform profile clears only that creator and prevents a pending video resume', async () => {
  const playback = createPlayback();
  playback.startProfileAudio(track);
  await setImmediate();
  playback.clearProfileAudioForProfile('another-creator');
  assert.equal(playback.getProfileAudioSnapshot().playing, true);

  const leaveVideo = playback.suspendProfileAudioForVideo();
  playback.clearProfileAudioForProfile('creator');
  leaveVideo();
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().key, null);
  assert.equal(playback.player.src, '');
  assert.equal(playback.player.paused, true);
  assert.equal(playback.attempts.length, 1);
});

test('the ordered soundtrack auto-advances and stops after the last track', async () => {
  const playback = createPlayback();
  playback.setProfileAudioQueue('creator', [track, secondTrack], true);
  await setImmediate();
  playback.player.paused = true;
  playback.player.ended = true;
  playback.player.dispatchEvent(new Event('ended'));
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().key, secondTrack.key);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.equal(playback.players.length, 1, 'The next track uses the previously activated audio element');

  playback.player.paused = true;
  playback.player.ended = true;
  playback.player.dispatchEvent(new Event('ended'));
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
  assert.deepEqual(playback.attempts.map(attempt => attempt.source), [track.url, secondTrack.url]);
});

test('skip and a queue refresh preserve manual Pause while selecting a track starts playback', async () => {
  const playback = createPlayback();
  playback.setProfileAudioQueue('creator', [track, secondTrack], false);
  assert.equal(playback.attempts.length, 0, 'Registering a desktop queue does not autoplay');

  playback.selectProfileAudioTrack('creator', track.key);
  await setImmediate();
  playback.toggleProfileAudio(track);
  await setImmediate();
  playback.skipProfileAudioTrack('creator', 1);
  playback.setProfileAudioQueue('creator', [track, { ...secondTrack, artwork }], true);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().key, secondTrack.key);
  assert.equal(playback.getProfileAudioSnapshot().wantsPlayback, false);
  assert.equal(playback.attempts.length, 1);

  playback.selectProfileAudioTrack('creator', secondTrack.key);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  playback.skipProfileAudioTrack('creator', -1);
  await setImmediate();
  assert.deepEqual(playback.attempts.map(attempt => attempt.source), [track.url, secondTrack.url, track.url]);
});

test('a track removed while video is open resumes the next available track after the video closes', async () => {
  const playback = createPlayback();
  playback.setProfileAudioQueue('creator', [track, secondTrack], true);
  await setImmediate();
  const leaveVideo = playback.suspendProfileAudioForVideo();
  playback.setProfileAudioQueue('creator', [secondTrack], true);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().key, secondTrack.key);
  assert.equal(playback.attempts.length, 1);

  leaveVideo();
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.deepEqual(playback.attempts.map(attempt => attempt.source), [track.url, secondTrack.url]);

  playback.clearProfileAudioForProfile('creator');
  playback.selectProfileAudioTrack('creator', secondTrack.key);
  assert.equal(playback.getProfileAudioSnapshot().key, null);
  assert.equal(playback.attempts.length, 2);
});

test('skipping a blocked soundtrack handles the eligible click for the new track', async () => {
  const playback = createPlayback({ autoplayAllowed: false });
  playback.setProfileAudioQueue('creator', [track, secondTrack], true);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, true);
  playback.grantPlayback();
  playback.skipProfileAudioTrack('creator', 1);
  await setImmediate();
  assert.equal(playback.getProfileAudioSnapshot().key, secondTrack.key);
  assert.equal(playback.getProfileAudioSnapshot().playing, true);
  assert.equal(playback.getProfileAudioSnapshot().needsGesture, false);
});

test('audio output delegates device selection to supported browsers', async () => {
  const unsupported = createPlayback();
  const sink = createPlayback({ audioOutput: 'sink' });
  const webkit = createPlayback({ audioOutput: 'webkit' });
  assert.equal(unsupported.supportsProfileAudioOutput(), false);
  assert.equal(sink.supportsProfileAudioOutput(), true);
  assert.equal(webkit.supportsProfileAudioOutput(), true);
  await unsupported.chooseProfileAudioOutput();
  await sink.chooseProfileAudioOutput();
  await webkit.chooseProfileAudioOutput();
  assert.equal(unsupported.players.length, 0);
  assert.deepEqual(sink.outputs, ['selected-output']);
  assert.deepEqual(webkit.outputs, ['webkit']);
});
