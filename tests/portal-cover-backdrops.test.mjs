import assert from 'node:assert/strict';
import test from 'node:test';
import { hookHarness, deferred } from './helpers/hook-harness.mjs';
import { sourceModule } from './helpers/source-module.mjs';

const sources = sourceModule('src/features/media/coverThumbnailSources.ts', { './publicMediaUrl': { publicMediaUrl: value => value } });
const artwork = sourceModule('src/features/media/projectAudioArtwork.ts', { './coverThumbnailSources': sources });
const memberships = sourceModule('src/features/projects/projectPortals.ts');
const dependencies = {
  '../projects/projectPortals': memberships,
  '../media/coverThumbnailSources': sources,
  '../media/projectAudioArtwork': artwork,
};
const { portalProjectBackdrop } = sourceModule('src/features/portals/usePortalCoverBackdrops.ts', {
  react: {}, '../../contexts/ServicesContext': {}, ...dependencies,
});
const portal = (id = 'a', profileId = 'creator') => ({ id, profileId, label: id, creator: { id: profileId, name: profileId, handle: profileId, avatar: '/avatar.jpg' } });
const project = (id = 'first', categoryId = 'a', patch = {}) => ({ id, categoryId, cover: `/${id}.jpg`, coverAlt: id, isPubliclyVisible: true, ...patch });
const profile = (id = 'creator', projects = [project()], categoryIds = ['a']) => ({ id, isPrivate: false, categories: categoryIds.map(id => ({ id })), projects });
const plain = value => JSON.parse(JSON.stringify(value));

