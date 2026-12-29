import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { deferred } from './helpers/hook-harness.mjs';

// Multiple mounted hooks share the real module, as Home/Profile do during
// navigation. Controlled service promises expose race and unmount behavior.
function setup(options = {}) {
  const records = { owner: { id: 'owner', projectGridColumns: 2, name: 'Owner' },
    other: { id: 'other', projectGridColumns: 8 }, ...options.records };
  const writes = [];
  let invalidations = 0, active, activePresentation;
  const services = { profiles: { async updateProfile(id, input) {
    writes.push({ id, input: { ...input } });
    await options.save?.(id, input, writes.length);
    Object.assign(records[id], input);
    return { ...records[id] };
  } } };
  if (options.lightweight) services.profiles.updateProjectGridLayout = async (id, columns) => {
    const result = await services.profiles.updateProfile(id, { projectGridColumns: columns });
    return { id: result.id, projectGridColumns: result.projectGridColumns };
  };
  const profileData = { invalidateProfiles() { invalidations++; } };
  const react = Object.fromEntries(['useState', 'useEffect', 'useMemo', 'useCallback'].map(name =>
    [name, (...args) => active[name](...args)]));
  const densityExports = {};
  const transpile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(transpile('../src/utils/projectGridDensity.ts'), { exports: densityExports });
  const exports = {};
  vm.runInNewContext(transpile('../src/features/profile/useProjectGridDensity.ts'), {
    exports, Error, localStorage: options.storage,
    require(name) {
      if (name === 'react') return react;
      if (name.endsWith('/ServicesContext')) return { useServices: () => services };
      if (name.endsWith('/ProfileDataContext')) return { useProfileData: () => profileData };
      if (name.endsWith('/projectGridDensity')) return densityExports;
      if (name.endsWith('/usePresentation')) return { usePresentation: () => activePresentation };
      throw Error(`Unexpected dependency: ${name}`);
    },
  });
  function mount(profile = { ...records.owner }, canSave = true, scope = 'profile', presentation = 'web', config) {
    const slots = [];
    let cursor = 0, dirty = true, effects = [], result;
    const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
    const hooks = {
      useState(initial) {
        const index = cursor++;
        slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
        return [slots[index].value, next => {
          slots[index].value = typeof next === 'function' ? next(slots[index].value) : next;
          dirty = true;
        }];
      },
      useMemo(factory, deps) {
        const index = cursor++;
        if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: factory() };
        return slots[index].value;
      },
      useCallback(callback, deps) { return hooks.useMemo(() => callback, deps); },
      useEffect(effect, deps) {
        const index = cursor++;
        if (!same(slots[index]?.deps, deps)) {
          const prior = slots[index]; slots[index] = { deps };
          effects.push(() => { prior?.cleanup?.(); slots[index].cleanup = effect(); });
        }
      },
    };
    function render() {
      active = hooks; activePresentation = presentation; cursor = 0; dirty = false; effects = [];
      result = exports.useProjectGridDensity(profile, canSave, scope, config);
      for (const effect of effects) effect();
      return result;
    }
    return {
      get value() { return dirty ? render() : result; },
      async flush() { for (let i = 0; i < 25; i++) { if (dirty) render(); await Promise.resolve(); } return result; },
      update(next, owner = canSave) { profile = next; canSave = owner; dirty = true; },
      present(next) { presentation = next; dirty = true; },
      dispose() { slots.forEach(slot => slot.cleanup?.()); },
    };
  }
  return { records, writes, mount, get invalidations() { return invalidations; } };
}

test('saved WEB one/two-column profiles display three without changing the stored layout', async () => {
  for (const columns of [1, 2]) {
    const s = setup({ records: { owner: { id: 'owner', projectGridColumns: columns, name: 'Owner' } } });
    const owner = s.mount(), visitor = s.mount({ ...s.records.owner }, false);
    await owner.flush(); await visitor.flush();
    assert.equal(owner.value.columns, 3); assert.equal(visitor.value.columns, 3);
    assert.deepEqual(s.writes, []); assert.equal(s.invalidations, 0);
    assert.equal(s.records.owner.projectGridColumns, columns);
    owner.value.previewColumns(1); owner.value.setColumns(1); await owner.flush();
    assert.deepEqual(s.writes, [{ id: 'owner', input: { projectGridColumns: 3 } }]);
    assert.equal(s.records.owner.name, 'Owner');
    const fresh = setup({ records: s.records }).mount({ ...s.records.owner });
    assert.equal(fresh.value.columns, 3);
  }
});

