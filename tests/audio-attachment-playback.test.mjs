import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { setImmediate } from 'node:timers';
import { sourceModule } from './helpers/source-module.mjs';
import { readMultipartSpec } from '../public/portalink-media-core.js';

const videoPlayback = sourceModule('src/features/media/videoPlayback.ts', { '../../../public/portalink-media-core.js': { readMultipartSpec } });

const attachment = { id: 'track-a', kind: 'audio', sourceUrl: '/track-a.mp3', displayName: 'Selected track', fileName: 'track-a.mp3', typeLabel: 'Audio' };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const classNode = (tree, className) => nodes(tree).find(node => node.props.className?.split(' ').includes(className));
// A host descendant moves/remounts if any unkeyed ancestor slot or type changes.
// Keep empty child slots here; filtering them would incorrectly hide a remount
// when artwork/status siblings are inserted before a native media element.
function nativePath(tree, target, parent = '') {
  if (!React.isValidElement(tree) || !target) return undefined;
  const path = `${parent}/${String(tree.type)}:${tree.key ?? 'root'}`;
  if (tree.type === target.type && tree.ref === target.ref) return path;
  let result;
  React.Children.forEach(tree.props.children, (child, index) => {
    if (!result && React.isValidElement(child)) result = nativePath(child, target, `${path}/${child.key ?? index}`);
  });
  return result;
}
const eventProp = { play: 'onPlay', playing: 'onPlaying', pause: 'onPause', ended: 'onEnded', emptied: 'onEmptied', metadata: 'onLoadedMetadata', data: 'onLoadedData', error: 'onError', waiting: 'onWaiting', time: 'onTimeUpdate', duration: 'onDurationChange', canplay: 'onCanPlay', seeked: 'onSeeked' };

/** Execute the real keyed component and hooks, with a controlled native element.
 * Ref attachment and layout cleanup follow the commit boundary. This is not
 * browser/native-media playback evidence; the shared manager is tested apart. */
