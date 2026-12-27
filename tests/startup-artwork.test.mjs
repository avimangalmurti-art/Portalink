import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const media = sourceModule('src/components/ui/mobileSplashMedia.ts');
const mobilePoster = sourceModule('src/components/ui/mobileStartupPoster.ts');
const forbidden = () => assert.fail('Static startup artwork must not start a clock, browser task or React lifecycle');
const react = new Proxy(React, { get: (target, name) => /^use[A-Z]/.test(String(name)) ? forbidden : target[name] });
const { StartupArtwork } = sourceModule('src/components/ui/StartupArtwork.tsx', {
  react, './mobileSplashMedia': media, './mobileStartupPoster': mobilePoster,
}, { setTimeout: forbidden, setInterval: forbidden, requestAnimationFrame: forbidden,
  window: new Proxy({}, { get: forbidden }), document: new Proxy({}, { get: forbidden }),
});
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];

test('static startup artwork is accessible, inline and clock-free on MOBILE and WEB', () => {
  for (const presentation of ['mobile', 'web', 'mobile']) {
    const tree = StartupArtwork({ presentation });
    assert.equal(tree.props['data-presentation'], presentation);
    assert.equal(tree.props.role, 'status'); assert.equal(tree.props['aria-label'], 'Portalink is loading');
    assert.equal(tree.props.onComplete, undefined);
    assert.equal(tree.props.children.props['aria-hidden'], 'true');
    const rendered = nodes(tree), images = rendered.filter(node => node.type === 'img');
    assert.equal(images.length, 2);
    for (const theme of ['light', 'dark']) {
      const image = images.find(node => node.props['data-startup-theme'] === theme);
      assert.equal(image.props.src, media.MOBILE_SPLASH_MEDIA[theme].poster);
      assert.match(image.props.src, /^data:image\/webp;base64,/);
      assert.equal(image.props.width, media.MOBILE_SPLASH_WIDTH); assert.equal(image.props.height, media.MOBILE_SPLASH_HEIGHT);
      assert.equal(image.props.alt, '');
    }
    assert.equal(rendered.some(node => ['video', 'audio', 'button', 'input'].includes(node.type)), false);
    assert.deepEqual(rendered.flatMap(node => React.Children.toArray(node.props.children).filter(child => typeof child === 'string')), [],
      'The loading status is announced without the removed intermediate visible copy');
  }
});

test('MOBILE audience selection renders only the common inline figure without clocks, headings or family selection', () => {
  const tree = StartupArtwork({ presentation: 'mobile', personOnly: true });
  assert.equal(tree.props['data-presentation'], 'mobile');
  assert.notEqual(tree.props['data-mobile-startup-pending'], undefined);
  assert.equal(tree.props.role, 'status'); assert.equal(tree.props['aria-label'], 'Portalink is loading');
  const rendered = nodes(tree), images = rendered.filter(node => node.type === 'img');
  assert.equal(images.length, 2);
  for (const theme of ['light', 'dark']) {
    const image = images.find(node => node.props['data-mobile-startup-theme'] === theme);
    assert.ok(image); assert.ok(image.props.src === mobilePoster.MOBILE_STARTUP_POSTER[theme]);
    assert.match(image.props.src, /^data:image\/webp;base64,/);
    assert.equal(image.props.width, 576); assert.equal(image.props.height, 852);
    assert.equal(image.props.width, mobilePoster.MOBILE_STARTUP_POSTER_WIDTH);
    assert.equal(image.props.height, mobilePoster.MOBILE_STARTUP_POSTER_HEIGHT);
    assert.equal(image.props.alt, ''); assert.equal(image.props.decoding, 'sync');
    assert.equal(image.props['data-startup-theme'], undefined, 'The figure does not enter the HQ Hello World artwork family');
  }
  assert.equal(rendered.some(node => ['h1', 'video', 'audio', 'button', 'input'].includes(node.type)), false);
  assert.deepEqual(rendered.flatMap(node => React.Children.toArray(node.props.children).filter(child => typeof child === 'string')), []);
});

test('default WEB and MOBILE shared/account loading keep their Hello World artwork', () => {
  for (const options of [{ presentation: 'web' }, { presentation: 'mobile' }]) {
    const tree = StartupArtwork(options), images = nodes(tree).filter(node => node.type === 'img');
    assert.equal(tree.props['data-mobile-startup-pending'], undefined);
    assert.equal(images.length, 2);
    for (const theme of ['light', 'dark']) {
      const image = images.find(node => node.props['data-startup-theme'] === theme);
      assert.ok(image); assert.ok(image.props.src === media.MOBILE_SPLASH_MEDIA[theme].poster);
      assert.equal(image.props.width, media.MOBILE_SPLASH_WIDTH); assert.equal(image.props.height, media.MOBILE_SPLASH_HEIGHT);
    }
  }
});

test('the MOBILE personOnly centering and its scope remain unchanged', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const rule = html.match(/\.portalink-startup-poster\[data-mobile-startup-pending\] > \.portalink-startup-artwork\s*\{([^}]*)\}/);
  assert.ok(rule, 'The adjustment belongs to the unbranded MOBILE loading stage');
  assert.match(rule[1], /transform:\s*translate\(1\.4756944444%,\s*-22\.4765258216%\)/);
  const common = StartupArtwork({ presentation: 'mobile', personOnly: true });
  assert.equal(common.props['data-mobile-startup-pending'], '');
  assert.ok(common.props.className.split(' ').includes('portalink-startup-poster'));
  assert.equal(common.props.children.props.className, 'portalink-startup-artwork');
  for (const options of [{ presentation: 'mobile' }, { presentation: 'web' }, { presentation: 'web', personOnly: true }]) {
    assert.equal(StartupArtwork(options).props['data-mobile-startup-pending'], undefined,
      'Generic HQ/account/public and WEB artwork must not match the figure-only centering rule');
  }
});


test('WEB session selection uses the same text-free inline figure without entering MOBILE styling or starting a clock', () => {
  const tree = StartupArtwork({ presentation: 'web', personOnly: true });
  assert.equal(tree.props['data-presentation'], 'web');
  assert.equal(tree.props['data-web-startup-pending'], '');
  assert.equal(tree.props['data-mobile-startup-pending'], undefined);
  assert.equal(tree.props.role, 'status');
  assert.equal(tree.props['aria-label'], 'Portalink is loading');
  const rendered = nodes(tree), images = rendered.filter(node => node.type === 'img');
  assert.equal(images.length, 2);
  for (const theme of ['light', 'dark']) {
    const image = images.find(node => node.props['data-mobile-startup-theme'] === theme);
    assert.ok(image);
    assert.ok(image.props.src === mobilePoster.MOBILE_STARTUP_POSTER[theme]);
    assert.equal(image.props.width, mobilePoster.MOBILE_STARTUP_POSTER_WIDTH);
    assert.equal(image.props.height, mobilePoster.MOBILE_STARTUP_POSTER_HEIGHT);
    assert.equal(image.props.decoding, 'sync');
    assert.equal(image.props['data-startup-theme'], undefined);
  }
  assert.equal(rendered.some(node => ['h1', 'video', 'audio', 'button', 'input'].includes(node.type)), false);
  assert.deepEqual(rendered.flatMap(node => React.Children.toArray(node.props.children).filter(child => typeof child === 'string')), []);
});
