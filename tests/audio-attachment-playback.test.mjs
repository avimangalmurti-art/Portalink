import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const attachment = { id: 'track-a', kind: 'audio', sourceUrl: '/track-a.mp3', displayName: 'Selected track', fileName: 'track-a.mp3', typeLabel: 'Audio' };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const eventProp = { play: 'onPlay', playing: 'onPlaying', pause: 'onPause', ended: 'onEnded', emptied: 'onEmptied', metadata: 'onLoadedMetadata', error: 'onError', waiting: 'onWaiting' };

/** Execute the real keyed component and hooks, with a controlled native element.
 * Ref attachment and layout cleanup follow the commit boundary. This is not
 * browser/native-media playback evidence; the shared manager is tested apart. */
function harness(initial = {}) {
  const props = { attachment, ...initial }, holds = [], nativeElements = [], trace = [];
  let current = null, rendering = null, tree, dirty = true, mounted = true;
  const same = (left, right) => left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
  const react = { ...React,
    useRef(initialValue) { const slot = rendering.cursor++; return rendering.slots[slot] ??= { current: initialValue }; },
    useState(initialValue) {
      const instance = rendering, index = instance.cursor++;
      const slot = instance.slots[index] ??= { value: typeof initialValue === 'function' ? initialValue() : initialValue };
      return [slot.value, update => {
        if (!instance.mounted) return;
        const next = typeof update === 'function' ? update(slot.value) : update;
        if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
      }];
    },
    useCallback(callback, dependencies) {
      const index = rendering.cursor++;
      if (!same(rendering.slots[index]?.dependencies, dependencies)) rendering.slots[index] = { dependencies, callback };
      return rendering.slots[index].callback;
    },
    useLayoutEffect(callback, dependencies) {
      const index = rendering.cursor++, previous = rendering.slots[index];
      if (same(previous?.dependencies, dependencies)) return;
      const slot = { dependencies }; rendering.slots[index] = slot;
      rendering.layouts.push({ previous, callback, slot });
    },
  };
  const { AudioAttachment } = sourceModule('src/components/media/AudioAttachment.tsx', {
    react, 'lucide-react': { AudioLinesIcon: 'audio-icon' }, '../ui/StateViews': { ErrorState: 'error-state' },
    '../../features/media/videoPlayback': { videoSources: () => [] },
    './useAudioVisualPlayback': { useAudioVisualPlayback() {} },
    '../../features/profile/profileAudioPlayback': { suspendProfileAudioForMedia() {
      const hold = { id: holds.length + 1, released: 0 }; holds.push(hold); trace.push(['hold', hold.id]);
      return () => { hold.released++; trace.push(['release', hold.id]); };
    } },
  });
  function detach(instance) {
    if (!instance.native) return;
    instance.native.ref.current = null;
    instance.native.node.connected = false;
    instance.native = null;
  }
  function unmountInstance(instance) {
    instance.mounted = false;
    instance.slots.forEach(slot => slot?.cleanup?.());
    detach(instance);
  }
  function commitNative(instance, element) {
    if (!element || instance.native?.key !== element.key || instance.native?.ref !== element.ref) detach(instance);
    if (!element) return;
    if (!instance.native) {
      const node = { id: nativeElements.length + 1, paused: true, ended: false, error: null, connected: true,
        pauseCalls: 0, playCalls: 0,
        pause() { this.pauseCalls++; this.paused = true; trace.push(['native-pause', this.id]); },
        play() { this.playCalls++; this.paused = false; return Promise.resolve(); },
      };
      nativeElements.push(node);
      instance.native = { key: element.key, ref: element.ref, node };
    }
    instance.native.node.props = element.props;
    element.ref.current = instance.native.node;
  }
  function flush() {
    for (let pass = 0; mounted && dirty && pass < 12; pass++) {
      dirty = false;
      const boundary = AudioAttachment(props);
      assert.ok(React.isValidElement(boundary) && typeof boundary.type === 'function');
      if (!current || current.type !== boundary.type || current.key !== boundary.key) {
        if (current) unmountInstance(current);
        current = { type: boundary.type, key: boundary.key, slots: [], mounted: true, native: null };
      }
      rendering = current; current.cursor = 0; current.layouts = [];
      tree = boundary.type(boundary.props);
      rendering = null;
      // React cleans the previous layout effect before attaching replacement
      // refs, then runs setup against the committed native element.
      current.layouts.forEach(effect => effect.previous?.cleanup?.());
      commitNative(current, nodes(tree).find(node => node.type === 'audio'));
      current.layouts.forEach(effect => { effect.slot.cleanup = effect.callback(); });
    }
    assert.equal(mounted && dirty, false, 'Audio component must settle without a render loop');
    return tree;
  }
  const api = { holds, nativeElements, trace,
    get audio() { return current?.native?.node ?? null; },
    get error() { return nodes(tree).find(node => node.type === 'error-state'); },
    get held() { return holds.filter(hold => hold.released === 0).length; },
    update(changes) { Object.assign(props, changes); dirty = true; return flush(); },
    emit(node, type, values = {}) {
      Object.assign(node, values);
      node.props[eventProp[type]]?.({ currentTarget: node, target: node });
      return flush();
    },
    play(node = api.audio, type = 'play') { return api.emit(node, type, { paused: false, ended: false, error: null }); },
    retry() { assert.equal(typeof api.error?.props.onRetry, 'function'); api.error.props.onRetry(); return flush(); },
    unmount() {
      if (!mounted) return;
      mounted = false;
      if (current) unmountInstance(current);
    },
  };
  flush();
  return api;
}
const onceReleased = h => assert.deepEqual(h.holds.map(hold => hold.released), h.holds.map(() => 1));