function harness(initial = {}) {
  const { mediaSessionSupported = false, mediaSession: sharedMediaSession, profileSoundtrack = false, ...input } = initial;
  const props = { attachment, ...input }, holds = [], nativeElements = [], visualElements = [], trace = [], focus = [];
  const mediaSession = mediaSessionSupported ? sharedMediaSession ?? { metadata: null } : undefined;
  const observedMetadata = () => { try { return mediaSession?.metadata; } catch { return undefined; } };
  class MediaMetadataFixture {
    constructor({ title, artist, artwork = [] }) {
      this.title = title; this.artist = artist;
      this.artwork = Array.from(artwork, ({ src }) => ({ src: new URL(src, 'https://portalink.test/').href }));
    }
  }
  const mediaGlobals = { navigator: { mediaSession }, MediaMetadata: mediaSessionSupported ? MediaMetadataFixture : undefined };
  const profilePlayers = [];
  class ProfileAudioFixture extends EventTarget {
    paused = true; currentTime = 0; duration = 180; ended = false; error = null; volume = 1; playCalls = 0;
    constructor() { super(); profilePlayers.push(this); }
    play() { this.playCalls++; this.paused = false; queueMicrotask(() => { if (!this.paused) this.dispatchEvent(new Event('playing')); }); return Promise.resolve(); }
    pause() { if (this.paused) return; this.paused = true; queueMicrotask(() => this.dispatchEvent(new Event('pause'))); }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    load() { this.currentTime = 0; }
  }
  const profilePlayback = profileSoundtrack ? sourceModule('src/features/profile/profileAudioPlayback.ts', {}, {
    ...mediaGlobals, Audio: ProfileAudioFixture, DOMException, queueMicrotask,
  }) : null;
  const document = new EventTarget(); document.visibilityState = 'visible';
  document.documentElement = {}; document.fullscreenElement = null;
  document.defaultView = { getComputedStyle: () => ({ transform: 'none', perspective: 'none', filter: 'none', backdropFilter: 'none', willChange: 'auto', contain: 'none', contentVisibility: 'visible' }) };
  document.exitFullscreen = async () => { document.fullscreenElement = null; document.dispatchEvent(new Event('fullscreenchange')); };
  let current = null, rendering = null, tree, dirty = true, mounted = true;
  const same = (left, right) => left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
  const react = { ...React,
    useRef(initialValue) { const slot = rendering.cursor++; return rendering.slots[slot] ??= { current: initialValue }; },
    useState(initialValue) {
      const instance = rendering, index = instance.cursor++;
      const slot = instance.slots[index] ??= { value: typeof initialValue === 'function' ? initialValue() : initialValue };
      slot.set ??= update => {
        if (!instance.mounted) return;
        const next = typeof update === 'function' ? update(slot.value) : update;
        if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
      };
      return [slot.value, slot.set];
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
  const visualPlayback = sourceModule('src/components/media/useAudioVisualPlayback.ts', { react }, { document });
  const fullscreen = sourceModule('src/components/media/useProjectAudioFullscreen.ts', {
    react, '../../hooks/useDialogViewport': { useDialogViewport: () => react.useRef(null) },
    '../../hooks/useModalFocus': { useModalFocus(open, ref, dismiss, preventScroll) { focus.push({ open, ref, dismiss, preventScroll }); } },
  });
  const { AudioAttachment } = sourceModule('src/components/media/AudioAttachment.tsx', {
    react, 'lucide-react': { AudioLinesIcon: 'audio-icon', Maximize2Icon: 'expand-icon', Minimize2Icon: 'minimize-icon', PauseIcon: 'pause-icon', PlayIcon: 'play-icon', RotateCcwIcon: 'back-icon', RotateCwIcon: 'forward-icon' }, '../ui/StateViews': { ErrorState: 'error-state' },
    '../../presentation/usePresentation': { usePresentation: () => props.presentation ?? 'web' }, './mobile-project-audio.css': {}, './project-audio-video.css': {},
    '../../features/media/videoPlayback': videoPlayback,
    './useAudioVisualPlayback': visualPlayback,
    './useProjectAudioFullscreen': fullscreen,
    '../../features/profile/profileAudioPlayback': { suspendProfileAudioForMedia() {
      const hold = { id: holds.length + 1, released: 0 }; holds.push(hold); trace.push(['hold', hold.id]);
      const release = profilePlayback?.suspendProfileAudioForMedia();
      hold.metadataWhenHeld = observedMetadata();
      return () => { hold.released++; hold.metadataAtRelease = observedMetadata(); trace.push(['release', hold.id]); release?.(); };
    } },
  }, mediaGlobals);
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
    detachVisual(instance);
    if (instance.stage) { instance.stage.ref.current = null; instance.stage.node.isConnected = false; instance.stage = null; }
  }
  function eventsFor(node) {
    const events = new EventTarget();
    return Object.assign(node, { addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) });
  }
  function commitStage(instance, element) {
    if (!element.ref) return;
    if (!instance.stage) {
      const attributes = new Map();
      const node = eventsFor({ ownerDocument: document, parentElement: document.documentElement, isConnected: true, opened: false,
        setAttribute(key, value) { attributes.set(key, value); }, removeAttribute(key) { attributes.delete(key); }, getAttribute(key) { return attributes.get(key) ?? null; },
        showPopover() { this.opened = true; }, hidePopover() { this.opened = false; }, matches() { return this.opened; },
        contains(child) { return child === this; },
      });
      instance.stage = { ref: element.ref, node };
    }
    element.ref.current = instance.stage.node;
  }
  function detachVisual(instance) {
    if (!instance.visual) return;
    instance.visual.ref.current = null;
    instance.visual.node.connected = false;
    instance.visual = null;
  }
  function commitVisual(instance, element, path) {
    if (!element || instance.visual?.key !== element.key || instance.visual?.path !== path) detachVisual(instance);
    if (!element) return;
    if (!instance.visual) {
      const node = eventsFor({ paused: true, ended: false, error: null, seeking: false, currentTime: 0, duration: 20, playbackRate: 1,
        muted: true, defaultMuted: true, connected: true, playCalls: 0, pauseCalls: 0,
        play() { this.playCalls++; this.paused = false; return Promise.resolve(); },
        pause() { this.pauseCalls++; this.paused = true; },
      });
      visualElements.push(node);
      instance.visual = { key: element.key, ref: element.ref, path, node };
    }
    instance.visual.node.props = element.props;
    element.ref.current = instance.visual.node;
  }
  function commitNative(instance, element, path) {
    if (!element || instance.native?.key !== element.key || instance.native?.ref !== element.ref || instance.native?.path !== path) detach(instance);
    if (!element) return;
    if (!instance.native) {
      const node = eventsFor({ id: nativeElements.length + 1, paused: true, ended: false, error: null, connected: true,
        pauseCalls: 0, playCalls: 0, currentTime: 0, duration: Number.NaN, playbackRate: 1, seeking: false,
        pause() { this.pauseCalls++; this.paused = true; trace.push(['native-pause', this.id]); },
        play() { this.playCalls++; this.paused = false; return Promise.resolve(); },
      });
      nativeElements.push(node);
      instance.native = { key: element.key, ref: element.ref, path, node };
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
      commitStage(current, tree);
      const audio = nodes(tree).find(node => node.type === 'audio'), video = nodes(tree).find(node => node.type === 'video');
      commitNative(current, audio, nativePath(tree, audio));
      commitVisual(current, video, nativePath(tree, video));
      current.layouts.forEach(effect => { effect.slot.cleanup = effect.callback(); });
    }
    assert.equal(mounted && dirty, false, 'Audio component must settle without a render loop');
    return tree;
  }
  const api = { holds, nativeElements, visualElements, trace, focus, mediaSession, profilePlayback, profilePlayers,
    get tree() { return tree; },
    flush,
    get audio() { return current?.native?.node ?? null; },
    get visual() { return current?.visual?.node ?? null; },
    get stage() { return current?.stage?.node ?? null; },
    get error() { return nodes(tree).find(node => node.type === 'error-state'); },
    get held() { return holds.filter(hold => hold.released === 0).length; },
    update(changes) { Object.assign(props, changes); dirty = true; return flush(); },
    button(label) { return nodes(tree).find(node => node.type === 'button' && node.props['aria-label'] === label); },
    click(label) { const button = api.button(label); assert.ok(button); if (!button.props.disabled) button.props.onClick(); return flush(); },
    seek(value) { const input = nodes(tree).find(node => node.type === 'input' && node.props.type === 'range'); assert.ok(input); if (!input.props.disabled) input.props.onChange({ currentTarget: { value: String(value) } }); return flush(); },
    emit(node, type, values = {}) {
      Object.assign(node, values);
      node.dispatchEvent(new Event(({ metadata: 'loadedmetadata', time: 'timeupdate', duration: 'durationchange' })[type] ?? type));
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

test('text-tooltip opt-out preserves complete track headings and the existing native transport', t => {
  for (const input of [{ presentation: 'mobile' }, { presentation: 'web', audioVisual: { id: 'visual', kind: 'video', sourceUrl: '/visual.mp4' } }]) {
    const h = harness({ ...input, title: 'The complete selected track title' });
    t.after(() => h.unmount());
    const audio = h.audio, heading = () => nodes(h.tree).find(node => node.type === 'h2');
    assert.equal(heading().props.title, 'The complete selected track title');
    h.update({ showTextTooltips: false });
    assert.equal(heading().props.title, undefined);
    assert.equal(heading().props.children, 'The complete selected track title');
    assert.equal(h.audio, audio);
    assert.equal(audio.props.controls, input.presentation === 'web');
    assert.equal(audio.playCalls, 0);
    h.update({ showTextTooltips: true });
    assert.equal(heading().props.title, 'The complete selected track title');
  }
});

test('MOBILE has native-backed custom controls and supplied artwork/details while WEB retains its native transport', t => {
  const h = harness({ presentation: 'mobile', title: 'The actual track', artist: 'The actual artist', artwork: { url: '/supplied-cover.jpg', alt: 'Original cover' } });
  t.after(() => h.unmount());
  assert.equal(h.audio.props.controls, false);
  assert.equal(h.audio.props.preload, 'metadata');
  assert.notEqual(h.audio.props.autoPlay, true);
  assert.ok(nodes(h.tree).some(node => node.props['data-mobile-audio-player'] === ''));
  const image = nodes(h.tree).find(node => node.type === 'img');
  assert.equal(image.props.src, '/supplied-cover.jpg'); assert.equal(image.props.alt, 'Original cover');
  assert.equal(nodes(h.tree).find(node => node.type === 'h2').props.children, 'The actual track');
  assert.ok(nodes(h.tree).some(node => node.type === 'p' && node.props.children === 'The actual artist'));
  assert.ok(h.button('Play')); assert.ok(h.button('Back 15 seconds')); assert.ok(h.button('Forward 15 seconds'));
  assert.equal(h.audio.playCalls, 0); assert.equal(h.holds.length, 0);
  image.props.onError(); h.flush();
  assert.equal(nodes(h.tree).some(node => node.type === 'img'), false);
  assert.ok(nodes(h.tree).some(node => node.type === 'audio-icon'));
  h.update({ artwork: { url: '/replacement-cover.jpg' } });
  assert.equal(nodes(h.tree).find(node => node.type === 'img').props.src, '/replacement-cover.jpg');
  const web = harness({ title: 'Ignored WEB detail', artist: 'Ignored WEB artist', artwork: { url: '/cover.jpg' } });
  t.after(() => web.unmount());
  assert.equal(web.audio.props.controls, true);
  assert.equal(web.audio.props.className, 'mt-5 w-full');
  assert.equal(web.audio.props['aria-label'], attachment.displayName);
  assert.equal(web.button('Play'), undefined);
  assert.equal(nodes(web.tree).some(node => node.type === 'img'), false);
});

test('explicit role artwork is shown on both layouts without changing legacy WEB audio or replacing its native transport', t => {
  for (const presentation of ['web', 'mobile']) {
    const h = harness({ presentation, roleBasedArtwork: true, artwork: { url: '/selected-art.jpg', alt: 'Selected artwork' } });
    t.after(() => h.unmount()); const native = h.audio;
    assert.equal(nodes(h.tree).find(node => node.type === 'img').props.src, '/selected-art.jpg');
    h.update({ artwork: { url: '/changed-art.jpg', alt: 'Changed artwork' } });
    assert.equal(nodes(h.tree).find(node => node.type === 'img').props.src, '/changed-art.jpg');
    assert.equal(h.audio, native); assert.equal(native.playCalls, 0);
  }
});

test('MOBILE play/pause and buffering reflect real media events without autoplay or duplicate soundtrack holds', async t => {
  const h = harness({ presentation: 'mobile' }); t.after(() => h.unmount());
  const audio = h.audio;
  assert.ok(nodes(h.tree).some(node => node.props.role === 'status' && node.props.children === 'Loading audio…'));
  assert.equal(h.button('Back 15 seconds').props.disabled, true);
  h.emit(audio, 'metadata', { duration: 4000 });
  h.click('Play');
  assert.equal(audio.playCalls, 1);
  assert.equal(h.holds.length, 0, 'Only a confirmed native play/playing event acquires ownership');
  h.play(); h.play(audio, 'playing');
  assert.ok(h.button('Pause')); assert.equal(h.held, 1); assert.equal(h.holds.length, 1);
  h.emit(audio, 'waiting');
  assert.ok(nodes(h.tree).some(node => node.props.role === 'status' && node.props.children === 'Buffering…'));
  assert.ok(h.button('Pause')); assert.equal(h.held, 1);
  h.click('Pause');
  assert.equal(audio.paused, true);
  h.emit(audio, 'pause');
  assert.ok(h.button('Play')); assert.equal(h.held, 0); onceReleased(h);
  assert.equal(nodes(h.tree).find(node => node.props.role === 'status').props.children, '');
  await Promise.resolve(); h.flush();
  assert.equal(audio.playCalls, 1);
});

test('MOBILE scrubber and fifteen-second jumps seek actual native time with bounded values and hour labels', t => {
  const positions = [], h = harness({ presentation: 'mobile', onPositionChange: value => positions.push(value) }); t.after(() => h.unmount());
  const audio = h.audio;
  h.emit(audio, 'metadata', { duration: 3670, currentTime: 3615 });
  const slider = () => nodes(h.tree).find(node => node.type === 'input' && node.props.type === 'range');
  assert.equal(slider().props.max, 3670);
  assert.equal(slider().props['aria-valuetext'], '1:00:15 of 1:01:10');
  h.seek(123.4); assert.equal(audio.currentTime, 123.4); assert.equal(positions.at(-1), 123.4);
  h.click('Back 15 seconds'); assert.equal(audio.currentTime, 108.4);
  h.seek(5); h.click('Back 15 seconds'); assert.equal(audio.currentTime, 0);
  h.seek(3669); h.click('Forward 15 seconds'); assert.equal(audio.currentTime, 3670);
  h.seek(-25); assert.equal(audio.currentTime, 0);
  h.seek(Number.NaN); assert.equal(audio.currentTime, 0);
  h.emit(audio, 'time', { currentTime: 3600 });
  assert.equal(slider().props['aria-valuetext'], '1:00:00 of 1:01:10');
  h.emit(audio, 'time', { currentTime: 65.9 });
  assert.equal(slider().props['aria-valuetext'], '1:05 of 1:01:10');
});

test('MOBILE remembered time restores once after metadata, remains paused and survives active changes and cleanup', t => {
  const positions = [], h = harness({ presentation: 'mobile', initialPosition: 120, onPositionChange: value => positions.push(value) }); t.after(() => h.unmount());
  const audio = h.audio;
  h.emit(audio, 'metadata');
  assert.equal(audio.currentTime, 0);
  assert.equal(positions.length, 0, 'Unknown duration cannot replace a pending remembered time with zero');
  h.emit(audio, 'canplay', { duration: 90 });
  assert.equal(audio.currentTime, 90, 'Restore clamps to actual duration');
  assert.equal(audio.playCalls, 0); assert.equal(audio.paused, true);
  h.update({ initialPosition: 5 }); h.emit(audio, 'canplay');
  assert.equal(audio.currentTime, 90, 'An updated prop cannot rewind an already restored file');
  h.emit(audio, 'time', { currentTime: 42 });
  assert.equal(positions.at(-1), 42);
  h.play(); h.update({ active: false });
  assert.equal(h.audio, audio); assert.equal(audio.currentTime, 42); assert.equal(audio.paused, true); onceReleased(h);
  h.click('Play'); assert.equal(audio.playCalls, 0, 'Inactive controls cannot start playback');
  h.update({ active: true });
  assert.equal(audio.currentTime, 42); assert.equal(audio.playCalls, 0); assert.equal(audio.paused, true);
  h.unmount(); assert.equal(positions.at(-1), 42);
  const reopened = harness({ presentation: 'mobile', initialPosition: positions.at(-1) }); t.after(() => reopened.unmount());
  reopened.emit(reopened.audio, 'metadata', { duration: 90 });
  assert.equal(reopened.audio.currentTime, 42); assert.equal(reopened.audio.playCalls, 0);
});

test('MOBILE native failures expose retry and preserve position without old events or promises claiming replacement playback', async t => {
  const h = harness({ presentation: 'mobile' }); t.after(() => h.unmount());
  const old = h.audio;
  h.emit(old, 'metadata', { duration: 60, currentTime: 14 }); h.play();
  h.emit(old, 'error', { error: { code: 4 } });
  assert.equal(h.audio, null); assert.ok(h.error); onceReleased(h);
  h.retry(); const current = h.audio;
  assert.ok(current && current !== old); assert.equal(current.playCalls, 0);
  h.emit(current, 'metadata', { duration: 60 }); assert.equal(current.currentTime, 14);
  h.emit(old, 'time', { currentTime: 999 }); h.play(old); h.emit(old, 'error');
  assert.equal(h.audio, current); assert.equal(current.currentTime, 14); assert.equal(h.held, 0);
  current.play = () => { current.playCalls++; return Promise.reject(new Error('Unavailable')); };
  h.click('Play'); await new Promise(resolve => setImmediate(resolve)); h.flush();
  assert.equal(h.audio, null); assert.equal(h.error.props.title, 'This track could not be played');
});

test('MOBILE callback refreshes do not pause playback and late play settlement cannot restart an inactive file', async t => {
  const first = [], second = [], h = harness({ presentation: 'mobile', onPositionChange: value => first.push(value) }); t.after(() => h.unmount());
  const audio = h.audio;
  h.emit(audio, 'metadata', { duration: 200, currentTime: 20 }); h.play();
  const pauses = audio.pauseCalls;
  h.update({ onPositionChange: value => second.push(value) });
  assert.equal(audio.pauseCalls, pauses); assert.equal(h.held, 1);
  h.emit(audio, 'time', { currentTime: 25 });
  assert.equal(second.at(-1), 25); assert.equal(first.at(-1), 20);
  h.emit(audio, 'pause', { paused: true });
  let resolvePlay;
  audio.play = () => { audio.playCalls++; audio.paused = false; return new Promise(resolve => { resolvePlay = resolve; }); };
  h.click('Play'); h.update({ active: false }); resolvePlay();
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  assert.equal(audio.paused, true); assert.equal(h.held, 0); onceReleased(h);
});

test('MOBILE an interrupted play request or an old rejection cannot turn an intentional pause into a file error', async t => {
  const h = harness({ presentation: 'mobile' }); t.after(() => h.unmount());
  const audio = h.audio;
  h.emit(audio, 'metadata', { duration: 100 });
  let rejectPlay;
  audio.play = () => { audio.paused = false; return new Promise((_, reject) => { rejectPlay = reject; }); };
  h.click('Play'); h.play(); h.click('Pause'); h.emit(audio, 'pause');
  rejectPlay(Object.assign(new Error('Interrupted'), { name: 'AbortError' }));
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  assert.equal(h.error, undefined); assert.equal(h.audio, audio); assert.ok(h.button('Play')); assert.equal(h.held, 0);
  h.click('Play'); h.update({ active: false }); h.update({ active: true });
  rejectPlay(new Error('An obsolete request failed'));
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  assert.equal(h.error, undefined); assert.equal(h.audio, audio); assert.equal(audio.paused, true);
});

test('presentation changes retire the actual old native DOM and restore its last time paused in the new transport', t => {
  const positions = [], h = harness({ presentation: 'mobile', onPositionChange: value => positions.push(value) }); t.after(() => h.unmount());
  const mobile = h.audio;
  h.emit(mobile, 'metadata', { duration: 200, currentTime: 31 }); h.play();
  mobile.currentTime = 37.25; // Cleanup must read native time beyond the last timeupdate.
  h.update({ presentation: 'web', onPositionChange: undefined });
  const web = h.audio;
  assert.notEqual(web, mobile, 'React replaces native descendants when the presentation root type changes');
  assert.equal(mobile.connected, false); assert.equal(mobile.paused, true); assert.equal(h.held, 0); onceReleased(h);
  assert.equal(web.props.controls, true); assert.equal(web.paused, true); assert.equal(web.playCalls, 0);
  h.emit(web, 'metadata', { duration: 200 });
  assert.equal(web.currentTime, 37.25); assert.equal(web.playCalls, 0);
  h.play(web); web.currentTime = 48.5;
  h.update({ presentation: 'mobile', onPositionChange: value => positions.push(value) });
  const returned = h.audio;
  assert.notEqual(returned, web); assert.equal(web.connected, false); assert.equal(web.paused, true); onceReleased(h);
  assert.equal(positions.at(-1), 48.5, 'Cleanup reports actual native time through the latest callback');
  h.emit(returned, 'metadata', { duration: 200 });
  assert.equal(returned.currentTime, 48.5); assert.equal(returned.playCalls, 0); assert.equal(returned.paused, true);
  assert.ok(h.button('Play')); assert.equal(h.button('Pause'), undefined);
  h.play(mobile); h.play(web); h.emit(web, 'time', { currentTime: 150 });
  assert.equal(h.held, 0); assert.equal(returned.currentTime, 48.5);
});

test('a presentation change before metadata preserves the pending remembered time without starting WEB playback', t => {
  const h = harness({ presentation: 'mobile', initialPosition: 72 }); t.after(() => h.unmount());
  const old = h.audio;
  h.update({ presentation: 'web', initialPosition: undefined });
  assert.notEqual(h.audio, old); assert.equal(old.paused, true);
  h.emit(h.audio, 'metadata', { duration: 60 });
  assert.equal(h.audio.currentTime, 60); assert.equal(h.audio.playCalls, 0); assert.equal(h.held, 0);
});

test('MOBILE filename fallback stays readable and does not invent an artist or audio visualization', t => {
  const h = harness({ presentation: 'mobile', attachment: { ...attachment, displayName: '01_world_above.WAV' } }); t.after(() => h.unmount());
  assert.equal(nodes(h.tree).find(node => node.type === 'h2').props.children, '01 world above');
  assert.equal(nodes(h.tree).some(node => node.type === 'img'), false);
  assert.equal(nodes(h.tree).some(node => node.type === 'p' && node.props.children === 'Portalink soundtrack'), false);
  h.update({ attachment: { ...attachment, displayName: '', fileName: 'track_name.mp3' } });
  assert.equal(nodes(h.tree).find(node => node.type === 'h2').props.children, 'track name');
  h.update({ title: ' Supplied title.mp3 ' });
  assert.equal(nodes(h.tree).find(node => node.type === 'h2').props.children, 'Supplied title.mp3', 'A supplied title is not rewritten as a filename');
});

const coverVideo = { id: 'selected-video-cover', kind: 'video', isCover: true, sourceUrl: '/cover-original.mov',
  metadata: { playbackVideo: { sourceUrl: '/cover-playback.mp4' } } };

test('MOBILE and WEB retain the real selected visual, muted looping and audio-owned playback/seek lifecycle', async t => {
  for (const presentation of ['mobile', 'web']) {
    const h = harness({ presentation, audioVisual: coverVideo, artwork: { url: '/image.jpg' } }); t.after(() => h.unmount());
    const audio = h.audio, video = h.visual;
    assert.ok(video); assert.equal(video.props.src, '/cover-playback.mp4');
    assert.equal(video.props.muted, true); assert.equal(video.props.loop, true); assert.equal(video.props.playsInline, true);
    assert.notEqual(video.props.autoPlay, true); assert.equal(video.props.controls, undefined);
    assert.equal(video.playCalls, 0); assert.equal(audio.playCalls, 0);
    const image = nodes(h.tree).find(node => node.type === 'img');
    if (presentation === 'mobile') {
      assert.equal(image.props.src, '/image.jpg', 'MOBILE paints supplied artwork before video readiness');
      assert.equal(image.props['data-cover-visible'], 'true');
      assert.ok(classNode(h.tree, 'project-audio-video-backdrop'));
    } else assert.equal(image, undefined, 'WEB retains its native video poster');
    assert.equal(h.tree.props['data-project-audio-video-player'], '');
    const content = h.tree.props.children;
    const children = React.Children.toArray(content.props.children);
    assert.ok(nodes(children[0]).some(node => node.type === 'video'), 'Artwork/video precedes copy and transport');
    assert.equal(children[1].props.className, 'mobile-project-audio-copy project-audio-video-copy');
    assert.equal(children[2].props.className, 'project-audio-video-transport');
    assert.equal(nodes(children[2]).filter(node => node.type === 'audio').length, 1);
    assert.equal(video.props.poster, '/image.jpg');
    assert.equal(audio.props.controls, presentation === 'web');
    h.emit(audio, 'metadata', { duration: 200, currentTime: 49 });
    h.play(); await new Promise(resolve => setImmediate(resolve)); h.flush();
    assert.equal(video.paused, false); assert.equal(video.currentTime, 9);
    assert.equal(video.muted, true); assert.equal(video.defaultMuted, true); assert.equal(h.held, 1);
    h.emit(audio, 'waiting'); assert.equal(video.paused, true); assert.equal(h.held, 1);
    h.play(audio, 'playing'); await new Promise(resolve => setImmediate(resolve)); h.flush();
    h.emit(audio, 'seeked', { currentTime: 66 }); assert.equal(video.currentTime, 6);
    h.emit(audio, 'pause', { paused: true }); assert.equal(video.paused, true); onceReleased(h);
    h.play(); await new Promise(resolve => setImmediate(resolve));
    h.update({ active: false }); assert.equal(audio.paused, true); assert.equal(video.paused, true); onceReleased(h);
    h.update({ active: true }); assert.equal(video.paused, true); assert.equal(audio.paused, true);
    h.unmount(); assert.equal(video.connected, false); assert.equal(video.paused, true);
  }
});

test('visual source fallback/retry preserves native audio and MOBILE image fallback without losing soundtrack ownership', async t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo, artwork: { url: '/image.jpg' } }); t.after(() => h.unmount());
  const audio = h.audio, firstVideo = h.visual;
  h.play(); await new Promise(resolve => setImmediate(resolve)); h.flush();
  h.emit(firstVideo, 'error');
  const originalVideo = h.visual;
  assert.notEqual(originalVideo, firstVideo); assert.equal(firstVideo.paused, true); assert.equal(firstVideo.connected, false);
  assert.equal(originalVideo.props.src, '/cover-original.mov'); assert.equal(h.audio, audio); assert.equal(h.held, 1);
  h.emit(originalVideo, 'error');
  assert.equal(h.visual, null); assert.equal(h.audio, audio); assert.equal(h.held, 1);
  assert.equal(nodes(h.tree).find(node => node.type === 'img').props.src, '/image.jpg');
  const retry = nodes(h.tree).find(node => node.type === 'button' && node.props.children === 'Retry video');
  assert.ok(retry); retry.props.onClick(); h.flush();
  assert.equal(h.visual.props.src, '/cover-playback.mp4'); assert.equal(h.audio, audio); assert.equal(h.holds.length, 1);
  h.emit(firstVideo, 'error'); assert.equal(h.visual.props.src, '/cover-playback.mp4', 'Retired video errors cannot change the current source');
  h.unmount(); onceReleased(h);
});

