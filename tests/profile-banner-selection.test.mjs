import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const validation = sourceModule('src/features/profile/bannerValidation.ts');
const geometry = sourceModule('src/utils/imageCrop.ts');
const framing = sourceModule('src/features/profile/bannerFraming.ts');
const center = { x: .5, y: .5, zoom: 1 };
const framed = { x: .3, y: .7, zoom: 1.8 };
const file = (name = 'banner.png', type = 'image/png') => new File(['pixels'], name, { type });
function harness() {
  const slots = [], reads = [], created = [], revoked = [];
  let profileId = 'owner', open = true, cursor = 0, dirty = true, effects = [], selection, mounted = true, lateWrites = 0, failUrl = false;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    useState(initial) { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slots[index].value, next => { if (!mounted) { lateWrites++; return; } const value = typeof next === 'function' ? next(slots[index].value) : next; if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }]; },
    useRef(value) { return slots[cursor++] ??= { current: value }; },
    useCallback(callback, dependencies) { const index = cursor++; if (!same(slots[index]?.dependencies, dependencies)) slots[index] = { value: callback, dependencies }; return slots[index].value; },
    useEffect(effect, dependencies) { const index = cursor++, previous = slots[index]; if (!same(previous?.dependencies, dependencies)) { const slot = slots[index] = { dependencies, effect }; effects.push(() => { previous?.cleanup?.(); slot.cleanup = effect(); }); } },
  };
  const { useBannerSelection } = sourceModule('src/features/profile/useBannerSelection.ts', {
    react, './bannerValidation': validation, '../../utils/imageCrop': geometry, './bannerFraming': framing,
    '../../utils/imageMetadata': { readImageDimensions: chosen => new Promise((resolve, reject) => reads.push({ file: chosen, resolve, reject })) },
  }, { URL: { createObjectURL(chosen) { if (failUrl) throw Error('Unavailable'); const url = `blob:banner-${created.length}`; created.push({ file: chosen, url }); return url; }, revokeObjectURL: url => revoked.push(url) } });
  const render = () => { for (let pass = 0; dirty && mounted; pass++) { assert.ok(pass < 20); dirty = false; cursor = 0; effects = []; selection = useBannerSelection(profileId, open); effects.forEach(run => run()); } };
  return {
    reads, created, revoked,
    get value() { render(); return selection; }, get lateWrites() { return lateWrites; },
    async flush() { for (let i = 0; i < 5; i++) { render(); await Promise.resolve(); } },
    change(next) { if ('profileId' in next) profileId = next.profileId; if ('open' in next) open = next.open; dirty = true; render(); },
    failPreview() { failUrl = true; },
    replayEffects() { slots.forEach(slot => slot?.cleanup?.()); slots.forEach(slot => { if (slot?.effect) slot.cleanup = slot.effect(); }); render(); },
    dispose() { mounted = false; slots.forEach(slot => slot?.cleanup?.()); },
  };
}
const dimensions = { widthPixels: 1920, heightPixels: 600 };
async function selectAndCrop(h, chosen = file(), position = center) {
  const pending = h.value.select(chosen);
  h.reads.at(-1).resolve(dimensions); assert.equal(await pending, true); await h.flush();
  assert.equal(h.value.applyCrop(h.value.crop.id, position), true); await h.flush();
}

test('banner originals accept the existing four raster MIME types within a nonempty 4 MiB boundary', () => {
  for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif']) {
    assert.equal(validation.validateBannerFile({ type, size: 4 * 1024 * 1024 }), null);
    assert.match(validation.validateBannerFile({ type, size: 4 * 1024 * 1024 + 1 }), /4 MB/);
    for (const size of [0, -1, NaN, Infinity]) assert.match(validation.validateBannerFile({ type, size }), /could not be read/);
  }
  for (const type of ['image/svg+xml', 'image/avif', '', 'application/octet-stream']) assert.match(validation.validateBannerFile({ type, size: 20 }), /PNG, JPEG, WebP, or GIF/);
});

