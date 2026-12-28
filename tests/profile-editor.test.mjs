import { sourceModule } from './helpers/source-module.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const compiled = new Map();
function load(path, dependencies = {}) {
  if (!compiled.has(path)) {
    compiled.set(path, ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  const exports = {};
  vm.runInNewContext(compiled.get(path), {
    exports, URL, Error,
    require(name) {
      if (name.endsWith('/textFormatting')) return sourceModule('src/components/text/textFormatting.ts');
      if (name.endsWith('/textFormatting')) return sourceModule('src/components/text/textFormatting.ts');
      assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
  });
  return exports;
}
const plain = value => JSON.parse(JSON.stringify(value));
const shareModel = load('../src/features/sharing/shareModel.ts');
const validation = load('../src/features/profile/validation.ts',{'../sharing/shareModel':shareModel});
const profileLinks = load('../src/features/profile/profileLinks.ts', {
  '../../components/profile/categoryIcons': { profileLinkIconNames: ['globe', 'instagram'] },
});

function harness(overrides = {}, options = {}) {
  const record = {
    id: 'creator', name: 'Original Name', headline: 'Original bio', location: 'Portland',
    isPrivate: false, links: [{ label: 'Portfolio', href: 'example.com', iconName: 'globe' }],
    socialLinks: {}, ...overrides,
  };
  const slots = [];
  const effects = [];
  const writes = [];
  let cursor = 0, dirty = true, current, isOpen = true, invalidations = 0, clears = 0, reads = 0;
  const equalDeps = (before, after) => before && after && before.length === after.length
    && before.every((value, index) => Object.is(value, after[index]));
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => {
        const value = typeof next === 'function' ? next(slots[i]) : next;
        if (!Object.is(value, slots[i])) { slots[i] = value; dirty = true; }
      }];
    },
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useMemo(compute, deps) {
      const i = cursor++;
      if (!slots[i] || !equalDeps(slots[i].deps, deps)) slots[i] = { value: compute(), deps };
      return slots[i].value;
    },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(effect, deps) {
      const i = cursor++;
      if (slots[i] && equalDeps(slots[i].deps, deps)) return;
      const previous = slots[i];
      const slot = slots[i] = { deps };
      effects.push(() => { previous?.cleanup?.(); slot.cleanup = effect(); });
    },
  };
  const avatar = {
    avatar: null, error: null,
    clear() { avatar.avatar = null; clears++; },
  };
  const banner = {
    banner: undefined, position: undefined, sourceUrl: undefined, previewUrl: null, error: null, busy: false, dirty: false,
    reset() { banner.banner = undefined; banner.position = undefined; banner.sourceUrl = undefined; banner.error = null; banner.busy = false; banner.dirty = false; },
  };
  const profiles = {
    async getProfile(id) { assert.equal(id, record.id); reads++; return plain(record); },
    async updateProfile(id, input) {
      writes.push({ id, input: plain(input) });
      await options.updateProfile?.(id, input);
      Object.assign(record, plain(input));
    },
  };
  const invalidateProfiles = () => { invalidations++; };
  const asyncAction = load('../src/hooks/useAsyncAction.ts', { react });
  const { useProfileEditor } = load('../src/features/profile/useProfileEditor.ts', {
    react,
    '../employer/employer': load('../src/features/employer/employer.ts'),
    '../../contexts/ServicesContext': { useServices: () => ({ profiles }) },
    '../../contexts/ProfileDataContext': { useProfileData: () => ({ invalidateProfiles }) },
    '../../hooks/useAsyncAction': asyncAction,
    './validation': validation,
    './profileLinks': profileLinks,
    './useProfileOnboarding': { useAvatarSelection: () => avatar },
    './useBannerSelection': { useBannerSelection: (_id, open) => { if (!open) banner.reset(); return banner; } },
  });
  return {
    writes, record,
    get current() { return current; },
    get invalidations() { return invalidations; },
    get clears() { return clears; },
    get reads() { return reads; },
    setOpen(value) { isOpen = value; dirty = true; },
    chooseAvatar(value) { avatar.avatar = value; dirty = true; },
    chooseBanner(value) { banner.banner = value; banner.position = null; banner.dirty = true; dirty = true; },
    setBannerState(value) { Object.assign(banner, value); dirty = true; },
    async flush() {
      for (let iteration = 0; iteration < 20; iteration++) {
        if (dirty) {
          dirty = false;
          cursor = 0;
          current = useProfileEditor(record.id, isOpen);
          effects.splice(0).forEach(effect => effect());
        }
        await new Promise(resolve => setImmediate(resolve));
        if (!dirty) return current;
      }
      assert.fail('Profile editor did not settle');
    },
    async submit() { await current.submit(); return this.flush(); },
  };
}