test('paired presentation changes retain the media clock while audio retry creates only a paused replacement transport', async t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo }); t.after(() => h.unmount());
  const oldAudio = h.audio, oldVideo = h.visual;
  h.emit(oldAudio, 'metadata', { duration: 100, currentTime: 31 }); h.play();
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  h.update({ presentation: 'web' });
  const audio = h.audio, video = h.visual;
  assert.equal(audio, oldAudio); assert.equal(video, oldVideo);
  assert.equal(audio.paused, false); assert.equal(video.paused, false); assert.equal(h.held, 1); assert.equal(h.holds.length, 1);
  assert.equal(audio.currentTime, 31); assert.equal(video.currentTime, 11); assert.equal(audio.props.controls, true);
  h.emit(audio, 'error', { error: { code: 4 } });
  assert.equal(video.paused, true); assert.equal(h.audio, null); assert.equal(h.visual, video); onceReleased(h);
  h.retry(); const retried = h.audio, retriedVideo = h.visual;
  assert.notEqual(retried, audio); assert.equal(retriedVideo, video);
  h.emit(retried, 'metadata', { duration: 100 }); h.emit(retried, 'seeked');
  assert.equal(retried.currentTime, 31); assert.equal(retried.playCalls, 0); assert.equal(retriedVideo.paused, true);
});

