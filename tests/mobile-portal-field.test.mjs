import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

const portals = [
  { id: 'art', label: 'Artwork', iconName: 'shapes', format: 'grid', blurb: '' },
  { id: 'sound', label: 'Sound', iconName: 'music', format: 'audio', blurb: '' },
];
const created = { id: 'new-portal', label: 'New work', iconName: 'sparkles', format: 'grid', blurb: '' };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const text = tree => React.isValidElement(tree) ? text(tree.props.children) : Array.isArray(tree) ? tree.map(text).join('') : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';
const validation = sourceModule('src/features/profile/useCategoryManagement.ts', {
  react: React, '../../hooks/useSavedChangeHistory': {}, '../../contexts/ServicesContext': {}, '../../contexts/ProfileDataContext': {}, '../../types/profile': {},
});

// The actual component and category validator run; only services, dialog/focus
// boundaries and React scheduling are controlled. These are not layout tests.
function fixture({ profileId = 'owner', value = null, categories = portals, get, create, bind, overview = true, authenticated = true, viewer = 'owner', disabled = false } = {}) {
  let cursor = 0, dirty = true, mounted = true, tree, effects = [];
  const slots = [], reads = [], creates = [], bindings = [], labels = [], invalidations = [];
  const auth = { user: authenticated ? { id: 'account-a' } : null, viewerProfileId: viewer, isAuthenticated: authenticated, loginSession: {} };
  const cache = { scope: {}, invalidateProfiles: () => invalidations.push('invalidate') };
  const profiles = {
    getProfile(id) { reads.push(['full', id]); return get ? get(id) : Promise.resolve({ id, categories }); },
    ...(overview ? { getProfileOverview(id) { reads.push(['overview', id]); return get ? get(id) : Promise.resolve({ id, categories }); } } : {}),
    createCategory(id, input) { creates.push([id, input]); return create ? create(id, input) : Promise.resolve({ ...created, label: input.label, iconName: input.iconName }); },
  };
  let props = { profileId, value, disabled,
    onChange: (id, label) => { bindings.push([id, label]); return bind ? bind(id, label) : Promise.resolve(true); },
    onLabelChange: label => labels.push(label),
  };
  const same = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
  const react = { ...React,
    useState(initial) { const index = cursor++, slot = slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slot.value, update => {
      if (!mounted) return;
      const next = typeof update === 'function' ? update(slot.value) : update;
      if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
    }]; },
    useRef(value) { return slots[cursor++] ??= { current: value }; },
    useId() { return (slots[cursor++] ??= { value: 'portal-choice' }).value; },
    useMemo(factory, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: factory() }; return slots[index].value; },
    useEffect(effect, deps) { const index = cursor++, previous = slots[index]; if (!same(previous?.deps, deps)) { slots[index] = { deps }; effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = effect(); }); } },
  };
  const { MobilePortalField } = sourceModule('src/features/publishing/MobilePortalField.tsx', {
    react, '../../components/profile/NewCategoryDialog': { NewCategoryDialog: 'NewCategoryDialog' },
    '../../contexts/AuthContext': { useAuth: () => auth }, '../../contexts/ProfileDataContext': { useProfileData: () => cache },
    '../../contexts/ServicesContext': { useServices: () => ({ profiles }) }, '../profile/useCategoryManagement': validation, './mobile-portal-field.css': {},
  }, { Error });
  const render = () => {
    let passes = 0;
    do { assert.ok(++passes < 20, 'effects must settle'); dirty = false; cursor = 0; effects = []; tree = MobilePortalField(props); for (const effect of effects) effect(); } while (dirty);
    return tree;
  };
  const current = () => dirty ? render() : tree;
  const button = label => nodes(current()).find(node => node.type === 'button' && text(node) === label);
  const select = () => nodes(current()).find(node => node.type === 'select');
  const dialog = () => nodes(current()).find(node => node.type === 'NewCategoryDialog');
  render();
  return { reads, creates, bindings, labels, invalidations, auth, cache, profiles,
    get tree() { return current(); }, button, select, dialog,
    choose(id) { select().props.onChange({ target: { value: id } }); current(); },
    click(label) { const action = button(label); assert.ok(action, label); action.props.onClick(); current(); },
    update(next = {}, identity = {}) { props = { ...props, ...next }; Object.assign(auth, identity); dirty = true; current(); },
    async flush() { for (let index = 0; index < 25; index++) { current(); await Promise.resolve(); } return current(); },
    dispose() { for (const slot of slots) slot?.cleanup?.(); mounted = false; },
  };
}