test('mounting, metadata and an absent source never suspend profile music or start native playback', t => {
  for (const active of [undefined, false]) {
    const h = harness({ active }); t.after(() => h.unmount());
    const audio = h.audio;
    assert.ok(audio); assert.equal(audio.props.controls, true); assert.equal(audio.props.preload, 'metadata');
    assert.notEqual(audio.props.autoPlay, true);
    h.emit(audio, 'metadata');
    assert.equal(h.audio, audio); assert.equal(audio.playCalls, 0);
    assert.equal(h.holds.length, 0); assert.equal(h.held, 0);
  }
  const missing = harness({ attachment: { ...attachment, sourceUrl: null } }); t.after(() => missing.unmount());
  assert.equal(missing.audio, null); assert.equal(missing.error.props.title, 'Nothing to play yet');
  assert.equal(missing.holds.length, 0);
});

test('actual play/playing share one hold, and buffering does not release or reacquire it', t => {
  const h = harness(); t.after(() => h.unmount());
  const audio = h.audio;
  h.emit(audio, 'play', { paused: true });
  h.emit(audio, 'playing', { paused: false, ended: true });
  h.emit(audio, 'play', { ended: false, error: { code: 4 } });
  assert.equal(h.holds.length, 0, 'A queued event cannot claim playback while the element is paused, ended or errored');
  h.play(); h.play(audio, 'playing'); h.play();
  assert.equal(h.holds.length, 1); assert.equal(h.held, 1);
  h.emit(audio, 'waiting'); h.emit(audio, 'metadata'); h.play(audio, 'playing');
  assert.equal(h.audio, audio); assert.equal(h.holds.length, 1); assert.equal(h.holds[0].released, 0);
});

test('queued pause/ended/emptied events cannot release resumed playback; actual pause releases once and replay reacquires', t => {
  const h = harness(); t.after(() => h.unmount());
  const audio = h.audio; h.play();
  h.emit(audio, 'pause', { paused: false });
  h.emit(audio, 'ended', { ended: false });
  h.emit(audio, 'emptied', { paused: false });
  assert.equal(h.held, 1); assert.equal(h.holds[0].released, 0);
  h.emit(audio, 'pause', { paused: true }); h.emit(audio, 'pause');
  assert.equal(h.held, 0); onceReleased(h);
  h.play(audio, 'playing'); h.play();
  assert.equal(h.holds.length, 2); assert.equal(h.held, 1);
  h.emit(audio, 'pause', { paused: true }); onceReleased(h);
});