test('paired expansion and Escape keep actual audio/video identity, time and soundtrack ownership', async t => {
  for (const presentation of ['mobile', 'web']) {
    const h = harness({ presentation, audioVisual: coverVideo }); t.after(() => h.unmount());
    const audio = h.audio, video = h.visual, stage = h.stage;
    h.emit(audio, 'metadata', { duration: 100, currentTime: 37.25 }); h.play();
    await new Promise(resolve => setImmediate(resolve)); h.flush();
    const audioPauses = audio.pauseCalls, videoPauses = video.pauseCalls;
    h.click('Expand audio and video');
    assert.equal(h.stage, stage); assert.equal(stage.opened, true); assert.equal(h.audio, audio); assert.equal(h.visual, video);
    assert.equal(h.tree.props.role, 'dialog'); assert.equal(h.tree.props['aria-modal'], true);
    assert.equal(h.focus.at(-1).open, true); assert.equal(h.focus.at(-1).preventScroll, true);
    assert.equal(audio.currentTime, 37.25); assert.equal(audio.paused, false); assert.equal(video.paused, false); assert.equal(h.held, 1);
    assert.equal(audio.pauseCalls, audioPauses); assert.equal(video.pauseCalls, videoPauses);
    h.focus.at(-1).dismiss(); h.flush();
    assert.equal(stage.opened, false); assert.equal(h.tree.props.role, undefined); assert.equal(h.audio, audio); assert.equal(h.visual, video);
    assert.equal(audio.currentTime, 37.25); assert.equal(audio.paused, false); assert.equal(h.holds.length, 1); assert.equal(h.held, 1);
    h.click('Expand audio and video'); h.update({ active: false });
    assert.equal(stage.opened, false); assert.equal(audio.paused, true); assert.equal(video.paused, true); onceReleased(h);
    h.update({ active: true });
    assert.equal(h.tree.props['data-project-audio-expanded'], undefined); assert.equal(audio.paused, true);
    h.click('Expand audio and video'); h.unmount();
    assert.equal(stage.opened, false); assert.equal(stage.isConnected, false); onceReleased(h);
  }
});

