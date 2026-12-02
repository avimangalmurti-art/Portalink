import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const poster = readFileSync(new URL('../src/components/ui/splashPoster.ts', import.meta.url), 'utf8').match(/SPLASH_POSTER_DATA_URL = '([^']+)'/)[1];

test('main startup shows the approved static frame while keeping timed audience media unselected', () => {
  const preboot = html.slice(html.indexOf('id="portalink-preboot"'), html.indexOf('<script type="module" src="/src/index.tsx"'));
  assert.ok(preboot.includes(`src="${poster}"`));
  assert.doesNotMatch(preboot, /<video[^>]*\ssrc=/, 'No old video request is issued while parsing startup');
  assert.match(preboot, /id="portalink-mobile-preboot-poster"[^>]*data-light-src="\/desktop-splash\/poster-light\.webp"[^>]*data-dark-src="\/desktop-splash\/poster-dark\.webp"/);
  assert.match(preboot, /class="portalink-mobile-preboot-wordmark"><span>Portalink<\/span><span>Networks<\/span>/);
  assert.match(preboot, /id="portalink-desktop-preboot-poster"/);
  const bytes = Buffer.from(poster.split(',')[1], 'base64');
  assert.deepEqual(bytes, readFileSync(new URL('../public/portalink-splash-first-frame.webp', import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 8), 'e2c3390a', 'Original WEB/account fallback artwork stays unchanged');
  assert.match(preboot, /^id="portalink-preboot" data-startup-selecting\b/);
  const neutralRule = html.match(/html:root #portalink-preboot\[data-startup-selecting\][\s\S]*?\{[^}]*\}/)[0];
  for (const kind of ['portalink-preboot-media', 'portalink-mobile-preboot', 'portalink-desktop-preboot']) assert.ok(neutralRule.includes(kind));
  assert.match(neutralRule, /display:\s*none/);
  const staticArtwork = preboot.match(/<div class="portalink-startup-artwork"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(staticArtwork, 'Pre-React startup has real inline artwork while the audience is unresolved');
  const media = JSON.parse(readFileSync(new URL('../src/components/ui/mobileSplashMedia.ts', import.meta.url), 'utf8').match(/MOBILE_SPLASH_MEDIA = (\{[\s\S]+\}) as const;/)[1]);
  for (const theme of ['light', 'dark']) {
    const image = staticArtwork.match(new RegExp(`<img[^>]*data-startup-theme="${theme}"[^>]*>`))?.[0];
    assert.ok(image?.includes(`src="${media[theme].poster}"`), `${theme} startup uses the exact HQ inline first frame`);
    assert.match(image, /width="1152" height="1704"/);
  }
  assert.doesNotMatch(staticArtwork, /<video|<audio|Opening Portalink|Opening shared content/);
  assert.doesNotMatch(html, /::after\s*\{[^}]*content:\s*['"]Opening (?:Portalink|shared content)/);
  const loader = readFileSync(new URL('../src/components/ui/PortalinkSplashLoader.tsx', import.meta.url), 'utf8');
  assert.match(loader, /MOBILE_SPLASH_MEDIA/);
  assert.doesNotMatch(loader, /\/portalink-splash-mobile\.mp4|\/portalink-welcome-loop\.webp/, 'Both account layouts use the HQ media rather than the retained legacy files.');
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

function firstPaint({ shared = false, mobile = true, appearance = 'light', installed = false, mediaQueryAvailable = true,
  path = shared ? '/share/creator' : '/', search = '', hash = '' } = {}) {
  let plays = 0, pauses = 0, loads = 0, listeners = 0;
  const properties = new Map(), attributes = new Set(), preloads = [];
  const picture = { dataset: {}, style: { setProperty: (name, value) => properties.set(name, value) } };
  const video = { parentElement: picture, dataset: { mobileSrc: '/portalink-splash-mobile.mp4?v=9c1a9457' },
    removeAttribute(name) { this.removedAttribute = name; },
    play() { plays++; }, pause() { pauses++; }, load() { loads++; }, addEventListener() { listeners++; } };
  const art = () => ({ dataset: { lightSrc: '/desktop-splash/poster-light.webp', darkSrc: '/desktop-splash/poster-dark.webp' },
    getAttribute(name) { return name === 'data-dark-src' ? this.dataset.darkSrc : this.dataset.lightSrc; } });
  const desktopPoster = art(), mobilePoster = art();
  const document = { documentElement: { dataset: { appearance }, style: {},
    toggleAttribute(name, enabled) { if (enabled) attributes.add(name); else attributes.delete(name); }, hasAttribute: name => attributes.has(name) },
    head: { appendChild: node => preloads.push(node) }, createElement: tagName => ({ tagName }), querySelectorAll: () => [],
    getElementById: id => id === 'portalink-preboot-video' ? video : id === 'portalink-desktop-preboot-poster' ? desktopPoster : id === 'portalink-mobile-preboot-poster' ? mobilePoster : null };
  const window = { navigator: { standalone: installed }, location: { pathname: path, search, hash }, localStorage: { getItem: () => appearance },
    ...(mediaQueryAvailable ? { matchMedia: query => ({ matches: query === '(max-width: 639px)' && mobile }) } : {}) };
  const classification = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].find(match => match[1].includes("root.toggleAttribute('data-shared-view'"));
  assert.ok(classification, 'First-paint entry classification must exist before artwork selection');
  vm.runInNewContext(classification[1], { document, window, URLSearchParams });
  vm.runInNewContext(html.match(/<script data-portalink-early-video>([\s\S]*?)<\/script>/)[1], { document, window });
  return { video, picture, properties, attributes, preloads, desktopPoster, mobilePoster, plays, pauses, loads, listeners };
}

test('ordinary MOBILE first paint immediately selects PN while WEB preserves neutral audience selection', () => {
  for (const mobile of [true, false]) for (const appearance of ['light', 'dark']) {
    const f = firstPaint({ mobile, appearance });
    assert.equal(f.mobilePoster.src, mobile ? `/desktop-splash/poster-${appearance}.webp` : undefined); assert.equal(f.desktopPoster.src, undefined);
    assert.deepEqual(f.preloads.map(node => node.href), mobile ? [`/desktop-splash/atlas-${appearance}.webp`] : []);
    assert.equal(f.video.dataset.portalinkPresentation, mobile ? 'mobile' : 'web');
    assert.equal(f.picture.dataset.portalinkPresentation, mobile ? 'mobile' : 'web');
    assert.equal(f.video.width, mobile ? 1152 : 512); assert.equal(f.video.height, mobile ? 1704 : 720);
    assert.equal(f.properties.get('--portalink-media-ratio'), String(f.video.width / f.video.height));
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
  assert.equal(installed.mobilePoster.src, '/desktop-splash/poster-dark.webp'); assert.equal(installed.desktopPoster.src, undefined);
  assert.equal(installed.video.src, undefined); assert.equal(installed.loads, 0);
  assert.equal(installed.plays, 0); assert.equal(installed.video.dataset.portalinkPresentation, 'mobile');
  assert.doesNotMatch(html, /<script[^>]+src="\/portalink-mobile-launch\.js/);
});

test('explicit invitation, public, Settings and authentication entries retain their original first-paint owner', () => {
  for (const options of [{ search: '?welcome=1' }, { shared: true }, { path: '/settings' }, { path: '/appearance' },
    { search: '?code=callback' }, { hash: '#type=recovery' }, { hash: '#access_token=callback' }]) {
    const f = firstPaint(options);
    assert.equal(f.attributes.has('data-mobile-platform-launch'), false, JSON.stringify(options));
    assert.equal(f.mobilePoster.src, undefined); assert.equal(f.desktopPoster.src, undefined);
    assert.equal(f.preloads.length, 0); assert.equal(f.video.src, undefined); assert.equal(f.plays, 0);
  }
  for (const path of ['/', '/messages', '/p/creator/c/work/project']) {
    const f = firstPaint({ path }); assert.equal(f.attributes.has('data-mobile-platform-launch'), true);
    assert.equal(f.mobilePoster.src, '/desktop-splash/poster-light.webp');
  }
});

test('first paint remains safe without matchMedia and its phone geometry matches the responsive runtime stage', () => {
  const f = firstPaint({ mediaQueryAvailable: false });
  assert.equal(f.desktopPoster.src, undefined); assert.equal(f.mobilePoster.src, undefined); assert.equal(f.video.src, undefined);
  assert.equal(f.video.width, 512); assert.equal(f.video.height, 720); assert.equal(f.plays, 0);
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