test('legacy account and Timeline flags never become editable draft fields or outgoing profile changes', async () => {
  for (const flags of [{ isPrivate: true, showJourney: false }, { isPrivate: false, showJourney: true }, { isPrivate: undefined, showJourney: undefined }]) {
    const h = harness(flags);
    await h.flush();
    assert.equal(h.current.phase, 'editing'); assert.equal(h.current.isDirty, false); assert.equal(h.current.canSave, false);
    for (const field of ['headline', 'isPrivate', 'showJourney']) assert.equal(Object.hasOwn(h.current.fields, field), false);
    assert.equal(h.current.setVisibility, undefined); assert.equal(h.current.setShowJourney, undefined);
    h.current.setField('name', 'Updated Name'); await h.flush();
    assert.equal(h.current.isDirty, true); assert.equal(h.current.canSave, true);
    assert.equal(h.writes.length, 0); assert.equal(h.invalidations, 0);
    await h.submit();
    assert.deepEqual(h.writes, [{ id: 'creator', input: { name: 'Updated Name' } }]);
    assert.equal(h.record.headline, 'Original bio'); assert.equal(h.invalidations, 1); assert.equal(h.current.phase, 'saved');
  }
});

test('Save stays disabled while a staged name or link is invalid and recovers after correction', async () => {
  const h = harness();
  await h.flush();
  h.current.setField('name', '   ');
  await h.flush();
  assert.equal(h.current.isDirty, true);
  assert.equal(h.current.canSave, false);
  assert.equal(h.writes.length, 0);
  h.current.setField('name', 'Corrected name');
  const id = h.current.fields.links[0].id;
  h.current.setProfileLink(id, { href: 'javascript:alert(1)' });
  await h.flush();
  assert.equal(h.current.canSave, false);
  h.current.setProfileLink(id, { href: 'https://example.com', label: '   ' });
  await h.flush();
  assert.equal(h.current.canSave, false);
  h.current.setProfileLink(id, { label: 'Portfolio' });
  await h.flush();
  assert.equal(h.current.canSave, true);
  assert.equal(h.writes.length, 0);
});

test('a confirmed new link joins the shared draft with complete details and is persisted only by Save', async () => {
  const h = harness();
  await h.flush();
  const id = h.current.addProfileLink({ label: 'Studio', href: 'https://studio.example.com', iconName: 'globe' });
  await h.flush();
  assert.ok(id);
  assert.equal(h.current.fields.links.length, 2);
  assert.equal(h.current.fields.links[1].label, 'Studio');
  assert.equal(h.current.canSave, true);
  assert.equal(h.writes.length, 0);
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].input.links[1].label, 'Studio');
  assert.equal(Object.hasOwn(h.writes[0].input.links[1], 'id'), false);
});

test('existing citation visibility stays editable on legacy public-only profiles without writing retired privacy flags', async () => {
  const h = harness({ isPrivate: true, showJourney: false });
  await h.flush();
  h.current.setCitationPreference('showIncomingCitations', false); await h.flush();
  assert.equal(h.writes.length, 0); assert.equal(h.current.isDirty, true);
  await h.submit();
  assert.deepEqual(h.writes[0].input, { showIncomingCitations: false });
  assert.equal(h.record.headline, 'Original bio');
});