test('WEB paused paired preview keeps its loading placeholder and real aspect without autoplay', t => {
  const h = harness({ presentation: 'web', audioVisual: coverVideo }); t.after(() => h.unmount());
  const audio = h.audio, video = h.visual;
  assert.equal(nodes(h.tree).some(node => node.props.className === 'project-audio-video-placeholder'), true);
  h.emit(video, 'metadata', { videoWidth: 1080, videoHeight: 1920 });
  assert.equal(h.tree.props.style['--project-audio-video-aspect'], 1080 / 1920);
  h.emit(video, 'data');
  assert.equal(nodes(h.tree).some(node => node.props.className === 'project-audio-video-placeholder'), false);
  h.emit(video, 'error');
  assert.equal(nodes(h.tree).some(node => node.props.className === 'project-audio-video-placeholder'), true, 'The replacement source has not loaded its own frame yet');
  h.emit(h.visual, 'data'); h.emit(h.visual, 'error');
  const retry = nodes(h.tree).find(node => node.type === 'button' && node.props.children === 'Retry video');
  retry.props.onClick(); h.flush();
  assert.equal(h.visual.props.src, video.props.src);
  assert.equal(nodes(h.tree).some(node => node.props.className === 'project-audio-video-placeholder'), true, 'Retrying a previously loaded URL still waits for this native video');
  h.click('Expand audio and video'); h.click('Exit fullscreen audio and video');
  assert.equal(audio.playCalls, 0); assert.equal(video.playCalls, 0); assert.equal(h.holds.length, 0);
});

test('MOBILE paired artwork is available before media events with exactly one contained transport', t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo, artwork: { url: '/uploaded cover.webp' } });
  t.after(() => h.unmount());
  const artwork = classNode(h.tree, 'project-audio-video-artwork');
  const cover = classNode(artwork, 'project-audio-video-cover');
  assert.equal(cover.props.src, '/uploaded cover.webp');
  assert.equal(cover.props['data-cover-visible'], 'true');
  assert.equal(classNode(artwork, 'project-audio-video-backdrop').props.style.backgroundImage, 'url("/uploaded cover.webp")');
  for (const label of ['Play', 'Expand audio and video']) {
    assert.equal(nodes(artwork).filter(node => node.type === 'button' && node.props['aria-label'] === label).length, 1);
    assert.equal(nodes(h.tree).filter(node => node.type === 'button' && node.props['aria-label'] === label).length, 1);
  }
  assert.equal(nodes(artwork).filter(node => node.type === 'input' && node.props['aria-label'] === 'Seek within track').length, 1);
  assert.equal(nodes(h.tree).filter(node => node.type === 'input').length, 1);
  assert.equal(h.button('Back 15 seconds'), undefined); assert.equal(h.button('Forward 15 seconds'), undefined);
  assert.equal(nodes(h.tree).some(node => node.props.children === 'Video preview loads when playback starts.'), false);
  assert.equal(nodes(h.tree).some(node => node.props.className === 'project-audio-video-placeholder'), false);
  assert.equal(artwork.props.onClick, undefined, 'Transport clicks must not also trigger a parent playback toggle');
  assert.equal(h.audio.playCalls, 0); assert.equal(h.visual.playCalls, 0); assert.equal(h.holds.length, 0);
});