function fixture({ items = [portal()], enabled = true, reader = true, observer = true } = {}) {
  const calls = [], observers = [], root = {};
  let cards = items.map(item => ({ dataset: { portalBackdropProfile: item.profileId } }));
  const container = { current: { querySelectorAll: () => cards, closest: () => root } };
  const services = { profiles: { getProfile() { assert.fail('Owner profile reads are never a cover fallback'); } } };
  if (reader) services.profiles.getSharedProfile = id => { const response = deferred(); calls.push({ id, response }); return response.promise; };
  class Observer {
    constructor(callback, options) { this.callback = callback; this.options = options; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    unobserve(target) { this.targets = this.targets.filter(item => item !== target); }
    disconnect() { this.disconnected = true; }
    enter(ids) { this.callback(cards.filter(card => ids.includes(card.dataset.portalBackdropProfile)).map(target => ({ target, isIntersecting: true }))); }
  }
  let boundary = {}, currentItems = items, currentEnabled = enabled;
  const h = hookHarness(new URL('../src/features/portals/usePortalCoverBackdrops.ts', import.meta.url), 'usePortalCoverBackdrops', services, {},
    [items, enabled, boundary, container], {}, dependencies, observer ? { IntersectionObserver: Observer } : {});
  return {
    h, calls, observers, root,
    enter(...ids) { observers.at(-1).enter(ids); },
    update({ scope = boundary, items = currentItems, enabled = currentEnabled } = {}) {
      boundary = scope; currentItems = items; currentEnabled = enabled;
      cards = items.map(item => ({ dataset: { portalBackdropProfile: item.profileId } }));
      h.options([items, enabled, boundary, container]); return h.value;
    },
  };
}

test('first canonical public member uses existing responsive bitmaps without opening video or PDF originals', () => {
  for (const coverKind of ['video', 'document']) {
    const first = project('first', 'a', { coverKind, cover: '/original-file', coverThumbnail: { variants: [
      { sourceUrl: '/small.webp', width: 200, height: 150 }, { sourceUrl: '/large.webp', width: 800, height: 600 },
    ] } });
    const p = profile('creator', [project('hidden', 'a', { isPubliclyVisible: false }), first, project('later')]);
    const before = JSON.stringify(p);
    assert.deepEqual(plain(portalProjectBackdrop(p, portal())), { src: '/large.webp', width: 800, height: 600, srcSet: '/small.webp 200w, /large.webp 800w' });
    assert.equal(JSON.stringify(p), before);
  }
});

test('only a legacy image fallback is used; unsupported first work falls back instead of borrowing a later cover', () => {
  assert.deepEqual(plain(portalProjectBackdrop(profile(), portal())), { src: '/first.jpg' });
  for (const first of [project('video', 'a', { coverKind: 'video' }), project('document', 'a', { coverKind: 'document' }),
    project('audio', 'a', { cover: '/audio.wav' }), project('unknown', 'a', { cover: '/unknown' }),
    project('mislabeled', 'a', { cover: '/image.jpg', attachments: [{ kind: 'audio', sourceUrl: '/image.jpg' }] })]) {
    assert.equal(portalProjectBackdrop(profile('creator', [first, project('later')]), portal()), null);
  }
});

test('private, foreign, unavailable and nonmember profiles never provide a backdrop', () => {
  for (const value of [null, { ...profile(), isPrivate: true }, profile('different'), profile('creator', [project()], []),
    profile('creator', [project('other', 'not-this-portal')]), profile('creator', [project('hidden', 'a', { isPubliclyVisible: false })])]) {
    assert.equal(portalProjectBackdrop(value, portal()), null);
  }
  assert.deepEqual(plain(portalProjectBackdrop(profile('creator', [project('featured', 'elsewhere', { additionalPortalIds: ['a'] })]), portal())), { src: '/featured.jpg' });
});

test('visible WEB cards deduplicate creator reads and never exceed three concurrent public bundles', async () => {
  const f = fixture({ items: [portal('a'), portal('b'), ...['two', 'three', 'four'].map(id => portal('a', id))] });
  assert.deepEqual(plain(f.h.value.backdrops), {}); assert.equal(f.calls.length, 0);
  assert.equal(f.observers[0].options.root, f.root); assert.equal(f.observers[0].options.rootMargin, '160px');
  f.enter('creator', 'two', 'three', 'four'); await f.h.flush();
  assert.deepEqual(f.calls.map(call => call.id), ['creator', 'two', 'three']);
  f.calls[0].response.resolve(profile('creator', [project('one', 'a'), project('two', 'b')], ['a', 'b'])); await f.h.flush();
  assert.deepEqual(f.calls.map(call => call.id), ['creator', 'two', 'three', 'four']);
  assert.deepEqual(Object.keys(f.h.value.backdrops).sort(), ['creator:a', 'creator:b']);
  f.h.dispose();
  f.calls.slice(1).forEach(call => call.response.resolve(profile(call.id))); await f.h.flush();
});

test('new read scopes wait for uncancellable older reads instead of exceeding the total concurrency bound', async () => {
  const f = fixture({ items: ['one', 'two', 'three'].map(id => portal('a', id)) });
  f.h.value; f.enter('one', 'two', 'three'); await f.h.flush(); assert.equal(f.calls.length, 3);
  f.update({ scope: { query: 'new' }, items: ['new-one', 'new-two', 'new-three'].map(id => portal('a', id)) });
  f.enter('new-one', 'new-two', 'new-three'); await f.h.flush();
  assert.equal(f.calls.length, 3, 'A query/account change cannot add three more active public reads');
  f.calls[0].response.resolve(profile('one')); await f.h.flush();
  assert.equal(f.calls.length, 4); assert.equal(f.calls[3].id, 'new-one');
  assert.deepEqual(plain(f.h.value.backdrops), {}, 'The completed older profile does not paint into the new scope');
  f.calls[1].response.resolve(profile('two')); f.calls[2].response.resolve(profile('three')); await f.h.flush();
  assert.deepEqual(f.calls.slice(3).map(call => call.id), ['new-one', 'new-two', 'new-three']);
  f.calls.slice(3).forEach(call => call.response.resolve(profile(call.id))); await f.h.flush();
  assert.equal(Object.keys(f.h.value.backdrops).length, 3); f.h.dispose();
});

test('mobile and unavailable public-reader states do not observe cards or start owner/public reads', async () => {
  for (const options of [{ enabled: false }, { reader: false }]) {
    const f = fixture(options); f.h.value; await f.h.flush();
    assert.equal(f.calls.length, 0); assert.equal(f.observers.length, 0);
    assert.deepEqual(plain(f.h.value.backdrops), {}); f.h.dispose();
  }
});

test('account, login, query and visibility boundary changes hide old artwork immediately and ignore stale bundles', async () => {
  for (const scope of [{ account: 'other' }, { login: {} }, { query: 'new' }, { visibility: {} }]) {
    const f = fixture(); f.h.value; f.enter('creator'); await f.h.flush();
    f.update({ scope });
    assert.equal(f.observers[0].disconnected, true); assert.deepEqual(plain(f.h.value.backdrops), {});
    f.calls[0].response.resolve(profile()); await f.h.flush();
    assert.deepEqual(plain(f.h.value.backdrops), {});
    f.enter('creator'); await f.h.flush(); assert.equal(f.calls.length, 2);
    f.calls[1].response.resolve(profile('creator', [project('new')])); await f.h.flush();
    assert.equal(f.h.value.backdrops['creator:a'].src, '/new.jpg'); f.h.dispose();
  }
});

test('sign-out, MOBILE transition and unmount prevent late paint and stop queued cover reads', async () => {
  for (const unmount of [false, true]) {
    const f = fixture({ items: ['one', 'two', 'three', 'four'].map(id => portal('a', id)) });
    f.h.value; f.enter('one', 'two', 'three', 'four'); await f.h.flush(); assert.equal(f.calls.length, 3);
    if (unmount) f.h.dispose(); else f.update({ enabled: false });
    f.calls.forEach(call => call.response.resolve(profile(call.id))); await f.h.flush();
    assert.equal(f.calls.length, 3); assert.deepEqual(plain(f.h.value.backdrops), {});
    if (!unmount) f.h.dispose();
  }
});

test('pagination reuses a creator bundle and a broken cover remains on photo fallback without re-reading', async () => {
  const f = fixture(); f.h.value; f.enter('creator'); await f.h.flush();
  f.calls[0].response.resolve(profile('creator', [project('first', 'a'), project('second', 'b')], ['a', 'b'])); await f.h.flush();
  f.h.value.onError('creator:a', '/first.jpg'); await f.h.flush();
  assert.equal(f.h.value.backdrops['creator:a'], undefined);
  f.update({ items: [portal('a'), portal('b')] }); f.enter('creator'); await f.h.flush();
  assert.equal(f.calls.length, 1); assert.equal(f.h.value.backdrops['creator:a'], undefined);
  assert.equal(f.h.value.backdrops['creator:b'].src, '/second.jpg'); f.h.dispose();
});

test('failed public bundle reads keep photo fallback and old-browser reads retain the concurrency limit', async () => {
  const f = fixture({ observer: false, items: ['one', 'two', 'three', 'four'].map(id => portal('a', id)) });
  f.h.value; await f.h.flush(); assert.equal(f.calls.length, 3);
  f.calls[0].response.reject(new Error('Unavailable')); await f.h.flush();
  assert.equal(f.calls.length, 4); assert.deepEqual(plain(f.h.value.backdrops), {});
  f.h.dispose(); f.calls.slice(1).forEach(call => call.response.resolve(null)); await f.h.flush();
});