test('WEB three and thirteen bound committed choices and visitors never save owner preferences', async () => {
  const s = setup(), owner = s.mount();
  owner.value.setColumns(0); await owner.flush(); assert.equal(owner.value.columns, 3);
  assert.deepEqual(s.writes, [], 'An unchanged displayed minimum does not rewrite a saved two-column profile.');
  owner.value.setColumns(30); await owner.flush(); assert.equal(owner.value.columns, 13);
  owner.value.setColumns(2); await owner.flush(); assert.equal(owner.value.columns, 3);
  const visitor = s.mount({ ...s.records.owner }, false);
  visitor.value.setColumns(1); await visitor.flush();
  assert.equal(visitor.value.columns, 3); assert.equal(visitor.value.saveError, null);
  visitor.update({ ...s.records.owner, name: 'Refreshed' }); await visitor.flush();
  assert.equal(visitor.value.columns, 3);
  assert.deepEqual(s.writes.map(write => write.input.projectGridColumns), [13, 3]);
  assert.equal(s.records.owner.projectGridColumns, 3);
});

test('legacy WEB Home/shared choices clamp locally while MOBILE one/two-column preferences remain exact',async()=>{
 for(const columns of [1,2]){
  const initial=[['portalink.home-grid-columns:owner',String(columns)],['portalink.public-catalogue-grid-columns:web:owner',String(columns)],
   ['portalink.home-grid-columns:mobile:owner',String(columns)],['portalink.public-catalogue-grid-columns:mobile:owner',String(columns)],
   ['portalink.profile-grid-columns:mobile:owner',String(columns)]];
  const saved=new Map(initial),storage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)};
  const s=setup({storage});
  for(const scope of ['home','public-catalogue','profile']){
   const canSave=scope!=='public-catalogue';
   const web=s.mount({...s.records.owner},canSave,scope,'web'),mobile=s.mount({...s.records.owner},canSave,scope,'mobile');
   await web.flush();await mobile.flush();
   assert.equal(web.value.columns,3);assert.equal(mobile.value.columns,columns);
   mobile.value.setColumns(13);await mobile.flush();assert.equal(mobile.value.columns,13);
   mobile.value.setColumns(columns);await mobile.flush();assert.equal(mobile.value.columns,columns);
  }
  assert.deepEqual([...saved],initial,'Opening clamped WEB values never rewrites preferences.');
  assert.deepEqual(s.writes,[]);assert.equal(s.records.owner.projectGridColumns,2);
 }
});

test('serial latest-wins writes do not let old reads or intermediate saves reset the chosen density', async () => {
  const first = deferred(), last = deferred();
  const s = setup({ save: (_id, _input, count) => count === 1 ? first.promise : last.promise });
  const h = s.mount(); h.value.setColumns(5); h.value.setColumns(7); h.value.setColumns(13);
  await h.flush(); assert.equal(h.value.columns, 13); assert.equal(h.value.saving, true);
  assert.equal(s.writes.length, 1);
  h.update({ id: 'owner', projectGridColumns: 2 }); await h.flush(); assert.equal(h.value.columns, 13);
  first.resolve(); await h.flush();
  assert.deepEqual(s.writes.map(write => write.input.projectGridColumns), [5, 13]);
  h.update({ id: 'owner', projectGridColumns: 5 }); await h.flush(); assert.equal(h.value.columns, 13);
  last.resolve(); await h.flush();
  assert.equal(s.records.owner.projectGridColumns, 13); assert.equal(h.value.columns, 13);
  assert.equal(h.value.saving, false); assert.equal(h.value.saveError, null);
});

