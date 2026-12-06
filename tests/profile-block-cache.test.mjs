import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { deferred } from './helpers/hook-harness.mjs';

function compile(path, imports, globals) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../' + path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, Error, CustomEvent, ...globals, require(name) {
    assert.ok(name in imports, `Unexpected source dependency ${name}`);
    return imports[name];
  } });
  return exports;
}

// Real provider/query/feed/event code; only the React host, event host and
// read-only service responses are controlled. No provider/cache logic is copied.
function harness({ queryIds = ['creator'], feedLocations = [] } = {}) {
  const components = new Map(), contexts = new Map(), profileReads = [], feedReads = [];
  const events = new EventTarget(), listeners = new Set();
  const add = events.addEventListener.bind(events), remove = events.removeEventListener.bind(events);
  events.addEventListener = (type, callback, options) => { listeners.add(callback); add(type, callback, options); };
  events.removeEventListener = (type, callback, options) => { listeners.delete(callback); remove(type, callback, options); };
  let slots, cursor = 0, dirty = true, effects = [], context, queries = [], feeds = [], writes = 0, mounted = true;
  const auth = { user: { id: 'alice' }, viewerProfileId: 'viewer-alice' };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = { ...React,
    useContext: target => contexts.get(target),
    useState(initial) {
      const owner = slots, index = cursor++;
      owner[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [owner[index].value, next => {
        const value = typeof next === 'function' ? next(owner[index].value) : next;
        if (!Object.is(value, owner[index].value)) { owner[index].value = value; dirty = true; writes++; }
      }];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useMemo(factory, deps) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: factory() };
      return slots[index].value;
    },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(callback, deps) {
      const owner = slots, index = cursor++;
      if (!same(owner[index]?.deps, deps)) {
        const previous = owner[index]; owner[index] = { deps };
        effects.push(() => { previous?.cleanup?.(); owner[index].cleanup = callback(); });
      }
    },
  };
  const profileRead = (id, mode) => {
    const request = { id, mode, account: auth.user?.id ?? null, ...deferred() };
    profileReads.push(request); return request.promise;
  };
  const services = {
    profiles: { getProfile: id => profileRead(id, 'full'), getProfileOverview: id => profileRead(id, 'overview') },
    discovery: {
      getHomeDiscovery(nextCursor) {
        const request = { kind: 'home', account: auth.user?.id ?? null, cursor: nextCursor, ...deferred() };
        feedReads.push(request); return request.promise;
      },
      listLocationProjects(locationId) {
        const request = { kind: 'location', locationId, account: auth.user?.id ?? null, ...deferred() };
        feedReads.push(request); return request.promise;
      },
    },
  };
  const globals = { window: events };
  const eventModule = compile('src/features/profile/profileBlockEvents.ts', {}, globals);
  const source = compile('src/contexts/ProfileDataContext.tsx', {
    react, './ServicesContext': { useServices: () => services }, './AuthContext': { useAuth: () => auth },
    '../features/profile/profileBlockEvents': eventModule,
  }, globals);
  const feedSource = compile('src/features/discovery/useFeed.ts', {
    react, '../../contexts/ServicesContext': { useServices: () => services },
    '../../contexts/ProfileDataContext': { useProfileData: () => context },
    '../../contexts/AuthContext': { useAuth: () => auth },
  }, globals);
  const call = (key, fn) => {
    if (!components.has(key)) components.set(key, []);
    slots = components.get(key); cursor = 0; return fn();
  };
  const commit = () => { effects.splice(0).forEach(effect => effect()); };
  const render = (runEffects = true) => {
    assert.ok(mounted); dirty = false;
    const element = call('provider', () => source.ProfileDataProvider({ children: null }));
    context = element.props.value; contexts.set(element.type._context, context);
    queries = queryIds.map((id, index) => call(`query-${index}`, () => source.useProfileQuery(id)));
    feeds = feedLocations.map((id, index) => call(`feed-${index}`, () => feedSource.useFeed(id, { preserveSnapshotAcrossRevision: true })));
    if (runEffects) commit();
    return { context, queries, feeds };
  };
  render();
  return {
    auth, services, profileReads, feedReads, listeners, render, commit,
    get context() { if (dirty) render(); return context; },
    get queries() { if (dirty) render(); return queries; },
    get feeds() { if (dirty) render(); return feeds; },
    get writes() { return writes; },
    notify(detail) { eventModule.notifyProfileBlockChanged(detail); },
    switchAccount(id, viewer = id ? `viewer-${id}` : null, runEffects = true) {
      auth.user = id ? { id } : null; auth.viewerProfileId = viewer; return render(runEffects);
    },
    event(detail) { return new CustomEvent(eventModule.PROFILE_BLOCK_CHANGED_EVENT, { detail }); },
    async flush() {
      for (let i = 0; i < 35; i++) { if (dirty && mounted) render(); await Promise.resolve(); }
      return { context, queries, feeds };
    },
    dispose() {
      mounted = false;
      for (const owner of components.values()) for (const slot of owner) slot?.cleanup?.();
    },
  };
}

