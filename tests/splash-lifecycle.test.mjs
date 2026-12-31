import {motionFixture} from './helpers/motion-fixture.mjs';
const shareModel = sourceModule('src/features/sharing/shareModel.ts');
const registration = sourceModule('src/features/auth/registration.ts', { '../sharing/shareModel': shareModel, '../profile/validation': {} });
const sharedSettings = sourceModule('src/features/sharing/sharedSettings.ts', { '../auth/registration': registration, './shareModel': shareModel });
import { sourceModule } from './helpers/source-module.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { matchPath } from 'react-router-dom';

const mobileSplash = sourceModule('src/components/ui/mobileSplashMedia.ts');

function hooks() {
  const slots = [], layouts = [], effects = [], timers = new Map();
  let cursor = 0, timerId = 0, now = 0;
  const queueEffect = (queue, effect, deps) => {
    const i = cursor++;
    if (!slots[i] || deps.some((dep, n) => dep !== slots[i].deps[n])) {
      slots[i]?.cleanup?.(); slots[i] = { deps, effect };
      queue.push(() => { slots[i].cleanup = effect(); });
    }
  };
  return {
    react: { ...React,
      useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
      useState(initial) {
        const i = cursor++;
        slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
        return [slots[i].value, value => { slots[i].value = typeof value === 'function' ? value(slots[i].value) : value; }];
      },
      useCallback(callback, deps) {
        const i = cursor++;
        if (!slots[i] || deps.some((dep, n) => dep !== slots[i].deps[n])) slots[i] = { callback, deps };
        return slots[i].callback;
      },
      useMemo(factory, deps) {
        const i = cursor++;
        if (!slots[i] || deps.some((dep, n) => dep !== slots[i].deps[n])) slots[i] = { value: factory(), deps };
        return slots[i].value;
      },
      useLayoutEffect(effect, deps) { queueEffect(layouts, effect, deps); },
      useEffect(effect, deps) { queueEffect(effects, effect, deps); },
    },
    window: {
      setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, delay, due: now + delay }); return id; },
      clearTimeout(id) { timers.delete(id); },
    },
    timers,
    performance: { now: () => now },
    advance(ms) {
      const end = now + ms;
      let calls = 0;
      for (;;) {
        const next = [...timers.entries()].filter(([, timer]) => timer.due <= end).sort((a,b) => a[1].due-b[1].due)[0];
        if (!next) break;
        assert.ok(calls++ < 100, 'Timers must remain bounded');
        now = next[1].due; timers.delete(next[0]); next[1].fn();
      }
      now = end;
    },
    render(fn) { cursor = 0; return fn(); },
    flush() { layouts.splice(0).forEach(fn => fn()); effects.splice(0).forEach(fn => fn()); },
    restartEffects() { slots.forEach(slot => { if (slot?.effect) { slot.cleanup?.(); slot.cleanup = slot.effect(); } }); },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}
test('the legacy WEB fallback and supplied clip remain unchanged', () => {
  const asset=readFileSync(new URL('../public/portalink-welcome-loop.webp',import.meta.url));
  assert.equal(asset.toString('ascii',0,4),'RIFF'); assert.equal(asset.toString('ascii',8,12),'WEBP');
  let frames=0,duration=0,loops;
  for(let offset=12;offset+8<=asset.length;) {
    const kind=asset.toString('ascii',offset,offset+4),size=asset.readUInt32LE(offset+4),data=offset+8;
    if(kind==='ANIM') loops=asset.readUInt16LE(data+4);
    if(kind==='ANMF'){frames++;duration+=asset.readUIntLE(data+12,3);}
    offset=data+size+(size%2);
  }
  assert.equal(loops,0); assert.equal(frames,44); assert.ok(duration>=1460&&duration<=1480);
  assert.equal(createHash('sha256').update(asset).digest('hex').slice(0,8),'307bdea0');
  const clip=readFileSync(new URL('../public/portalink-splash-mobile.mp4',import.meta.url));
  assert.equal(createHash('sha256').update(clip).digest('hex').slice(0,8),'9c1a9457');
});

test('HQ MOBILE variants retain the supplied videos and complete high-resolution fallback cycles', () => {
  assert.equal(mobileSplash.MOBILE_SPLASH_WIDTH, 1152);
  assert.equal(mobileSplash.MOBILE_SPLASH_HEIGHT, 1704);
  for (const [theme, videoHash] of [['light', 'd7ee9aaa'], ['dark', '9742ce75']]) {
    const media = mobileSplash.MOBILE_SPLASH_MEDIA[theme];
    const clip = readFileSync(new URL(`../public${media.video.split('?')[0]}`, import.meta.url));
    assert.equal(createHash('sha256').update(clip).digest('hex').slice(0,8), videoHash);
    const asset = readFileSync(new URL(`../public${media.backup.split('?')[0]}`, import.meta.url));
    assert.equal(asset.toString('ascii',0,4),'RIFF'); assert.equal(asset.toString('ascii',8,12),'WEBP');
    let frames = 0, duration = 0, loops, width, height;
    for (let offset = 12; offset + 8 <= asset.length;) {
      const kind = asset.toString('ascii', offset, offset + 4), size = asset.readUInt32LE(offset + 4), data = offset + 8;
      if (kind === 'VP8X') { width = asset.readUIntLE(data + 4, 3) + 1; height = asset.readUIntLE(data + 7, 3) + 1; }
      if (kind === 'ANIM') loops = asset.readUInt16LE(data + 4);
      if (kind === 'ANMF') { frames++; duration += asset.readUIntLE(data + 12, 3); }
      offset = data + size + (size % 2);
    }
    assert.equal(width,1152); assert.equal(height,1704);
    assert.equal(loops,0); assert.equal(frames,44); assert.ok(duration >= 1460 && duration <= 1480);
    const poster = readFileSync(new URL(`../public/splash-mobile-hq/${theme}-first-frame.webp`, import.meta.url));
    assert.deepEqual(Buffer.from(media.poster.split(',')[1], 'base64'), poster);
  }
});

function staticLaunch({ pathname, search = '', mobile = true, entry = 'catalogue', systemDark = false, mode = 'auto', reducedMotion = false }) {
  const html = readFileSync(new URL('../share.html', import.meta.url), 'utf8');
  const appearanceScript = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .find(([, script]) => script.includes('data-mobile-project-launch'))[1];
  const launch = readFileSync(new URL('../public/portalink-mobile-launch.js', import.meta.url), 'utf8');
  const makeElement = tag => {
    const attributes = new Map();
    const handlers = new Map();
    return {
      tag, dataset: {}, style: {}, children: [],
      hasAttribute: name => attributes.has(name),
      getAttribute: name => attributes.get(name) ?? null,
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: name => attributes.delete(name),
      append(...children) { for (const child of children) { this.children.push(child); child.parent = this; } },
      prepend(child) { this.children.unshift(child); child.parent = this; },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); },
      addEventListener(name, handler) { handlers.set(name, handler); },
      removeEventListener(name) { handlers.delete(name); },
      emit(name) { handlers.get(name)?.(); },
      play() { this.playRequested = true; this.paused = false; return Promise.resolve(); },
      pause() { this.paused = true; },
    };
  };
  const root = makeElement('html');
  const body = makeElement('body');
  const head = makeElement('head');
  const theme = makeElement('meta'), darkTheme = makeElement('meta');
  theme.setAttribute('content', '#ffffff');
  head.append(theme);
  darkTheme.setAttribute('content', '#000000');
  head.append(darkTheme);
  if (entry === 'home') {
    root.setAttribute('data-installed-home-launch', '');
    root.dataset.appearance = mode === 'dark' || mode === 'auto' && systemDark ? 'dark' : 'light';
  }
  let notifyCommit, shellCommitted = false;
  const readyKinds = new Set();
  const app = { querySelector: selector => shellCommitted && selector === '.app-shell' ? {} : null };
  const documentListeners = new Map();
  const document = {
    documentElement: root, body, head, hidden: false, currentScript: { dataset: { launchEntry: entry } },
    createElement: makeElement,
    getElementById: id => id === 'root' ? app : null,
    querySelector: selector => [...selector.matchAll(/data-web-launch-ready="([^"]+)"/g)].some(([, kind]) => readyKinds.has(kind)) ? {} : null,
    querySelectorAll: () => [theme, darkTheme],
    addEventListener: (name, fn) => documentListeners.set(name, fn),
    removeEventListener: name => documentListeners.delete(name),
  };
  const events = [];
  const listeners = new Map(), timers = new Map();
  let timerId = 0;
  const window = {
    location: { pathname, search },
    matchMedia: query => ({ matches: query === '(max-width: 639px)' ? mobile
      : query === '(prefers-color-scheme: dark)' ? systemDark : reducedMotion }),
    localStorage: { getItem: key => key === 'portalinknetworks.interfaceAppearance.mobile' ? JSON.stringify({ mode }) : null },
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
    dispatchEvent: event => events.push(event.type),
    setTimeout: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => timers.delete(id),
  };
  const context = vm.createContext({ document, window, Event, URLSearchParams, MutationObserver: class {
    constructor(callback) { this.callback = callback; }
    observe(target) { assert.ok(target === app || target === body); notifyCommit = this.callback; }
    disconnect() { notifyCommit = undefined; }
  } });
  if (entry === 'catalogue') vm.runInContext(appearanceScript, context);
  vm.runInContext(launch, context);
  return {
    root, body, head, theme, darkTheme, events, listeners, timers,
    expire(delay) {
      const entry = [...timers.entries()].find(([, timer]) => delay === undefined || timer.delay === delay);
      assert.ok(entry, 'Expected a pending launch timer');
      timers.delete(entry[0]);
      entry[1].callback();
    },
    setHidden(hidden) { document.hidden = hidden; documentListeners.get('visibilitychange')?.(); },
    commitShell() { shellCommitted = true; notifyCommit?.(); },
    commitReady(kind = 'catalogue') { readyKinds.add(kind); notifyCommit?.(); },
  };
}

test('direct mobile shared project shows one opening mark before the visitor shell commits', () => {
  for (const pathname of ['/portalite/c/design/project', '/share/profile/c/design/project/']) {
    const launch = staticLaunch({ pathname });
    assert.ok(launch.root.hasAttribute('data-mobile-project-launch'));
    assert.equal(launch.theme.getAttribute('content'), '#000000');
    assert.equal(launch.body.children.length, 1);
    const [layer] = launch.body.children;
    assert.equal(layer.getAttribute('role'), 'status');
    assert.equal(layer.getAttribute('aria-label'), 'Opening project');
    assert.deepEqual(layer.children.map(child => [child.tag, child.getAttribute('aria-hidden')]), [['span', 'true']]);
    launch.commitShell();
    assert.equal(launch.body.children.length, 0);
    assert.equal(launch.root.hasAttribute('data-mobile-project-launch'), false);
    assert.equal(launch.listeners.has('pagehide'), false);
    assert.deepEqual(launch.events, ['portalink:splash-exited']);
  }
});

test('catalogue and installed Home keep their branded launch and desktop project skips it', () => {
  for (const options of [{ pathname: '/portalite/c/design' }, { pathname: '/', entry: 'home' }]) {
    const { root, body } = staticLaunch(options);
    assert.equal(root.hasAttribute('data-mobile-project-launch'), false);
    assert.equal(body.children[0]?.getAttribute('aria-label'), 'Opening Portalink');
    assert.equal(body.children[0].children.length, 1);
    assert.equal(body.children[0].children[0].tag, 'img', 'Mobile keeps its existing direct image');
    assert.match(body.children[0].children[0].src, /splash-mobile-hq\/light-loop\.webp/);
    assert.equal(body.children[0].children[0].width,1152);
    assert.equal(body.children[0].children[0].height,1704);
    assert.equal(body.children[0].children[0].style.aspectRatio,'1152 / 1704');
    assert.equal(body.children[0].children[0].style.maxWidth,'67.6056dvh');
    assert.equal(body.children[0].style.backgroundColor, options.entry === 'home' ? '#fdffff' : '#ffffff');
  }
  const { root, body } = staticLaunch({ pathname: '/portalite/c/design/project', mobile: false });
  assert.equal(root.hasAttribute('data-mobile-project-launch'), false);
  assert.equal(body.children.length, 0);
});

test('the shared catalogue keeps its chrome lock while HQ MOBILE artwork follows the resolved appearance', () => {
  for (const [systemDark, mode, expected] of [[true, 'auto', 'dark'], [false, 'dark', 'dark'], [true, 'light', 'light']]) {
    const { root, body, head, theme, darkTheme, expire } = staticLaunch({ pathname: '/portalite', systemDark, mode });
    const viewerColor = expected === 'dark' ? '#000000' : '#ffffff';
    assert.equal(root.dataset.appearance, expected);
    assert.equal(root.style.colorScheme, expected);
    assert.ok(root.hasAttribute('data-mobile-catalogue-launch'));
    assert.ok(body.children[0].hasAttribute('data-mobile-catalogue-splash'));
    assert.equal(body.children[0].style.backgroundColor, viewerColor);
    assert.match(body.children[0].children[0].src, new RegExp(`splash-mobile-hq/${expected}-loop\\.webp`));
    assert.ok(body.children[0].children[0].style.background.includes(mobileSplash.MOBILE_SPLASH_MEDIA[expected].poster));
    assert.deepEqual(head.children, [theme, darkTheme]);
    assert.ok(head.children.every(tag => tag.getAttribute('content') === viewerColor));
    expire();
    assert.equal(body.children.length, 0);
    assert.equal(root.hasAttribute('data-mobile-catalogue-launch'), false);
    assert.ok(head.children.every(tag => tag.getAttribute('content') === viewerColor));
  }
});

test('MOBILE launch permits a complete HQ animation cycle and keeps installed Home on its light canvas', () => {
  for (const options of [
    { pathname: '/portalite', mode: 'light' },
    { pathname: '/portalite', mode: 'dark' },
    { pathname: '/', entry: 'home', mode: 'dark' },
  ]) {
    const launch = staticLaunch(options), layer = launch.body.children[0], image = layer.children[0];
    const theme = options.entry === 'home' ? 'light' : options.mode;
    assert.match(image.src, new RegExp(`splash-mobile-hq/${theme}-loop\\.webp`));
    if (options.entry === 'home') assert.equal(layer.style.backgroundColor, '#fdffff');
    image.emit('load');
    assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [1500]);
    assert.equal(launch.body.children[0], layer);
    launch.expire(1500);
    assert.equal(launch.body.children.length, 0);
    assert.deepEqual(launch.events, ['portalink:splash-exited']);
  }
});

test('MOBILE reduced motion uses its HQ first frame while retaining the existing static display interval', () => {
  for (const mode of ['light', 'dark']) {
    const launch = staticLaunch({ pathname: '/portalite', mode, reducedMotion: true });
    const image = launch.body.children[0].children[0];
    assert.equal(image.src, mobileSplash.MOBILE_SPLASH_MEDIA[mode].poster);
    image.emit('load');
    assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [1000]);
    launch.expire(1000);
    assert.deepEqual(launch.events, ['portalink:splash-exited']);
  }
});