test('committed density saves survive navigation and a remount joins the same serialized writer', async () => {
  const first = deferred();
  const s = setup({ save: (_id, _input, count) => count === 1 ? first.promise : undefined });
  const home = s.mount(); home.value.setColumns(5); await home.flush(); home.dispose();
  const profile = s.mount({ id: 'owner', projectGridColumns: 2 }); await profile.flush();
  assert.equal(profile.value.columns, 5); assert.equal(profile.value.saving, true);
  profile.value.setColumns(9); await profile.flush(); assert.equal(s.writes.length, 1);
  first.resolve(); await profile.flush();
  assert.equal(profile.value.columns, 9); assert.equal(s.records.owner.projectGridColumns, 9);
  assert.deepEqual(s.writes.map(write => write.input.projectGridColumns), [5, 9]);
  assert.equal(s.invalidations, 2);
});

test('failure retains density and an inline error through refresh/navigation; retry only writes density', async () => {
  let fail = true;
  const s = setup({ save() { if (fail) throw Error('Save unavailable'); } });
  const h = s.mount(); h.value.setColumns(5); await h.flush();
  assert.equal(h.value.columns, 5); assert.equal(h.value.saveError, 'Save unavailable');
  assert.equal(h.value.saving, false); assert.equal(s.invalidations, 0);
  h.update({ id: 'owner', projectGridColumns: 2 }); await h.flush(); assert.equal(h.value.columns, 5);
  h.dispose(); const next = s.mount(); await next.flush();
  assert.equal(next.value.columns, 5); assert.equal(next.value.saveError, 'Save unavailable');
  fail = false; next.value.retry(); await next.flush();
  assert.equal(next.value.saveError, null); assert.equal(s.records.owner.projectGridColumns, 5);
  assert.equal(s.invalidations, 1);
});

test('a newer choice supersedes an older failure and pending writes cannot bleed into another profile', async () => {
  const first = deferred();
  const s = setup({ save: (_id, _input, count) => count === 1 ? first.promise : undefined });
  const h = s.mount(); h.value.setColumns(5); h.value.setColumns(7); await h.flush();
  h.update({ ...s.records.other }); await h.flush(); assert.equal(h.value.columns, 8);
  first.reject(Error('Older write failed')); await h.flush();
  assert.equal(h.value.columns, 8); assert.equal(h.value.saveError, null);
  assert.equal(s.records.owner.projectGridColumns, 7); assert.equal(s.records.other.projectGridColumns, 8);
  h.update({ ...s.records.owner }); await h.flush();
  assert.equal(h.value.columns, 7); assert.equal(h.value.saveError, null);
});

test('canonical density refreshes when no local choice is outstanding, without saving on mount', async () => {
  const s = setup(), h = s.mount({ id: 'owner' }); await h.flush();
  assert.equal(h.value.columns, 3); assert.equal(s.writes.length, 0);
  h.update({ id: 'owner', projectGridColumns: 6 }); await h.flush();
  assert.equal(h.value.columns, 6); assert.equal(s.writes.length, 0);
  h.update(null, false); await h.flush(); assert.equal(h.value.columns, 3);
  h.value.setColumns(4); await h.flush(); assert.equal(s.writes.length, 0);
});

test('the lightweight Home writer shares the same serialized density state and persists only columns', async () => {
  const first = deferred();
  const s = setup({ lightweight: true, save: (_id, _input, count) => count === 1 ? first.promise : undefined });
  const home = s.mount(); home.value.setColumns(5); home.value.setColumns(1); await home.flush();
  home.dispose();
  const profile = s.mount({ id: 'owner', projectGridColumns: 2 }); await profile.flush();
  assert.equal(profile.value.columns, 3); assert.equal(s.writes.length, 1);
  first.resolve(); await profile.flush();
  assert.deepEqual(s.writes.map(write => write.input), [{ projectGridColumns: 5 }, { projectGridColumns: 3 }]);
  assert.equal(s.records.owner.projectGridColumns, 3); assert.equal(s.invalidations, 2);
});

