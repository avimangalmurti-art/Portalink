import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { sourceModule } from './helpers/source-module.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const poster = readFileSync(new URL('../src/components/ui/splashPoster.ts', import.meta.url), 'utf8').match(/SPLASH_POSTER_DATA_URL = '([^']+)'/)[1];
const { MOBILE_STARTUP_POSTER: mobilePoster, MOBILE_STARTUP_POSTER_WIDTH: mobileWidth,
  MOBILE_STARTUP_POSTER_HEIGHT: mobileHeight } = sourceModule('src/components/ui/mobileStartupPoster.ts');
const prebootMobileArtwork = () => html.match(/<div class="portalink-mobile-preboot"[^>]*>([\s\S]*?)<\/div>/)?.[1];
const assertPreloads = (fixture, theme, expected) => {
  assert.deepEqual(fixture.preloads.map(node => [node.rel, node.as, node.href, node.fetchPriority]), expected
    ? [['preload', 'image', `/desktop-splash/atlas-${theme}.webp`, 'low'], ['preload', 'image', `/desktop-splash/globe-${theme}.svg`, 'low']]
    : []);
};

test('main startup retains explicit-account static artwork while ordinary WEB and MOBILE select no branded heading', () => {
  const preboot = html.slice(html.indexOf('id="portalink-preboot"'), html.indexOf('<script type="module" src="/src/index.tsx"'));
  assert.ok(preboot.includes(`src="${poster}"`));
  assert.doesNotMatch(preboot, /<video[^>]*\ssrc=/, 'No old video request is issued while parsing startup');
  const mobileArtwork = prebootMobileArtwork();
  assert.ok(mobileArtwork, 'MOBILE first paint contains a real common figure before any application script runs');
  assert.doesNotMatch(mobileArtwork, /<h1|wordmark/);
  assert.equal(mobileArtwork.replace(/<[^>]*>/g, '').trim(), '', 'The common MOBILE figure has no visible heading');
  for (const theme of ['light', 'dark']) {
    const image = mobileArtwork.match(new RegExp(`<img[^>]*data-mobile-startup-theme="${theme}"[^>]*>`))?.[0];
    assert.ok(image?.includes(`src="${mobilePoster[theme]}"`));
    assert.match(image, /width="576" height="852"/);
  }
  assert.doesNotMatch(html, /<link\b[^>]*href="\/desktop-splash\/atlas-[^"]+"/, 'The head must not preload a speculative PN atlas');
  assert.doesNotMatch(preboot, /class="portalink-mobile-preboot-wordmark"/);
  assert.doesNotMatch(preboot, /class="portalink-desktop-preboot-wordmark"|<h1/);
  assert.match(preboot, /id="portalink-desktop-preboot-poster"/);
  const bytes = Buffer.from(poster.split(',')[1], 'base64');
  assert.deepEqual(bytes, readFileSync(new URL('../public/portalink-splash-first-frame.webp', import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 8), 'e2c3390a', 'Original WEB/account fallback artwork stays unchanged');
  assert.match(preboot, /^id="portalink-preboot" data-startup-selecting\b/);
  const neutralRule = html.match(/html:root #portalink-preboot\[data-startup-selecting\][\s\S]*?\{[^}]*\}/)[0];
  for (const kind of ['portalink-preboot-media', 'portalink-mobile-preboot', 'portalink-desktop-preboot']) assert.ok(neutralRule.includes(kind));
  assert.match(neutralRule, /display:\s*none/);
  const staticArtwork = preboot.match(/<div class="portalink-startup-artwork"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(staticArtwork, 'WEB and explicit-account startup retain their real inline artwork');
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

test('the inline MOBILE figure preserves the original unbranded poster bytes and canvas proportions in both themes', () => {
  assert.equal(mobileWidth, 576); assert.equal(mobileHeight, 852);
  const artwork = prebootMobileArtwork();
  assert.equal((artwork.match(/<img\b/g) ?? []).length, 2);
  for (const theme of ['light', 'dark']) {
    const image = artwork.match(new RegExp(`<img[^>]*data-mobile-startup-theme="${theme}"[^>]*>`))?.[0];
    const inline = image?.match(/\ssrc="([^"]+)"/)?.[1];
    assert.ok(inline === mobilePoster[theme], `${theme} HTML and React share the same inline figure`);
    assert.match(inline, /^data:image\/webp;base64,/);
    assert.deepEqual(Buffer.from(inline.split(',')[1], 'base64'), readFileSync(new URL(`../public/desktop-splash/poster-${theme}.webp`, import.meta.url)));
    assert.match(image, /decoding="sync"/);
  }
  const themeRules = html.slice(0, html.indexOf('</style>'));
  assert.match(themeRules, /data-mobile-startup-theme=['"]dark['"]/);
  assert.match(themeRules, /data-mobile-startup-theme=['"]light['"]/);
  assert.match(themeRules, /html[^{}]*\[data-appearance=['"]dark['"]\][^{}]*\[data-mobile-startup-theme=['"]dark['"]\][^{}]*\{[^}]*display:\s*block/);
  assert.match(themeRules, /\[data-mobile-startup-theme=['"]dark['"]\][^{}]*\{[^}]*display:\s*none/);
});

function firstPaint({ shared = false, mobile = true, appearance = 'light', installed = false, mediaQueryAvailable = true,
  path = shared ? '/share/creator' : '/', search = '', hash = '', posterCached = false } = {}) {
  let plays = 0, pauses = 0, loads = 0, listeners = 0;
  const properties = new Map(), attributes = new Set(), preloads = [];
  const picture = { dataset: {}, style: { setProperty: (name, value) => properties.set(name, value) } };
  const video = { parentElement: picture, dataset: { mobileSrc: '/portalink-splash-mobile.mp4?v=9c1a9457' },
    removeAttribute(name) { this.removedAttribute = name; },
    play() { plays++; }, pause() { pauses++; }, load() { loads++; }, addEventListener() { listeners++; } };
  const art = () => {
    const handlers = new Map(), stage = { dataset: {} };
    let source;
    return { dataset: { lightSrc: '/desktop-splash/poster-light.webp', darkSrc: '/desktop-splash/poster-dark.webp' },
      parentElement: stage, complete: posterCached, naturalWidth: posterCached ? 576 : 0, handlers, sourceHadHandlers: false,
      get src() { return source; },
      set src(value) {
        source = value;
        this.sourceHadHandlers = handlers.has('load') && handlers.has('error');
        if (posterCached) { this.complete = true; this.naturalWidth = 576; }
      },
      getAttribute(name) { return name === 'src' ? source : name === 'data-dark-src' ? this.dataset.darkSrc : this.dataset.lightSrc; },
      addEventListener(name, callback) { handlers.set(name, callback); },
      removeEventListener(name, callback) { if (handlers.get(name) === callback) handlers.delete(name); },
      emit(name) { handlers.get(name)?.(); },
    };
  };
  const desktopPoster = art(), mobilePoster = art();
  let activeMobilePoster = mobilePoster;
  const document = { documentElement: { dataset: { appearance }, style: {},
    toggleAttribute(name, enabled) { if (enabled) attributes.add(name); else attributes.delete(name); }, hasAttribute: name => attributes.has(name) },
    head: { appendChild: node => preloads.push(node) }, createElement: tagName => ({ tagName }), querySelectorAll: () => [],
    getElementById: id => id === 'portalink-preboot-video' ? video : id === 'portalink-desktop-preboot-poster' ? desktopPoster : id === 'portalink-mobile-preboot-poster' ? activeMobilePoster : null };
  const window = { navigator: { standalone: installed }, location: { pathname: path, search, hash }, localStorage: { getItem: () => appearance },
    ...(mediaQueryAvailable ? { matchMedia: query => ({ matches: query === '(max-width: 639px)' && mobile }) } : {}) };
  const classification = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].find(match => match[1].includes("root.toggleAttribute('data-shared-view'"));
  assert.ok(classification, 'First-paint entry classification must exist before artwork selection');
  vm.runInNewContext(classification[1], { document, window, URLSearchParams });
  vm.runInNewContext(html.match(/<script data-portalink-early-video>([\s\S]*?)<\/script>/)[1], { document, window });
  return { video, picture, properties, attributes, preloads, desktopPoster, mobilePoster, plays, pauses, loads, listeners,
    replacePoster() { activeMobilePoster = art(); return activeMobilePoster; },
    detachPoster() { activeMobilePoster = null; mobilePoster.parentElement = null; },
  };
}

test('ordinary WEB and MOBILE warm only the common figure animation images without starting audience media', () => {
  for (const mobile of [true, false]) for (const appearance of ['light', 'dark']) {
    const f = firstPaint({ mobile, appearance });
    assert.equal(f.mobilePoster.src, undefined); assert.equal(f.desktopPoster.src, undefined);
    assertPreloads(f, appearance, true);
    assert.equal(f.mobilePoster.handlers.size, 0);
    assert.equal(f.video.dataset.portalinkPresentation, mobile ? 'mobile' : 'web');
    assert.equal(f.picture.dataset.portalinkPresentation, mobile ? 'mobile' : 'web');
    assert.equal(f.video.width, mobile ? 1152 : 512); assert.equal(f.video.height, mobile ? 1704 : 720);
    assert.equal(f.properties.get('--portalink-media-ratio'), String(f.video.width / f.video.height));
    assert.equal(f.video.src, undefined); assert.equal(f.video.removedAttribute, 'autoplay');
    assert.equal(f.plays, 0); assert.equal(f.pauses, 1); assert.equal(f.loads, 0); assert.equal(f.listeners, 0);
  }
});

test('normal MOBILE preboot shows the unbranded figure immediately without waiting for Auth, an artwork event or React', () => {
  const hiddenArtwork = html.match(/html\[data-mobile-platform-launch\] #portalink-preboot\[data-startup-selecting\] > \.portalink-startup-artwork \{[^}]*\}/)?.[0];
  assert.match(hiddenArtwork, /display:\s*none/);
  const scopedRule = html.match(/html\[data-mobile-platform-launch\] #portalink-preboot\[data-startup-selecting\] \.portalink-mobile-preboot \{[^}]*\}/)?.[0];
  assert.match(scopedRule, /display:\s*block/);
  assert.doesNotMatch(scopedRule, /visibility:\s*hidden/);
  assert.doesNotMatch(html, /\.portalink-mobile-preboot\[data-art-ready=/, 'Figure visibility cannot depend on network lifecycle callbacks');
  for (const appearance of ['light', 'dark']) {
    const f = firstPaint({ appearance }), stage = f.mobilePoster.parentElement;
    assert.equal(f.attributes.has('data-mobile-platform-launch'), true);
    assert.equal(f.mobilePoster.sourceHadHandlers, false, 'The real figure is inline instead of selected by an asset callback');
    assert.equal(stage.dataset.artReady, undefined);
    f.mobilePoster.complete = true; f.mobilePoster.naturalWidth = 576; f.mobilePoster.emit('load');
    assert.equal(stage.dataset.artReady, undefined, 'A cached artwork event cannot select the guest or workspace family');
    assert.equal(f.mobilePoster.src, undefined); assert.equal(f.mobilePoster.handlers.size, 0);
    assertPreloads(f, appearance, true);
    assert.equal(f.video.src, undefined); assert.equal(f.plays, 0);
  }
});

test('a cached obsolete MOBILE PN poster cannot replace the common inline figure before audience selection', () => {
  for (const appearance of ['light', 'dark']) {
    const f = firstPaint({ appearance, posterCached: true });
    assert.equal(f.mobilePoster.complete, true); assert.equal(f.mobilePoster.naturalWidth, 576);
    assert.equal(f.mobilePoster.sourceHadHandlers, false);
    assert.equal(f.mobilePoster.src, undefined); assertPreloads(f, appearance, true);
    assert.equal(f.mobilePoster.parentElement.dataset.artReady, undefined);
    assert.equal(f.mobilePoster.handlers.size, 0);
  }
});

test('failed, replaced or detached obsolete MOBILE image nodes cannot select an audience or replace the inline figure', () => {
  const failed = firstPaint(), failedStage = failed.mobilePoster.parentElement;
  assert.equal(failed.mobilePoster.handlers.size, 0, 'No speculative poster lifecycle owns this opening');
  failed.mobilePoster.complete = true; failed.mobilePoster.emit('error');
  assert.equal(failedStage.dataset.artReady, undefined); assert.equal(failed.mobilePoster.handlers.size, 0);
  failed.mobilePoster.naturalWidth = 576; failed.mobilePoster.emit('load');
  assert.equal(failedStage.dataset.artReady, undefined, 'A failed poster cannot later claim readiness');
  assertPreloads(failed, 'light', true); assert.equal(failed.mobilePoster.src, undefined);
  for (const change of ['replace', 'detach']) {
    const f = firstPaint(), stage = f.mobilePoster.parentElement;
    let replacement;
    if (change === 'replace') replacement = f.replacePoster();
    else f.detachPoster();
    f.mobilePoster.complete = true; f.mobilePoster.naturalWidth = 576; f.mobilePoster.emit('load');
    assert.equal(stage.dataset.artReady, undefined, `${change} retires this poster's visibility authority`);
    if (replacement) assert.equal(replacement.parentElement.dataset.artReady, undefined);
  }
});

test('public entries retain their own loading owner and an obsolete installed marker cannot start the old main animation', () => {
  for (const mobile of [true, false]) {
    const shared = firstPaint({ mobile, shared: true });
    assert.equal(shared.mobilePoster.src, undefined); assert.equal(shared.desktopPoster.src, undefined);
    assert.equal(shared.video.src, undefined); assert.equal(shared.plays, 0);
    assertPreloads(shared, 'light', false);
  }
  const installed = firstPaint({ installed: true, appearance: 'dark' });
  assert.equal(installed.mobilePoster.src, undefined); assert.equal(installed.desktopPoster.src, undefined); assertPreloads(installed, 'dark', true);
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
    assert.equal(f.mobilePoster.src, undefined); assertPreloads(f, 'light', true);
  }
});

test('first paint remains safe without matchMedia and its phone geometry matches the unchanged responsive stage', () => {
  const f = firstPaint({ mediaQueryAvailable: false });
  assert.equal(f.desktopPoster.src, undefined); assert.equal(f.mobilePoster.src, undefined); assert.equal(f.video.src, undefined);
  assertPreloads(f, 'light', true);
  assert.equal(f.video.width, 512); assert.equal(f.video.height, 720); assert.equal(f.plays, 0);
  const compact = text => text.replace(/\s+/g, '');
  const width = 'width:min(calc(100vw-76px),344px,calc(86svh*.676))';
  assert.ok(compact(html).includes(width));
  assert.ok(compact(readFileSync(new URL('../src/components/ui/mobile-startup-splash.css', import.meta.url), 'utf8')).includes(width));
  assert.match(html, /@media \(max-width: 639px\)/);
});

test('MOBILE first paint centers the visible person and shares its exact translation with the React placeholder', () => {
  const transform = 'translate(1.4756944444%, -22.4765258216%)';
  const mobileRule = html.match(/#portalink-preboot \.portalink-mobile-preboot\s*\{([^}]*)\}/)?.[1];
  const placeholderRule = html.match(/\.portalink-startup-poster\[data-mobile-startup-pending\] > \.portalink-startup-artwork\s*\{([^}]*)\}/)?.[1];
  const desktopRule = html.match(/#portalink-preboot \.portalink-desktop-preboot\s*\{([^}]*)\}/)?.[1];
  assert.ok(mobileRule); assert.ok(placeholderRule); assert.ok(desktopRule);
  assert.equal(mobileRule.match(/transform:\s*([^;]+);/)?.[1], transform);
  assert.equal(placeholderRule.match(/transform:\s*([^;]+);/)?.[1], transform);
  assert.doesNotMatch(desktopRule, /transform:/, 'The retained obsolete desktop container cannot change MOBILE geometry');
  const genericRule = html.match(/(?:^|\n)\s*\.portalink-startup-artwork\s*\{([^}]*)\}/)?.[1];
  assert.ok(genericRule); assert.doesNotMatch(genericRule, /transform:/, 'Default HQ guest/public artwork is not shifted');
  const [dx, dy] = transform.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const paintedCenter = { x: (142 + 417) / 2, y: (452 + 783) / 2 };
  assert.ok(Math.abs(paintedCenter.x + mobileWidth * dx / 100 - mobileWidth / 2) < 1e-9);
  assert.ok(Math.abs(paintedCenter.y + mobileHeight * dy / 100 - mobileHeight / 2) < 1e-9,
    'The translated visible figure, rather than the empty title area, is centered at every responsive scale');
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


test('ordinary WEB first paint uses the inline person immediately and matches the runtime desktop stage', () => {
  const hidden = html.match(/html:root\[data-web-platform-launch\] #portalink-preboot\[data-startup-selecting\] > \.portalink-startup-artwork\s*\{([^}]*)\}/)?.[1];
  const visible = html.match(/html:root\[data-web-platform-launch\] #portalink-preboot\[data-startup-selecting\] \.portalink-mobile-preboot\s*\{([^}]*)\}/)?.[1];
  const placeholder = html.match(/\.portalink-startup-poster\[data-web-startup-pending\] > \.portalink-startup-artwork\s*\{([^}]*)\}/)?.[1];
  assert.match(hidden, /display:\s*none/);
  assert.match(visible, /display:\s*block/);
  assert.ok(placeholder);
  const transform = 'translate(1.4756944444%, -22.4765258216%)';
  const runtime = readFileSync(new URL('../src/components/ui/desktop-startup-splash.css', import.meta.url), 'utf8');
  for (const css of [visible, placeholder, runtime]) {
    assert.ok(css.replace(/\s+/g, '').includes(transform.replace(/\s+/g, '')), 'HTML, React placeholder and desktop motion share the visible-person center');
  }
  for (const appearance of ['light', 'dark']) {
    const f = firstPaint({ mobile: false, appearance });
    assert.equal(f.attributes.has('data-web-platform-launch'), true);
    assert.equal(f.attributes.has('data-mobile-platform-launch'), false);
    assert.equal(f.mobilePoster.src, undefined); assert.equal(f.desktopPoster.src, undefined);
    assertPreloads(f, appearance, true);
    assert.equal(f.plays, 0); assert.equal(f.loads, 0);
  }
});

test('WEB public, Settings and authentication entries keep their own first-paint owner', () => {
  for (const options of [{ shared: true }, { path: '/settings' }, { path: '/appearance' },
    { search: '?code=callback' }, { hash: '#type=recovery' }, { hash: '#access_token=callback' }]) {
    const f = firstPaint({ mobile: false, ...options });
    assert.equal(f.attributes.has('data-web-platform-launch'), false, JSON.stringify(options));
    assert.equal(f.attributes.has('data-mobile-platform-launch'), false);
    assertPreloads(f, 'light', false);
    assert.equal(f.video.src, undefined); assert.equal(f.plays, 0);
  }
});