test('desktop shared media covers its decoded edge while preserving the supplied video and still ratios', () => {
  for (const [pathname, search] of [['/portalite', ''], ['/portalite/c/design', '?view=portal']]) {
    for (const reducedMotion of [false, true]) {
      const launch = staticLaunch({ pathname, search, mobile: false, systemDark: true, reducedMotion });
      const [layer] = launch.body.children;
      const [host] = layer.children;
      assert.equal(host.tag, 'div');
      assert.equal(host.hasAttribute('data-web-splash-frame'), true);
      assert.equal(host.style.overflow, 'hidden');
      assert.equal(host.style.colorScheme, 'dark');
      assert.equal(host.getAttribute('aria-hidden'), 'true');
      assert.equal(host.style.width, 'min(100vw, 407px)');assert.equal(host.style.maxWidth, '67.6056dvh');
      assert.equal(host.style.aspectRatio, '1152 / 1704');
      const [media, edge] = host.children;
      assert.equal(media.tag, reducedMotion ? 'img' : 'video');
      assert.equal(media.width, 1152);assert.equal(media.height, 1704);
      assert.equal(media.style.width, '100%');assert.equal(media.style.height, '100%');
      assert.equal(media.style.objectFit, 'fill');
      assert.equal(media.style.clipPath, 'inset(2px)', 'Exclude the composited perimeter without scaling the artwork');
      assert.equal(edge.tag, 'span');
      assert.equal(edge.hasAttribute('data-web-splash-edge'), true);
      assert.equal(edge.style.position, 'absolute');assert.equal(edge.style.inset, '0');
      assert.equal(edge.style.pointerEvents, 'none');
      assert.equal(edge.style.boxShadow, 'inset 0 0 3px 4px #000000');
      assert.equal(layer.children.length, 1, 'The shared opening has no separate post-animation holding mark');
      assert.equal(layer.style.backgroundColor, '#000000');
    }
  }
});

test('desktop Catalogue and exact Portal links play the full shared opening even when the app is ready', () => {
  for (const [pathname, search] of [
    ['/portalite/', '?via=friend'], ['/share/profile', ''], ['/portalite', '?view=portal'], ['/portalite/c/design', '?view=portal'],
    ['/share/profile/c/design/', '?view=portal'],
  ]) {
    const launch = staticLaunch({ pathname, search, mobile: false, systemDark: true });
    assert.equal(launch.root.hasAttribute('data-mobile-catalogue-launch'), false);
    assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), true);
    const [layer] = launch.body.children;
    assert.equal(layer.getAttribute('aria-label'), 'Opening Portalink');
    assert.equal(layer.hasAttribute('data-web-catalogue-splash'), true);
    const [video] = layer.children[0].children;
    assert.equal(video.tag, 'video');
    assert.equal(video.src, mobileSplash.MOBILE_SPLASH_MEDIA.dark.video);
    assert.ok(video.poster === mobileSplash.MOBILE_SPLASH_MEDIA.dark.poster);
    assert.equal(video.playRequested, true);
    assert.equal(video.muted, true);
    launch.commitShell();
    launch.commitReady(search.includes('view=portal') && pathname.includes('/c/') ? 'portal' : 'catalogue');
    assert.equal(launch.body.children[0], layer);
    video.emit('playing');
    assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [8000], 'Playback retains a bounded fallback if its terminal event is lost');
    video.emit('timeupdate');
    assert.equal(launch.body.children[0], layer);
    video.emit('ended');
    assert.equal(launch.body.children.length, 0);
    assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), false);
    assert.equal(launch.theme.getAttribute('content'), '#000000');
    assert.deepEqual(launch.events, ['portalink:splash-exited']);
  }
});

test('desktop splash resumes after buffering and keeps its startup fallback off in a hidden tab', () => {
  const launch = staticLaunch({ pathname: '/portalite/c/design', search: '?view=portal', mobile: false });
  const [layer] = launch.body.children;
  const [video] = layer.children[0].children;
  assert.equal([...launch.timers.values()][0].delay, 8000);
  launch.setHidden(true);
  assert.equal(launch.timers.size, 0);
  assert.equal(video.paused, true);
  launch.setHidden(false);
  assert.equal([...launch.timers.values()][0].delay, 8000);
  assert.equal(video.paused, false);
  video.emit('playing');
  video.emit('waiting');
  assert.equal([...launch.timers.values()][0].delay, 8000);
  video.emit('playing');
  assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [8000]);
  assert.equal(launch.body.children[0], layer);
  launch.commitReady('portal');
  video.emit('ended');
  assert.deepEqual(launch.events, ['portalink:splash-exited']);
});

test('desktop reader and Settings open directly and media failure or timeout reveals existing loading UI immediately', () => {
  for (const [pathname, search] of [
    ['/portalite', '?settings=1'], ['/portalite/c/design', '?view=portal&settings=1'],
    ['/portalite/c/design', ''], ['/share/profile/c/design/project', '?view=portal'],
    ['/portalite/collaboration', ''],
  ]) {
    const launch = staticLaunch({ pathname, search, mobile: false });
    assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), false);
    assert.equal(launch.body.children.length, 0);
  }
  const launch = staticLaunch({ pathname: '/portalite', mobile: false, reducedMotion: true });
  const [layer] = launch.body.children;
  const [image] = layer.children[0].children;
  assert.ok(image.src === mobileSplash.MOBILE_SPLASH_MEDIA.light.poster);
  image.emit('error');
  assert.equal(launch.body.children.length, 0);
  assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), false);
  assert.equal(launch.timers.size, 0);

  const stalled = staticLaunch({ pathname: '/portalite', mobile: false });
  stalled.expire(8000);
  assert.equal(stalled.body.children.length, 0);
  assert.equal(stalled.root.hasAttribute('data-web-catalogue-launch'), false);
  assert.equal(stalled.timers.size, 0, 'No additional content-readiness delay follows the media timeout');
  assert.deepEqual(stalled.events, ['portalink:splash-exited']);
});

test('desktop reveals the Catalogue as soon as its animation ends even before application content commits', () => {
  const launch = staticLaunch({ pathname: '/portalite', mobile: false });
  const [layer] = launch.body.children;
  const [host] = layer.children;
  const [video] = host.children;
  video.emit('playing');
  video.emit('ended');
  assert.equal(launch.body.children.length, 0);
  assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), false, 'The existing app/loading/error surface becomes visible');
  assert.equal(video.paused, true);
  assert.equal(launch.timers.size, 0, 'Completion cannot leave a twelve-second final-frame hold');
  assert.equal(launch.listeners.has('pagehide'), false);
  assert.deepEqual(launch.events, ['portalink:splash-exited']);
  launch.commitShell();
  launch.commitReady();
  video.emit('ended');
  video.emit('error');
  video.emit('timeupdate');
  assert.equal(launch.body.children.length, 0);
  assert.equal(launch.timers.size, 0);
  assert.deepEqual(launch.events, ['portalink:splash-exited'], 'Late readiness and media events cannot replay the exit');
});

test('a direct Portal also leaves its final frame immediately while ready errors retain the complete clip', () => {
  const portal = staticLaunch({ pathname: '/portalite/c/design', search: '?view=portal', mobile: false });
  const [layer] = portal.body.children;
  portal.commitReady('catalogue');
  layer.children[0].children[0].emit('ended');
  assert.equal(portal.body.children.length, 0, 'The existing Portal loading state is no longer covered by the final artwork');
  portal.commitReady('portal');
  assert.equal(portal.body.children.length, 0);
  assert.deepEqual(portal.events, ['portalink:splash-exited']);

  const failed = staticLaunch({ pathname: '/missing', mobile: false });
  const [errorLayer] = failed.body.children;
  failed.commitReady('error');
  assert.equal(failed.body.children[0], errorLayer);
  errorLayer.children[0].children[0].emit('ended');
  assert.equal(failed.body.children.length, 0, 'The complete clip hands off to its actionable error');
});

test('desktop terminal timeupdate releases playback when ended is missed without cutting an earlier frame', () => {
  for (const terminal of ['time', 'ended']) {
    const launch = staticLaunch({ pathname: '/portalite', mobile: false });
    const [video] = launch.body.children[0].children[0].children;
    video.duration = 2;
    video.currentTime = 1;
    video.ended = false;
    video.emit('playing');
    video.emit('timeupdate');
    assert.equal(launch.body.children.length, 1, 'An ordinary progress event cannot shorten the full clip');
    if (terminal === 'time') video.currentTime = 2;
    else { video.ended = true; video.duration = NaN; }
    video.emit('timeupdate');
    assert.equal(launch.body.children.length, 0);
    assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), false);
    assert.equal(video.paused, true);
    assert.equal(launch.timers.size, 0);
    assert.deepEqual(launch.events, ['portalink:splash-exited']);
  }
});

test('desktop playback retains a remaining-duration watchdog after playing and clears it on completion', () => {
  const launch = staticLaunch({ pathname: '/share/profile', mobile: false });
  const [video] = launch.body.children[0].children[0].children;
  video.duration = 2;
  video.currentTime = .5;
  video.emit('playing');
  assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [1750]);
  assert.equal(launch.body.children.length, 1);
  launch.expire(1750);
  assert.equal(launch.body.children.length, 0, 'A missing ended/timeupdate event cannot freeze the completed video indefinitely');
  assert.equal(launch.timers.size, 0);
  video.emit('ended');
  assert.deepEqual(launch.events, ['portalink:splash-exited']);
});

test('desktop playback with unavailable duration stays bounded and ignores nonterminal timeupdate packets', () => {
  for (const duration of [undefined, NaN, Infinity, 0]) {
    const launch = staticLaunch({ pathname: '/portalite', mobile: false });
    const [video] = launch.body.children[0].children[0].children;
    video.duration = duration;
    video.currentTime = 0;
    video.emit('playing');
    video.emit('timeupdate');
    assert.equal(launch.body.children.length, 1);
    assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [8000]);
    launch.expire(8000);
    assert.equal(launch.body.children.length, 0);
    assert.deepEqual(launch.events, ['portalink:splash-exited']);
  }
});

test('desktop remaining-duration watchdog pauses while hidden and re-arms after visible or buffered playback resumes', () => {
  const launch = staticLaunch({ pathname: '/portalite', mobile: false });
  const [video] = launch.body.children[0].children[0].children;
  video.duration = 2;
  video.currentTime = .5;
  video.emit('playing');
  assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [1750]);
  launch.setHidden(true);
  assert.equal(launch.timers.size, 0);
  assert.equal(video.paused, true);
  assert.equal(launch.body.children.length, 1, 'Hidden-tab suspension cannot expire the visible opening');
  video.currentTime = 1;
  launch.setHidden(false);
  assert.equal(video.paused, false);
  video.emit('playing');
  assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [1250]);
  video.emit('waiting');
  assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [8000]);
  video.emit('playing');
  assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [1250]);
  launch.expire(1250);
  assert.equal(launch.body.children.length, 0);
  assert.deepEqual(launch.events, ['portalink:splash-exited']);
});

test('desktop media errors immediately uncover existing content and remove the live playback watchdog', () => {
  const launch = staticLaunch({ pathname: '/portalite', mobile: false });
  const [video] = launch.body.children[0].children[0].children;
  video.emit('playing');
  video.emit('error');
  assert.equal(launch.body.children.length, 0);
  assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), false);
  assert.equal(video.paused, true);
  assert.equal(launch.timers.size, 0);
  video.emit('ended');
  assert.deepEqual(launch.events, ['portalink:splash-exited']);
});

test('desktop reduced-motion still hands off after its existing display interval without waiting for content', () => {
  const launch = staticLaunch({ pathname: '/portalite', mobile: false, reducedMotion: true });
  const [image] = launch.body.children[0].children[0].children;
  image.emit('load');
  assert.equal(launch.body.children.length, 1);
  assert.deepEqual([...launch.timers.values()].map(timer => timer.delay), [1000]);
  launch.expire(1000);
  assert.equal(launch.body.children.length, 0);
  assert.equal(launch.root.hasAttribute('data-web-catalogue-launch'), false);
  assert.equal(launch.timers.size, 0);
  assert.deepEqual(launch.events, ['portalink:splash-exited']);
});

test('public entry versions its retained launch script while main startup has no legacy document animator', () => {
  const launch = readFileSync(new URL('../public/portalink-mobile-launch.js', import.meta.url));
  const hash = createHash('sha256').update(launch).digest('hex').slice(0, 8);
  const shared = readFileSync(new URL('../share.html', import.meta.url), 'utf8');
  assert.ok(shared.includes(`/portalink-mobile-launch.js?v=${hash}`));
  const main = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /<script[^>]+src="\/portalink-mobile-launch\.js/);
});

