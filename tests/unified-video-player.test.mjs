import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { setImmediate } from 'node:timers';
import { sourceModule } from './helpers/source-module.mjs';

const linker = sourceModule('src/components/media/videoSoundtrackPlayback.ts');
const walk = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(walk)] : [];
function fixture() {
  const slots = [], pending = { layout: [], passive: [] }, requests = [], writesAfterUnmount = [];
  let cursor = 0, dirty = true, mounted = true, tree;
  const props = { video: { id: 'video', sourceUrl: '/picture.mp4', displayName: 'Picture' },
    soundtrack: { id: 'sound', sourceUrl: '/sound.wav', displayName: 'Sound' }, active: true, start: 2 };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const schedule = (phase, callback, dependencies) => {
    const index = cursor++, previous = slots[index];
    if (same(previous?.dependencies, dependencies)) return;
    slots[index] = { dependencies, cleanup: previous?.cleanup };
    pending[phase].push(() => { previous?.cleanup?.(); slots[index].cleanup = callback(); });
  };
  const react = { ...React,
    useCallback(callback, dependencies) { const index = cursor++, previous = slots[index]; if (!same(previous?.dependencies, dependencies)) slots[index] = { dependencies, callback }; return slots[index].callback; },
    useRef: value => { const index = cursor++; return slots[index] ??= { current: value }; },
    useState: initial => {
      const index = cursor++; slots[index] ??= { value: initial };
      return [slots[index].value, value => {
        if (!mounted) { writesAfterUnmount.push(index); return; }
        const next = typeof value === 'function' ? value(slots[index].value) : value;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; }
      }];
    },
    useLayoutEffect: (callback, dependencies) => schedule('layout', callback, dependencies),
    useEffect: (callback, dependencies) => schedule('passive', callback, dependencies),
  };
  class Media extends EventTarget {
    paused = true; ended = false; error = null; seeking = false; currentTime = 0; duration = 8; playbackRate = 1; volume = 1; muted = false; defaultMuted = false;
    props = {}; pauses = 0;
    pause() { this.pauses++; const wasPaused = this.paused; this.paused = true; if (!wasPaused) this.emit('pause'); }
    load() { this.currentTime = 0; this.error = null; }
    emit(name) { this.dispatchEvent(new Event(name)); this.props[({ play: 'onPlay', pause: 'onPause', ended: 'onEnded' })[name]]?.({ currentTarget: this }); }
  }
  const video = new Media(), audio = new Media(); video.duration = 1.7616;
  video.play = () => new Promise((resolve, reject) => requests.push({ resolve, reject }));
  audio.play = () => { audio.paused = false; return Promise.resolve(); };
  const { UnifiedVideoPlayer } = sourceModule('src/components/media/UnifiedVideoPlayer.tsx', {
    react, '../../features/media/videoPlayback': { videoSources: value => [value.sourceUrl] },
    '../../features/profile/profileAudioPlayback': { suspendProfileAudioForMedia: () => () => {} }, './videoSoundtrackPlayback': linker,
  });
  function render() {
    let turns = 0;
    do {
      assert.ok(turns++ < 20, 'Player updates settle'); dirty = false; cursor = 0;
      tree = UnifiedVideoPlayer(props);
      for (const node of walk(tree)) {
        const media = node.type === 'video' ? video : node.type === 'audio' ? audio : null;
        if (media) { node.ref.current = media; media.props = node.props; }
      }
      while (pending.layout.length) pending.layout.shift()();
      while (pending.passive.length) pending.passive.shift()();
    } while (dirty);
    return tree;
  }
  render();
  return { requests, video, audio, writesAfterUnmount,
    get error() { return walk(tree).find(node => node.props.role === 'alert'); },
    get transport() { return walk(tree).find(node => node.props.className === 'unified-video-transport'); },
    click() { walk(this.transport).find(node => node.type === 'button').props.onClick(); render(); },
    update(value) { Object.assign(props, value); dirty = true; render(); },
    async settle() { await new Promise(resolve => setImmediate(resolve)); if (mounted && dirty) render(); },
    resolve(index, emitPlay = true) { if (emitPlay) { video.paused = false; video.emit('play'); } requests[index].resolve(); },
    unmount() { for (const slot of slots) slot?.cleanup?.(); mounted = false; },
    render,
  };
}

test('a second tap pauses a pending native play instead of issuing another play; expected abort stays silent', async () => {
  const h = fixture(); h.click(); assert.equal(h.requests.length, 1);
  assert.equal(walk(h.transport).find(node => node.type === 'button').props.children, 'Pause');
  h.click(); assert.equal(h.requests.length, 1);
  h.requests[0].reject({ name: 'AbortError' }); await h.settle();
  assert.equal(h.video.paused, true); assert.equal(h.audio.paused, true); assert.equal(h.error, undefined); h.unmount();
});

test('late resolution and rejection after deliberate Pause cannot resume playback or report failure', async () => {
  for (const rejection of [false, true]) {
    const h = fixture(); h.click(); h.click();
    if (rejection) h.requests[0].reject({ name: 'NotAllowedError' }); else h.resolve(0);
    await h.settle(); assert.equal(h.video.paused, true); assert.equal(h.audio.paused, true); assert.equal(h.error, undefined); h.unmount();
  }
});

test('an older completion cannot pause a newer active playback request', async () => {
  const h = fixture(); h.click(); h.click(); h.click(); assert.equal(h.requests.length, 2);
  h.resolve(1); await h.settle(); assert.equal(h.video.paused, false); assert.equal(h.audio.paused, false);
  h.resolve(0, false); await h.settle(); assert.equal(h.video.paused, false); assert.equal(h.audio.paused, false);
  h.video.props.onPause({ currentTarget: h.video }); h.render();
  assert.equal(walk(h.transport).find(node => node.type === 'button').props.children, 'Pause'); h.unmount();
});

test('inactive, replaced and unmounted transports discard pending request errors', async () => {
  for (const change of ['inactive', 'source', 'unmount']) {
    const h = fixture(); h.click();
    if (change === 'inactive') h.update({ active: false });
    if (change === 'source') h.update({ video: { id: 'new', sourceUrl: '/new-picture.mp4', displayName: 'New' } });
    if (change === 'unmount') h.unmount();
    h.requests[0].reject({ name: 'NotAllowedError' }); await h.settle();
    assert.equal(h.error, undefined); assert.equal(h.video.paused, true); assert.equal(h.audio.paused, true); assert.deepEqual(h.writesAfterUnmount, []);
    if (change !== 'unmount') h.unmount();
  }
});

test('only a current genuine native play failure exposes retry', async () => {
  const h = fixture(); h.click(); h.requests[0].reject({ name: 'NotAllowedError' }); await h.settle();
  assert.ok(h.error); assert.equal(h.video.paused, true); assert.equal(h.audio.paused, true); h.unmount();
});
