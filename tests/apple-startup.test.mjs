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
function inkBounds(image) {
  let left = image.width, right = -1, top = image.height, bottom = -1;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const offset = (y * image.width + x) * image.channels;
    if (Math.min(image.pixels[offset], image.pixels[offset + 1], image.pixels[offset + 2]) >= 100) continue;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  assert.ok(right >= left && bottom >= top, 'real first-frame artwork exists');
  return { left, right, top, bottom };
}
// The primary phone asset provides decoded, dependency-free composition samples.
// Fixed blue/green character checks distinguish PN from the retained Hello World.
const poster = decodePng(readFileSync(new URL('../public/startup/apple-startup-1260x2736.png', import.meta.url)));
assert.equal(poster.width, 1260); assert.equal(poster.height, 2736);
const referenceStage = { left: 38 * 3, top: 201.5833333333333 * 3, width: 344 * 3, height: 508.8333333333333 * 3 };
const atStage = (image, stage, x, y) => pixel(image, Math.round(stage.left + stage.width * x), Math.round(stage.top + stage.height * y));
assert.ok(atStage(poster, referenceStage, .44, .7)[2] > 220 && atStage(poster, referenceStage, .44, .7)[0] < 80, 'PN has the blue Earth in its own character artwork');
assert.ok(atStage(poster, referenceStage, .43, .75)[1] > 180 && atStage(poster, referenceStage, .43, .75)[0] < 80, 'PN retains its green Earth');
const sourceInk = inkBounds(poster);
const sourceSamples = [];
for (let y = sourceInk.top + 3; y < sourceInk.bottom - 3; y += 6) for (let x = sourceInk.left + 3; x < sourceInk.right - 3; x += 6) {
  const colour = pixel(poster, x, y);
  if (Math.min(...colour) >= 100) continue;
  let stable = true;
  for (let dy = -3; dy <= 3 && stable; dy++) for (let dx = -3; dx <= 3 && stable; dx++) {
    stable = pixel(poster, x + dx, y + dy).every((value, channel) => Math.abs(value - colour[channel]) <= 2);
  }
  if (stable) sourceSamples.push({ x, y, colour });
}
assert.ok(sourceSamples.length >= 100, 'source artwork provides enough stable ink/colour samples');

test('every Apple startup class has an opaque, CRC-valid PN first frame matching the responsive stage without distortion', () => {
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
    const viewportWidth = width / ratio, viewportHeight = height / ratio;
    const stageWidth = viewportWidth <= 639 ? Math.min(viewportWidth - 76, 344, viewportHeight * .86 * .676)
      : Math.min(viewportWidth * (viewportWidth <= 900 ? .6 : .38), viewportHeight * .68 * .676, 520);
    const stage = { left: (viewportWidth - stageWidth) / 2 * ratio, top: (viewportHeight - stageWidth * 852 / 576) / 2 * ratio,
      width: stageWidth * ratio, height: stageWidth * 852 / 576 * ratio };
    const scale = stage.width / referenceStage.width;
    const ink = inkBounds(image), tolerance = Math.ceil(ratio * 2) + 2;
    for (const [edge, expected] of Object.entries({
      left: stage.left + (sourceInk.left - referenceStage.left) * scale, right: stage.left + (sourceInk.right - referenceStage.left) * scale,
      top: stage.top + (sourceInk.top - referenceStage.top) * scale, bottom: stage.top + (sourceInk.bottom - referenceStage.top) * scale,
    })) {
      assert.ok(Math.abs(ink[edge] - expected) <= tolerance, `${filename}: PN ${edge} stays in its centered responsive stage`);
    }
    let matches = 0;
    for (const sample of sourceSamples) {
      const actual = pixel(image, Math.round(stage.left + (sample.x - referenceStage.left) * scale), Math.round(stage.top + (sample.y - referenceStage.top) * scale));
      if (actual.every((value, channel) => Math.abs(value - sample.colour[channel]) <= 20)) matches++;
    }
    assert.ok(matches >= sourceSamples.length * 0.95, `${filename}: PN wordmark, character ink and Earth colours match the primary phone frame`);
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