test('MOBILE artwork controls play, seek and pause the one native soundtrack while buffering preserves ownership', async t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo, artwork: { url: '/cover.webp' } });
  t.after(() => h.unmount());
  const audio = h.audio, video = h.visual;
  h.emit(audio, 'metadata', { duration: 120, currentTime: 38 }); h.emit(video, 'data');
  h.click('Play'); assert.equal(audio.playCalls, 1); h.play();
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  assert.equal(h.held, 1); assert.ok(h.button('Pause')); assert.equal(video.paused, false);
  assert.equal(classNode(h.tree, 'project-audio-video-cover').props['data-cover-visible'], undefined);
  h.seek(66.5); h.emit(audio, 'seeked');
  assert.equal(audio.currentTime, 66.5); assert.equal(video.currentTime, 6.5);
  assert.equal(h.audio, audio); assert.equal(h.visual, video); assert.equal(audio.playCalls, 1);
  h.emit(audio, 'waiting');
  assert.ok(h.button('Pause')); assert.equal(video.paused, true); assert.equal(h.held, 1);
  assert.equal(nodes(classNode(h.tree, 'project-audio-video-notice')).find(node => node.props.role === 'status').props.children, 'Buffering…');
  h.play(audio, 'playing'); await new Promise(resolve => setImmediate(resolve)); h.flush();
  assert.equal(classNode(h.tree, 'project-audio-video-notice'), undefined);
  h.click('Pause'); h.emit(audio, 'pause');
  assert.equal(audio.paused, true); assert.equal(video.paused, true); assert.ok(h.button('Play')); onceReleased(h);
  assert.equal(h.nativeElements.length, 1); assert.equal(h.visualElements.length, 1);
});

test('MOBILE slow initial playback reports loading inside the artwork without starting another transport', t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo, artwork: { url: '/cover.webp' } });
  t.after(() => h.unmount());
  const audio = h.audio, video = h.visual;
  assert.equal(classNode(h.tree, 'project-audio-video-notice'), undefined, 'The paused cover does not need technical loading copy');
  h.click('Play'); h.play(audio, 'play');
  const notice = classNode(h.tree, 'project-audio-video-notice');
  assert.equal(nodes(notice).find(node => node.props.role === 'status').props.children, 'Loading audio…');
  assert.ok(classNode(classNode(h.tree, 'project-audio-video-artwork'), 'project-audio-video-notice'));
  assert.equal(h.audio, audio); assert.equal(h.visual, video); assert.equal(audio.playCalls, 1); assert.equal(h.held, 1);
  h.emit(audio, 'metadata', { duration: 120 });
  assert.equal(classNode(h.tree, 'project-audio-video-notice'), undefined);
});

test('MOBILE cover readiness, failure and replacement never recreate or pause active native media', async t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo, artwork: { url: '/first-cover.webp' } });
  t.after(() => h.unmount());
  const audio = h.audio, video = h.visual;
  const failedCover = classNode(h.tree, 'project-audio-video-cover');
  h.emit(video, 'metadata', { videoWidth: 1080, videoHeight: 1920 }); h.emit(video, 'data');
  assert.equal(classNode(h.tree, 'project-audio-video-cover').props['data-cover-visible'], 'true', 'A decoded video must not replace the initial paused cover');
  assert.equal(h.tree.props.style['--project-audio-video-aspect'], 1080 / 1920);
  h.emit(audio, 'metadata', { duration: 200, currentTime: 8 }); h.play();
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  const pauses = [audio.pauseCalls, video.pauseCalls];
  failedCover.props.onError(); h.flush();
  assert.equal(classNode(h.tree, 'project-audio-video-cover'), undefined);
  assert.equal(classNode(h.tree, 'project-audio-video-backdrop'), undefined);
  assert.equal(h.audio, audio); assert.equal(h.visual, video); assert.equal(audio.currentTime, 8);
  h.update({ artwork: { url: '/next-cover.webp' } });
  assert.equal(classNode(h.tree, 'project-audio-video-cover').props.src, '/next-cover.webp');
  assert.equal(classNode(h.tree, 'project-audio-video-backdrop').props.style.backgroundImage, 'url("/next-cover.webp")');
  failedCover.props.onError(); h.flush();
  assert.equal(classNode(h.tree, 'project-audio-video-cover').props.src, '/next-cover.webp', 'A retired image error cannot hide the current artwork');
  assert.equal(h.audio, audio); assert.equal(h.visual, video);
  assert.deepEqual([audio.pauseCalls, video.pauseCalls], pauses);
  assert.equal(audio.paused, false); assert.equal(h.held, 1); assert.equal(h.holds.length, 1);
  assert.equal(h.nativeElements.length, 1); assert.equal(h.visualElements.length, 1);
});

test('MOBILE artwork audio error and retry restore actual time paused without replacing the companion video', async t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo, artwork: { url: '/cover.webp' } });
  t.after(() => h.unmount());
  const oldAudio = h.audio, video = h.visual;
  h.emit(oldAudio, 'metadata', { duration: 120, currentTime: 53 }); h.play();
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  h.emit(oldAudio, 'error', { error: { code: 4 } });
  assert.equal(h.audio, null); assert.equal(h.visual, video); assert.equal(video.paused, true); onceReleased(h);
  const artwork = classNode(h.tree, 'project-audio-video-artwork');
  const retry = nodes(artwork).find(node => node.type === 'button' && node.props.children === 'Try again');
  assert.ok(retry); assert.equal(h.button('Play'), undefined); assert.equal(nodes(h.tree).some(node => node.type === 'input'), false);
  retry.props.onClick(); h.flush(); const audio = h.audio;
  assert.notEqual(audio, oldAudio); assert.equal(h.visual, video);
  h.emit(audio, 'metadata', { duration: 120 });
  assert.equal(audio.currentTime, 53); assert.equal(audio.paused, true); assert.equal(audio.playCalls, 0); assert.equal(h.held, 0);
  h.emit(oldAudio, 'time', { currentTime: 999 }); h.play(oldAudio);
  assert.equal(h.audio, audio); assert.equal(audio.currentTime, 53); assert.equal(h.held, 0);
});

test('expanded paired artwork survives MOBILE to WEB and back without moving either native media element', async t => {
  const h = harness({ presentation: 'mobile', audioVisual: coverVideo, artwork: { url: '/cover.webp' } });
  t.after(() => h.unmount());
  const audio = h.audio, video = h.visual, stage = h.stage;
  h.emit(audio, 'metadata', { duration: 150, currentTime: 37.25 }); h.play();
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  const pauses = [audio.pauseCalls, video.pauseCalls];
  h.click('Expand audio and video');
  for (const presentation of ['web', 'mobile']) {
    h.update({ presentation });
    assert.equal(h.audio, audio); assert.equal(h.visual, video); assert.equal(h.stage, stage); assert.equal(stage.opened, true);
    assert.equal(audio.currentTime, 37.25); assert.equal(audio.paused, false); assert.equal(video.paused, false);
    assert.equal(audio.props.controls, presentation === 'web');
    assert.equal(nodes(h.tree).filter(node => node.type === 'input').length, presentation === 'mobile' ? 1 : 0);
    assert.equal(nodes(h.tree).filter(node => node.type === 'button' && /^(Play|Pause)$/.test(node.props['aria-label'] ?? '')).length, presentation === 'mobile' ? 1 : 0);
  }
  h.click('Exit fullscreen audio and video');
  assert.equal(stage.opened, false); assert.equal(h.audio, audio); assert.equal(h.visual, video);
  assert.deepEqual([audio.pauseCalls, video.pauseCalls], pauses);
  assert.equal(h.nativeElements.length, 1); assert.equal(h.visualElements.length, 1); assert.equal(h.holds.length, 1); assert.equal(h.held, 1);
});