test('a name-only save omits Bio and retired privacy flags while preserving independent edits', async () => {
  for (const overrides of [{}, { headline: undefined, isPrivate: undefined }]) {
    const h = harness(overrides);
    await h.flush();
    assert.equal(Object.hasOwn(h.current.fields, 'headline'), false);
    assert.equal(Object.hasOwn(h.current.fields, 'isPrivate'), false);
    h.current.setField('name', '  Updated Name  ');
    // Another profile surface may save these fields while this editor is open.
    h.record.headline = 'Independent bio';
    h.record.isPrivate = true;
    await h.flush();
    await h.submit();
    assert.equal(h.writes[0].input.name, 'Updated Name');
    for (const omitted of ['headline', 'isPrivate', 'avatar']) {
      assert.equal(Object.hasOwn(h.writes[0].input, omitted), false, `${omitted} must remain untouched`);
    }
    assert.equal(h.record.headline, 'Independent bio');
  }
});

test('existing Bio text cannot block saving unrelated profile fields', async () => {
  const h = harness({ headline: 'x'.repeat(81) });
  await h.flush(); h.current.setField('name', 'Updated Name'); await h.flush(); await h.submit();
  assert.deepEqual(h.writes[0].input, { name: 'Updated Name' });
  assert.equal(h.record.headline, 'x'.repeat(81));
});

test('closing discards unsaved fields, avatar, validation errors and save state', async () => {
  const h = harness();
  await h.flush();
  const linkId = h.current.fields.links.find(link => !link.action).id;
  h.current.setField('name', '');
  h.current.setProfileLink(linkId, { href: 'javascript:alert(1)' });
  h.chooseAvatar({ file: { name: 'replacement.webp' } });
  await h.flush();
  await h.submit();
  assert.ok(h.current.fieldErrors.name);
  assert.ok(h.current.linkErrors[linkId].href);
  h.setOpen(false);
  await h.flush();
  assert.equal(h.current.fields, null);
  assert.equal(h.current.profile, null);
  assert.equal(h.current.avatar.avatar, null);
  assert.equal(h.current.isDirty, false);
  assert.equal(h.current.save.status, 'idle');
  assert.deepEqual(plain(h.current.fieldErrors), {});
  assert.deepEqual(plain(h.current.linkErrors), {});
  assert.equal(h.clears, 1);
  assert.equal(h.writes.length, 0);
  h.setOpen(true);
  await h.flush();
  assert.equal(h.reads, 2);
  assert.equal(h.current.fields.name, 'Original Name');
  assert.equal(h.record.headline, 'Original bio');
  assert.equal(Object.hasOwn(h.current.fields, 'isPrivate'), false);
  assert.equal(h.current.fields.links.find(link => !link.action).href, 'example.com');
  assert.equal(h.current.isDirty, false);
  assert.equal(h.current.phase, 'editing');
});

test('a save completing after close cannot mark the next opening as saved', async () => {
  let finishSave;
  const h = harness({}, { updateProfile: () => new Promise(resolve => { finishSave = resolve; }) });
  await h.flush();
  h.current.setField('name', 'Pending name');
  await h.flush();
  const pending = h.current.submit();
  await h.flush();
  assert.equal(h.current.phase, 'saving');
  h.setOpen(false);
  await h.flush();
  h.setOpen(true);
  await h.flush();
  assert.equal(h.current.phase, 'editing');
  assert.equal(Object.hasOwn(h.current.fields, 'isPrivate'), false);
  finishSave();
  await pending;
  await h.flush();
  assert.equal(h.current.phase, 'editing');
  assert.equal(h.current.save.status, 'idle');
  assert.equal(Object.hasOwn(h.current.fields, 'isPrivate'), false);
});