test('selection stays local and busy until decoding and crop Done confirm the original and framing', async () => {
  const h = harness(); await h.flush(); assert.equal(h.value.banner, undefined);
  const chosen = file(), pending = h.value.select(chosen); await h.flush();
  assert.equal(h.value.busy, true); assert.equal(h.value.dirty, false); assert.equal(h.created.length, 0);
  h.reads[0].resolve(dimensions); assert.equal(await pending, true); await h.flush();
  assert.equal(h.value.banner, undefined); assert.equal(h.value.dirty, false); assert.equal(h.value.busy, true); assert.equal(h.value.preparing, false);
  assert.equal(h.value.crop.source, chosen); assert.equal(h.value.applyCrop(h.value.crop.id, framed), true); await h.flush();
  assert.equal(h.value.banner.file, chosen); assert.equal(h.value.banner.fileName, chosen.name);
  assert.equal(h.value.banner.sizeBytes, chosen.size); assert.equal(h.value.banner.widthPixels, 1920);
  assert.equal(h.value.previewUrl, 'blob:banner-0'); assert.equal(h.value.dirty, true); assert.equal(h.value.busy, false); assert.equal(h.value.error, null);
  assert.equal(JSON.stringify(h.value.position), JSON.stringify(framed)); assert.equal(h.value.sourceUrl, undefined);
  h.dispose(); assert.deepEqual(h.revoked, ['blob:banner-0']);
});

test('cancelled file chooser does not replace or clear the current draft', async () => {
  const h = harness(); await h.flush(); await selectAndCrop(h);
  const before = h.value.banner;
  assert.equal(await h.value.select(null), false); assert.equal(h.value.banner, before); assert.equal(h.revoked.length, 0); h.dispose();
});

test('invalid or corrupt replacement keeps the previous draft and blocks saving with an error', async () => {
  const h = harness(); await h.flush(); await selectAndCrop(h);
  const before = h.value.banner;
  assert.equal(await h.value.select(file('bad.svg', 'image/svg+xml')), false); await h.flush();
  assert.equal(h.value.banner, before); assert.match(h.value.error, /PNG, JPEG/);
  const corrupt = h.value.select(file('corrupt.png')); h.reads[1].resolve(null); assert.equal(await corrupt, false); await h.flush();
  assert.equal(h.value.banner, before); assert.match(h.value.error, /could not be read/); assert.equal(h.created.length, 1); assert.equal(h.revoked.length, 0);
  h.value.reset(); await h.flush(); assert.equal(h.value.banner, undefined); assert.equal(h.value.error, null); assert.deepEqual(h.revoked, ['blob:banner-0']); h.dispose();
});

test('latest selection wins when image decoding completes out of order', async () => {
  const h = harness(); await h.flush(); const first = h.value.select(file('first.png')), second = h.value.select(file('second.png'));
  h.reads[1].resolve(dimensions); assert.equal(await second, true); await h.flush();
  h.reads[0].resolve(dimensions); assert.equal(await first, false); await h.flush();
  assert.equal(h.value.crop.candidate.fileName, 'second.png'); assert.equal(h.value.applyCrop(h.value.crop.id, center), true); await h.flush();
  assert.equal(h.value.banner.fileName, 'second.png'); assert.equal(h.created.length, 1); h.dispose();
});

test('replacing a prepared banner revokes only the obsolete object URL', async () => {
  const h = harness(); await h.flush(); await selectAndCrop(h, file('first.png')); await selectAndCrop(h, file('second.png'));
  assert.deepEqual(h.revoked, ['blob:banner-0']); assert.equal(h.value.previewUrl, 'blob:banner-1'); h.dispose();
  assert.deepEqual(h.revoked, ['blob:banner-0', 'blob:banner-1']);
});

test('remove and Undo cancel pending preparation and preserve the omitted/null distinction', async () => {
  const h = harness(); await h.flush(); const first = h.value.select(file());
  h.value.remove(); h.reads[0].resolve(dimensions); assert.equal(await first, false); await h.flush();
  assert.equal(h.value.banner, null); assert.equal(h.value.dirty, true); assert.equal(h.value.busy, false);
  h.value.reset(); await h.flush(); assert.equal(h.value.banner, undefined); assert.equal(h.value.dirty, false);
  const second = h.value.select(file()); h.value.reset(); h.reads[1].resolve(dimensions); assert.equal(await second, false); await h.flush();
  assert.equal(h.value.banner, undefined); assert.equal(h.created.length, 0); h.dispose();
});

