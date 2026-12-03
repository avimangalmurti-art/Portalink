import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync, crc32 } from 'node:zlib';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const canvas = [255, 255, 255];

function decodePng(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  assert.equal(bytes[24], 8, '8-bit channels');
  assert.ok([2, 6].includes(bytes[25]), 'RGB or RGBA PNG');
  const channels = bytes[25] === 6 ? 4 : 3;
  assert.equal(bytes[28], 0, 'non-interlaced PNG');
  const compressed = [];
  let ended = false;
  for (let offset = 8; offset < bytes.length;) {
    assert.ok(offset + 12 <= bytes.length);
    const length = bytes.readUInt32BE(offset), type = bytes.toString('ascii', offset + 4, offset + 8);
    assert.ok(offset + 12 + length <= bytes.length);
    assert.equal(crc32(bytes.subarray(offset + 4, offset + 8 + length)), bytes.readUInt32BE(offset + 8 + length), `${type} CRC`);
    if (type === 'IDAT') compressed.push(bytes.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
    if (type === 'IEND') { assert.equal(length, 0); assert.equal(offset, bytes.length); ended = true; }
  }
  assert.equal(ended, true);
  assert.ok(compressed.length > 0);
  const filtered = inflateSync(Buffer.concat(compressed)), stride = width * channels;
  assert.equal(filtered.length, (stride + 1) * height);
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = filtered[y * (stride + 1)], source = y * (stride + 1) + 1, row = y * stride;
    assert.ok(filter <= 4, 'valid PNG row filter');
    if (filter === 0) { filtered.copy(pixels, row, source, source + stride); continue; }
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[row + x - channels] : 0, up = y > 0 ? pixels[row + x - stride] : 0, upperLeft = x >= channels && y > 0 ? pixels[row + x - stride - channels] : 0;
      let prediction = 0;
      if (filter === 1) prediction = left;
      else if (filter === 2) prediction = up;
      else if (filter === 3) prediction = Math.floor((left + up) / 2);
      else {
        const estimate = left + up - upperLeft, a = Math.abs(estimate - left), b = Math.abs(estimate - up), c = Math.abs(estimate - upperLeft);
        prediction = a <= b && a <= c ? left : b <= c ? up : upperLeft;
      }
      pixels[row + x] = (filtered[source + x] + prediction) & 255;
    }
  }
  if (channels === 4) {
    let opaque = true;
    for (let offset = 3; offset < pixels.length; offset += 4) if (pixels[offset] !== 255) { opaque = false; break; }
    assert.equal(opaque, true, 'Every launch pixel is opaque');
  }
  return { width, height, pixels, channels };
}
function pixel(image, x, y) {
  const offset = (y * image.width + x) * image.channels;
  return [...image.pixels.subarray(offset, offset + 3)];
}
test('every Apple startup class is an opaque, CRC-valid neutral canvas before Auth chooses its opening', () => {
  const links = [...html.matchAll(/<link rel="apple-touch-startup-image" href="([^"]+)" media="([^"]+)"/g)];
  assert.equal(links.length, 28);
  assert.ok(links.some(([, , media]) => media.includes('device-width: 420px') && media.includes('device-height: 912px') && media.includes('orientation: portrait')));
  const mediaSeen = new Set(), assets = new Set();
  for (const [, href, media] of links) {
    assert.ok(!mediaSeen.has(media)); mediaSeen.add(media);
    const deviceWidth = Number(media.match(/device-width: (\d+)px/)[1]);
    const deviceHeight = Number(media.match(/device-height: (\d+)px/)[1]);
    const ratio = Number(media.match(/device-pixel-ratio: (\d+)/)[1]);
    const landscape = media.includes('orientation: landscape');
    const address = new URL(href, 'https://portalink.test'), filename = address.pathname.split('/').at(-1);
    assets.add(filename);
    const bytes = readFileSync(new URL(`../public${address.pathname}`, import.meta.url));
    const revision = address.searchParams.get('v');
    if (revision) assert.equal(revision, createHash('sha256').update(bytes).digest('hex').slice(0, 12), 'cache revision matches the delivered asset');
    const image = decodePng(bytes), { width, height } = image;
    assert.equal(width, (landscape ? deviceHeight : deviceWidth) * ratio);
    assert.equal(height, (landscape ? deviceWidth : deviceHeight) * ratio);
    for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) assert.deepEqual(pixel(image, x, y), canvas, 'opaque white canvas');
    assert.ok(image.pixels.every(value => value === 255), `${filename}: no PN or Hello World artwork can precede destination selection`);
  }
  assert.deepEqual([...assets].sort(), readdirSync(new URL('../public/startup/', import.meta.url)).filter(name => name.endsWith('.png')).sort());
});

test('installed mode is identified in the HTML before React without reading viewport height', () => {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([, source]) => source.includes("toggleAttribute('data-standalone'"))[1];
  for (const [modern, legacy, expected] of [[true, false, true], [false, true, true], [false, false, false]]) {
    const attributes = new Map();
    const root = { dataset: {}, style: {}, hasAttribute: name => attributes.has(name), toggleAttribute: (name, value) => value ? attributes.set(name, '') : attributes.delete(name) };
    vm.runInNewContext(script, { document: { documentElement: root }, window: {
      matchMedia: query => ({ matches: query === '(display-mode: standalone)' ? modern : false }),
      navigator: { standalone: legacy }, localStorage: { getItem: () => null }, location: { pathname: '/' },
      get visualViewport() { throw new Error('First paint must not measure VisualViewport'); },
    } });
    assert.equal(attributes.has('data-standalone'), expected);
    assert.equal(root.dataset.appearance, 'light');
  }
});