const profile = name => ({ id: 'creator', name, categories: [], projects: [{ id: 'target-work' }] });
const view = id => ({ project: { id, profileId: 'creator' } });
const page = (ids, { nextCursor = null } = {}) => ({ featured: ids.length ? view(ids[0]) : null, projects: ids.map(view), creators: [{ id: 'creator' }], sphere: { id: 'sphere' }, homeMode: 'balanced', nextCursor });
const change = blocked => ({ viewerProfileId: 'viewer-alice', targetProfileId: 'creator', blocked });

test('a confirmed block synchronously fences cached/overview data and clears the real query on its first render', async () => {
  const h = harness();
  try {
    h.profileReads[0].resolve(profile('Before block')); await h.flush();
    h.context.cacheProfile(h.queries[0].profile); await h.flush();
    const old = h.context, revision = old.revision;
    assert.equal(old.peekProfile('creator', 'overview').name, 'Before block');
    h.notify(change(true));
    assert.equal(old.peekProfile('creator'), null);
    assert.equal(old.peekProfile('creator', 'overview'), null);
    old.cacheProfile(profile('Stale callback')); old.invalidateProfiles();
    await assert.rejects(old.fetchProfile('creator'), /account changed/);
    const first = h.render(false);
    assert.notEqual(first.context.scope, old.scope);
    assert.equal(first.context.revision, revision + 1);
    assert.equal(first.queries[0].profile, null);
    assert.equal(first.queries[0].status, 'loading');
    assert.equal(first.context.peekProfile('creator', 'overview'), null);
    h.commit(); await h.flush();
    h.profileReads[1].reject(new Error('Profile not found')); await h.flush();
    assert.equal(h.queries[0].profile, null);
    assert.equal(h.queries[0].status, 'not-found');
    const blockedScope = h.context.scope, blockedRevision = h.context.revision;
    h.notify(change(false));
    const unblocked = h.render(false);
    assert.notEqual(unblocked.context.scope, blockedScope);
    assert.equal(unblocked.context.revision, blockedRevision + 1);
    h.commit(); await h.flush();
    h.profileReads[2].resolve(profile('Visible after unblock')); await h.flush();
    assert.equal(h.queries[0].profile.name, 'Visible after unblock');
  } finally { h.dispose(); }
});

test('Home and location placements clear immediately despite snapshot retention; old pagination cannot resurrect blocked work', async () => {
  const h = harness({ queryIds: [], feedLocations: [undefined, 'city'] });
  try {
    await h.flush();
    h.feedReads[0].resolve(page(['blocked-card'], { nextCursor: { id: 'older', publishedAt: '2026-12-01' } }));
    h.feedReads[1].resolve([view('blocked-city')]); await h.flush();
    assert.equal(h.feeds[0].featured.project.id, 'blocked-card');
    assert.equal(h.feeds[1].projects[0].project.id, 'blocked-city');
    h.feeds[0].loadMore(); await h.flush();
    assert.equal(h.feedReads.length, 3);
    const prior = h.context;
    h.notify(change(true));
    const first = h.render(false);
    assert.notEqual(first.context.scope, prior.scope);
    for (const feed of first.feeds) {
      assert.equal(feed.projects.length, 0);
      assert.equal(feed.featured, null); assert.equal(feed.creators.length, 0); assert.equal(feed.sphere, null);
    }
    h.commit(); await h.flush();
    assert.equal(h.feedReads.length, 5);
    h.feedReads[2].resolve(page(['stale-blocked-older'])); await h.flush();
    assert.ok(h.feeds.every(feed => feed.projects.length === 0));
    h.feedReads[3].resolve(page(['allowed-card'])); h.feedReads[4].resolve([view('allowed-city')]); await h.flush();
    assert.equal(h.feeds[0].projects[0].project.id, 'allowed-card');
    assert.equal(h.feeds[1].projects[0].project.id, 'allowed-city');
  } finally { h.dispose(); }
});