test('Now Playing is claimed by active native playback, never by preload, metadata or an inactive neighbor', t => {
  for (const presentation of ['mobile', 'web']) {
    const previous = { title: 'Another player', artwork: [{ src: 'https://images.test/other.webp' }] };
    const mediaSession = { metadata: previous };
    const h = harness({ presentation, active: false, mediaSessionSupported: true, mediaSession,
      title: ' Actual track ', artist: ' Actual artist ', artwork: { url: '/actual-cover.webp' } });
    t.after(() => h.unmount()); const audio = h.audio;
    assert.equal(mediaSession.metadata, previous);
    h.emit(audio, 'metadata', { duration: 150 }); h.emit(audio, 'canplay');
    assert.equal(mediaSession.metadata, previous);
    h.play(); assert.equal(audio.paused, true); assert.equal(mediaSession.metadata, previous); assert.equal(h.held, 0);
    h.update({ active: true }); assert.equal(mediaSession.metadata, previous);
    h.play();
    assert.equal(mediaSession.metadata.title, 'Actual track'); assert.equal(mediaSession.metadata.artist, 'Actual artist');
    assert.deepEqual(mediaSession.metadata.artwork, [{ src: 'https://portalink.test/actual-cover.webp' }]);
    assert.equal(h.held, 1); assert.equal(h.nativeElements.length, 1);
  }
});

test('Now Playing refreshes only the playing owner without changing its time, transport or soundtrack hold', t => {
  const h = harness({ presentation: 'mobile', mediaSessionSupported: true, title: 'First title', artist: 'First artist', artwork: { url: '/first-cover.webp' } });
  t.after(() => h.unmount()); const audio = h.audio;
  h.emit(audio, 'metadata', { duration: 200, currentTime: 42.5 }); h.play();
  const pauses = audio.pauseCalls, plays = audio.playCalls;
  h.update({ title: 'Revised title', artist: ' Revised artist ', artwork: { url: '/revised-cover.webp' } });
  assert.equal(h.mediaSession.metadata.title, 'Revised title'); assert.equal(h.mediaSession.metadata.artist, 'Revised artist');
  assert.deepEqual(h.mediaSession.metadata.artwork, [{ src: 'https://portalink.test/revised-cover.webp' }]);
  assert.equal(h.audio, audio); assert.equal(audio.currentTime, 42.5); assert.equal(audio.pauseCalls, pauses); assert.equal(audio.playCalls, plays);
  assert.equal(audio.paused, false); assert.equal(h.held, 1); assert.equal(h.holds.length, 1);
  h.update({ artwork: undefined, artist: '  ' });
  assert.deepEqual(h.mediaSession.metadata.artwork, []); assert.equal(h.mediaSession.metadata.artist, '');
  assert.equal(h.mediaSession.metadata.title, 'Revised title'); assert.equal(audio.currentTime, 42.5);
  const pausedOwner = h.mediaSession.metadata;
  h.emit(audio, 'pause', { paused: true }); assert.equal(h.mediaSession.metadata, pausedOwner);
  const other = { title: 'New owner' }; h.mediaSession.metadata = other;
  h.update({ title: 'Paused edit', artwork: { url: '/paused-cover.webp' } });
  assert.equal(h.mediaSession.metadata, other, 'An edit cannot claim the system player for paused audio');
});

test('failed or malformed track covers remove stale artwork while preserving truthful track metadata and playback', t => {
  const h = harness({ presentation: 'mobile', mediaSessionSupported: true,
    attachment: { ...attachment, displayName: '01_world_above.WAV' }, artwork: { url: '/uploaded-cover.webp' } });
  t.after(() => h.unmount()); const audio = h.audio;
  h.play(); assert.equal(h.mediaSession.metadata.title, '01 world above');
  const cover = nodes(h.tree).find(node => node.type === 'img'); assert.ok(cover);
  cover.props.onError(); h.flush();
  assert.deepEqual(h.mediaSession.metadata.artwork, []); assert.equal(h.mediaSession.metadata.title, '01 world above');
  assert.equal(h.mediaSession.metadata.artist, ''); assert.equal(audio.paused, false); assert.equal(h.held, 1);
  h.update({ title: 'Still the same track', artwork: { url: 'https://[' } });
  assert.deepEqual(h.mediaSession.metadata.artwork, []); assert.equal(h.mediaSession.metadata.title, 'Still the same track');
  assert.equal(h.audio, audio); assert.equal(h.nativeElements.length, 1); assert.equal(h.holds.length, 1);
  h.update({ artwork: { url: '/healthy-cover.webp' } });
  assert.deepEqual(h.mediaSession.metadata.artwork, [{ src: 'https://portalink.test/healthy-cover.webp' }]);
});

test('unsupported and rejecting Media Session implementations cannot break real audio or its release', t => {
  const cases = [{}, { mediaSessionSupported: true, mediaSession: {
    get metadata() { return null; }, set metadata(_value) { throw new Error('Metadata is unavailable in this browser'); },
  } }];
  for (const options of cases) {
    const h = harness({ presentation: 'mobile', artwork: { url: '/cover.webp' }, ...options }); t.after(() => h.unmount());
    assert.doesNotThrow(() => h.play()); assert.equal(h.audio.paused, false); assert.equal(h.held, 1);
    assert.doesNotThrow(() => h.emit(h.audio, 'pause', { paused: true })); onceReleased(h);
  }
});

test('Media Session becoming unreadable or unwritable after playback cannot interrupt metadata edits or native cleanup', t => {
  for (const failure of ['read', 'write']) {
    let metadata = null, unavailable = false;
    const mediaSession = {
      get metadata() { if (unavailable && failure === 'read') throw new Error('Media Session became unavailable'); return metadata; },
      set metadata(value) { if (unavailable && failure === 'write') throw new Error('Media Session became unavailable'); metadata = value; },
    };
    const h = harness({ presentation: 'mobile', mediaSessionSupported: true, mediaSession, title: 'Playing track' });
    t.after(() => h.unmount()); const audio = h.audio;
    h.play(); assert.equal(metadata.title, 'Playing track');
    unavailable = true;
    assert.doesNotThrow(() => h.update({ title: 'Edited track', artwork: { url: '/changed.webp' } }));
    assert.equal(h.audio, audio); assert.equal(audio.paused, false); assert.equal(h.held, 1);
    assert.doesNotThrow(() => h.emit(audio, 'pause', { paused: true })); onceReleased(h);
  }
});

for (const lifecycle of ['pause', 'ended', 'error', 'inactive', 'source replacement', 'unmount']) {
  test(lifecycle === 'pause' ? 'Now Playing pause retains its track cover while releasing the soundtrack hold'
    : `Now Playing ${lifecycle} clears only the retired native owner before releasing its soundtrack hold`, t => {
    const h = harness({ presentation: 'mobile', mediaSessionSupported: true, artwork: { url: '/cover.webp' } });
    t.after(() => h.unmount()); const audio = h.audio;
    h.emit(audio, 'metadata', { duration: 100, currentTime: 24 }); h.play(); const owner = h.mediaSession.metadata; assert.ok(owner);
    if (lifecycle === 'pause') h.emit(audio, 'pause', { paused: true });
    else if (lifecycle === 'ended') h.emit(audio, 'ended', { ended: true, currentTime: 100 });
    else if (lifecycle === 'error') h.emit(audio, 'error', { error: { code: 4 } });
    else if (lifecycle === 'inactive') h.update({ active: false });
    else if (lifecycle === 'source replacement') h.update({ attachment: { ...attachment, sourceUrl: '/replacement.mp3' } });
    else h.unmount();
    assert.equal(h.mediaSession.metadata, lifecycle === 'pause' ? owner : null);
    assert.equal(h.holds[0].metadataAtRelease, lifecycle === 'pause' ? owner : null); onceReleased(h);
    if (['inactive', 'source replacement', 'error'].includes(lifecycle)) {
      const newer = { title: 'Different playback' }; h.mediaSession.metadata = newer;
      h.play(audio); h.emit(audio, 'error', { error: { code: 4 } });
      assert.equal(h.mediaSession.metadata, newer);
    }
  });
}