function compile(path, imports, globals) {
  const bootstrap = path.endsWith('/ApplicationBootstrap.tsx');
  if (bootstrap) {
    imports = {
      '../features/sharing/sharedSettings': sharedSettings,
      '../features/install/useMobileInstall': { useMobileInstallCapture() {} },
      '../presentation/mobile/useMobileResumeSession': { useMobileResumeSession: () => ({ resumeTo: null, launchRecord: null }) },
      '../presentation/mobile/MobileResumeContext': { MobileResumeProvider: 'resume-provider' },
      '../presentation/usePresentation': { PresentationContext: { Provider: 'presentation-provider' } },
      '../components/auth/ProfessionalEntry': { ProfessionalEntry: 'professional-entry' },
      '../components/ui/MobileStartupSplash': { MobileStartupSplash: 'mobile-splash' },
      '../components/ui/MobileAboutOpening': { MobileAboutOpening: 'about-opening' },
      '../components/ui/StartupArtwork': { StartupArtwork: 'startup-artwork' },
      ...imports,
    };
    globals = { Event: class { constructor(type) { this.type = type; } },
      document: { visibilityState: 'visible', getElementById: () => null, addEventListener() {}, removeEventListener() {} }, ...globals,
      window: { dispatchEvent() {}, ...globals?.window } };
  }
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, { exports, URLSearchParams, ...globals, require(name) {
    if (name.endsWith('/socialRegistration')) return {socialRegistration: () => undefined};
    if (name.endsWith('/EntryChoices')) return {EntryChoices: 'EntryChoices'};
    if (name.endsWith('/ConfirmationDialog')) return {ConfirmationDialog: 'ConfirmationDialog'};
 if(name.endsWith('.css'))return {}; if(name.endsWith('/motion/motion'))return motionFixture; assert.ok(name in imports, name); return imports[name]; } });
  if (bootstrap) {
    const original = exports.ApplicationBootstrap;
    exports.ApplicationBootstrap = () => {
      const tree = original();
      return React.cloneElement(tree, { children: tree.props.children.map(child => child?.type === 'resume-provider' ? child.props.children : child) });
    };
  }
  return exports;
}
function loader({ reduced = false, stillOnly = false, blocked = false, throws = false, hidden = false, legacy = false, play, presentation = 'web', landing = undefined, timedIntro = false, welcomeMedia = false, welcomeHandoff = false, loading = false, bootVideo = undefined, findBootVideo = undefined, appearance = 'light', theme } = {}) {
  const h = hooks();
  let completed = 0, plays = 0, pauses = 0, exitDuration = 0, renderedPresentation, surfaceHidden = false, renderedMediaRef;
  const listeners = new Map(), docListeners = new Map(), windowListeners = new Map(), frames = new Map(), modalCalls = [], modalDismissals = [], viewportCalls = [], entryViewportCalls = [];
  h.window.addEventListener=(name,fn)=>windowListeners.set(name,fn);
  h.window.removeEventListener=(name,fn)=>{if(windowListeners.get(name)===fn)windowListeners.delete(name);};
  let frameId = 0;
  let bootRemoved = false;
  const boot = { remove() { bootRemoved = true; } };
  const host = {
    children: [],
    appendChild(child) {
      child.parentNode?.removeChild(child);
      this.children.push(child); child.parentNode = this;
      return child;
    },
    removeChild(child) {
      this.children.splice(this.children.indexOf(child), 1); child.parentNode = null;
      return child;
    },
  };
  const document = {
    hidden,
    documentElement: { dataset: { appearance } },
    getElementById(id) {
      if (id === 'portalink-preboot-video') return findBootVideo ? findBootVideo() : bootVideo && video.id === id ? video : null;
      if (id === 'portalink-preboot') return bootRemoved ? null : boot;
      return null;
    },
    addEventListener(name, fn) { docListeners.set(name, fn); },
    removeEventListener(name, fn) { if (docListeners.get(name) === fn) docListeners.delete(name); },
  };
  const video = {
    tagName: 'VIDEO', paused: true, ended: false, readyState: 0, currentTime: 0, duration: 44 / 30,
    dataset: {}, style: {}, parentNode: null,
    buffered: { length: 0, end: () => 44 / 30 },
    setAttribute() {},
    getAttribute(name) { return this[name] ?? null; },
    removeAttribute(name) { if (name === 'id') this.id = ''; },
    dispatchEvent(event) { listeners.get(event.type)?.(event); return true; },
    remove() { this.parentNode?.removeChild(this); },
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
    requestVideoFrameCallback: legacy ? undefined : fn => { const id = ++frameId; frames.set(id, fn); return id; },
    cancelVideoFrameCallback(id) { frames.delete(id); },
    play() {
      plays++;
      if (throws) throw Object.assign(Error('playback unavailable'), { name: 'NotSupportedError' });
      if (play) return play(plays);
      return blocked ? Promise.reject(Object.assign(Error('autoplay blocked'), { name: 'NotAllowedError' })) : Promise.resolve();
    },
    pause() { pauses++; this.paused = true; listeners.get('pause')?.(); },
  };
  if (bootVideo) Object.assign(video, { id: 'portalink-preboot-video', src: mobileSplash.MOBILE_SPLASH_MEDIA[theme ?? appearance].video }, bootVideo, { dataset: { ...bootVideo.dataset } });
  const { PortalinkSplashLoader } = compile('../src/components/ui/PortalinkSplashLoader.tsx', {
    react: h.react, 'framer-motion': { motion: { div: 'div' }, useReducedMotion: () => reduced },
    '../../presentation/useViewportPresentation': { useViewportPresentation: () => presentation },
    '../../hooks/useModalFocus': { useModalFocus(open, _ref, onDismiss) { modalCalls.push(open); modalDismissals.push(onDismiss); } },
    '../../hooks/useDialogViewport': { useDialogViewport(enabled=true) { const ref=h.react.useRef(null);viewportCalls.push({enabled,ref});return ref; } },
    '../auth/useEntryFieldViewport': { useEntryFieldViewport(ref, enabled) { entryViewportCalls.push({ref,enabled}); } },
    './mobileSplashMedia': mobileSplash,
    './StateViews': { LoadingState: 'LoadingState' },
  }, { window: h.window, document, Event });
  const onComplete = () => completed++;
  return { ...h,
    render() {
      const tree = h.render(() => PortalinkSplashLoader({ onComplete, stillOnly, landing, timedIntro, welcomeMedia, welcomeHandoff, loading, hidden: surfaceHidden, theme }));
      exitDuration = tree.props.transition.duration;
      renderedPresentation = tree.props['data-presentation'];
      const mediaContainer = React.Children.toArray(tree.props.children).find(child =>
        React.isValidElement(child) && child.props.className === 'portalink-splash-media');
      const actions = React.Children.toArray(tree.props.children).find(child =>
        React.isValidElement(child) && child.props.className === 'mobile-share-landing-actions');
      const [poster, backup, media] = React.isValidElement(mediaContainer) ? mediaContainer.props.children.props.children : [];
      if (renderedMediaRef && renderedMediaRef !== media?.ref) renderedMediaRef.current = null;
      renderedMediaRef = media?.ref;
      if (media) media.ref.current = media.type === 'video' ? video : host;
      h.flush(); return { poster, backup, media, actions, tree };
    },
    decoded() { video.readyState = 2; listeners.get('loadeddata')?.(); },
    buffer() { video.readyState = 4; video.buffered.length = 1; listeners.get('canplaythrough')?.(); },
    start() { video.readyState = 4; video.buffered.length = 1; listeners.get('canplaythrough')?.(); video.paused = false; video.ended = false; listeners.get('playing')?.(); },
    backupLoaded() { const { backup } = this.render(); assert.ok(backup); backup.props.onLoad(); },
    backupFailed() { const { backup } = this.render(); assert.ok(backup); backup.props.onError(); },
    paint() { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); },
    emit(name) { if (name === 'ended') video.ended = true; if (name === 'pause') video.paused = true; listeners.get(name)?.(); },
    hide() { document.hidden = true; docListeners.get('visibilitychange')?.(); },
    foreground() { document.hidden = false; docListeners.get('visibilitychange')?.(); },
    setHidden(value) { surfaceHidden = value; },
    setStillOnly(value) { stillOnly = value; },
    setHandoff(value) { welcomeHandoff = value; },
    setLoading(value) { loading = value; },
    setLanding(value) { landing = value; },
    timer(delay) { const entry = [...h.timers.entries()].find(([, timer]) => timer.delay === delay); assert.ok(entry, `missing timer ${delay}`); h.timers.delete(entry[0]); entry[1].fn(); },
    listeners, docListeners, windowListeners, frames, modalCalls, modalDismissals, viewportCalls, entryViewportCalls,
    restore() { windowListeners.get('pageshow')?.(); },
    leave() { windowListeners.get('pagehide')?.(); },
    gesture() { docListeners.get('pointerup')?.(); },
    setViewport(nextPresentation) { presentation = nextPresentation; },
    setAppearance(value) { document.documentElement.dataset.appearance = value; },
    video, host,
    get bootRemoved() { return bootRemoved; },
    get completed() { return completed; }, get plays() { return plays; }, get pauses() { return pauses; },
    get exitDuration() { return exitDuration; },
    get presentation() { return renderedPresentation; },
  };
}

test('both startup layouts have inline artwork immediately and request only the supplied video', () => {
  for (const presentation of ['mobile','web']) {
    const h=loader({presentation,timedIntro:true}),{poster,backup,media}=h.render();
    assert.match(poster.props.src,/^data:image\/webp;base64,/);
    assert.equal(poster.props.decoding,'sync');assert.equal(poster.props.style,undefined);
    assert.equal(backup,false,'The animated backup is not requested beside the cold video');
    assert.equal(media.props.src,mobileSplash.MOBILE_SPLASH_MEDIA.light.video);
    assert.equal(media.props.width,1152);assert.equal(media.props.height,1704);
    assert.equal(media.props.loop,false);assert.equal(media.props.autoPlay,true);
    assert.equal(media.props.controls,false);assert.equal(media.props.preload,'auto');
    assert.equal(media.props.style.opacity,0);assert.equal(h.plays,1,'Playback starts before decoded or buffered readiness events');
    assert.equal([...h.timers.values()].some(timer=>timer.delay===100 || timer.delay===600),false);
    assert.equal(h.completed,0);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('welcome and embedded Hello World use the same HQ media on BOTH presentations', () => {
  for (const options of [{ landing: welcome }, { welcomeMedia: true }]) {
    const desktop = loader({ presentation: 'web', ...options });
    const web = desktop.render();
    assert.equal(web.media.props.src, mobileSplash.MOBILE_SPLASH_MEDIA.light.video);
    assert.equal(web.media.props.width,1152); assert.equal(web.media.props.height,1704);
    assert.equal(web.tree.props['data-mobile-splash-hq'],undefined);
    desktop.unmount();
    const mobile = loader({ presentation: 'mobile', ...options });
    const phone = mobile.render();
    assert.equal(phone.media.props.src,mobileSplash.MOBILE_SPLASH_MEDIA.light.video);
    assert.equal(phone.media.props.width,1152); assert.equal(phone.media.props.height,1704);
    mobile.unmount();
  }
});

test('Hello World keeps one complete theme family through startup, welcome and sign-in on both presentations', () => {
  for (const presentation of ['mobile', 'web']) for (const theme of ['light', 'dark']) {
    for (const options of [{}, { landing: welcome }, { welcomeMedia: true, theme }]) {
      const h = loader({ presentation, appearance: options.welcomeMedia ? (theme === 'light' ? 'dark' : 'light') : theme, ...options });
      const view = h.render();
      assert.equal(view.tree.props['data-hello-world-theme'], theme);
      assert.equal(view.media.props.src, mobileSplash.MOBILE_SPLASH_MEDIA[theme].video);
      assert.equal(view.poster.props.src, mobileSplash.MOBILE_SPLASH_MEDIA[theme].poster);
      h.setAppearance(theme === 'light' ? 'dark' : 'light');
      assert.equal(h.render().media.props.src, view.media.props.src, 'A playing opening cannot switch to mismatched artwork mid-cycle');
      h.unmount();
    }
  }
});

test('dark Hello World adopts only a matching HQ native clip without rewinding its painted heading', () => {
  const dark = mobileSplash.MOBILE_SPLASH_MEDIA.dark;
  const h = loader({ presentation: 'web', appearance: 'dark', bootVideo: {
    paused: false, readyState: 2, currentTime: .63,
    dataset: { portalinkPainted: 'true', portalinkPresentation: 'mobile' },
  } });
  const view = h.render();
  assert.equal(view.media.type, 'div'); assert.equal(h.host.children[0], h.video);
  assert.equal(h.presentation, 'mobile'); assert.equal(view.poster.props.src, dark.poster);
  assert.equal(h.video.currentTime, .63); assert.equal(h.plays, 0);
  h.unmount();
  const stale = loader({ appearance: 'dark', bootVideo: { src: mobileSplash.MOBILE_SPLASH_MEDIA.light.video } });
  assert.equal(stale.render().media.type, 'video', 'A light clip cannot be adopted onto the dark canvas');
  assert.equal(stale.host.children.length, 0);
  stale.unmount();
});

test('preboot presentation stays with its selected media when viewport crosses the breakpoint before React adoption', () => {
  for (const [current, selected] of [['web','mobile'], ['mobile','web']]) {
    const h = loader({ presentation: current, bootVideo: {
      paused:false, readyState:2, currentTime:.63,
      dataset:{portalinkPainted:'true',portalinkPresentation:selected},
    } });
    const view = h.render();
    assert.equal(h.presentation,selected);
    assert.equal(view.poster.props.width,1152);
    assert.equal(view.poster.props.height,1704);
    assert.equal(view.media.type,'div'); assert.equal(h.host.children[0],h.video);
    assert.equal(h.video.currentTime,.63); assert.equal(h.plays,0);
    h.unmount();
  }
});

test('desktop loading keeps the completed native frame and shows the standard mark without replay',()=>{
 const h=loader({presentation:'web'});h.render();h.start();h.paint();
 h.video.currentTime=h.video.duration;h.emit('ended');h.setLoading(true);
 const plays=h.plays;const scene=h.render();h.render();
 const mark=React.Children.toArray(scene.tree.props.children).find(child=>child?.props?.['data-desktop-splash-loading']!==undefined);
 assert.ok(mark);
 assert.match(mark.props.className,/premium-media-loading-mark/);
 assert.equal(scene.tree.props['aria-busy'],true);
 assert.equal(h.video.currentTime,h.video.duration);
 assert.equal(h.plays,plays);
 assert.equal(h.completed,1);
 h.gesture();h.hide();h.foreground();h.render();
 assert.equal(h.plays,plays);
 assert.equal(h.video.currentTime,h.video.duration);
 const mobile=loader({presentation:'mobile',loading:true});const phone=mobile.render();
 assert.equal(React.Children.toArray(phone.tree.props.children).some(child=>child?.props?.['data-desktop-splash-loading']!==undefined),false);
});

test('partial buffering starts immediately and completes only after the painted clip naturally ends',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation});h.render();
    assert.equal(h.video.readyState,0);assert.equal(h.plays,1);
    h.decoded();h.video.buffered.length=1;h.video.buffered.end=()=>.2;
    h.video.paused=false;h.emit('playing');h.paint();
    assert.equal(h.render().media.props.style.opacity,1);assert.equal(h.plays,1);
    assert.equal([...h.timers.values()].some(timer=>timer.delay===100),false);
    h.advance(100);assert.equal(h.completed,0,'A buffer grace timer cannot shorten natural playback');
    h.emit('ended');assert.equal(h.completed,1);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('React adopts the exact already-playing startup element without pausing, rewinding or replaying on BOTH',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,bootVideo:{paused:false,readyState:2,currentTime:.63,dataset:{portalinkPainted:'true'}}});
    const first=h.render();
    assert.equal(first.media.type,'div');assert.equal(first.media.ref.current,h.host);
    assert.equal(h.host.children.length,1);assert.equal(h.host.children[0],h.video);
    assert.equal(h.video.parentNode,h.host);assert.equal(h.bootRemoved,true);
    assert.equal(h.video.currentTime,.63);assert.equal(h.plays,0);assert.equal(h.pauses,0);
    assert.equal(h.video.style.opacity,'1');assert.equal(h.video.loop,false);
    assert.equal(h.completed,0);assert.equal(first.tree.props['data-startup-playing'],'true');
    h.render();h.paint();assert.equal(h.host.children[0],h.video);assert.equal(h.plays,0);
    h.emit('ended');assert.equal(h.completed,1);assert.equal(h.video.currentTime,.63);
    h.unmount();assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);
  }
});

test('inactive and wrong-source preboot videos cannot replace the requested HQ opening on BOTH', () => {
  for (const presentation of ['mobile', 'web']) for (const src of ['', '/portalink-splash-mobile.mp4?v=9c1a9457']) {
    const h = loader({ presentation, bootVideo: { src, dataset: { portalinkPresentation: presentation === 'web' ? 'mobile' : 'web' } } });
    const first = h.render();
    assert.equal(h.presentation, presentation, 'Inactive or unrelated media cannot pin an obsolete viewport choice.');
    assert.equal(first.media.type, 'video', 'A fresh HQ decoder is mounted instead of adopting unrelated or inactive media.');
    assert.equal(first.media.props.src, mobileSplash.MOBILE_SPLASH_MEDIA.light.video);
    assert.equal(first.media.props.width, 1152); assert.equal(first.media.props.height, 1704);
    assert.equal(h.host.children.length, 0);
    assert.equal(h.video.dataset.portalinkAdopted, undefined);
    assert.equal(h.bootRemoved, true);
    assert.equal(h.completed, 0);
    h.start(); h.paint();
    assert.equal(h.render().media.props.style.opacity, 1);
    assert.equal(h.completed, 0);
    h.emit('ended'); assert.equal(h.completed, 1);
    h.unmount(); assert.equal(h.timers.size, 0);
  }
});

test('a paused painted startup resumes at its current position and can finish without a second decoder',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,bootVideo:{paused:true,readyState:2,currentTime:.75,dataset:{portalinkPainted:'true'}}});
    h.render();assert.equal(h.plays,1);assert.equal(h.pauses,0);assert.equal(h.video.currentTime,.75);
    assert.equal(h.host.children[0],h.video);assert.equal(h.video.style.opacity,'1');
    h.start();h.paint();assert.equal(h.completed,0);h.emit('ended');assert.equal(h.completed,1);
    h.unmount();assert.equal(h.timers.size,0);
  }
});

test('a later loader cannot reclaim the native video already owned by the active splash',()=>{
  const first=loader({bootVideo:{paused:false,readyState:2,currentTime:.63,dataset:{portalinkPainted:'true'}}});
  first.render();assert.equal(first.video.id,'');assert.equal(first.video.dataset.portalinkAdopted,'true');
  const later=loader({findBootVideo:()=>first.video.id==='portalink-preboot-video'?first.video:null});
  assert.equal(later.render().media.type,'video');assert.equal(later.host.children.length,0);
  assert.equal(first.video.parentNode,first.host);assert.equal(first.video.currentTime,.63);
  assert.equal(first.plays,0);assert.equal(first.pauses,0);assert.equal(later.plays,1);
  first.unmount();later.unmount();
  const marked=loader({bootVideo:{dataset:{portalinkAdopted:'true'}}});
  assert.equal(marked.render().media.type,'video','The ownership marker also protects a retained or restored startup id');
  assert.equal(marked.host.children.length,0);marked.unmount();
});