test('ordinary data revisions retain their placement and snapshot without a block acknowledgment', async () => {
  const h = harness({ queryIds: [], feedLocations: [undefined] });
  try {
    await h.flush(); h.feedReads[0].resolve(page(['ordinary-card'])); await h.flush();
    const scope = h.context.scope;
    h.context.invalidateProfiles();
    const first = h.render(false);
    assert.equal(first.context.scope, scope);
    assert.equal(first.feeds[0].projects[0].project.id, 'ordinary-card');
    h.commit(); await h.flush(); h.feedReads[1].resolve(page(['updated-card'])); await h.flush();
    assert.equal(h.feeds[0].projects[0].project.id, 'updated-card');
  } finally { h.dispose(); }
});

test('malformed, self, different-viewer and guest block events do not change caches, revisions or reads', async () => {
  const h = harness();
  try {
    h.profileReads[0].resolve(profile('Cached')); await h.flush();
    const before = h.context;
    for (const detail of [null, 'bad', {}, { ...change(true), viewerProfileId: 'other' },
      { ...change(true), targetProfileId: '' }, { ...change(true), targetProfileId: ' ' },
      { ...change(true), targetProfileId: ' creator' }, { ...change(true), targetProfileId: 'viewer-alice' },
      { ...change(true), blocked: 'true' }]) h.notify(detail);
    await h.flush();
    assert.equal(h.context.scope, before.scope); assert.equal(h.context.revision, before.revision);
    assert.equal(h.context.peekProfile('creator').name, 'Cached'); assert.equal(h.profileReads.length, 1);
    h.switchAccount(null); await h.flush();
    const guest = h.context;
    h.notify(change(true)); await h.flush();
    assert.equal(h.context.scope, guest.scope); assert.equal(h.context.revision, guest.revision);
  } finally { h.dispose(); }
});

test('block invalidation and A to B to A reject old in-flight data and callbacks, including stale event listeners', async () => {
  const h = harness();
  try {
    const old = h.context, oldListener = [...h.listeners][0];
    const pending = old.fetchProfile('creator'), rejected = assert.rejects(pending, /account changed/);
    h.notify(change(true)); await h.flush();
    h.switchAccount('bob', 'viewer-bob', false);
    const bob = h.context;
    oldListener(h.event(change(false)));
    assert.equal(h.context.scope, bob.scope); assert.equal(h.context.revision, bob.revision);
    h.commit(); await h.flush();
    h.switchAccount('alice'); await h.flush();
    const returned = h.context;
    oldListener(h.event(change(false)));
    assert.equal(h.context.scope, returned.scope); assert.equal(h.context.revision, returned.revision);
    h.profileReads[3].resolve(profile('Current Alice')); await h.flush();
    h.profileReads[0].resolve(profile('Old pre-block Alice'));
    h.profileReads[1].resolve(profile('Old post-block Alice'));
    h.profileReads[2].resolve(profile('Old Bob')); await rejected; await h.flush();
    assert.equal(h.queries[0].profile.name, 'Current Alice');
    assert.equal(h.context.peekProfile('creator').name, 'Current Alice');
  } finally { h.dispose(); }
});

test('unmount removes the event listener and retained callbacks cannot write state', async () => {
  const h = harness({ queryIds: [] });
  const callback = [...h.listeners][0];
  assert.equal(h.listeners.size, 1);
  h.dispose();
  const before = h.writes;
  assert.equal(h.listeners.size, 0);
  h.notify(change(true)); callback(h.event(change(false)));
  assert.equal(h.writes, before);
});
