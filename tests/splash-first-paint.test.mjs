import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const poster = readFileSync(new URL('../src/components/ui/splashPoster.ts', import.meta.url), 'utf8').match(/SPLASH_POSTER_DATA_URL = '([^']+)'/)[1];

test('the legacy auth artwork stays intact while main startup exposes new platform-specific first frames', () => {
  const preboot = html.slice(html.indexOf('id="portalink-preboot"'), html.indexOf('<script type="module" src="/src/index.tsx"'));
  assert.ok(preboot.includes(`src="${poster}"`));
  assert.doesNotMatch(preboot, /<video[^>]*\ssrc=/, 'No old video request is issued while parsing startup');
  assert.match(preboot, /id="portalink-mobile-preboot-poster"[^>]*data-light-src="\/desktop-splash\/poster-light\.webp"[^>]*data-dark-src="\/desktop-splash\/poster-dark\.webp"/);
  assert.match(preboot, /class="portalink-mobile-preboot-wordmark"><span>Portalink<\/span><span>Networks<\/span>/);
  assert.match(preboot, /id="portalink-desktop-preboot-poster"/);
  const bytes = Buffer.from(poster.split(',')[1], 'base64');
  assert.deepEqual(bytes, readFileSync(new URL('../public/portalink-splash-first-frame.webp', import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 8), 'e2c3390a', 'Original WEB/account fallback artwork stays unchanged');
  assert.match(readFileSync(new URL('../src/components/ui/PortalinkSplashLoader.tsx', import.meta.url), 'utf8'), /SPLASH_POSTER_DATA_URL/);
});

test('retained HQ account-entry poster data still matches both supplied mobile assets', () => {
  const source = readFileSync(new URL('../src/components/ui/mobileSplashMedia.ts', import.meta.url), 'utf8');
  const media = JSON.parse(source.match(/MOBILE_SPLASH_MEDIA = (\{[\s\S]+\}) as const;/)[1]);
  for (const theme of ['light', 'dark']) {
    const bytes = Buffer.from(media[theme].poster.split(',')[1], 'base64');
    assert.deepEqual(bytes, readFileSync(new URL(`../public/splash-mobile-hq/${theme}-first-frame.webp`, import.meta.url)));
    assert.ok(bytes.length < 80000, 'Retained HQ inline artwork stays bounded');
  }
  const loader = readFileSync(new URL('../src/components/ui/PortalinkSplashLoader.tsx', import.meta.url), 'utf8');
  assert.match(loader, /MOBILE_SPLASH_MEDIA/);
});

function firstPaint({ shared = false, mobile = true, appearance = 'light', installed = false, mediaQueryAvailable = true } = {}) {
  let plays = 0, pauses = 0, loads = 0, listeners = 0;
  const video = { parentElement: { dataset: {}, style: { setProperty() {} } }, dataset: { mobileSrc: '/portalink-splash-mobile.mp4?v=9c1a9457' },
    removeAttribute(name) { this.removedAttribute = name; },
    play() { plays++; }, pause() { pauses++; }, load() { loads++; }, addEventListener() { listeners++; } };
  const art = () => ({ dataset: { lightSrc: '/desktop-splash/poster-light.webp', darkSrc: '/desktop-splash/poster-dark.webp' } });
  const desktopPoster = art(), mobilePoster = art();
  const document = { documentElement: { dataset: { appearance }, hasAttribute: name => name === 'data-shared-view' ? shared : name === 'data-installed-home-launch' ? installed : false },
    getElementById: id => id === 'portalink-preboot-video' ? video : id === 'portalink-desktop-preboot-poster' ? desktopPoster : id === 'portalink-mobile-preboot-poster' ? mobilePoster : null };
  const window = mediaQueryAvailable ? { matchMedia: query => ({ matches: query === '(max-width: 639px)' && mobile }) } : {};
  vm.runInNewContext(html.match(/<script data-portalink-early-video>([\s\S]*?)<\/script>/)[1], { document, window });
  return { video, desktopPoster, mobilePoster, plays, pauses, loads, listeners };
}

test('MOBILE and WEB first paint request only their selected theme poster and never the old startup clip', () => {
  for (const mobile of [true, false]) for (const appearance of ['light', 'dark']) {
    const f = firstPaint({ mobile, appearance });
    assert.equal((mobile ? f.mobilePoster : f.desktopPoster).src, `/desktop-splash/poster-${appearance}.webp`);
    assert.equal((mobile ? f.desktopPoster : f.mobilePoster).src, undefined, 'The opposite presentation does not request artwork');
    assert.equal(f.video.src, undefined); assert.equal(f.video.removedAttribute, 'autoplay');
    assert.equal(f.plays, 0); assert.equal(f.pauses, 1); assert.equal(f.loads, 0); assert.equal(f.listeners, 0);
  }
});

test('public entries retain their own loading owner and an obsolete installed marker cannot start the old main animation', () => {
  for (const mobile of [true, false]) {
    const shared = firstPaint({ mobile, shared: true });
    assert.equal(shared.mobilePoster.src, undefined); assert.equal(shared.desktopPoster.src, undefined);
    assert.equal(shared.video.src, undefined); assert.equal(shared.plays, 0);
  }
  const installed = firstPaint({ installed: true, appearance: 'dark' });
  assert.equal(installed.mobilePoster.src, '/desktop-splash/poster-dark.webp');
  assert.equal(installed.video.src, undefined); assert.equal(installed.loads, 0);
  assert.doesNotMatch(html, /<script[^>]+src="\/portalink-mobile-launch\.js/);
});

test('first paint remains safe without matchMedia and its phone geometry matches the responsive runtime stage', () => {
  const f = firstPaint({ mediaQueryAvailable: false });
  assert.equal(f.desktopPoster.src, '/desktop-splash/poster-light.webp'); assert.equal(f.video.src, undefined);
  const compact = text => text.replace(/\s+/g, '');
  const width = 'width:min(calc(100vw-76px),344px,calc(86svh*.676))';
  assert.ok(compact(html).includes(width));
  assert.ok(compact(readFileSync(new URL('../src/components/ui/mobile-startup-splash.css', import.meta.url), 'utf8')).includes(width));
  assert.match(html, /@media \(max-width: 639px\)/);
});

function bootFixture({ shared = false } = {}) {
  const windowEvents = new Map(), documentEvents = new Map(), timers = new Map();
  let reloads = 0;
  const node = tag => ({ tagName: tag.toUpperCase(), children: [], attributes: new Map(), append(...children) { this.children.push(...children); children.forEach(child => { child.parent = this; }); }, setAttribute(name, value) { this.attributes.set(name, value); }, remove() { this.parent.children = this.parent.children.filter(child => child !== this); } });
  const preboot = node('div'), art = node('img'); preboot.id = 'portalink-preboot'; preboot.append(art);
  const document = {
    documentElement: { dataset: {}, hasAttribute: () => shared },
    getElementById: id => id === preboot.id ? preboot : preboot.children.find(child => child.id === id),
    createElement: node, querySelector: () => preboot.children.find(child => child.attributes.has('data-portalink-boot-status')),
    addEventListener: (name, callback) => documentEvents.set(name, callback), removeEventListener: name => documentEvents.delete(name),
  };
  const window = { location: { href: 'https://portalink.example/', origin: 'https://portalink.example', reload: () => reloads++ },
    addEventListener: (name, callback) => windowEvents.set(name, callback), removeEventListener: name => windowEvents.delete(name),
    setTimeout: (callback, delay) => { timers.set(1, { callback, delay }); return 1; }, clearTimeout: id => timers.delete(id) };
  const script = html.match(/<script data-portalink-boot-watchdog>([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(script, { document, window, URL });
  return { art, preboot, document, timers, windowEvents, get status() { return document.getElementById('portalink-preboot-status'); }, get reloads() { return reloads; } };
}

test('entry-module failure or a never-settling request retains artwork and offers recovery before app code runs', () => {
  for (const timeout of [false, true]) {
    const f = bootFixture();
    if (timeout) { assert.equal(f.timers.get(1).delay, 12000); f.timers.get(1).callback(); }
    else f.windowEvents.get('error')({ target: { tagName: 'SCRIPT', type: 'module', src: '/assets/main.js' } });
    assert.equal(f.preboot.children[0], f.art);
    assert.equal(f.status.attributes.get('role'), 'alert');
    f.status.children[1].onclick(); assert.equal(f.reloads, 1);
  }
});

test('real entry readiness hands recovery ownership to CSS without changing public-link behavior', () => {
  const f = bootFixture(); f.timers.get(1).callback(); assert.ok(f.status);
  f.document.documentElement.dataset.portalinkEntryReady = 'true';
  f.windowEvents.get('portalink:main-entry-ready')();
  assert.equal(f.status, undefined); assert.equal(f.preboot.children[0], f.art); assert.equal(f.timers.size, 0); assert.equal(f.windowEvents.size, 0);
  const publicEntry = bootFixture({ shared: true }); publicEntry.timers.get(1).callback(); assert.equal(publicEntry.status, undefined);
  const external = bootFixture(); external.windowEvents.get('error')({ target: { tagName: 'SCRIPT', type: 'module', src: 'https://external.example/script.js' } }); assert.equal(external.status, undefined);
});