test('a fully painted startup that ended before React completes once and never replays',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,bootVideo:{paused:true,ended:true,readyState:4,currentTime:44/30,dataset:{portalinkPainted:'true'}}});
    h.render();assert.equal(h.completed,1);assert.equal(h.plays,0);assert.equal(h.video.currentTime,44/30);
    assert.equal(h.host.children[0],h.video);assert.equal(h.video.style.opacity,'1');assert.equal(h.timers.size,0);
    h.render();h.emit('ended');h.restore();assert.equal(h.completed,1);assert.equal(h.plays,0);
    h.unmount();assert.equal(h.frames.size,0);assert.equal(h.listeners.size,0);
  }
});

test('an ended native video without a painted frame cannot count as a seen complete intro',()=>{
  const h=loader({bootVideo:{paused:true,ended:true,readyState:2,currentTime:44/30}});
  h.render();assert.equal(h.completed,0);assert.equal(h.plays,1);assert.equal(h.video.currentTime,0);
  assert.equal(h.video.style.opacity,'0');assert.equal(h.render().tree.props['data-startup-playing'],'true');
  h.start();h.paint();assert.equal(h.completed,0);h.emit('ended');assert.equal(h.completed,1);h.unmount();
});

test('background adoption pauses the same startup element and resumes it without losing its position',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,hidden:true,bootVideo:{paused:false,readyState:2,currentTime:.5,dataset:{portalinkPainted:'true'}}});
    h.render();assert.equal(h.video.parentNode,h.host);assert.equal(h.video.paused,true);
    assert.equal(h.video.currentTime,.5);assert.equal(h.plays,0);assert.equal(h.completed,0);assert.equal(h.timers.size,0);
    h.advance(20000);h.foreground();assert.equal(h.plays,1);assert.equal(h.video.currentTime,.5);
    h.start();h.paint();h.emit('ended');assert.equal(h.completed,1);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('a blocked adopted video keeps artwork visible and gives the loaded backup one complete cycle',async()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,blocked:true,bootVideo:{paused:true,readyState:0}});
    h.render();await Promise.resolve();const pending=h.render();
    assert.equal(h.host.children[0],h.video);assert.equal(h.video.style.opacity,'0');
    assert.equal(pending.media.props.style.background,'transparent','The adoption host cannot cover the backup underneath');
    assert.match(pending.poster.props.src,/^data:/);assert.ok(pending.backup);
    assert.equal(pending.backup.props.style.opacity,0);assert.equal(h.completed,0);
    h.backupLoaded();assert.equal(h.render().backup.props.style.opacity,1);
    h.advance(1499);assert.equal(h.completed,0);h.advance(1);assert.equal(h.completed,1);
    h.unmount();assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);assert.equal(h.listeners.size,0);
  }
});

test('guest readiness during an adopted intro preserves the startup scene until natural end, then opens welcome',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,bootVideo:{paused:false,readyState:2,currentTime:.4,dataset:{portalinkPainted:'true'}}});
    const first=h.render();h.setLanding(welcome);const pending=h.render();
    assert.equal(pending.tree.props.role,'status');assert.equal(pending.tree.props['data-share-landing'],undefined);
    assert.equal(pending.actions,undefined,'Welcome actions cannot resize the playing intro');
    assert.equal(pending.tree.props['data-startup-playing'],'true');assert.equal(h.video.loop,false);
    assert.equal(pending.media.ref.current,first.media.ref.current);assert.equal(h.video.currentTime,.4);
    assert.equal(h.plays,0);assert.equal(h.pauses,0);assert.equal(h.modalCalls.some(Boolean),false);
    h.paint();h.emit('ended');assert.equal(h.completed,1);const ready=h.render();
    assert.equal(ready.tree.props.role,'dialog');assert.equal(ready.tree.props['data-share-landing'],'true');
    assert.equal(ready.tree.props['data-startup-playing'],undefined);assert.ok(ready.actions);
    assert.equal(h.video.loop,true);assert.equal(h.plays,1,'Welcome looping begins only after the real intro end');
    assert.equal(h.host.children[0],h.video);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('a late first painted frame shows the complete clip on BOTH and natural ended owns completion',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,timedIntro:true});h.render();
    assert.equal([...h.timers.values()].some(timer=>timer.delay===1500 || timer.delay===600),false);
    h.start();assert.equal(h.render().media.props.style.opacity,0);
    h.paint();assert.equal(h.render().media.props.style.opacity,1);assert.equal(h.completed,0);
    assert.equal(h.render().backup,false);assert.match(h.render().poster.props.src,/^data:/);
    h.emit('ended');h.emit('ended');assert.equal(h.completed,1);
    assert.equal(h.render().media.props.style.opacity,1,'The final painted frame remains during handoff');
    assert.equal(h.timers.size,0);h.unmount();
  }
});

test('decoded playback progress can reveal the first frame when a video frame callback never arrives',()=>{
  for(const presentation of ['mobile','web']) for(const bootVideo of [undefined,{}]) {
    const h=loader({presentation,bootVideo});h.render();h.start();
    assert.equal(h.frames.size,1);assert.equal(h.completed,0);
    h.video.currentTime=.05;h.emit('timeupdate');const view=h.render();
    assert.equal(bootVideo?h.video.style.opacity:view.media.props.style.opacity,bootVideo?'1':1);
    assert.equal(h.frames.size,0,'Real decoded playback cancels the unavailable frame callback');
    assert.equal(view.backup,false);assert.equal(h.completed,0);
    h.emit('ended');assert.equal(h.completed,1);assert.equal(h.timers.size,0);h.unmount();
  }
});

test('zero-time, paused, hidden, unready or failed video cannot reveal through a progress event',()=>{
  for(const presentation of ['mobile','web']) for(const condition of ['zero-time','paused','hidden','unready','error']) {
    const h=loader({presentation});h.render();h.start();
    h.video.currentTime=condition==='zero-time'?0:.05;
    if(condition==='paused')h.video.paused=true;
    if(condition==='hidden'){h.hide();h.video.paused=false;}
    if(condition==='unready')h.video.readyState=0;
    if(condition==='error')h.video.error={code:3};
    h.emit('timeupdate');h.emit('timeupdate');
    const view=h.render();assert.equal(view.media.props.style.opacity,0,condition);
    assert.equal(h.completed,0,condition);assert.equal(view.backup,false,condition);
    h.unmount();assert.equal(h.frames.size,0);assert.equal(h.timers.size,0);
  }
});

test('a delayed native ended event cannot turn an already-finished painted intro into a stall or replay',()=>{
  for(const presentation of ['mobile','web']) for(const bootVideo of [undefined,{}]) {
    const h=loader({presentation,bootVideo});h.render();h.start();h.paint();
    h.video.currentTime=h.video.duration;h.video.paused=true;h.video.ended=true;
    const plays=h.plays;assert.equal(h.completed,0);
    h.timer(2200);const view=h.render();
    assert.equal(h.completed,1);assert.equal(view.backup,false,'A real native end cannot request a backup animation');
    assert.equal(h.video.currentTime,h.video.duration);assert.equal(h.plays,plays);
    assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);
    h.emit('ended');h.emit('ended');h.restore();h.gesture();
    assert.equal(h.completed,1);assert.equal(h.plays,plays);assert.equal(h.timers.size,0);
    h.unmount();
  }
});

test('brief waiting and stalled events retain the painted frame without requesting backup or completing',()=>{
  for(const presentation of ['mobile','web']) for(const event of ['waiting','stalled']) {
    const h=loader({presentation});h.render();h.start();h.paint();h.video.readyState=2;
    h.emit(event);
    const view=h.render();assert.equal(view.media.props.style.opacity,1);assert.equal(view.backup,false);
    assert.equal(h.completed,0);h.start();h.paint();h.emit('ended');assert.equal(h.completed,1);
    h.unmount();assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);
  }
});

test('a preplay watchdog is recoverable and late healthy playback replaces a pending backup',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,play:()=>new Promise(()=>{})});h.render();h.timer(2200);
    assert.ok(h.render().media);assert.equal(h.render().backup.props.style.opacity,0);assert.equal(h.completed,0);
    h.start();h.paint();
    assert.equal(h.render().media.props.style.opacity,1);assert.equal(h.completed,0);
    assert.equal([...h.timers.values()].some(timer=>timer.delay===1500),false);
    h.emit('ended');assert.equal(h.completed,1);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('a five-second cold primary load cannot be skipped by the shorter pending-backup timeout on BOTH',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,play:()=>new Promise(()=>{})});h.render();
    h.advance(2200);h.backupLoaded();
    assert.equal(h.render().backup.props.style.opacity,0,'A cached backup cannot take over a cold healthy primary');
    h.advance(2800);
    assert.equal(h.completed,0,'Static artwork cannot replace the full splash during a legitimate cold media load');
    assert.equal(h.render().backup.props.style.opacity,0);assert.ok(h.render().media);
    h.start();h.paint();assert.equal(h.render().media.props.style.opacity,1);assert.equal(h.completed,0);
    h.advance(1467);assert.equal(h.completed,0,'Healthy playback completes at ended, not an old load timer');
    h.emit('ended');assert.equal(h.completed,1);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('pending primary and backup downloads remain bounded by one initial loading window that retries cannot extend',()=>{
  const h=loader({play:()=>new Promise(()=>{})});h.render();h.advance(9999);
  assert.equal(h.completed,0);h.advance(1);assert.equal(h.completed,1);
  h.unmount();assert.equal(h.timers.size,0);
});

test('primary loading pauses in background and a loaded backup still receives a full cycle across the loading deadline',()=>{
  const hidden=loader({play:()=>new Promise(()=>{})});hidden.render();hidden.hide();hidden.advance(20000);
  assert.equal(hidden.completed,0);assert.equal(hidden.timers.size,0);hidden.foreground();hidden.advance(5000);
  assert.equal(hidden.completed,0);hidden.start();hidden.paint();hidden.emit('ended');assert.equal(hidden.completed,1);hidden.unmount();
  const backup=loader({play:()=>new Promise(()=>{})});backup.render();backup.advance(2200);backup.backupLoaded();
  backup.advance(7800);assert.equal(backup.completed,0,'The deadline gives a cached fallback its complete visible cycle');
  assert.equal(backup.render().backup.props.style.opacity,1);
  backup.advance(1499);assert.equal(backup.completed,0);backup.advance(1);assert.equal(backup.completed,1);
  backup.unmount();assert.equal(backup.timers.size,0);
});

test('newly decoded data recovers after all automatic retries without spinning on identical readiness events',async()=>{
  const h=loader({play:n=>n<5?Promise.reject(Error('blocked')):Promise.resolve()});
  h.render();await Promise.resolve();
  for(let retry=0;retry<2;retry++){h.timer(800);await Promise.resolve();}
  assert.equal(h.plays,3);
  h.buffer();await Promise.resolve();assert.equal(h.plays,4);
  // This failed attempt had the same decoded/buffered state. Repeating the
  // cached event cannot silently create unlimited autoplay attempts.
  h.buffer();await Promise.resolve();assert.equal(h.plays,4);
  h.video.currentTime=.01;h.buffer();assert.equal(h.plays,5);
  h.start();h.paint();h.emit('ended');assert.equal(h.completed,1);
  h.unmount();assert.equal(h.timers.size,0);
});

test('unchanged timeupdate events cannot postpone a stalled startup forever',()=>{
  const h=loader();h.render();h.start();h.paint();h.video.currentTime=.5;h.emit('timeupdate');
  const timer=[...h.timers.entries()].find(([,timer])=>timer.delay===2200)[0];
  h.emit('timeupdate');h.emit('timeupdate');assert.ok(h.timers.has(timer));
  h.timer(2200);assert.ok(h.render().backup);h.unmount();assert.equal(h.timers.size,0);
});

test('repeated waiting or stalled events without media progress retain one bounded deadline',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation});h.render();h.start();h.paint();h.video.readyState=2;
    const timer=[...h.timers.entries()].find(([,timer])=>timer.delay===2200)[0];
    for(let event=0;event<6;event++){h.emit('waiting');h.emit('stalled');}
    assert.ok(h.timers.has(timer),'Only actual playback progress can refresh the deadline');
    h.timer(2200);assert.ok(h.render().backup);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('an actual gesture attempts playback within user activation even if preload has not advanced',()=>{
  const h=loader();h.render();assert.equal(h.plays,1);h.gesture();assert.equal(h.plays,2);
  h.unmount();assert.equal(h.timers.size,0);
});

test('blocked or unavailable playback keeps inline artwork while backup downloads, then shows one full cycle',async()=>{
  for(const presentation of ['mobile','web']) for(const options of [{blocked:true},{throws:true}]) {
    const h=loader({presentation,...options});h.render();h.start();await Promise.resolve();
    let view=h.render();assert.ok(view.media);assert.ok(view.backup);
    assert.match(view.poster.props.src,/^data:/);assert.equal(view.backup.props.style.opacity,0);
    assert.equal([...h.timers.values()].some(timer=>timer.delay===1500),false);
    h.backupLoaded();view=h.render();assert.equal(view.backup.props.style.opacity,1);assert.equal(view.media.props.style.opacity,0);
    assert.equal(h.completed,0);h.timer(1500);assert.equal(h.completed,1);
    h.unmount();assert.equal(h.timers.size,0);assert.equal(h.listeners.size,0);assert.equal(h.windowListeners.size,0);
  }
});

test('a foreground policy retry cannot restart the loaded backup animation completion cycle',async()=>{
  const h=loader({blocked:true});h.render();h.start();await Promise.resolve();h.backupLoaded();
  h.advance(800);await Promise.resolve();assert.equal(h.completed,0);
  h.advance(699);assert.equal(h.completed,0);h.advance(1);assert.equal(h.completed,1);
  assert.equal(h.render().backup.props.style.opacity,1);h.unmount();assert.equal(h.timers.size,0);
});

test('ordinary startup fallback completion cancels retries and stays terminal while Home is still waiting',async()=>{
  for(const presentation of ['mobile','web']) for(const bootVideo of [undefined,{}]) {
    const h=loader({presentation,bootVideo,blocked:true});h.render();await Promise.resolve();h.backupLoaded();
    h.advance(800);await Promise.resolve();assert.equal(h.plays,2);assert.equal(h.completed,0);
    const queuedRetry=[...h.timers.values()].find(timer=>timer.delay===800);assert.ok(queuedRetry);
    h.advance(699);assert.equal(h.completed,0);h.advance(1);
    assert.equal(h.completed,1);assert.equal(h.render().backup.props.style.opacity,1);assert.equal(h.timers.size,0);
    h.advance(100);queuedRetry.fn();await Promise.resolve();h.gesture();h.restore();h.buffer();h.paint();
    assert.equal(h.completed,1);assert.equal(h.plays,2,'A completed startup cannot restart media while the next screen waits');
    assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);h.unmount();
  }
});

test('a guest welcome fallback can still recover to its looping video after the complete backup cycle',async()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,landing:welcome,play:n=>n<=2
      ?Promise.reject(Object.assign(Error('autoplay blocked'),{name:'NotAllowedError'})):Promise.resolve()});
    h.render();await Promise.resolve();h.backupLoaded();h.advance(800);await Promise.resolve();
    h.advance(700);assert.equal(h.completed,1);assert.equal(h.render().backup.props.style.opacity,1);
    h.gesture();assert.equal(h.plays,3);h.start();h.paint();const recovered=h.render();
    assert.equal(recovered.media.props.loop,true);assert.equal(recovered.media.props.style.opacity,1);
    assert.equal(recovered.backup.props.style.opacity,0);assert.equal(h.completed,1);assert.equal(h.timers.size,0);
    h.hide();h.foreground();h.start();h.paint();assert.equal(h.render().media.props.loop,true);
    assert.equal(h.completed,1);assert.equal(h.timers.size,0);h.unmount();
  }
});

test('failed or stalled backup downloads release truthfully on inline artwork without deadlock',async()=>{
  for(const failBackup of [true,false]) {
    const h=loader({blocked:true});h.render();h.start();await Promise.resolve();
    if(failBackup)h.backupFailed();else h.timer(2200);
    assert.equal(h.completed,1);assert.match(h.render().poster.props.src,/^data:/);
    assert.equal(h.render().backup.props.style.opacity,0);
    h.unmount();assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);
  }
});