test('owner Portal choices prefer the profile overview, remain unselected and never infer the first Portal', async () => {
  const h = fixture();
  assert.equal(h.select().props.disabled, true);
  await h.flush();
  assert.deepEqual(h.reads, [['overview', 'owner']]);
  assert.equal(h.select().props.value, ''); assert.equal(h.select().props.disabled, false);
  assert.deepEqual(nodes(h.select()).filter(node => node.type === 'option').map(text), ['Choose a Portal', 'Artwork', 'Sound']);
  assert.match(text(h.tree), /Where this project will appear\./);
  assert.equal(h.button('New Portal').props.disabled, false);
  assert.deepEqual(h.bindings, []); assert.deepEqual(h.labels, []);
  const empty = fixture({ categories: [] }); await empty.flush();
  assert.deepEqual(nodes(empty.select()).filter(node => node.type === 'option').map(text), ['Choose a Portal']);
  assert.equal(empty.button('New Portal').props.disabled, false);
});

test('known and unavailable selected values stay explicit; choices pass confirmed IDs and display labels', async () => {
  const h = fixture({ value: 'missing' }); await h.flush();
  const unavailable = nodes(h.select()).find(node => node.type === 'option' && node.props.value === 'missing');
  assert.equal(unavailable.props.disabled, true); assert.match(text(unavailable), /unavailable/);
  assert.equal(h.select().props.value, 'missing'); assert.deepEqual(h.bindings, []);
  h.choose('not-owned'); await h.flush(); assert.deepEqual(h.bindings, []);
  h.choose('sound'); await h.flush(); assert.deepEqual(h.bindings, [['sound', 'Sound']]); assert.deepEqual(h.labels, ['Sound']);
  h.update({ value: 'sound' }); await h.flush(); assert.deepEqual(h.labels, ['Sound'], 'The controlled value does not report the same acknowledged label twice');
  const selected = fixture({ value: 'art' }); await selected.flush();
  assert.deepEqual(selected.labels, ['Artwork']); assert.deepEqual(selected.bindings, []);
});

test('full-profile fallback and failed-read retry retain the chosen value without creating or binding anything', async () => {
  let attempts = 0;
  const h = fixture({ value: 'art', overview: false, get: id => ++attempts === 1 ? Promise.reject(new Error('Offline')) : Promise.resolve({ id, categories: portals }) });
  await h.flush(); assert.match(text(h.tree), /Your Portals could not be loaded.*Offline/);
  assert.equal(h.select().props.disabled, true); assert.equal(h.select().props.value, 'art');
  h.click('Retry'); await h.flush();
  assert.equal(h.select().props.disabled, false); assert.deepEqual(h.reads, [['full', 'owner'], ['full', 'owner']]);
  assert.deepEqual(h.bindings, []); assert.deepEqual(h.creates, []);
});