test('existing name, location and link validation still prevents invalid service writes', async () => {
  const h = harness();
  await h.flush();
  for (const name of [' ', 'n'.repeat(49)]) {
    h.current.setField('name', name);
    await h.flush();
    await h.submit();
    assert.ok(h.current.fieldErrors.name);
    assert.equal(h.writes.length, 0);
  }
  h.current.setField('name', '  Valid Name  ');
  h.current.setField('location', 'l'.repeat(49));
  await h.flush();
  await h.submit();
  assert.equal(h.current.fieldErrors.name, null);
  assert.match(h.current.fieldErrors.location, /48/);
  assert.equal(h.writes.length, 0);
  h.current.setField('location', '  New City  ');
  await h.flush();
  const linkId = h.current.fields.links.find(link => !link.action).id;
  for (const label of [' ', 'l'.repeat(49)]) {
    h.current.setProfileLink(linkId, { label });
    await h.flush();
    await h.submit();
    assert.ok(h.current.linkErrors[linkId].label);
    assert.equal(h.writes.length, 0);
  }
  h.current.setProfileLink(linkId, { label: '  My Work  ' });
  for (const href of ['', 'javascript:alert(1)', 'https://example.com/has space']) {
    h.current.setProfileLink(linkId, { href });
    await h.flush();
    await h.submit();
    assert.ok(h.current.linkErrors[linkId].href);
    assert.equal(h.writes.length, 0);
  }
  h.current.setProfileLink(linkId, { href: '  example.com/work  ' });
  await h.flush();
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].input.name, 'Valid Name');
  assert.equal(h.writes[0].input.location, 'New City');
  assert.deepEqual(h.writes[0].input.links.filter(link => !link.action), [{ label: 'My Work', href: 'example.com/work', iconName: 'globe' }]);
  assert.deepEqual(h.writes[0].input.socialLinks, {});
});

test('failed profile save keeps edits for retry and only confirms persisted values on reopen', async () => {
  let fail=true; const h=harness({}, {updateProfile:async()=>{if(fail)throw Error('Save denied');}});
  await h.flush(); h.current.setField('name','Saved name'); h.current.setField('location','Saved city');
  await h.flush(); await h.submit(); assert.equal(h.current.phase,'failed'); assert.equal(h.invalidations,0);
  assert.equal(h.current.fields.name,'Saved name'); assert.equal(h.record.name,'Original Name');
  fail=false; await h.submit(); assert.equal(h.current.phase,'saved'); assert.equal(h.invalidations,1);
  h.setOpen(false); await h.flush(); h.setOpen(true); await h.flush();
  assert.equal(h.current.fields.name,'Saved name'); assert.equal(h.current.fields.location,'Saved city'); assert.equal(Object.hasOwn(h.current.fields, 'isPrivate'), false);
});

test('standard profile actions default on without dirtying new or legacy links on a name-only save', async () => {
  for (const overrides of [
    { links: [], socialLinks: {} },
    { links: undefined, socialLinks: { instagram: 'instagram.com/creator' } },
    {},
  ]) {
    const h = harness(overrides);
    const originalLinks = h.record.links === undefined ? undefined : plain(h.record.links);
    const originalSocialLinks = plain(h.record.socialLinks);
    await h.flush();
    const actions = h.current.fields.links.filter(link => link.action);
    assert.deepEqual(plain(actions.map(link => link.action)), []);
    assert.ok(actions.every(link => link.hidden === false));
    assert.equal(h.current.isDirty, false);
    assert.equal(h.current.canSave, false);
    assert.equal(h.writes.length, 0);
    h.current.setField('name', 'Updated Name');
    await h.flush();
    await h.submit();
    assert.deepEqual(h.writes[0].input, { name: 'Updated Name' });
    assert.deepEqual(h.record.links, originalLinks);
    assert.deepEqual(h.record.socialLinks, originalSocialLinks);
  }
});

test('fixed actions stay outside editable links while external order persists', async () => {
  const h=harness({links:[{action:'message',label:'Message',href:'',hidden:true},{label:'One',href:'one.example',iconName:'globe'},{label:'Two',href:'two.example',iconName:'globe'}]});
  await h.flush();
  assert.equal(h.current.fields.links.length,2);
  assert.equal(h.current.fields.links.some(link=>link.action),false);
  h.current.reorderProfileLinks(h.current.fields.links.map(link=>link.id).reverse());
  await h.flush();await h.submit();
  assert.deepEqual(h.record.links.map(link=>link.label),['Two','One']);
  h.setOpen(false);await h.flush();h.setOpen(true);await h.flush();
  assert.deepEqual(plain(h.current.fields.links.map(link=>link.label)),['Two','One']);
});

test('twenty external links retain their limit independently of fixed actions',async()=>{
  const links=Array.from({length:20},(_,i)=>({label:`Website ${i}`,href:`https://example.com/${i}`,iconName:'globe'}));
  const h=harness({links});await h.flush();
  assert.equal(h.current.fields.links.length,20);
  assert.equal(h.current.addProfileLink(),null);
});