test('a prolonged decoded-video stall adopts only a loaded backup, and missing ended stays bounded',()=>{
  const h=loader();h.render();h.start();h.paint();h.emit('waiting');h.timer(2200);
  assert.equal(h.render().media.props.style.opacity,1,'Pending backup never erases a real frame');
  h.backupLoaded();assert.equal(h.render().backup.props.style.opacity,1);
  h.timer(1500);assert.equal(h.completed,1);h.unmount();
  const missingEnd=loader();missingEnd.render();missingEnd.start();missingEnd.paint();missingEnd.timer(2200);
  missingEnd.timer(2200);assert.equal(missingEnd.completed,1);missingEnd.unmount();assert.equal(missingEnd.timers.size,0);
});

test('backgrounding pauses startup and backup completion; foreground resumes the same video or a whole backup cycle',async()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation});h.render();h.start();h.paint();h.video.currentTime=.75;
    h.hide();assert.equal(h.video.paused,true);assert.equal(h.timers.size,0);assert.equal(h.completed,0);
    h.foreground();h.start();h.paint();assert.equal(h.video.currentTime,.75);
    h.emit('ended');assert.equal(h.completed,1);h.unmount();
  }
  const backup=loader({blocked:true});backup.render();backup.start();await Promise.resolve();backup.backupLoaded();
  backup.hide();assert.equal(backup.timers.size,0);assert.equal(backup.completed,0);
  backup.foreground();await Promise.resolve();backup.timer(1500);assert.equal(backup.completed,1);
  backup.unmount();assert.equal(backup.timers.size,0);
});

test('explicit stillOnly never restarts media on either layout; WEB reduced motion remains still',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,stillOnly:true}),view=h.render();
    assert.equal(view.media,false);assert.equal(view.backup,false);assert.match(view.poster.props.src,/^data:/);
    assert.equal(h.plays,0);assert.equal(h.completed,1);assert.equal(h.timers.size,0);h.unmount();
  }
  const web=loader({reduced:true});assert.equal(web.render().media,false);assert.equal(web.completed,1);web.unmount();
  const mobile=loader({presentation:'mobile',reduced:true});assert.ok(mobile.render().media);mobile.start();mobile.paint();mobile.emit('ended');
  assert.equal(mobile.completed,1);assert.equal(mobile.exitDuration,0);mobile.unmount();
});

test('queued promises and frame callbacks from StrictMode, hidden surfaces and unmount cannot corrupt the current attempt',async()=>{
  let rejectOld;
  const h=loader({play:n=>n===1?new Promise((_,reject)=>{rejectOld=reject;}):Promise.resolve()});
  h.render();h.buffer();h.restartEffects();assert.equal(h.plays,2);
  rejectOld(Error('old aborted attempt'));await Promise.resolve();assert.equal(h.completed,0);assert.equal(h.render().backup,false);
  h.start();const stale=[...h.frames.values()][0];h.setHidden(true);h.render();stale();
  assert.equal(h.completed,0);assert.equal(h.timers.size,0);assert.equal(h.video.paused,true);
  h.setHidden(false);h.render();h.start();h.paint();assert.equal(h.render().media.props.style.opacity,1);
  h.unmount();assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);assert.equal(h.listeners.size,0);assert.equal(h.docListeners.size,0);
});

test('legacy browsers reveal only decoded playing frames and rotation cannot remount the selected clip',()=>{
  const legacy=loader({legacy:true});legacy.render();legacy.decoded();
  assert.equal(legacy.render().media.props.style.opacity,0);legacy.start();assert.equal(legacy.render().media.props.style.opacity,1);
  legacy.emit('ended');assert.equal(legacy.completed,1);legacy.unmount();
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation}),{media}=h.render();const timer=[...h.timers.values()][0];
    h.setViewport(presentation==='mobile'?'web':'mobile');const next=h.render().media;
    assert.equal(h.presentation,presentation);assert.equal(next.key,media.key);assert.equal(next.props.src,media.props.src);
    assert.equal([...h.timers.values()][0],timer);h.unmount();
  }
});

test('embedded Hello World stays looping on BOTH with immediate inline art and no cold animatedbackup request',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,welcomeMedia:true}),view=h.render();
    assert.equal(view.tree.props.className,'portalink-welcome-media');assert.equal(view.tree.props.role,'img');
    assert.equal(view.tree.props['data-portalink-splash'],undefined);assert.equal(view.tree.props['aria-label'],'Hello World — Portalink');
    assert.equal(view.media.props.loop,true);assert.equal(view.backup,false);assert.equal(h.modalCalls.some(Boolean),false);
    h.start();h.paint();assert.equal(h.completed,1);assert.equal(h.timers.size,0);
    h.emit('waiting');assert.equal(h.render().media.props.style.opacity,1);h.start();h.paint();assert.equal(h.timers.size,0);
    h.unmount();assert.equal(h.listeners.size,0);
  }
});

test('a completed intro stillOnly prop cannot freeze active guest or embedded welcome loops',()=>{
  for(const presentation of ['mobile','web']) for(const props of [{landing:welcome},{welcomeMedia:true}]) {
    const h=loader({presentation,...props});h.render();h.start();h.paint();h.setStillOnly(true);
    const view=h.render();assert.ok(view.media);assert.equal(view.media.props.loop,true);
    assert.equal(view.media.props.style.opacity,1);h.emit('waiting');h.start();h.paint();
    assert.equal(h.render().media.props.style.opacity,1);h.unmount();assert.equal(h.timers.size,0);
  }
});

test('authenticated handoff replaces company entry with visible, focus-contained workspace progress on both presentations',()=>{
  const nodes = tree => React.isValidElement(tree)
    ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
  const text = tree => React.isValidElement(tree)
    ? React.Children.toArray(tree.props.children).map(text).join('') : typeof tree === 'string' ? tree : '';
  for(const presentation of ['mobile','web']) {
    let dismissed = 0, signedIn = 0;
    const content = React.createElement('section', {'data-company-entry':''},
      React.createElement('h2',null,'About'),React.createElement('p',null,'Mission'),
      React.createElement('button',{onClick:()=>signedIn++},'Sign in'));
    const h=loader({presentation,landing:{...welcome,content,onDismiss:()=>dismissed++}});
    const initial=h.render();h.start();h.paint();
    assert.ok(nodes(initial.tree).some(node=>node.props['data-company-entry']!==undefined));
    assert.equal(h.modalCalls.at(-1),true);
    h.setLanding(undefined);h.setHandoff(true);h.setStillOnly(true);
    const assertOpening = view => {
      const rendered = nodes(view.tree);
      assert.equal(view.tree.props['data-opening-workspace'],true);
      assert.equal(view.tree.props.role,'dialog');
      assert.equal(view.tree.props['aria-modal'],true);
      assert.equal(view.tree.props['aria-busy'],true);
      assert.equal(view.tree.props['aria-label'],'Opening Portalink');
      assert.equal(view.tree.props.tabIndex,-1);
      assert.notEqual(view.tree.props.style?.pointerEvents,'none','Progress must not pass clicks through to the unfinished workspace.');
      const loadingStates = rendered.filter(node=>node.type==='LoadingState');
      const spinners = rendered.filter(node=>node.props.className==='premium-media-loading-mark');
      if (presentation === 'mobile') {
        assert.equal(rendered.find(node=>node.type==='h1')?.props.children,'Opening Portalink…');
        assert.ok(rendered.some(node=>node.type==='p'&&text(node).trim()),'A visible subtitle explains the mobile workspace handoff.');
        assert.equal(loadingStates.length,1);
        assert.equal(loadingStates[0].props.kind,'grid');
        assert.equal(spinners.length,0);
      } else {
        assert.equal(text(view.tree).trim(),'');
        assert.equal(loadingStates.length,0);
        assert.equal(spinners.length,1);
        assert.equal(spinners[0].props['aria-hidden'],'true');
      }
      assert.equal(rendered.some(node=>node.props['data-company-entry']!==undefined||node.type==='EntryChoices'||node.type==='button'),false);
      assert.doesNotMatch(text(view.tree),/About|Mission|Sign in/);
      assert.equal(view.media,undefined);
      assert.equal(view.poster,undefined);
      assert.equal(view.backup,undefined);
      assert.equal(rendered.some(node=>node.type==='video'||node.type==='img'),false);
      assert.equal(h.modalCalls.at(-1),true,'Focus remains contained until the real destination is ready.');
    };
    const handoff=h.render();assertOpening(handoff);
    const completedBeforeEscape=h.completed;
    h.modalDismissals.at(-1)();
    assert.equal(dismissed,0,'Escape cannot restore the completed company entry.');
    assert.equal(signedIn,0);
    assert.equal(h.completed,completedBeforeEscape,'Escape cannot prematurely finish workspace readiness.');
    h.setHidden(true);const hidden=h.render();
    assert.equal(hidden.tree.props['aria-hidden'],true);
    assert.equal(hidden.tree.props.style.display,'none');
    assert.equal(h.modalCalls.at(-1),false);
    h.setHidden(false);assertOpening(h.render());
    h.unmount();assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);
  }
});

test('legacy embedded auth artwork stays intact beside the new MOBILE first-paint stage', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const { MOBILE_PRESENTATION_QUERY } = compile('../src/presentation/useViewportPresentation.ts', { react: React });
  const preboot = html.slice(html.indexOf('<div id="portalink-preboot"'), html.indexOf('<script type="module" src="/src/index.tsx"'));
  assert.ok(preboot);
  const inline = preboot.match(/<img src="(data:image\/webp;base64,[^"]+)"/)?.[1];
  const { SPLASH_POSTER_DATA_URL } = sourceModule('src/components/ui/splashPoster.ts');
  assert.equal(inline, SPLASH_POSTER_DATA_URL);
  const bytes = Buffer.from(inline.split(',')[1], 'base64');
  assert.deepEqual(bytes, readFileSync(new URL('../public/portalink-splash-first-frame.webp', import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0,8),'e2c3390a');
  assert.match(preboot, /data-portalink-inline-splash/);
  assert.doesNotMatch(preboot, /<source|\/portalink-welcome-loop|\/portalink-splash-poster/);
  assert.doesNotMatch(preboot, /portalink-splash-mobile-poster/);
  assert.doesNotMatch(preboot, /mobile-startup-status/);
  assert.match(preboot, /<img src="data:image\/webp;base64,[^"]+"[^>]*width="512" height="720"[^>]*decoding="sync"/);
  assert.ok(html.includes(`@media ${MOBILE_PRESENTATION_QUERY}`));
  assert.doesNotMatch(html, /(?:^|\n)\s*#portalink-preboot picture\s*\{\s*display:\s*none;/,
    'normal startup retains its picture; shared entry may hide it with a scoped rule');
  assert.match(html, /#portalink-preboot\s*\{[^}]*background-color:\s*#fdffff/);
  assert.match(html, /#portalink-preboot\s*\{[^}]*--portalink-media-ratio:\s*0\.7111111111/);
  assert.match(preboot, /<video id="portalink-preboot-video"/);
  assert.doesNotMatch(preboot, /<video[^>]*\ssrc=/, 'Startup never requests the legacy clip');
  assert.match(preboot, /data-mobile-startup-theme="light"/);
  assert.match(preboot, /data-mobile-startup-theme="dark"/);
  assert.match(preboot, /<video[^>]*autoplay muted playsinline[^>]*preload="auto"/);
});

test('desktop startup waits for restoration and the full opening; navigation and auth retries remain bounded', () => {
  for (const initializing of [true, false]) {
  // Screen warming overlaps session restoration and first-visit playback.
  const h = hooks(), auth = { isInitializing: initializing, isAuthenticated: true }, location = { pathname: '/' };
  const storage = new Map(), warmed = [];
  const { ApplicationBootstrap } = compile('../src/app/ApplicationBootstrap.tsx', {
    react: h.react, 'framer-motion': { AnimatePresence: 'presence' },
    'react-router-dom': { Navigate: 'redirect', matchPath: () => null, useLocation: () => location },
    '../App': { App: 'app' }, '../components/ui/PortalinkSplashLoader': { PortalinkSplashLoader: 'splash' },
    '../components/ui/DesktopStartupSplash': { DesktopStartupSplash: 'desktop-splash' },
    '../components/ui/StateViews': { LoadingState: 'loading' },
    '../contexts/AuthContext': { useAuth: () => auth },
    './routes': { routes: { controlCenter: {path:'/settings'}, sharedCollaboration: {}, sharedProject: {}, sharedProfileCategory: {}, sharedProfile: {} }, buildPath: (_, p) => `/share/${p.profileId}` },
    './splashLifecycle': { PORTALINK_SPLASH_EXIT_EVENT: 'splash-exited' },
    './screenModules': { warmScreenForPath: path => { warmed.push(path); return Promise.resolve([]); } },
    './homeStartup': { HOME_STARTUP_TIMEOUT_MS: 12000 },
    '../features/sharing/shareModel': shareModel,
    '../presentation/useViewportPresentation': { useViewportPresentation: () => 'web' },
    '../features/auth/registration': { readSharedReturnPath: () => undefined },
  }, { performance: h.performance, window: { ...h.window, sessionStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) } } });
  const render = () => { const tree = h.render(ApplicationBootstrap); h.flush(); const app = tree.props.children[0]; if (app?.type === 'app') { app.props.onHomeStartupReady(true); app.props.onHomeStartupShellReady(true); } return tree.props.children; };
  let [app, presence, waiting] = render();
  if (initializing) {
    assert.equal(app, null); assert.equal(presence.props.children, null);
    assert.equal(waiting.type, 'startup-artwork', 'Unknown session state shows a static frame without selecting a timed intro.');
    assert.equal(waiting.props.presentation, 'web');
    auth.isInitializing = false; render(); [app, presence] = render();
  }
  const intro = presence.props.children;
  assert.equal(app.type, 'app'); assert.equal(intro.type, 'desktop-splash');
  assert.equal(intro.props.introCompleted, false);
  assert.deepEqual(warmed, ['/'], 'Screen code warming is retained while audience selection waits for session restoration.');
  render(); [app, presence] = render();
  assert.equal(presence.props.children.key, intro.key);
  assert.equal(presence.props.children.props.introCompleted, false, 'Ready Home cannot shorten the selected workspace opening.');
  intro.props.onComplete(); render(); [app, presence] = render();
  assert.equal(presence.props.children, null); assert.equal(app.type, 'app');
  location.pathname = '/messages'; [app, presence] = render();
  assert.equal(presence.props.children, null);
  auth.isInitializing = true; [app, presence] = render();
  assert.equal(app, null); assert.equal(presence.props.children.type, 'desktop-splash');
  assert.equal(presence.props.children.props.introCompleted, true, 'A later session check cannot replay the selected workspace opening.');
  auth.isInitializing = false; [app, presence] = render();
  assert.equal(app.type, 'app'); assert.equal(presence.props.children, null);
  h.unmount();
  }
});


test('splash native controls are suppressed only inside the decorative startup video', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /\.portalink-splash-media\s*\{[^}]*grid-area:\s*1 \/ 1/);
  assert.match(css, /\.portalink-splash-video\s*\{[^}]*pointer-events:\s*none/);
  assert.match(css, /\.portalink-splash-video::-webkit-media-controls-start-playback-button\s*\{[^}]*display:\s*none !important/);
});