test('Home and Profile density stay independent across writes, remounts and sessions', async () => {
 const saved=new Map(); const storage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)};
 const s=setup({storage}),home=s.mount({...s.records.owner},true,'home'),profile=s.mount();
 home.value.setColumns(5);await home.flush();await profile.flush();
 assert.equal(home.value.columns,5);assert.equal(profile.value.columns,3);assert.equal(s.writes.length,0);
 profile.value.setColumns(4);await profile.flush();home.update({...s.records.owner});await home.flush();
 assert.equal(profile.value.columns,4);assert.equal(home.value.columns,5);assert.equal(s.writes.length,1);
 home.dispose();assert.equal(s.mount({...s.records.owner},true,'home').value.columns,5);
 const fresh=setup({storage,records:s.records});
 assert.equal(fresh.mount({...s.records.owner},true,'home').value.columns,5);
 assert.equal(fresh.mount({...s.records.owner}).value.columns,4);
 assert.equal(fresh.mount({...s.records.other},true,'home').value.columns,3);
});

test('drag previews update immediately without profile writes and final release saves once',async()=>{
 const s=setup(),profile=s.mount();
 for(const value of [3,4,7,9]) {profile.value.previewColumns(value);await profile.flush();}
 assert.equal(profile.value.columns,9);assert.equal(s.writes.length,0);
 profile.value.setColumns(9);await profile.flush();
 assert.equal(s.writes.length,1);assert.equal(s.writes[0].input.projectGridColumns,9);
});

test('WEB profile saves and MOBILE device choices never overwrite each other across refreshes and sessions', async () => {
  const saved = new Map(), storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  const s = setup({ storage, records: { owner: { id: 'owner', projectGridColumns: 6 } } });
  const web = s.mount(), mobile = s.mount({ ...s.records.owner }, true, 'profile', 'mobile');
  assert.equal(web.value.columns, 6); assert.equal(mobile.value.columns, 4);
  assert.equal(saved.size, 0, 'Opening a profile does not persist the default.');
  web.value.setColumns(4); await web.flush();
  mobile.update({ ...s.records.owner }); await mobile.flush();
  assert.equal(mobile.value.columns, 4, 'A desktop canonical refresh cannot change the mobile default.');
  mobile.value.setColumns(9); await mobile.flush();
  assert.equal(s.writes.length, 1); assert.equal(s.records.owner.projectGridColumns, 4);
  assert.equal(web.value.columns, 4); assert.equal(mobile.value.saving, false);
  mobile.value.previewColumns(2); await mobile.flush();
  assert.equal(saved.get('portalink.profile-grid-columns:mobile:owner'), '9', 'Previews do not persist.');
  mobile.value.setColumns(2); await mobile.flush();
  assert.equal(saved.get('portalink.profile-grid-columns:mobile:owner'), '2');
  mobile.dispose();
  assert.equal(s.mount({ ...s.records.owner }, true, 'profile', 'mobile').value.columns, 2);
  const fresh = setup({ storage, records: s.records });
  assert.equal(fresh.mount().value.columns, 4);
  assert.equal(fresh.mount({ ...s.records.owner }, true, 'profile', 'mobile').value.columns, 2);
  assert.equal(fresh.mount({ ...s.records.other }, true, 'profile', 'mobile').value.columns, 4);
});

test('a single mounted profile restores each presentation while a late WEB save finishes', async () => {
  const pending = deferred(), s = setup({ save: () => pending.promise }), h = s.mount();
  h.value.setColumns(5); await h.flush(); assert.equal(h.value.saving, true);
  h.present('mobile'); await h.flush(); assert.equal(h.value.columns, 4);
  h.value.setColumns(8); await h.flush(); assert.equal(h.value.saving, false);
  pending.resolve(); await h.flush(); h.update({ ...s.records.owner }); await h.flush();
  assert.equal(h.value.columns, 8); assert.equal(s.records.owner.projectGridColumns, 5);
  h.present('web'); await h.flush(); assert.equal(h.value.columns, 5); assert.equal(h.value.saving, false);
  h.present('mobile'); await h.flush(); assert.equal(h.value.columns, 8);
  assert.equal(s.writes.length, 1);
});