test('profile changes and closing invalidate old callbacks and release previews', async () => {
  const h = harness(); await h.flush(); await selectAndCrop(h);
  const oldSelect = h.value.select;
  h.change({ profileId: 'other' }); assert.equal(h.value.banner, undefined); assert.deepEqual(h.revoked, ['blob:banner-0']); assert.equal(await oldSelect(file()), false);
  const second = h.value.select(file()); h.change({ open: false }); h.reads[1].resolve(dimensions); assert.equal(await second, false); await h.flush();
  assert.equal(h.value.banner, undefined); assert.equal(await h.value.select(file()), false);
  h.change({ open: true }); assert.equal(h.value.error, null); assert.equal(h.value.dirty, false); h.dispose();
});

test('StrictMode effect replay invalidates an earlier decode and leaves the next selection usable', async () => {
  const h = harness(); await h.flush(); const first = h.value.select(file()); h.replayEffects();
  h.reads[0].resolve(dimensions); assert.equal(await first, false); await h.flush();
  const second = h.value.select(file('current.png')); h.reads[1].resolve(dimensions); assert.equal(await second, true); await h.flush();
  assert.equal(h.value.crop.candidate.fileName, 'current.png'); assert.equal(h.value.applyCrop(h.value.crop.id, center), true); await h.flush();
  assert.equal(h.value.banner.fileName, 'current.png'); h.dispose();
});

test('unmount discards pending decoding without state writes or leaked URLs', async () => {
  const h = harness(); await h.flush(); const pending = h.value.select(file()); h.dispose();
  h.reads[0].resolve(dimensions); assert.equal(await pending, false); await h.flush(); assert.equal(h.lateWrites, 0); assert.equal(h.created.length, 0);
});

test('preview creation failures and invalid dimensions retain an earlier prepared file for retry', async () => {
  const h = harness(); await h.flush(); await selectAndCrop(h); const before = h.value.banner;
  const invalid = h.value.select(file('invalid.png')); h.reads[1].resolve({ widthPixels: 0, heightPixels: 600 }); assert.equal(await invalid, false); await h.flush(); assert.equal(h.value.banner, before);
  h.failPreview(); const next = h.value.select(file('next.png')); h.reads[2].resolve(dimensions); assert.equal(await next, false); await h.flush();
  assert.equal(h.value.banner, before); assert.equal(h.value.previewUrl, 'blob:banner-0'); assert.equal(h.revoked.length, 0); assert.match(h.value.error, /could not be read/); h.dispose();
});

test('cancelling a replacement preserves the previous prepared original and framing', async () => {
  const h = harness(); await h.flush(); await selectAndCrop(h, file('first.gif', 'image/gif'), framed);
  const original = h.value.banner, preview = h.value.previewUrl;
  const pending = h.value.select(file('replacement.png')); h.reads.at(-1).resolve(dimensions); await pending; await h.flush();
  const stale = h.value.crop.id;
  assert.equal(h.value.banner, original); assert.equal(h.value.busy, true);
  h.value.cancelCrop(stale); await h.flush();
  assert.equal(h.value.banner, original); assert.equal(h.value.banner.file.type, 'image/gif'); assert.equal(h.value.previewUrl, preview);
  assert.equal(JSON.stringify(h.value.position), JSON.stringify(framed)); assert.equal(h.value.busy, false); assert.equal(h.value.dirty, true);
  assert.deepEqual(h.revoked, ['blob:banner-1']); assert.equal(h.value.applyCrop(stale, center), false); h.dispose();
});