function sharedBootstrap({ presentation = 'mobile', path = '/share/a/c/b/c', search = '?page=2', hash = '', recovery = false, authenticated = false, storedProfileId, homeReady = true } = {}) {
  const h = hooks(), requested = [], redirects = [], location = {pathname:path,search,hash}, storage = new Map();
  if (storedProfileId) storage.set('portalink.sharedViewerProfileId', storedProfileId);
  let rendered;
  const auth = {isInitializing:true,isAuthenticated:authenticated,pendingView:recovery?'resetPassword':null,
    requestAuthenticatedDestination(intent,view) { requested.push({intent,view}); auth.pendingView=view; },
    requestAuth(view) { requested.push({view}); auth.pendingView=view; }};
  const { ApplicationBootstrap } = compile('../src/app/ApplicationBootstrap.tsx', {
    react:h.react, 'framer-motion':{AnimatePresence:'presence'},
    'react-router-dom':{Navigate:'redirect',matchPath,useLocation:()=>location},
    '../App':{App:'app'}, '../components/ui/PortalinkSplashLoader':{PortalinkSplashLoader:'splash'},
    '../components/ui/DesktopStartupSplash':{DesktopStartupSplash:'desktop-splash'},
    '../components/ui/StateViews':{LoadingState:'loading',ErrorState:'home-error'},
    '../contexts/AuthContext':{useAuth:()=>auth},
    './routes':{routes:{controlCenter:{path:'/settings'},sharedCollaboration:{path:'/share/:profileId/collaboration'},sharedProject:{path:'/share/:profileId/c/:categoryId/:projectId'},sharedProfileCategory:{path:'/share/:profileId/c/:categoryId'},sharedProfile:{path:'/share/:profileId'}},buildPath:(_,p)=>`/share/${p.profileId}`},
    './splashLifecycle':{PORTALINK_SPLASH_EXIT_EVENT:'splash-exited'},
    './screenModules':{warmScreenForPath:()=>Promise.resolve([])},
    './homeStartup':{HOME_STARTUP_TIMEOUT_MS:12000},
    '../features/sharing/shareModel': shareModel,
    '../presentation/useViewportPresentation':{useViewportPresentation:()=>presentation},
    '../features/auth/registration':{readSharedReturnPath:path=>path.startsWith('/share/')?path:undefined},
    }, {performance:h.performance,window:{...h.window,location:{replace:path=>redirects.push(path)},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}}});
  return {auth,requested,redirects,location,storage,authenticate(){auth.isAuthenticated=true;auth.pendingView=null;auth.phase='authenticated';auth.user={id:'account'};auth.session={user:auth.user};},get app(){return rendered.props.children[0];},get waiting(){return rendered.props.children[2];},get homeError(){return rendered.props.children[3];},get homeTimerCount(){return [...h.timers.values()].filter(timer=>timer.delay===12000).length;},timer(){const entry=[...h.timers.values()].find(timer=>timer.delay===12000);assert.ok(entry);h.advance(entry.due-h.performance.now());},setPresentation(value){presentation=value;},render(){rendered=h.render(ApplicationBootstrap);h.flush();rendered=h.render(ApplicationBootstrap);h.flush();const app=rendered.props.children[0];if(homeReady&&app?.type==='app'){app.props.onHomeStartupReady(true);app.props.onHomeStartupShellReady(true);}return rendered.props.children[1].props.children;}};
}

function afterOpening(h) {
  let opening = h.render();
  if (['mobile-splash', 'desktop-splash', 'splash', 'about-opening'].includes(opening?.type)
    && (opening.type === 'about-opening' ? opening.props.introPending : !opening.props.landing) && !opening.props.hidden) {
    opening.props.onComplete();
    opening = h.render();
  }
  return opening;
}

test('shared entry bypasses every intro on both platforms while respecting session readiness', () => {
  for (const presentation of ['mobile','web']) for (const authenticated of [false,true]) {
    const h=sharedBootstrap({presentation,authenticated});
    assert.equal(h.render(),null);
    assert.equal(h.app,null,'shared entry still waits for real session restoration');
    assert.equal(h.waiting.type,'startup-artwork');
    assert.equal(h.waiting.props.presentation,presentation);
    h.auth.isInitializing=false;
    assert.equal(h.render(),null);
    assert.equal(h.app,null,'Every shared address remains in the public application on either presentation');
    assert.deepEqual(h.redirects,['/share/a/c/b/c?page=2']);
    assert.equal(h.waiting,false);
    assert.equal(h.requested.length,0,'opening a public link never opens authentication');
    h.setPresentation(presentation==='mobile'?'web':'mobile');
    assert.equal(h.render(),null,'rotation cannot introduce a skipped intro');
    h.auth.isInitializing=true;
    assert.equal(h.render(),null,'a session refresh cannot introduce a timed intro into shared entry');
    assert.equal(h.waiting.type,'startup-artwork');
    assert.equal(h.waiting.props.presentation,presentation==='mobile'?'web':'mobile');
    h.auth.isInitializing=false;
    assert.equal(h.render(),null); assert.equal(h.app,null);
  }
});

test('shared profiles, categories and project fragments open directly without changing their destination', () => {
  for (const path of ['/share/a','/share/a/c/b','/share/a/c/b/c','/share/a/collaboration']) for (const hash of ['', '#projects', '#page-2', '#type=recovery']) {
    const h=sharedBootstrap({path,search:'?view=projects&page=2&media=image-a',hash,storedProfileId:'older'});
    h.auth.isInitializing=false;
    assert.equal(h.render(),null);
    assert.equal(h.app,null);
    assert.deepEqual(h.redirects,[path+'?view=projects&page=2&media=image-a'+hash]);
    assert.equal(h.location.pathname,path); assert.equal(h.location.search,'?view=projects&page=2&media=image-a'); assert.equal(h.location.hash,hash);
    assert.equal(h.storage.get('portalink.sharedViewerProfileId'),'a');
    assert.equal(h.requested.length,0);
  }
});

test('direct shared entry retains public Settings access and the existing guest route boundary', () => {
  const h=sharedBootstrap({path:'/share/creator',search:'?view=portals',storedProfileId:'older'});
  h.auth.isInitializing=false;
  assert.equal(h.render(),null); assert.equal(h.app,null);
  for (const path of ['/settings','/appearance']) {
    h.location.pathname=path; h.location.search='';
    assert.equal(h.render(),null); assert.equal(h.app.type,'app');
  }
  h.location.pathname='/messages'; h.render();
  assert.equal(h.app.type,'redirect'); assert.equal(h.app.props.to,'/share/creator');
  assert.equal(h.requested.length,0);
});

test('account-only landing follows the platform opening and wires existing account actions without a second clip', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = sharedBootstrap({ path: '/', search: '', presentation });
    const pending = h.render(); assert.equal(h.app, null);
    if (presentation === 'mobile') { assert.equal(pending, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], ''); }
    else { assert.equal(pending, null); assert.ok(h.waiting); }
    h.auth.isInitializing = false;
    const opening = h.render();
    assert.equal(opening.type, presentation === 'mobile' ? 'about-opening' : 'splash');
    if (presentation === 'mobile') { assert.equal(opening.props.introPending, true); assert.equal(opening.props.landing.hideMedia, true); }
    else assert.equal(opening.props.landing, undefined);
    opening.props.onComplete();
    const entry = h.render(); const landing = entry.props.landing;
    if (presentation === 'web') assert.equal(entry.key, opening.key, 'The same Hello World loader hands off without replaying.');
    assert.equal(entry.type, presentation === 'mobile' ? 'about-opening' : 'splash');
    if (presentation === 'mobile') { assert.equal(entry.key, opening.key); assert.equal(entry.props.introPending, false); }
    assert.equal(landing.hideMedia, true); assert.equal(landing.content.type, 'presentation-provider');
    assert.equal(landing.content.props.value, presentation);
    assert.equal(landing.content.props.children.type, 'professional-entry');
    assert.equal(landing.content.props.children.props.ready, true);
    assert.equal(landing.content.props.children.props.onGuest, undefined);
    assert.equal(landing.onContinue, undefined); assert.equal(landing.continueLabel, undefined); assert.equal(landing.onDismiss, undefined);
    landing.content.props.children.props.onCreate(); assert.deepEqual(h.requested.at(-1), { view: 'signUp' });
    assert.equal(h.render().props.hidden, true);
    h.auth.pendingView = null;
    h.render().props.landing.content.props.children.props.onSignIn(); assert.deepEqual(h.requested.at(-1), { view: 'signIn' });
    h.auth.pendingView = null; assert.equal(h.render().props.hidden, false);
    h.authenticate(); h.render(); h.render(); assert.equal(h.render(), null);
  }
});


test('invites open root welcome without a previous shared-profile redirect or account destination', () => {
  const h=sharedBootstrap({path:'/',search:'?welcome=1',storedProfileId:'previous-creator'});
  h.render(); h.auth.isInitializing=false;
  let splash=afterOpening(h); assert.equal(h.app.type,'app');
  assert.equal(h.storage.has('portalink.sharedViewerProfileId'),false);
  assert.equal(splash.props.landing.continueLabel,undefined); assert.equal(splash.props.landing.onContinue,undefined); assert.equal(splash.props.landing.onDismiss,undefined);
  for (const [action,view] of [['onCreateAccount','signUp'],['onSignIn','signIn'],['onForgotPassword','forgotPassword']]) {
    splash.props.landing[action](); assert.deepEqual(h.requested.at(-1),{view});
    assert.equal(h.render().props.hidden,true);
    h.auth.pendingView=null; splash=h.render(); assert.equal(splash.props.hidden,false);
  }
  h.authenticate(); h.render(); h.render(); assert.equal(h.render(),null);
  assert.equal(h.render(),null,'the welcome marker cannot reopen entry after successful authentication');
  const reopened=sharedBootstrap({path:'/',search:'?welcome=1'}); reopened.auth.isInitializing=false;
  assert.equal(afterOpening(reopened).props.landing.ready,true,'opening a new invitation shows welcome after its own intro');
});

test('desktop invites wait for audience selection then keep Hello World mounted until completion', () => {
  for (const authReadyFirst of [false, true]) {
    const h = sharedBootstrap({ path: '/', search: '?welcome=1', presentation: 'web' });
    h.auth.isInitializing = !authReadyFirst;
    if (!authReadyFirst) { assert.equal(h.render(), null); assert.ok(h.waiting); }
    h.auth.isInitializing = false;
    const initial = h.render();
    assert.equal(initial.type, 'splash'); assert.equal(initial.props.landing, undefined);
    const restored = h.render(); assert.equal(restored.key, initial.key); assert.equal(restored.props.landing, undefined);
    initial.props.onComplete();
    const entry = h.render();
    assert.equal(entry.key, initial.key); assert.equal(entry.type, 'splash');
    assert.equal(entry.props.landing.ready, true); assert.equal(entry.props.landing.hideMedia, true);
    assert.equal(h.requested.length, 0);
    entry.props.landing.onSignIn(); assert.deepEqual(h.requested, [{ view: 'signIn' }]);
  }
});


test('a signed-in desktop invite exposes Home Retry while its readiness-controlled opening is pending', () => {
  const h = sharedBootstrap({ path: '/', search: '?welcome=1', presentation: 'web', authenticated: true, homeReady: false });
  h.auth.isInitializing = false;
  const opening = h.render();
  assert.equal(opening.type, 'desktop-splash');
  assert.equal(opening.props.loading, true);
  assert.equal(opening.props.landing, undefined, 'A signed-in invite does not choose the account-entry family');
  assert.equal(h.render().key, opening.key);
  h.timer();
  assert.equal(h.render(), null, 'An unresolved workspace cannot leave its spinning opening over Retry');
  assert.equal(h.homeError.props.children.type, 'home-error');
  h.homeError.props.children.props.onRetry();
  const retry = h.render();
  assert.equal(retry.type, 'desktop-splash');
  assert.equal(retry.props.introCompleted, false, 'The timed-out attempt did not complete a throw');
  assert.equal(retry.props.loading, true);
  assert.equal(retry.props.landing, undefined);
  assert.equal(h.requested.length, 0, 'Retry cannot introduce account choices or an authentication destination');
  h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true);
  assert.equal(h.render().props.loading, false);
  retry.props.onComplete();
  assert.equal(h.render(), null);
  assert.equal(h.homeError, false);
});

test('MOBILE selects a single Hello World opening before About for ordinary and invited guests', () => {
  for (const search of ['', '?welcome=1']) {
    const h = sharedBootstrap({ path: '/', search, homeReady: false });
    const pending = h.render(); assert.equal(h.app, null);
    assert.equal(pending, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
    assert.equal(h.homeTimerCount, 0);
    h.auth.isInitializing = false;
    const opening = h.render(); assert.equal(opening.type, 'about-opening'); assert.equal(opening.props.introPending, true); assert.equal(opening.props.landing.hideMedia, true);
    assert.equal(h.app.type, 'app'); opening.props.onComplete();
    const welcome = h.render(); assert.equal(welcome.key, opening.key); assert.equal(welcome.props.introPending, false); assert.equal(welcome.props.landing.ready, true);
    assert.equal(welcome.props.landing.hideMedia, true, 'The account destination does not introduce another opening');
    welcome.props.landing.onSignIn(); assert.deepEqual(h.requested.at(-1), { view: 'signIn' });
    assert.equal(h.render().props.hidden, true);
    h.auth.pendingView = null; const returned = h.render();
    assert.equal(returned.key, welcome.key); assert.equal(returned.props.hidden, false); assert.equal(returned.props.landing.onDismiss, undefined);
    h.authenticate(); h.render(); assert.equal(h.render(), null);
    assert.equal(h.app.type, 'app'); assert.equal(h.homeTimerCount, 0); assert.equal(h.homeError, false);
  }
});


test('invitation marker does not override signed-in, recovery or authentication callback flows', () => {
  for (const options of [{authenticated:true},{recovery:true},{search:'?welcome=1&code=private'},{hash:'#type=recovery'}]) {
    const h=sharedBootstrap({path:'/',search:'?welcome=1',storedProfileId:'previous-creator',...options});
    h.render(); h.auth.isInitializing=false;
    assert.equal(h.render().props.landing,undefined);
    if (options.recovery || options.hash || options.search) assert.equal(h.storage.get('portalink.sharedViewerProfileId'),'previous-creator');
  }
  const ordinary=sharedBootstrap({path:'/',search:'',storedProfileId:'previous-creator'}); ordinary.auth.isInitializing=false;
  assert.equal(afterOpening(ordinary).props.landing.ready,true,'stale shared context cannot bypass ordinary account entry');
  assert.equal(ordinary.app.type,'app','the account boundary owns the ordinary root, without redirecting to another creator');
  assert.equal(ordinary.storage.get('portalink.sharedViewerProfileId'),'previous-creator');
  assert.equal(ordinary.requested.length,0);
});

test('restored accounts keep the mobile PN or selected desktop Earth intro and prepare the app beneath it', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = sharedBootstrap({ path: '/', search: '', presentation });
    const initial = h.render(); assert.equal(h.app, null);
    assert.equal(initial, null);
    if (presentation === 'mobile') assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
    h.auth.isInitializing = false; h.auth.isAuthenticated = true;
    const opening = h.render(); h.render(); assert.equal(h.app.type, 'app');
    assert.equal(opening.type, presentation === 'mobile' ? 'mobile-splash' : 'desktop-splash');
    assert.equal(opening.props.landing, undefined);
    assert.equal(h.render().key, opening.key);
    opening.props.onComplete(); assert.equal(h.render(), null); h.render();
    assert.equal(h.app.props.homeStartupPending, false); assert.equal(h.waiting, false);
    h.location.pathname = '/messages'; assert.equal(h.render(), null, 'Ordinary navigation cannot replay startup.');
  }
});