test('unknown action metadata cannot bypass external-link URL validation', async () => {
  const h = harness({ links: [
    { action: 'unknown-action', hidden: true, label: 'Untrusted link', href: 'javascript:alert(1)' },
  ] });
  await h.flush();
  const link = h.current.fields.links.find(item => item.label === 'Untrusted link');
  assert.ok(link);
  assert.equal(Object.hasOwn(link, 'action'), false);
  assert.equal(Object.hasOwn(link, 'hidden'), false);
  h.current.setField('name', 'Updated Name');
  await h.flush();
  await h.submit();
  assert.ok(h.current.linkErrors[link.id].href);
  assert.equal(h.writes.length, 0);
  h.current.setProfileLink(link.id, { href: 'https://example.com/safe' });
  await h.flush();
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.deepEqual(h.writes[0].input.links.filter(item => !item.action), [
    { label: 'Untrusted link', href: 'https://example.com/safe', iconName: 'globe' },
  ]);
});

test('an old Timeline opt-out cannot dirty or re-enter a save through citation editing', async () => {
  for (const showJourney of [false, undefined]) {
    const h = harness({ showJourney }); await h.flush();
    assert.equal(Object.hasOwn(h.current.fields, 'showJourney'), false);
    assert.equal(h.current.setShowJourney, undefined); assert.equal(h.current.isDirty, false);
    h.current.setCitationPreference('showOutgoingCitations', false); await h.flush();
    assert.equal(h.writes.length, 0); assert.equal(h.current.isDirty, true);
    await h.submit(); assert.deepEqual(h.writes[0].input, { showOutgoingCitations: false });
  }
});

test('short headline seeds from Bio, saves independently, and never rewrites the long Bio', async () => {
  const h = harness({headline:'Designer\nA much longer story.'}); await h.flush();
  assert.equal(h.current.fields.portfolioHeadline,'Designer');
  h.current.setField('portfolioHeadline','Product designer'); await h.flush(); await h.submit();
  assert.equal(h.writes[0].input.portfolioHeadline,'Product designer');
  assert.equal(Object.hasOwn(h.writes[0].input,'headline'),false);
  assert.equal(h.record.headline,'Designer\nA much longer story.');
});
test('public contact requires an explicitly supplied address and opt-out clears it', async () => {
  const h=harness();await h.flush();h.current.setEmployerFlag('contactEmailPublic',true);await h.flush();await h.submit();
  assert.equal(h.writes.length,0);assert.ok(h.current.fieldErrors.contactEmail);
  h.current.setField('contactEmail','portfolio@example.invalid');await h.flush();await h.submit();
  assert.equal(h.writes[0].input.contactEmailPublic,true);assert.equal(h.writes[0].input.contactEmail,'portfolio@example.invalid');
  const off=harness({contactEmailPublic:true,contactEmail:'portfolio@example.invalid'});await off.flush();
  off.current.setEmployerFlag('contactEmailPublic',false);off.current.setEmployerFlag('allowPdfDownload',false);await off.flush();await off.submit();
  assert.equal(off.writes[0].input.contactEmail,'');assert.equal(off.writes[0].input.allowPdfDownload,false);
});
test('headline length is validated before any profile write', async () => {
  const h=harness();await h.flush();h.current.setField('portfolioHeadline','a'.repeat(81));await h.flush();await h.submit();
  assert.equal(h.writes.length,0);assert.ok(h.current.fieldErrors.portfolioHeadline);
});

test('banner upload and removal are explicit profile patches while unrelated saves preserve it', async () => {
  const prepared = { file: { type: 'image/png', size: 15 }, fileName: 'banner.png', sizeBytes: 15, widthPixels: 1920, heightPixels: 600 };
  for (const value of [prepared, null]) {
    const h = harness({ bannerUrl: 'https://images.example.test/saved-banner.png' }); await h.flush();
    assert.equal(h.current.isDirty, false);
    h.chooseBanner(value); await h.flush(); assert.equal(h.current.canSave, true);
    assert.equal(h.writes.length, 0); await h.submit();
    assert.deepEqual(h.writes[0].input, { banner: value, bannerPosition: null }); assert.equal(h.invalidations, 1);
  }
  const unrelated = harness({ bannerUrl: 'https://images.example.test/saved-banner.png' }); await unrelated.flush();
  unrelated.current.setField('name', 'Changed name'); await unrelated.flush(); await unrelated.submit();
  assert.deepEqual(unrelated.writes[0].input, { name: 'Changed name' });
});