test('existing-image crops stage only source-bound metadata and Cancel restores the prior draft', async () => {
  const h = harness(); await h.flush();
  const source = 'https://images.example.test/original.gif';
  assert.equal(h.value.reposition(source, center), true); await h.flush();
  assert.equal(h.value.crop.source, source); assert.equal(h.value.busy, true); assert.equal(h.value.dirty, false);
  h.value.cancelCrop(h.value.crop.id); await h.flush(); assert.equal(h.value.position, undefined); assert.equal(h.value.dirty, false);
  h.value.reposition(source, center); await h.flush(); h.value.applyCrop(h.value.crop.id, framed); await h.flush();
  assert.equal(h.value.banner, undefined); assert.equal(h.value.sourceUrl, source); assert.equal(JSON.stringify(h.value.position), JSON.stringify(framed));
  assert.equal(h.value.dirty, true); assert.equal(h.created.length, 0);
  h.value.reposition(source, center); await h.flush(); assert.equal(JSON.stringify(h.value.crop.position), JSON.stringify(framed));
  h.value.cancelCrop(h.value.crop.id); await h.flush(); assert.equal(JSON.stringify(h.value.position), JSON.stringify(framed)); h.dispose();
});

test('unchanged framing stays omitted; restoring center stages null and matching original URL', async () => {
  const h = harness(); await h.flush(); const source = 'https://images.example.test/saved.png';
  h.value.reposition(source, framed); await h.flush(); h.value.applyCrop(h.value.crop.id, framed); await h.flush();
  assert.equal(h.value.position, undefined); assert.equal(h.value.sourceUrl, undefined); assert.equal(h.value.dirty, false);
  h.value.reposition(source, framed); await h.flush(); h.value.applyCrop(h.value.crop.id, center); await h.flush();
  assert.equal(h.value.position, null); assert.equal(h.value.sourceUrl, source); assert.equal(h.value.dirty, true);
  h.value.remove(); await h.flush(); assert.equal(h.value.banner, null); assert.equal(h.value.position, null); assert.equal(h.value.sourceUrl, undefined);
  h.value.reset(); await h.flush(); assert.equal(h.value.position, undefined); assert.equal(h.value.dirty, false); h.dispose();
});

test('stale crop callbacks cannot affect a replacement, reset, another profile or closed editor', async () => {
  const h = harness(); await h.flush(); const source = 'https://images.example.test/saved.png';
  h.value.reposition(source, center); await h.flush(); const staleId = h.value.crop.id, apply = h.value.applyCrop, cancel = h.value.cancelCrop;
  h.value.reset(); await h.flush(); h.value.reposition(source, center); await h.flush(); const currentId = h.value.crop.id;
  assert.equal(apply(staleId, framed), false); cancel(staleId); assert.equal(h.value.crop.id, currentId);
  assert.equal(h.value.applyCrop(currentId, { ...framed, zoom: Infinity }), false); assert.equal(h.value.busy, true);
  h.change({ profileId: 'other' }); assert.equal(apply(currentId, framed), false); assert.equal(h.value.dirty, false);
  h.value.reposition(source, center); await h.flush(); const closeId = h.value.crop.id; h.change({ open: false });
  assert.equal(h.value.applyCrop(closeId, framed), false); assert.equal(h.value.dirty, false); h.dispose();
});

test('cancelPending abandons WEB-only decode and crop transactions without losing accepted drafts', async () => {
  const h = harness(); await h.flush(); await selectAndCrop(h, file('accepted.gif', 'image/gif'), framed);
  const original = h.value.banner, preview = h.value.previewUrl;
  const pending = h.value.select(file('decoding.png')); h.value.cancelPending(); h.reads.at(-1).resolve(dimensions);
  assert.equal(await pending, false); await h.flush(); assert.equal(h.value.busy, false); assert.equal(h.value.banner, original); assert.equal(h.value.previewUrl, preview);
  const replacement = h.value.select(file('cropping.png')); h.reads.at(-1).resolve(dimensions); await replacement; await h.flush(); const id = h.value.crop.id;
  h.value.cancelPending(); await h.flush(); assert.equal(h.value.applyCrop(id, center), false); assert.equal(h.value.crop, null); assert.equal(h.value.busy, false);
  assert.equal(h.value.banner, original); assert.equal(JSON.stringify(h.value.position), JSON.stringify(framed)); assert.deepEqual(h.revoked, ['blob:banner-1']); h.dispose();
});