test('New Portal validates against actual choices and retains title/icon after a service failure', async () => {
  let attempts = 0;
  const h = fixture({ create: (_id, input) => ++attempts === 1 ? Promise.reject(new Error('Create refused')) : Promise.resolve({ ...created, label: input.label, iconName: input.iconName }) });
  await h.flush(); h.click('New Portal');
  assert.equal(h.dialog().props.itemName, 'portal');
  for (const label of ['', ' artwork ', 'x'.repeat(41)]) { h.dialog().props.onCreate(label, 'music'); await h.flush(); assert.ok(h.dialog().props.error); }
  assert.deepEqual(h.creates, []);
  h.dialog().props.onDraftChange('New work', 'sparkles'); h.dialog().props.onCreate('New work', 'sparkles'); await h.flush();
  assert.match(h.dialog().props.error, /Create refused/);
  assert.equal(h.dialog().props.initialLabel, 'New work'); assert.equal(h.dialog().props.initialIconName, 'sparkles');
  h.dialog().props.onCreate(' New work ', 'sparkles'); await h.flush();
  assert.equal(h.dialog(), undefined); assert.equal(h.creates.length, 2);
  assert.deepEqual({ ...h.creates[1][1] }, { label: 'New work', iconName: 'sparkles', blurb: '' });
  assert.deepEqual(h.bindings, [['new-portal', 'New work']]); assert.deepEqual(h.invalidations, ['invalidate']);
  assert.ok(nodes(h.select()).find(node => node.type === 'option' && node.props.value === 'new-portal'));
});

test('the portalled Portal creator submission cannot advance the enclosing project form', async () => {
  const h = fixture(); await h.flush(); h.click('New Portal');
  let stopped = 0;
  assert.ok(h.dialog());
  h.tree.props.onSubmit({ stopPropagation() { stopped++; } });
  assert.equal(stopped, 1);
  assert.deepEqual(h.creates, []);
  assert.deepEqual(h.bindings, []);
});

test('a confirmed Portal survives failed binding and retries selection without duplicate creation', async () => {
  let attempts = 0;
  const h = fixture({ bind: () => Promise.resolve(++attempts > 1) });
  await h.flush(); h.click('New Portal'); h.dialog().props.onCreate('New work', 'sparkles'); await h.flush();
  assert.equal(h.dialog(), undefined); assert.match(text(h.tree), /Portal was created, but could not be selected/);
  assert.equal(h.creates.length, 1); assert.equal(h.select().props.value, '');
  assert.ok(nodes(h.select()).find(node => node.type === 'option' && node.props.value === 'new-portal'));
  h.choose('new-portal'); await h.flush();
  assert.equal(h.creates.length, 1); assert.deepEqual(h.bindings, [['new-portal', 'New work'], ['new-portal', 'New work']]);
  assert.deepEqual(h.labels, ['New work']); assert.doesNotMatch(text(h.tree), /could not be selected/);
});

test('pending creation and selection block duplicate writes, dismissal, draft edits and other transitions', async () => {
  const write = deferred(), binding = deferred();
  const h = fixture({ create: () => write.promise, bind: () => binding.promise });
  await h.flush(); h.click('New Portal'); const editor = h.dialog();
  editor.props.onCreate('New work', 'sparkles'); editor.props.onCreate('New work', 'sparkles'); await h.flush();
  assert.equal(h.creates.length, 1); assert.equal(h.dialog().props.isSaving, true);
  assert.equal(h.select().props.disabled, true); assert.equal(h.button('New Portal').props.disabled, true);
  h.dialog().props.onCancel(); h.dialog().props.onDraftChange('Changed', 'music'); h.choose('sound'); await h.flush();
  assert.ok(h.dialog()); assert.equal(h.dialog().props.initialLabel, 'New work'); assert.deepEqual(h.bindings, []);
  write.resolve(created); await h.flush(); assert.equal(h.dialog(), undefined); assert.deepEqual(h.bindings, [['new-portal', 'New work']]);
  assert.equal(h.select().props.disabled, true); h.choose('sound'); await h.flush(); assert.equal(h.bindings.length, 1);
  binding.resolve(true); await h.flush(); assert.equal(h.select().props.disabled, false);
});

test('ordinary failed selection preserves value and reports the actual error without any category mutation', async () => {
  const h = fixture({ value: 'art', bind: () => Promise.reject(new Error('Portal binding refused')) });
  await h.flush(); h.choose('sound'); await h.flush();
  assert.equal(h.select().props.value, 'art'); assert.match(text(h.tree), /Portal binding refused/);
  assert.deepEqual(h.creates, []); assert.deepEqual(h.invalidations, []);
  const locked = fixture({ disabled: true }); await locked.flush();
  locked.choose('sound'); locked.click('New Portal'); await locked.flush();
  assert.deepEqual(locked.bindings, []); assert.equal(locked.dialog(), undefined);
});