test('Home choices are independent by presentation and profile while legacy WEB choices are retained', async () => {
  const saved = new Map([['portalink.home-grid-columns:owner', '6']]);
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  const s = setup({ storage }), h = s.mount({ ...s.records.owner }, true, 'home');
  assert.equal(h.value.columns, 6);
  h.present('mobile'); await h.flush(); assert.equal(h.value.columns, 4);
  assert.equal(saved.has('portalink.home-grid-columns:mobile:owner'), false);
  h.value.setColumns(2); await h.flush();
  assert.equal(saved.get('portalink.home-grid-columns:owner'), '6');
  assert.equal(saved.get('portalink.home-grid-columns:mobile:owner'), '2');
  h.present('web'); await h.flush(); assert.equal(h.value.columns, 6);
  h.value.setColumns(9); await h.flush();
  h.present('mobile'); await h.flush(); assert.equal(h.value.columns, 2);
  const fresh = setup({ storage });
  assert.equal(fresh.mount({ ...fresh.records.owner }, true, 'home').value.columns, 9);
  assert.equal(fresh.mount({ ...fresh.records.owner }, true, 'home', 'mobile').value.columns, 2);
  assert.equal(fresh.mount({ ...fresh.records.other }, true, 'home', 'mobile').value.columns, 4);
  assert.equal(fresh.mount({ ...fresh.records.other }, true, 'home').value.columns, 3);
  assert.equal(s.writes.length, 0); assert.equal(s.invalidations, 0);
});

test('read-only visitors retain independent local slots and never save an owner layout', async () => {
  const s = setup(), visitor = s.mount({ ...s.records.other }, false);
  assert.equal(visitor.value.columns, 8); visitor.value.setColumns(4); await visitor.flush();
  visitor.present('mobile'); await visitor.flush(); assert.equal(visitor.value.columns, 4);
  visitor.value.setColumns(5); await visitor.flush();
  visitor.update({ ...s.records.other, projectGridColumns: 12 }, false); await visitor.flush();
  assert.equal(visitor.value.columns, 5);
  visitor.present('web'); await visitor.flush(); assert.equal(visitor.value.columns, 4);
  visitor.present('mobile'); await visitor.flush(); assert.equal(visitor.value.columns, 5);
  assert.equal(s.writes.length, 0); assert.equal(s.invalidations, 0);
});

test('shared WEB catalogue restores committed density across remounts and browser reloads', async () => {
  const saved = new Map(), storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  const s = setup({ storage });
  const creator = { ...s.records.owner };
  const shared = s.mount(creator, false, 'public-catalogue');
  assert.equal(shared.value.columns, 10, 'A fresh desktop shared catalogue starts at ten projects per row.');
  shared.update({ ...creator, projectGridColumns: 3 });
  await shared.flush();
  assert.equal(shared.value.columns, 10, 'Creator layout updates do not replace the shared-catalogue default.');
  shared.value.previewColumns(5);
  assert.equal(shared.value.columns, 5);
  assert.equal(saved.size, 0, 'Opening a catalogue or previewing the slider does not persist.');
  shared.value.setColumns(5);
  shared.dispose();

  const returned = s.mount(creator, false, 'public-catalogue');
  assert.equal(returned.value.columns, 5);
  returned.update({ ...creator, projectGridColumns: 7 });
  await returned.flush();
  assert.equal(returned.value.columns, 5);
  returned.value.previewColumns(9);
  returned.dispose();

  const fresh = setup({ storage });
  assert.equal(fresh.mount(creator, false, 'public-catalogue').value.columns, 5, 'An abandoned preview does not replace the committed value.');
  assert.equal(fresh.mount({ ...s.records.other }, false, 'public-catalogue').value.columns, 10);
  assert.equal(fresh.mount(creator, false, 'public-catalogue', 'mobile').value.columns, 2);
  assert.equal(fresh.mount(creator, false).value.columns, 3, 'The in-app profile does not read the shared preference.');
  assert.deepEqual([...saved], [['portalink.public-catalogue-grid-columns:web:owner', '5']]);
  assert.deepEqual(s.writes, []);
  assert.equal(s.invalidations, 0);
});

