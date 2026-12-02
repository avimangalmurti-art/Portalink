import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const media = sourceModule('src/components/ui/mobileSplashMedia.ts');
const forbidden = () => assert.fail('Static startup artwork must not start a clock, browser task or React lifecycle');
const react = new Proxy(React, { get: (target, name) => /^use[A-Z]/.test(String(name)) ? forbidden : target[name] });
const { StartupArtwork } = sourceModule('src/components/ui/StartupArtwork.tsx', {
  react, './mobileSplashMedia': media,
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
