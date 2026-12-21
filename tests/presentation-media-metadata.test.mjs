import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const load = globals => sourceModule('src/features/publishing/readPresentationMediaMetadata.ts', {}, { File, Blob, DataView, setTimeout, clearTimeout, ...globals });
const json = { asset: { version: '2.0' }, buffers: [{ uri: 'mesh.bin' }], images: [{ uri: 'textures/base.png' }, { uri: 'data:image/png;base64,AA==' }] };

test('GLTF inspection retains uploaded references and excludes embedded resources', async () => {
  const reader = load();
  assert.deepEqual(Array.from(await reader.readModelResourceUris(new File([JSON.stringify(json)], 'scene.gltf'))), ['mesh.bin', 'textures/base.png']);
  assert.equal(await reader.readModelResourceUris(new File(['invalid'], 'scene.gltf')), undefined);
  assert.equal(await reader.readModelResourceUris(new File(['{}'], 'scene.obj')), undefined);
});

test('GLB inspection reads the JSON chunk without reading or changing geometry', async () => {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const size = Math.ceil(text.length / 4) * 4, bytes = new Uint8Array(20 + size);
  bytes.fill(32, 20); bytes.set(text, 20);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, 0x46546c67, true); header.setUint32(4, 2, true); header.setUint32(8, bytes.length, true);
  header.setUint32(12, size, true); header.setUint32(16, 0x4e4f534a, true);
  const file = new File([bytes], 'scene.glb'), reader = load();
  assert.deepEqual(Array.from(await reader.readModelResourceUris(file)), ['mesh.bin', 'textures/base.png']);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes);
  header.setUint32(12, size + 20, true);
  assert.equal(await reader.readModelResourceUris(new File([bytes], 'broken.glb')), undefined);
});

test('metadata keeps folder paths and reads actual decoder durations with cleanup', async () => {
  const calls = [], elements = [];
  const reader = load({ document: { createElement(family) {
    const element = { duration: 61.75, removeAttribute(name) { calls.push(['remove', name]); }, load() { if (this.src && this.onloadedmetadata) queueMicrotask(() => this.onloadedmetadata?.()); } };
    calls.push(['create', family]); elements.push(element); return element;
  } } });
  const file = new File(['audio'], 'track.wav'); Object.defineProperty(file, 'webkitRelativePath', { value: 'release/track.wav' });
  const metadata = await reader.readPresentationMediaMetadata(file, 'audio', 'blob:local');
  assert.equal(metadata.relativePath, 'release/track.wav'); assert.equal(metadata.durationSeconds, 61.75);
  assert.equal(elements[0].onloadedmetadata, null); assert.equal(elements[0].onerror, null);
  assert.ok(calls.some(call => call[0] === 'remove' && call[1] === 'src'));
});

test('decoder errors never fabricate a duration or make ordinary originals unreadable', async () => {
  const reader = load({ document: { createElement() { return { duration: NaN, removeAttribute() {}, load() { if (this.src && this.onerror) queueMicrotask(() => this.onerror?.()); } }; } } });
  const metadata = await reader.readPresentationMediaMetadata(new File(['video'], 'unsupported.mov'), 'video', 'blob:video');
  assert.equal(metadata.durationSeconds, undefined);
  assert.equal(metadata.relativePath, 'unsupported.mov');
  assert.equal(await load().readMediaDuration('blob:video', 'video'), undefined);
});