test('shared catalogue defaults and committed viewer choices are independent on mobile and desktop', async () => {
  const saved = new Map([['portalink.profile-grid-columns:mobile:owner', '9']]);
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  const creator = { id: 'owner', projectGridColumns: 11 };
  const s = setup({ storage, records: { owner: creator } });
  const shared = s.mount(creator, false, 'public-catalogue', 'mobile');
  assert.equal(shared.value.columns, 2, 'A private mobile profile preference is not a public viewer choice.');
  await shared.flush();
  assert.equal(saved.size, 1, 'Opening defaults writes neither preference nor profile.');
  shared.value.setColumns(3); await shared.flush();
  assert.equal(saved.get('portalink.public-catalogue-grid-columns:mobile:owner'), '3');
  shared.present('web'); await shared.flush();
  assert.equal(shared.value.columns, 10);
  shared.value.setColumns(5); await shared.flush();
  shared.present('mobile'); await shared.flush();
  assert.equal(shared.value.columns, 3);
  shared.value.previewColumns(12); await shared.flush();
  shared.dispose();

  const fresh = setup({ storage, records: { owner: creator } });
  assert.equal(fresh.mount(creator, false, 'public-catalogue', 'mobile').value.columns, 3, 'Reload keeps the committed mobile choice, not a preview.');
  assert.equal(fresh.mount(creator, false, 'public-catalogue').value.columns, 5, 'The existing desktop key retains its viewer choice.');
  assert.equal(fresh.mount(creator, true, 'profile', 'mobile').value.columns, 9, 'Private mobile profile density stays separate.');
  assert.equal(fresh.mount(creator, true, 'profile').value.columns, 11, 'Authored desktop profile density is preserved.');
  assert.equal(fresh.mount(creator, true, 'home', 'mobile').value.columns, 4, 'The platform Home default is unchanged.');
  assert.equal(saved.get('portalink.profile-grid-columns:mobile:owner'), '9');
  assert.equal(creator.projectGridColumns, 11);
  assert.deepEqual(s.writes, []); assert.deepEqual(fresh.writes, []);
  assert.equal(s.invalidations, 0); assert.equal(fresh.invalidations, 0);
});


test('opt-in catalogue profile default starts at five without a save and explicit three remains authored', async () => {
  const s = setup({ lightweight: true });
  const owner = s.mount({ ...s.records.owner }, true, 'profile', 'web', { defaultWebProfileColumns: 5 });
  const visitor = s.mount({ ...s.records.owner }, false, 'profile', 'web', { defaultWebProfileColumns: 5 });
  await owner.flush(); await visitor.flush();
  assert.equal(owner.value.columns, 5); assert.equal(visitor.value.columns, 5);
  assert.deepEqual(s.writes, []); assert.equal(s.records.owner.projectGridColumns, 2);
  owner.value.setColumns(3); await owner.flush();
  assert.deepEqual(s.writes.map(write => write.input.projectGridColumns), [3]);
  assert.equal(s.records.owner.projectGridColumns, 3);
  owner.update({ ...s.records.owner }); await owner.flush();
  assert.equal(owner.value.columns, 3);
  visitor.update({ ...s.records.owner }); await visitor.flush();
  assert.equal(visitor.value.columns, 3);
  owner.dispose(); visitor.dispose();
});

test('catalogue default option preserves saved layouts and does not change Home, public or phone defaults', async () => {
  const s = setup({ records: { owner: { id: 'owner', projectGridColumns: 8 } } });
  const owner = s.mount({ ...s.records.owner }, true, 'profile', 'web', { defaultWebProfileColumns: 5 });
  assert.equal(owner.value.columns, 8);
  owner.present('mobile'); await owner.flush(); assert.equal(owner.value.columns, 4);
  owner.present('web'); await owner.flush(); assert.equal(owner.value.columns, 8);
  const home = s.mount({ ...s.records.owner }, true, 'home', 'web', { defaultWebProfileColumns: 5 });
  const shared = s.mount({ ...s.records.owner }, false, 'public-catalogue', 'web', { defaultWebProfileColumns: 5 });
  assert.equal(home.value.columns, 3); assert.equal(shared.value.columns, 10);
  assert.deepEqual(s.writes, []);
  owner.dispose(); home.dispose(); shared.dispose();
});