test('guests and another profile cannot fetch, select or create owner Portals', async () => {
  for (const options of [{ authenticated: false }, { viewer: 'someone-else' }]) {
    const h = fixture(options); await h.flush();
    h.choose('art'); h.click('New Portal'); await h.flush();
    assert.equal(h.select().props.disabled, true); assert.equal(h.dialog(), undefined);
    assert.deepEqual(h.reads, []); assert.deepEqual(h.bindings, []); assert.deepEqual(h.creates, []);
  }
});

test('A to B to A and unmount reject stale profile reads before options or labels leak', async () => {
  const first = deferred(), second = deferred(), b = deferred(); let readsA = 0;
  const h = fixture({ value: 'art', get: id => id === 'owner-b' ? b.promise : ++readsA === 1 ? first.promise : second.promise });
  h.update({ profileId: 'owner-b' }, { user: { id: 'account-b' }, viewerProfileId: 'owner-b', loginSession: {} });
  h.update({ profileId: 'owner' }, { user: { id: 'account-a' }, viewerProfileId: 'owner', loginSession: {} });
  first.resolve({ id: 'owner', categories: [{ ...portals[0], label: 'Stale artwork' }] });
  b.resolve({ id: 'owner-b', categories: [{ ...portals[0], label: 'Other account' }] }); await h.flush();
  assert.doesNotMatch(text(h.tree), /Stale artwork|Other account/); assert.deepEqual(h.labels, []);
  second.resolve({ id: 'owner', categories: portals }); await h.flush(); assert.deepEqual(h.labels, ['Artwork']);
  const pending = deferred(), unmounted = fixture({ get: () => pending.promise, value: 'art' }); unmounted.dispose();
  pending.resolve({ id: 'owner', categories: portals }); await unmounted.flush(); assert.deepEqual(unmounted.labels, []);
});

test('old creation cannot bind after account change or unmount and does not lock the next account', async () => {
  const old = deferred();
  const h = fixture({ create: id => id === 'owner' ? old.promise : Promise.resolve({ ...created, id: 'b-new' }) });
  await h.flush(); h.click('New Portal'); h.dialog().props.onCreate('New work', 'sparkles'); await h.flush();
  h.update({ profileId: 'owner-b' }, { user: { id: 'account-b' }, viewerProfileId: 'owner-b', loginSession: {} }); await h.flush();
  h.click('New Portal'); h.dialog().props.onDraftChange('B work', 'music');
  assert.equal(h.dialog().props.initialLabel, 'B work');
  h.dialog().props.onCreate('B work', 'music'); await h.flush();
  old.resolve(created); await h.flush();
  assert.deepEqual(h.bindings, [['b-new', 'New work']]); assert.deepEqual(h.invalidations, ['invalidate']);
  assert.equal(nodes(h.select()).some(node => node.type === 'option' && node.props.value === 'new-portal'), false);
  const late = deferred(), closed = fixture({ create: () => late.promise }); await closed.flush();
  closed.click('New Portal'); closed.dialog().props.onCreate('New work', 'sparkles'); closed.dispose();
  late.resolve(created); await closed.flush(); assert.deepEqual(closed.bindings, []); assert.deepEqual(closed.invalidations, []);
});

test('a disabled transition retains the created option but waits for explicit selection instead of binding', async () => {
  const write = deferred(), h = fixture({ create: () => write.promise }); await h.flush();
  h.click('New Portal'); h.dialog().props.onCreate('New work', 'sparkles'); h.update({ disabled: true });
  write.resolve(created); await h.flush();
  assert.deepEqual(h.bindings, []); assert.match(text(h.tree), /Portal was created. Select it when this form is ready/);
  h.update({ disabled: false }); h.choose('new-portal'); await h.flush();
  assert.deepEqual(h.bindings, [['new-portal', 'New work']]); assert.equal(h.creates.length, 1);
});