test('an unresolved MOBILE visit keeps neutral startup through rotation without selecting any audience artwork', () => {
  const h = sharedBootstrap({ path: '/messages', search: '', authenticated: true });
  assert.equal(h.render(), null); assert.equal(h.app, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
  h.setPresentation('web'); assert.equal(h.render(), null); assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
  h.setPresentation('mobile'); assert.equal(h.render(), null); assert.equal(h.waiting.props['data-mobile-startup-pending'], '');
  h.auth.isInitializing = false; const opening = h.render(); assert.equal(opening.type, 'mobile-splash');
  assert.equal(h.app.type, 'app'); opening.props.onComplete(); assert.equal(h.render(), null);
  assert.equal(h.waiting, false); assert.equal(h.requested.length, 0);
});


test('a restored MOBILE audience stays workspace through later session revalidation without welcome or replay', () => {
  const h = sharedBootstrap({ path: '/', search: '', homeReady: false });
  assert.equal(h.render(), null); assert.equal(h.waiting.props['data-mobile-startup-pending'], ''); assert.equal(h.app, null); assert.equal(h.homeTimerCount, 0);
  h.auth.isInitializing = false; h.auth.isAuthenticated = true;
  const opening = h.render(); assert.equal(opening.type, 'mobile-splash');
  assert.equal(opening.props.loading, true, 'A restored account prepares Home before releasing its opening');
  h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true);
  assert.equal(h.render().props.loading, false);
  opening.props.onComplete(); assert.equal(h.render(), null); assert.equal(h.app.type, 'app');
  assert.equal(h.app.props.homeStartupPending, false); assert.equal(h.waiting, false);
  assert.equal(h.requested.length, 0); assert.equal(h.homeError, false);
  h.auth.isInitializing = true; const checking = h.render(); assert.equal(checking.type, 'mobile-splash'); assert.equal(h.app, null);
  assert.equal(checking.props.loading, true); assert.equal(checking.props.introCompleted, true); assert.equal(h.waiting, false);
  h.auth.isInitializing = false; assert.equal(h.render(), null); assert.equal(h.app.type, 'app');
});


test('an opening MOBILE visit retains its selected workspace scene and real Home readiness through rotation', () => {
  const h = sharedBootstrap({ path: '/', search: '', homeReady: false, authenticated: true });
  assert.equal(h.render(), null); assert.equal(h.waiting.props['data-mobile-startup-pending'], ''); h.auth.isInitializing = false;
  const opening = h.render(); assert.equal(opening.type, 'mobile-splash');
  h.setPresentation('web'); const rotated = h.render();
  assert.equal(rotated.type, 'mobile-splash'); assert.equal(rotated.key, opening.key); assert.equal(h.app.type, 'app');
  assert.equal(rotated.props.loading, true); assert.equal(h.homeTimerCount, 1, 'Rotation retains the opening MOBILE Home retry boundary');
  h.app.props.onHomeStartupReady(true); assert.equal(h.render().props.loading, true, 'Content alone cannot release the selected scene');
  h.app.props.onHomeStartupShellReady(true); assert.equal(h.render().props.loading, false);
  assert.equal(h.homeTimerCount, 0); rotated.props.onComplete(); assert.equal(h.render(), null);
  assert.equal(h.app.props.homeStartupPending, false);
  h.setPresentation('mobile'); assert.equal(h.render(), null); assert.equal(h.homeError, false);
});


test('ordinary account audiences retain their platform opening through revalidation and skip a second media stage', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = sharedBootstrap({ path: '/', search: '', presentation, homeReady: false });
    const initial = h.render(); assert.equal(h.app, null);
    if (presentation === 'mobile') { assert.equal(initial, null); assert.equal(h.waiting.props['data-mobile-startup-pending'], ''); }
    else { assert.equal(initial, null); assert.ok(h.waiting); }
    h.auth.isInitializing = false; const opening = h.render();
    const openingType = presentation === 'mobile' ? 'about-opening' : 'splash';
    assert.equal(opening.type, openingType);
    if (presentation === 'mobile') { assert.equal(opening.props.introPending, true); assert.equal(opening.props.landing.hideMedia, true); }
    else assert.equal(opening.props.landing, undefined);
    h.auth.isInitializing = true; const checking = h.render();
    assert.equal(checking.type, openingType); assert.equal(checking.key, opening.key); assert.equal(checking.props.loading, presentation === 'mobile'); assert.equal(checking.props.landing, undefined);
    h.auth.isInitializing = false; opening.props.onComplete();
    const entry = h.render(); if (presentation === 'web') assert.equal(entry.key, opening.key); assert.equal(entry.props.landing.ready, true);
    assert.equal(entry.props.landing.hideMedia, true);
    assert.equal(h.app.props.homeStartupPending, false); assert.equal(h.waiting, false);
    assert.equal(h.homeTimerCount, 0); assert.equal(h.requested.length, 0);
    assert.equal(entry.props.landing.onContinue, undefined); assert.equal(entry.props.landing.onDismiss, undefined);
    h.authenticate(); h.render();
    if (presentation === 'web') { h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true); }
    assert.equal(h.render(), null);
    h.location.pathname = '/messages'; assert.equal(h.render(), null);
  }
});


test('the first settled audience owns its playing clip through later authentication changes on BOTH', () => {
  for (const presentation of ['mobile', 'web']) for (const authenticated of [false, true]) {
    const h = sharedBootstrap({ path: '/', search: '', presentation, authenticated });
    h.auth.isInitializing = false;
    const opening = h.render();
    const expectedType = presentation === 'mobile' ? authenticated ? 'mobile-splash' : 'about-opening' : authenticated ? 'desktop-splash' : 'splash';
    assert.equal(opening.type, expectedType);
    if (presentation === 'mobile' && !authenticated) { assert.equal(opening.props.introPending, true); assert.equal(opening.props.landing.hideMedia, true); }
    else assert.equal(opening.props.landing, undefined);
    if (authenticated) {
      h.auth.isAuthenticated = false; h.auth.user = null; h.auth.session = null;
    } else h.authenticate();
    h.auth.isInitializing = true;
    const checking = h.render();
    assert.equal(checking.type, expectedType); assert.equal(checking.key, opening.key);
    assert.equal(checking.props.landing, undefined);
    h.auth.isInitializing = false;
    assert.equal(h.render().key, opening.key);
    opening.props.onComplete();
    const finished = h.render();
    if (authenticated) {
      assert.equal(finished.type, 'splash'); assert.equal(finished.props.landing.hideMedia, true);
      assert.equal(finished.props.landing.content.props.children.type, 'professional-entry');
    } else assert.equal(finished, null, 'A sign-in during Hello World does not introduce a second workspace opening.');
  }
});

test('authenticated visitors, recovery and callbacks bypass account entry until a session ends or recovery closes', () => {
  for(const options of [{authenticated:true},{recovery:true},{search:'?auth=signIn'},{search:'?code=private'},{hash:'#type=recovery'}]) {
    const h=sharedBootstrap({path:'/',search:'',...options}); h.auth.isInitializing=false; let splash=h.render(); assert.equal(splash.props.landing,undefined);
    splash.props.onComplete(); h.auth.isInitializing=false; h.render(); h.render(); assert.equal(h.render(),null);
    h.auth.isAuthenticated=false; h.auth.pendingView=null;
    if(options.authenticated||options.recovery) assert.equal(h.render().props.landing.ready,true);
    else assert.equal(h.render(),null,'authentication callbacks retain their original handoff');
  }
});

test('WEB opening Home retains feed and shell readiness after the desktop intro finishes', () => {
 const h=sharedBootstrap({path:'/',search:'',authenticated:true,presentation:'web',homeReady:false});h.auth.isInitializing=false;
 const splash=h.render();assert.equal(splash.type,'desktop-splash');assert.equal(h.app.type,'app');assert.equal(h.app.props.homeStartupPending,true);
 h.app.props.onHomeStartupShellReady(true);assert.equal(h.render().key,splash.key);assert.equal(h.app.props.homeStartupPending,true);
 splash.props.onComplete();assert.equal(h.render().props.loading,true);assert.equal(h.app.props.homeStartupPending,true);
 assert.equal(h.render().key,splash.key);
 assert.equal(h.render().props.introCompleted,true);
 h.app.props.onHomeStartupReady(false);assert.equal(h.render().props.loading,true);assert.equal(h.app.props.homeStartupPending,true);
 h.app.props.onHomeStartupReady(true);h.render();assert.equal(h.render(),null);assert.equal(h.app.props.homeStartupPending,false);
 h.location.pathname='/messages';assert.equal(h.render(),null);
});

test('returning MOBILE sessions wait for real Home before their throw and never replay after completion', () => {
  const h=sharedBootstrap({path:'/',search:'',authenticated:true,homeReady:false});h.auth.isInitializing=false;
  const opening=h.render();assert.equal(opening.type,'mobile-splash');assert.equal(h.app.type,'app');
  h.app.props.onHomeStartupReady(false);h.app.props.onHomeStartupShellReady(false);
  assert.equal(h.render().key,opening.key);assert.equal(h.homeTimerCount,1);assert.equal(h.render().props.loading,true);
  h.app.props.onHomeStartupShellReady(true);assert.equal(h.render().props.loading,true,'The prepared shell cannot release an unready feed');
  h.app.props.onHomeStartupReady(true);assert.equal(h.render().props.loading,false);assert.equal(h.homeTimerCount,0);
  opening.props.onComplete();assert.equal(h.render(),null);h.render();
  assert.equal(h.app.props.homeStartupPending,false);assert.equal(h.homeError,false);
  h.auth.session={user:{id:'restored-account'}};h.auth.user={id:'restored-account'};
  assert.equal(h.render(),null);assert.equal(h.homeTimerCount,0);
  h.setPresentation('web');assert.equal(h.render(),null);h.setPresentation('mobile');assert.equal(h.render(),null);
  h.auth.isInitializing=true;const checking=h.render();assert.equal(checking.type,'mobile-splash');assert.equal(h.app,null);
  assert.equal(checking.props.loading,true);assert.equal(checking.props.introCompleted,true);assert.equal(h.waiting,false);
  h.auth.isInitializing=false;assert.equal(h.render(),null);assert.equal(h.app.type,'app');
});
test('an opening WEB visit retains Home readiness and retry ownership after rotation to MOBILE', () => {
  const h=sharedBootstrap({path:'/',search:'',presentation:'web',authenticated:true,homeReady:false});
  h.auth.isInitializing=false;const initial=h.render();assert.equal(initial.type,'desktop-splash');h.setPresentation('mobile');
  const rotated=h.render();assert.equal(rotated.type,'desktop-splash','Resizing cannot replace the new desktop scene with the legacy MOBILE video');assert.equal(rotated.key,initial.key);assert.equal(rotated.props.onComplete,initial.props.onComplete);
  rotated.props.onComplete();
  assert.equal(h.render().type,'desktop-splash');assert.equal(h.render().key,initial.key);assert.equal(h.render().props.loading,true);assert.equal(h.app.props.homeStartupPending,true);assert.equal(h.homeTimerCount,1);
  h.app.props.onHomeStartupReady(true);h.app.props.onHomeStartupShellReady(true);h.render();assert.equal(h.render(),null);
});

test('ready Home cannot truncate either platform opening and enters when its intro completes', () => {
  for(const presentation of ['mobile','web']) {
    const h=sharedBootstrap({path:'/',search:'',authenticated:true,presentation,homeReady:false});h.auth.isInitializing=false;
    const opening=h.render();h.app.props.onHomeStartupReady(true);h.app.props.onHomeStartupShellReady(true);
    const ready=h.render();assert.equal(ready.key,opening.key);assert.equal(ready.type,presentation==='mobile'?'mobile-splash':'desktop-splash');
    ready.props.onComplete();assert.equal(h.render(),null);h.render();assert.equal(h.render(),null);
  }
});
test('WEB Home timeout retains Retry and rejects stale account or startup-attempt completions', () => {
  const h = sharedBootstrap({ path: '/', search: '', authenticated: true, presentation: 'web', homeReady: false });
  h.auth.isInitializing = false;
  const opening = h.render();
  assert.equal(opening.type, 'desktop-splash'); assert.equal(opening.props.introCompleted, false);
  const old = h.app.props;
  h.timer();
  assert.equal(h.render(), null, 'Retry owns the timed-out pending opening');
  assert.equal(h.homeError.props.children.type, 'home-error');
  h.homeError.props.children.props.onRetry();
  let retry = h.render();
  assert.equal(retry.type, 'desktop-splash'); assert.equal(retry.props.loading, true);
  assert.equal(retry.props.introCompleted, false, 'Retry retains an unfinished opening until real readiness releases it');
  assert.equal(h.app.props.homeStartupAttempt, 1);
  old.onHomeStartupReady(true); old.onHomeStartupShellReady(true);
  assert.equal(h.render().props.loading, true, 'The previous attempt cannot release this opening');
  const previousAccount = h.app.props;
  h.auth.user = { id: 'different' }; h.auth.session = { user: h.auth.user }; h.render();
  previousAccount.onHomeStartupReady(true); previousAccount.onHomeStartupShellReady(true);
  assert.equal(h.render().props.loading, true, 'A previous account cannot manufacture current Home readiness');
  h.app.props.onHomeStartupReady(true); h.app.props.onHomeStartupShellReady(true);
  retry = h.render();
  assert.equal(retry.props.loading, false); assert.equal(retry.props.introCompleted, false);
  assert.equal(h.homeError, false);
  retry.props.onComplete();
  assert.equal(h.render(), null);
});

test('successful WEB welcome authentication retains the Home readiness handoff without reopening entry actions', () => {
 const h=sharedBootstrap({path:'/',search:'?welcome=1',presentation:'web',homeReady:false});h.auth.isInitializing=false;
 h.render().props.onComplete();
 const splash=h.render();assert.equal(splash.props.landing.onDismiss,undefined);h.authenticate();
 const waiting=h.render();assert.equal(waiting.type,'splash');assert.equal(waiting.props.landing,undefined);assert.equal(waiting.props.welcomeHandoff,true);
 h.app.props.onHomeStartupReady(true);h.app.props.onHomeStartupShellReady(true);h.render();assert.equal(h.render(),null);
});

test('successful MOBILE welcome authentication enters immediately even while Home remains unready', () => {
 const h=sharedBootstrap({path:'/',search:'?welcome=1',homeReady:false});h.auth.isInitializing=false;
 const splash=afterOpening(h);assert.equal(splash.props.landing.ready,true);h.authenticate();
 h.render();assert.equal(h.render(),null);assert.equal(h.app.type,'app');assert.equal(h.app.props.homeStartupPending,false);
 assert.equal(h.homeTimerCount,0);assert.equal(h.homeError,false);
});

test('ordinary and invited root mobile welcome actions open the intended form and return without adding a shared destination', () => {
  for (const search of ['', '?welcome=1']) for (const [action, view] of [['onSignIn','signIn'],['onCreateAccount','signUp'],['onForgotPassword','forgotPassword']]) {
    const h=sharedBootstrap({path:'/',search}); h.auth.isInitializing=false;
    const splash=afterOpening(h); assert.equal(splash.props.landing.ready,true, 'buttons are ready after the one-shot intro');
    splash.props.landing[action]();
    assert.equal(h.requested[0].view,view);
    assert.equal(h.requested[0].intent,undefined);
    assert.equal(h.render().props.hidden,true);
    h.auth.pendingView=null;const returned=h.render();assert.equal(returned.key,splash.key);
    assert.equal(returned.props.hidden,false);assert.equal(returned.props.landing.ready,true);
    assert.equal(h.requested.length,1,'closing an account form cannot request another one');
  }
});

test('ordinary root and invitation fragments retain welcome unless authentication fragments bypass it', () => {
  for(const hash of ['#projects','#page-2']) {
    const h=sharedBootstrap({path:'/',search:'',hash}); h.auth.isInitializing=false;
    const splash=afterOpening(h);assert.equal(splash.props.landing.ready,true);
    assert.equal(h.render().props.landing.ready,true);
    assert.equal(splash.props.landing.onContinue,undefined);assert.equal(splash.props.landing.onDismiss,undefined);
    h.authenticate();h.render();assert.equal(h.render(),null);assert.equal(h.app.type,'app');
    const invite=sharedBootstrap({path:'/',search:'?welcome=1',hash});invite.auth.isInitializing=false;
    assert.equal(afterOpening(invite).props.landing.ready,true);
  }
  for(const search of ['', '?welcome=1']) for(const hash of ['#access_token=private','#refresh_token=private','#type=recovery','#error_description=expired','#code=private']) {
    const h=sharedBootstrap({path:'/',search,hash}); h.auth.isInitializing=false;
    assert.equal(h.render().props.landing,undefined);
  }
});