for (const [type, values] of [['ended', { ended: true, paused: true }], ['emptied', { paused: true }]]) {
  test(`native ${type} returns ownership once when its playback state confirms completion`, t => {
    const h = harness(); t.after(() => h.unmount());
    const audio = h.audio; h.play();
    h.emit(audio, type, values); h.emit(audio, type, values);
    assert.equal(h.held, 0); onceReleased(h);
    h.unmount(); onceReleased(h);
  });
}

test('error releases once; retry creates a fresh native element and stale old-target events cannot touch its hold', t => {
  const h = harness(); t.after(() => h.unmount());
  const old = h.audio; h.play();
  h.emit(old, 'error', { error: { code: 4 } });
  assert.equal(h.audio, null); assert.equal(h.error.props.title, 'This track could not be played');
  assert.equal(old.paused, true); assert.ok(old.pauseCalls > 0); onceReleased(h);
  h.retry(); const current = h.audio;
  assert.ok(current && current !== old); assert.equal(h.holds.length, 1);
  assert.equal(current.playCalls, 0); assert.equal(current.paused, true); assert.notEqual(current.props.autoPlay, true);
  h.play(current); assert.equal(h.held, 1); assert.equal(h.holds.length, 2);
  for (const [type, values] of [['pause', { paused: true }], ['ended', { ended: true }], ['emptied', { paused: true }], ['error', { error: { code: 4 } }]]) h.emit(old, type, values);
  h.play(old); h.play(old, 'playing');
  assert.equal(h.audio, current); assert.equal(h.error, undefined);
  assert.equal(h.holds.length, 2); assert.equal(h.holds[1].released, 0);
  h.unmount(); onceReleased(h);
});

test('unmount stops the native file and releases exactly once, without allowing late events to reacquire', () => {
  const h = harness(), audio = h.audio; h.play();
  h.unmount(); h.unmount();
  assert.equal(audio.connected, false); assert.equal(audio.paused, true); assert.ok(audio.pauseCalls > 0);
  onceReleased(h);
  h.play(audio); h.play(audio, 'playing'); h.emit(audio, 'pause', { paused: true });
  assert.equal(h.holds.length, 1); onceReleased(h);
});

test('retained inactive audio releases its hold, rejects late play and does not auto-resume when active again', t => {
  const h = harness(); t.after(() => h.unmount());
  const audio = h.audio; h.play();
  h.update({ active: false });
  assert.equal(h.audio, audio); assert.equal(audio.paused, true); assert.equal(h.held, 0); onceReleased(h);
  h.play(audio); h.play(audio, 'playing');
  assert.equal(audio.paused, true); assert.equal(h.holds.length, 1); onceReleased(h);
  h.update({ active: true });
  assert.equal(h.audio, audio); assert.equal(audio.playCalls, 0); assert.equal(h.holds.length, 1);
  assert.equal(audio.paused, true); assert.notEqual(audio.props.autoPlay, true);
  h.play(); assert.equal(h.holds.length, 2); assert.equal(h.held, 1);
  h.update({ active: false }); h.unmount(); onceReleased(h);
});

for (const replacement of [{ sourceUrl: '/replacement.mp3' }, { id: 'track-b' }]) {
  test(`${'sourceUrl' in replacement ? 'source replacement' : 'new attachment identity'} retires the old native playback before the new file can claim a hold`, t => {
    const h = harness(); t.after(() => h.unmount());
    const old = h.audio; h.play();
    h.update({ attachment: { ...attachment, ...replacement } }); const current = h.audio;
    assert.ok(current && current !== old, 'A different file must have a fresh native playback boundary');
    assert.equal(old.connected, false); assert.equal(old.paused, true); assert.ok(old.pauseCalls > 0);
    assert.equal(h.holds.length, 1); assert.equal(h.held, 0); onceReleased(h);
    assert.equal(current.props.src, replacement.sourceUrl ?? attachment.sourceUrl);
    h.play(current); assert.equal(h.holds.length, 2); assert.equal(h.held, 1);
    h.emit(old, 'error', { error: { code: 4 } }); h.emit(old, 'pause', { paused: true }); h.play(old);
    assert.equal(h.audio, current); assert.equal(h.holds[1].released, 0); assert.equal(h.holds.length, 2);
    h.unmount(); onceReleased(h);
  });
}