test('banner preparation and errors prevent all profile writes until corrected or undone', async () => {
  const h = harness(); await h.flush(); h.current.setField('name', 'Changed name'); await h.flush();
  h.setBannerState({ busy: true }); await h.flush(); assert.equal(h.current.canSave, false); await h.submit(); assert.equal(h.writes.length, 0);
  h.setBannerState({ busy: false, error: 'Unreadable banner' }); await h.flush(); assert.equal(h.current.canSave, false); await h.submit(); assert.equal(h.writes.length, 0);
  h.setBannerState({ error: null }); await h.flush(); assert.equal(h.current.canSave, true); await h.submit(); assert.equal(h.writes.length, 1);
});

test('a failed banner save retains the selected file and removal for an explicit retry', async () => {
  for (const value of [{ file: { type: 'image/webp', size: 8 }, fileName: 'banner.webp', sizeBytes: 8, widthPixels: 1600, heightPixels: 500 }, null]) {
    let fail = true;
    const h = harness({}, { updateProfile: async () => { if (fail) throw Error('Banner save failed'); } }); await h.flush();
    h.chooseBanner(value); await h.flush(); await h.submit();
    assert.equal(h.current.phase, 'failed'); assert.equal(h.invalidations, 0); assert.equal(h.current.banner.banner, value); assert.equal(h.current.canSave, true);
    fail = false; await h.submit(); assert.equal(h.current.phase, 'saved'); assert.equal(h.invalidations, 1);
    assert.deepEqual(h.writes[0].input, h.writes[1].input);
  }
});

test('closing the profile editor discards a staged banner without a service write', async () => {
  const h = harness(); await h.flush(); h.chooseBanner(null); await h.flush();
  assert.equal(h.current.isDirty, true); h.setOpen(false); await h.flush(); h.setOpen(true); await h.flush();
  assert.equal(h.current.banner.banner, undefined); assert.equal(h.current.isDirty, false); assert.equal(h.writes.length, 0);
});

test('repositioning saves only framing and the expected original URL, retaining a failed draft for retry', async () => {
  let fail = true;
  const source = 'https://images.example.test/original.gif', position = { x: .2, y: .8, zoom: 2 };
  const h = harness({ bannerUrl: source, bannerPosition: { x: .5, y: .5, zoom: 1 } }, { updateProfile: async () => { if (fail) throw Error('This banner changed in another editor.'); } });
  await h.flush(); h.setBannerState({ position, sourceUrl: source, dirty: true }); await h.flush();
  assert.equal(h.current.canSave, true); assert.equal(h.writes.length, 0); await h.submit();
  assert.deepEqual(h.writes[0].input, { bannerPosition: position, bannerSourceUrl: source });
  assert.equal(h.current.phase, 'failed'); assert.equal(h.current.banner.position, position); assert.equal(h.current.canSave, true);
  fail = false; await h.submit(); assert.equal(h.current.phase, 'saved'); assert.deepEqual(h.writes[1].input, h.writes[0].input);
  const reset = harness({ bannerUrl: source, bannerPosition: position }); await reset.flush();
  reset.setBannerState({ position: null, sourceUrl: source, dirty: true }); await reset.flush(); await reset.submit();
  assert.deepEqual(reset.writes[0].input, { bannerPosition: null, bannerSourceUrl: source });
});


test('unsupported profile fields are absent from the editor UI',()=>{
  const source=fs.readFileSync(new URL('../src/features/profile/ProfileEditorDialog.tsx',import.meta.url),'utf8');
  for(const id of ['profile-editor-headline','profile-editor-school','profile-editor-availability','profile-editor-contact'])assert.equal(source.includes(id),false);
  assert.equal(source.includes('Show a contact email publicly'),false);
  for (const removed of ['Account visibility', 'Show Timeline publicly', 'editor.setVisibility', 'editor.setShowJourney']) assert.equal(source.includes(removed), false);
});