test('an older project cannot reclaim or clear a newer project Now Playing owner through edits or cleanup', t => {
  const mediaSession = { metadata: null };
  const first = harness({ presentation: 'mobile', mediaSessionSupported: true, mediaSession, title: 'First project', artwork: { url: '/first.webp' } });
  const next = harness({ presentation: 'mobile', mediaSessionSupported: true, mediaSession, title: 'Next project', artwork: { url: '/next.webp' } });
  t.after(() => { first.unmount(); next.unmount(); });
  first.play(); const oldAudio = first.audio;
  next.play(); const owner = mediaSession.metadata;
  assert.equal(owner.title, 'Next project');
  first.update({ title: 'Obsolete edit', artwork: { url: '/obsolete.webp' } }); assert.equal(mediaSession.metadata, owner);
  first.emit(oldAudio, 'pause', { paused: true }); assert.equal(mediaSession.metadata, owner);
  first.unmount(); assert.equal(mediaSession.metadata, owner);
  next.emit(next.audio, 'pause', { paused: true }); assert.equal(mediaSession.metadata, owner);
  next.unmount(); assert.equal(mediaSession.metadata, null);
});

test('paired muted video, expansion and resizing cannot replace the active soundtrack Now Playing metadata', async t => {
  const h = harness({ presentation: 'mobile', mediaSessionSupported: true, title: 'Soundtrack title', artist: 'Soundtrack artist',
    audioVisual: coverVideo, artwork: { url: '/soundtrack.webp' } }); t.after(() => h.unmount());
  const audio = h.audio, video = h.visual;
  h.emit(audio, 'metadata', { duration: 120, currentTime: 37.25 }); h.play();
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  const owner = h.mediaSession.metadata;
  h.emit(video, 'metadata', { videoWidth: 1080, videoHeight: 1920 }); h.emit(video, 'data'); h.emit(video, 'playing');
  h.click('Expand audio and video'); h.update({ presentation: 'web' }); h.update({ presentation: 'mobile' }); h.click('Exit fullscreen audio and video');
  assert.equal(h.mediaSession.metadata, owner); assert.equal(owner.title, 'Soundtrack title'); assert.equal(owner.artist, 'Soundtrack artist');
  assert.deepEqual(owner.artwork, [{ src: 'https://portalink.test/soundtrack.webp' }]);
  assert.equal(h.audio, audio); assert.equal(h.visual, video); assert.equal(audio.currentTime, 37.25); assert.equal(video.muted, true);
  h.emit(video, 'error'); h.emit(h.visual, 'error');
  assert.equal(h.mediaSession.metadata, owner, 'A failed decorative video cannot clear playable audio metadata');
  assert.equal(audio.paused, false); assert.equal(h.held, 1); assert.equal(h.nativeElements.length, 1);
});

test('real profile soundtrack yields its metadata to project audio and resumes its own cover only after project release', async t => {
  const h = harness({ presentation: 'mobile', mediaSessionSupported: true, profileSoundtrack: true,
    title: 'Project soundtrack', artist: 'Project creator', artwork: { url: '/project-cover.webp' } });
  t.after(() => { h.unmount(); h.profilePlayback.clearProfileAudio(); });
  h.profilePlayback.startProfileAudio({ key: 'profile/song', url: 'https://audio.test/profile.mp3',
    artwork: { title: 'Profile song', artist: 'Profile artist', avatar: 'https://images.test/profile-song.webp' } });
  await new Promise(resolve => setImmediate(resolve));
  const soundtrack = h.profilePlayers.find(player => player.preload === 'metadata');
  soundtrack.currentTime = 41; soundtrack.dispatchEvent(new Event('timeupdate'));
  assert.equal(h.mediaSession.metadata.title, 'Profile song');
  h.play(); assert.equal(h.holds[0].metadataWhenHeld, null, 'The profile owner must be cleared before the project publishes');
  assert.equal(soundtrack.paused, true); assert.equal(h.mediaSession.metadata.title, 'Project soundtrack');
  assert.deepEqual(h.mediaSession.metadata.artwork, [{ src: 'https://portalink.test/project-cover.webp' }]);
  h.emit(h.audio, 'waiting'); assert.equal(h.mediaSession.metadata.title, 'Project soundtrack');
  const projectOwner = h.mediaSession.metadata;
  h.emit(h.audio, 'pause', { paused: true });
  assert.equal(h.mediaSession.metadata, projectOwner); assert.equal(h.holds[0].metadataAtRelease, projectOwner);
  await new Promise(resolve => setImmediate(resolve)); h.flush();
  assert.equal(soundtrack.paused, false); assert.equal(soundtrack.currentTime, 41);
  assert.equal(h.mediaSession.metadata.title, 'Profile song'); assert.equal(h.mediaSession.metadata.artist, 'Profile artist');
  assert.deepEqual(h.mediaSession.metadata.artwork, [{ src: 'https://images.test/profile-song.webp' }]);
  assert.equal(soundtrack.playCalls, 2); assert.equal(h.nativeElements.length, 1); onceReleased(h);
});

test('paused track cover and title edits refresh only that owner without replay, including a retained public-reader hold', async t => {
  for (const outerHold of [false, true]) {
    const h = harness({ presentation: 'mobile', mediaSessionSupported: true, profileSoundtrack: outerHold,
      title: 'Paused track', artist: 'Original artist', artwork: { url: '/original.webp' } });
    const releaseOuter = h.profilePlayback?.suspendProfileAudioForMedia();
    t.after(() => { h.unmount(); releaseOuter?.(); }); const audio = h.audio;
    h.emit(audio, 'metadata', { duration: 120, currentTime: 39.5 }); h.play();
    const owner = h.mediaSession.metadata;
    h.emit(audio, 'pause', { paused: true }); await new Promise(resolve => setImmediate(resolve)); h.flush();
    assert.equal(h.mediaSession.metadata, owner); assert.equal(audio.paused, true); onceReleased(h);
    const plays = audio.playCalls, pauses = audio.pauseCalls;
    h.update({ title: 'Updated paused title', artist: ' Updated artist ', artwork: { url: '/updated-paused.webp' } });
    assert.equal(h.mediaSession.metadata.title, 'Updated paused title'); assert.equal(h.mediaSession.metadata.artist, 'Updated artist');
    assert.deepEqual(h.mediaSession.metadata.artwork, [{ src: 'https://portalink.test/updated-paused.webp' }]);
    assert.equal(h.audio, audio); assert.equal(audio.currentTime, 39.5); assert.equal(audio.paused, true);
    assert.equal(audio.playCalls, plays); assert.equal(audio.pauseCalls, pauses); assert.equal(h.holds.length, 1); assert.equal(h.held, 0);
    h.update({ active: false }); assert.equal(h.mediaSession.metadata, null, 'Leaving still clears the retained paused owner');
  }
});