const welcome = {ready:true,onCreateAccount(){},onSignIn(){},onForgotPassword(){},onDismiss(){}};

test('Escape and system Back cannot dismiss main account entry but still cancel a dismissible auth landing', async () => {
  for (const presentation of ['mobile', 'web']) for (const dismissible of [false, true]) {
    const startup = sharedBootstrap({ path: '/', search: '', presentation }); startup.auth.isInitializing = false;
    const opening = afterOpening(startup);
    const mainLanding = opening.props.landing;
    let cancellations = 0;
    const h = loader({ presentation, landing: dismissible ? { ...mainLanding, onDismiss: () => cancellations++ } : mainLanding });
    h.render(); assert.equal(h.modalCalls.at(-1), true); const completedBeforeDismissal = h.completed;
    const listeners = new Map();
    const document = { activeElement: null, addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: name => listeners.delete(name) };
    class Element {
      isConnected = true;
      getClientRects() { return [{}]; }
      closest() { return null; }
      contains(target) { return target === this; }
      querySelectorAll() { return []; }
      matches() { return false; }
      focus() { document.activeElement = this; }
    }
    const focus = sourceModule('src/hooks/useModalFocus.ts', { react: React }, { document, HTMLElement: Element, getComputedStyle: () => ({ visibility: 'visible' }) });
    const dialog = new Element();
    const cleanup = focus.containModalFocus(dialog, h.modalDismissals.at(-1), true);
    let prevented = false;
    listeners.get('keydown')({ key: 'Escape', target: dialog, defaultPrevented: false, preventDefault() { prevented = true; }, stopPropagation() {} });
    assert.equal(prevented, true);
    await focus.dismissTopModal();
    assert.equal(cancellations, dismissible ? 2 : 0);
    assert.equal(h.completed, completedBeforeDismissal, 'Neither dismissal path can advance startup completion');
    assert.equal(startup.render().props.landing.ready, true); assert.equal(startup.requested.length, 0);
    cleanup(); assert.equal(focus.dismissTopModal(), false); h.unmount();
  }
});

test('fallback entry choices expose account actions without a guest callback on both presentations', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = loader({ presentation, landing: welcome });
    const choices = h.render().actions.props.children[0];
    assert.equal(choices.type, 'EntryChoices'); assert.equal(choices.props.onGuest, undefined);
    assert.equal(choices.props.onEmail, welcome.onCreateAccount); assert.equal(choices.props.onSignIn, welcome.onSignIn); h.unmount();
  }
});

test('only the visible MOBILE inline account form enables the field viewport hook',()=>{
 for(const presentation of ['mobile','web']){
  const h=loader({presentation,landing:welcome});h.render();assert.equal(h.entryViewportCalls.at(-1).enabled,false);
  h.setLanding({...welcome,hideMedia:true});h.render();assert.equal(h.entryViewportCalls.at(-1).enabled,presentation==='mobile');
  assert.equal(h.entryViewportCalls.at(-1).ref,h.viewportCalls.at(-1).ref);
  h.setHidden(true);h.render();assert.equal(h.entryViewportCalls.at(-1).enabled,false);
  h.setHidden(false);h.setLanding(welcome);h.render();assert.equal(h.entryViewportCalls.at(-1).enabled,false);h.unmount();
 }
 const noScene=loader({presentation:'mobile'});noScene.render();assert.equal(noScene.entryViewportCalls.at(-1).enabled,false);noScene.unmount();
});

test('the account form omits welcome media, pauses playback and restores it when returning to choices on BOTH',()=>{
 for(const presentation of ['mobile','web'])for(const adopted of [false,true]){
  const bootVideo=adopted?{paused:false,readyState:4,currentTime:.7,dataset:{portalinkPainted:'true'}}:undefined;
  const h=loader({presentation,landing:welcome,bootVideo});
  assert.ok(h.render().media);h.start();h.paint();
  if(adopted){h.emit('ended');h.render();h.start();h.paint();}
  h.video.currentTime=.7;
  h.setLanding({...welcome,hideMedia:true});const form=h.render();
  assert.equal(form.media,undefined);assert.equal(form.poster,undefined);
  assert.equal(form.tree.props['data-entry-form'],true);
  assert.equal(h.video.paused,true);assert.ok(h.pauses>0);
  assert.equal(h.frames.size,0);assert.equal(h.timers.size,0,'The hidden form leaves no playback work queued');
  if(!adopted){assert.equal(h.listeners.size,0);assert.equal(h.docListeners.size,0);assert.equal(h.windowListeners.size,0);}
  const plays=h.plays;h.gesture();h.foreground();h.restore();assert.equal(h.plays,plays,'Background recovery cannot resume omitted media');
  h.setLanding(welcome);const choices=h.render();assert.ok(choices.media);assert.equal(choices.tree.props['data-entry-form'],undefined);
  assert.ok(h.plays>plays,'Returning choices reinitializes playback');h.start();h.paint();
  const restored=h.render();assert.equal(restored.media.props.style.opacity,adopted?undefined:1);
  if(adopted){assert.equal(h.video.style.opacity,'1');assert.equal(h.video.currentTime,.7);assert.equal(h.host.children.filter(child=>child===h.video).length,1);}
  h.unmount();assert.equal(h.frames.size,0);assert.equal(h.timers.size,0);assert.equal(h.listeners.size,0);assert.equal(h.docListeners.size,0);assert.equal(h.windowListeners.size,0);
 }
});

test('an initially media-free account form can return to playing welcome choices on BOTH',()=>{
 for(const presentation of ['mobile','web']){
  const h=loader({presentation,landing:{...welcome,hideMedia:true}}),form=h.render();
  assert.equal(form.media,undefined);assert.equal(form.tree.props['data-entry-form'],true);assert.equal(h.plays,0);
  assert.equal(h.frames.size,0);assert.equal(h.timers.size,0);assert.equal(h.listeners.size,0);
  h.setLanding(welcome);assert.ok(h.render().media);assert.ok(h.plays>0);
  h.start();h.paint();assert.equal(h.render().media.props.style.opacity,1);
  h.unmount();assert.equal(h.frames.size,0);assert.equal(h.timers.size,0);assert.equal(h.listeners.size,0);
 }
});

test('only a visible MOBILE welcome subscribes its own stable frame to the dialog viewport',()=>{
 const mobile=loader({presentation:'mobile',landing:welcome});
 const first=mobile.render(),ref=mobile.viewportCalls.at(-1).ref;
 assert.equal(mobile.viewportCalls.at(-1).enabled,true);assert.equal(first.tree.ref,ref);
 mobile.setHidden(true);mobile.render();assert.equal(mobile.viewportCalls.at(-1).enabled,false);
 mobile.setHidden(false);mobile.render();assert.equal(mobile.viewportCalls.at(-1).enabled,true);
 assert.ok(mobile.viewportCalls.every(call=>call.ref===ref),'Hiding an account form does not replace the scene frame');
 mobile.setLanding({...welcome,ready:false});mobile.render();assert.equal(mobile.viewportCalls.at(-1).enabled,true,'Loading entry actions still need the correct visible frame');
 mobile.setLanding(undefined);mobile.setHandoff(true);mobile.render();assert.equal(mobile.viewportCalls.at(-1).enabled,true,'The retained welcome keeps its measured frame through handoff');
 mobile.unmount();
 for(const options of [{presentation:'web',landing:welcome},{presentation:'mobile',timedIntro:true},{presentation:'mobile',welcomeMedia:true},{presentation:'mobile',stillOnly:true}]){
  const h=loader(options);h.render();assert.equal(h.viewportCalls.at(-1).enabled,false);h.unmount();
 }
});

test('a guest arriving during the fixed intro enables viewport measurement only after its natural end',()=>{
 const h=loader({presentation:'mobile',timedIntro:true});h.render();assert.equal(h.viewportCalls.at(-1).enabled,false);
 h.setLanding(welcome);h.render();assert.equal(h.viewportCalls.at(-1).enabled,false);
 h.start();h.paint();h.emit('ended');const completed=h.render();
 assert.equal(completed.tree.props['data-share-landing'],'true');assert.equal(h.viewportCalls.at(-1).enabled,true);
 assert.equal(h.completed,1);assert.equal(h.video.loop,true);h.unmount();
});

test('welcome loops without an exit deadline and keeps all entry actions available on BOTH',()=>{
  for(const presentation of ['mobile','web']) {
    const h=loader({presentation,landing:welcome}),{media,actions}=h.render();assert.equal(media.props.loop,true);
    assert.equal(actions.props['aria-busy'],false);
    assert.equal(actions.props.children[0].type,'EntryChoices');
    assert.equal(actions.props.children[0].props.presentation,presentation,'Bootstrap entry choices must receive the loader presentation before the app provider exists');
    assert.equal(actions.props.children[0].props.onEmail,welcome.onCreateAccount);
    h.start();h.paint();assert.equal(h.completed,1);assert.equal(h.timers.size,0);
    for(let cycle=0;cycle<3;cycle++){h.emit('waiting');assert.equal(h.render().media.props.style.opacity,1);h.start();h.paint();assert.equal(h.timers.size,0);}
    h.unmount();assert.equal(h.frames.size,0);
  }
});

test('welcome pauses behind account forms and in background, then resumes without replacing video',()=>{
  const h=loader({presentation:'mobile',landing:welcome});h.render();h.start();h.paint();h.video.currentTime=.75;
  h.setHidden(true);h.render();assert.equal(h.video.paused,true);assert.equal(h.timers.size,0);
  h.setHidden(false);h.render();h.start();h.paint();assert.equal(h.video.currentTime,.75);
  h.hide();assert.equal(h.timers.size,0);h.foreground();h.start();h.paint();assert.equal(h.render().media.props.style.opacity,1);
  h.unmount();assert.equal(h.docListeners.size,0);
});

test('welcome backup and automatic retries remain bounded while gestures and home-screen restoration can recover',async()=>{
  const h=loader({presentation:'mobile',landing:welcome,blocked:true});h.render();h.start();await Promise.resolve();
  for(let retry=0;retry<2;retry++){h.timer(800);await Promise.resolve();}
  assert.equal(h.plays,3);assert.ok(h.render().media);h.backupLoaded();h.timer(1500);
  assert.equal(h.completed,1);assert.equal(h.timers.size,0);
  h.hide();h.foreground();await Promise.resolve();assert.equal(h.plays,4);
  h.unmount();assert.equal(h.timers.size,0);assert.equal(h.windowListeners.size,0);
});

test('a verified guest waits for the remaining intro before switching to welcome looping',()=>{
  const h=loader({presentation:'mobile',timedIntro:true});h.render();h.start();h.paint();assert.equal(h.completed,0);
  h.setLanding(welcome);assert.equal(h.render().media.props.loop,false);
  h.start();h.paint();assert.equal(h.completed,0);assert.equal(h.render().tree.props.role,'status');
  h.emit('ended');assert.equal(h.completed,1);assert.equal(h.render().media.props.loop,true);
  h.start();h.paint();assert.equal(h.timers.size,0);h.unmount();
});

test('mobile welcome delegates readiness to the shared entry controls',()=>{
  const h=loader({presentation:'mobile',landing:{...welcome,ready:false}});
  const {actions}=h.render();
  assert.equal(actions.props['aria-busy'],true);
  assert.equal(actions.props.children[0].props.ready,false);
  h.unmount();
});

test('successful account entry releases the app and signing out restores account choices across presentations', () => {
  for(const action of ['onSignIn','onCreateAccount']) {
    const h=sharedBootstrap({path:'/',search:'?welcome=1'});h.auth.isInitializing=false;h.render().props.onComplete();
    const splash=h.render();
    splash.props.landing[action]();h.authenticate();
    const handoff=h.render();assert.equal(handoff,null,'The completed MOBILE welcome enters without a WEB readiness wait');
    assert.equal(h.render(),null);
    h.auth.isAuthenticated=false;h.setPresentation('web');assert.equal(h.render().props.landing.ready,true);
    h.setPresentation('mobile');assert.equal(h.render().props.landing.ready,true);
  }
});


test('shared visitors can open Settings while the public-view boundary remains intact elsewhere', () => {
  for (const path of ['/settings','/settings/','/appearance','/appearance/']) {
    const h=sharedBootstrap({path,search:'',storedProfileId:'creator'});
    h.auth.isInitializing=false; h.render();
    assert.equal(h.app.type,'app');
    assert.equal(h.storage.get('portalink.sharedViewerProfileId'),'creator');
  }
  const h=sharedBootstrap({path:'/',search:'',storedProfileId:'creator'});
  h.auth.isInitializing=false;h.render();
  assert.equal(h.app.type,'app');
  assert.equal(afterOpening(h).props.landing.ready,true,'a stale shared-reader key never bypasses the root company entry');
});

test('signed-out direct routes and legacy guest query modes always retain account entry', () => {
  for(const presentation of ['mobile','web']) for(const [path,search] of [['/','?guest=home'],['/','?guest=world'],['/','?guest=search&q=creator'],['/','?guest=profile'],['/messages',''],['/portalink/city',''],['/search','?q=creator'],['/p/creator','?view=portals']]) {
    const h=sharedBootstrap({presentation,path,search,hash:'#requested'});h.auth.isInitializing=false;
    let entry=h.render();
    if (presentation === 'web' || presentation === 'mobile') {
      if (presentation === 'mobile') { assert.equal(entry.type, 'about-opening'); assert.equal(entry.props.introPending, true); assert.equal(entry.props.landing.hideMedia, true); }
      else assert.equal(entry.props.landing, undefined);
      entry.props.onComplete();
      entry = h.render();
    }
    assert.equal(entry.props.landing.ready,true,`${presentation}/${path}${search}`);
    assert.equal(entry.props.landing.onDismiss,undefined);assert.equal(h.homeTimerCount,0);
    entry.props.landing.onSignIn();
    if(path==='/') assert.deepEqual(h.requested.at(-1),{view:'signIn'});
    else assert.deepEqual(JSON.parse(JSON.stringify(h.requested.at(-1))),{intent:{kind:'route',path:path+search+'#requested',label:'continue'},view:'signIn'});
    assert.equal(h.render().props.hidden,true);
    h.auth.pendingView=null;assert.equal(h.render().props.hidden,false);
  }
});

test('splash and Hello World exit fades stay within the base token on both layouts without changing fixed mobile handoff',()=>{
 const welcome={ready:true,onCreateAccount(){},onSignIn(){},onForgotPassword(){},onDismiss(){}};
 for(const presentation of ['mobile','web']){
  for(const state of [{},{landing:welcome},{welcomeHandoff:true}]){
   const h=loader({presentation,...state}),view=h.render();
   assert.equal(view.tree.props.transition.duration,.18);
   assert.equal(view.tree.props.exit.opacity,0);h.unmount();
   const reduce=loader({presentation,...state,reduced:true});reduce.render();assert.equal(reduce.exitDuration,0);reduce.unmount();
  }
 }
 const fixed=loader({presentation:'mobile',timedIntro:true});fixed.render();assert.equal(fixed.exitDuration,0);fixed.unmount();
});


test('a failed OAuth callback reopens welcome on both presentations without interrupting recovery',()=>{
 for(const presentation of ['mobile','web']) {
  const h=sharedBootstrap({presentation,path:'/',search:'?entry=oauth',hash:'#error=access_denied'});
  h.auth.isInitializing=false;
  assert.equal(h.render().props.landing.ready,true);
  const recovery=sharedBootstrap({presentation,path:'/',search:'?entry=oauth',hash:'#error=access_denied',recovery:true});
  recovery.auth.isInitializing=false;assert.equal(recovery.render()?.props.landing,undefined);
 }
});
