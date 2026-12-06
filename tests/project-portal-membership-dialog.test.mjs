import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

const project = { id: 'project-a', profileId: 'owner', title: 'Existing work' };
const portals = [
  { id: 'original', label: 'Original placement', iconName: 'folder' },
  { id: 'second', label: 'Design', iconName: 'folder' },
  { id: 'third', label: 'Photography', iconName: 'folder' },
];
const membership = (ids = ['original']) => ({ primaryPortalId: 'original', selectedPortalIds: ids, portals });
const nodes = tree => React.isValidElement(tree)
  ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const text = tree => React.isValidElement(tree) ? React.Children.toArray(tree.props.children).map(text).join('')
  : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';

// Execute both production components. Only DOM focus/portal boundaries and
// services are substituted; confirmation locks, errors, state and UI handlers
// remain the actual implementations. This does not establish browser geometry.
function fixture({ selected = ['original'], authenticated = true, viewer = 'owner', get, save, presentation = 'mobile' } = {}) {
  const auth = { isAuthenticated: authenticated, viewerProfileId: viewer };
  const scopes = new Map(), reads = [], saves = [], closed = [], invalidations = [];
  let scope, cursor, tree, outer, dirty = true, mounted = true, effects = [], props = { project, onClose: () => closed.push('close') };
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = { ...React,
    useState(initial) {
      const index = cursor++, owner = scope;
      const slot = owner[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, update => {
        if (!mounted) return;
        const value = typeof update === 'function' ? update(slot.value) : update;
        if (!Object.is(slot.value, value)) { slot.value = value; dirty = true; }
      }];
    },
    useRef(value) { const index = cursor++; return scope[index] ??= { current: value }; },
    useId() { const index = cursor++; return (scope[index] ??= { id: `portal-confirm-${index}` }).id; },
    useEffect(effect, deps) {
      const index = cursor++, owner = scope, previous = owner[index];
      if (!same(previous?.deps, deps)) {
        owner[index] = { deps };
        effects.push(() => { previous?.cleanup?.(); owner[index].cleanup = effect(); });
      }
    },
  };
  const { ConfirmationDialog } = sourceModule('src/components/ui/ConfirmationDialog.tsx', {
    react, 'react-dom': { createPortal: node => node },
    '../../hooks/useDialogViewport': { useDialogViewport: () => react.useRef(null) },
    '../../hooks/useModalFocus': { useModalFocus() {} },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    './ModalPortal': { ModalPortal: 'ModalPortal' },
    '../../presentation/mobile/MobileBackNavigation': { ScreenBack: 'ScreenBack' },
    './DestructiveWarning': { DestructiveWarning: 'DestructiveWarning' },
    'lucide-react': { CheckIcon: 'CheckIcon' }, './InterfaceIcon': { InterfaceIcon: 'InterfaceIcon' },
    './confirmation-dialog.css': {},
  }, { document: { activeElement: null, fullscreenElement: null }, Error });
  const services = { projects: {
    getPortalMemberships(id) { reads.push(id); return get ? get(id) : Promise.resolve(membership(selected)); },
    setPortalMemberships(id, ids) { saves.push([id, [...ids]]); return save ? save(id, ids) : Promise.resolve(); },
  } };
  const { ProjectPortalMembershipDialog } = sourceModule('src/features/projects/ProjectPortalMembershipDialog.tsx', {
    react, '../../contexts/AuthContext': { useAuth: () => auth },
    '../../contexts/ProfileDataContext': { useProfileData: () => ({ invalidateProfiles: () => invalidations.push('invalidate') }) },
    '../../contexts/ServicesContext': { useServices: () => services },
    '../../components/profile/categoryIcons': { getCategoryIcon: name => name },
    '../../components/ui/Button': { Button: 'RetryButton' },
    '../../components/ui/InterfaceIcon': { InterfaceIcon: 'InterfaceIcon' },
    '../../components/ui/ConfirmationDialog': { ConfirmationDialog },
  }, { Error });
  const run = (name, action) => { scope = scopes.get(name) ?? []; scopes.set(name, scope); cursor = 0; return action(); };
  const render = () => {
    let passes = 0;
    do {
      assert.ok(++passes < 30, 'render effects must settle'); dirty = false; effects = [];
      outer = run('membership', () => ProjectPortalMembershipDialog(props));
      tree = outer ? run('confirmation', () => ConfirmationDialog(outer.props)) : null;
      for (const effect of effects) effect();
    } while (dirty);
    return tree;
  };
  const current = () => dirty ? render() : tree;
  const input = id => {
    const label = nodes(current()).find(node => node.type === 'label' && text(node).includes(portals.find(p => p.id === id).label));
    assert.ok(label, `Portal ${id} must be visible`);
    return nodes(label).find(node => node.type === 'input');
  };
  const button = label => nodes(current()).find(node => node.type === 'button' && text(node) === label);
  render();
  return {
    auth, reads, saves, closed, invalidations, input, button,
    get tree() { return current(); }, get outer() { current(); return outer; },
    async flush() { for (let i = 0; i < 20; i++) { current(); await Promise.resolve(); } return current(); },
    change(id, checked, force = false) {
      const control = input(id), fieldset = nodes(current()).find(node => node.type === 'fieldset');
      if (!force) assert.ok(!control.props.disabled && !fieldset?.props.disabled, 'native disabled controls cannot change');
      control.props.onChange({ currentTarget: { checked } }); current();
    },
    click(label) { const control = button(label); assert.ok(control, label); control.props.onClick(); current(); },
    retryLoad() { nodes(current()).find(node => node.type === 'RetryButton').props.onClick(); current(); },
    replaceProject(next) { props = { ...props, project: next }; dirty = true; current(); },
    dispose() { for (const owner of scopes.values()) for (const slot of owner) slot?.cleanup?.(); mounted = false; },
  };
}

for (const presentation of ['mobile', 'web']) {
  test(`${presentation}: full memberships can add a Portal, remove the original, and save the exact remaining union`, async () => {
    const h = fixture({ presentation, selected: ['original', 'third'] });
    await h.flush();
    assert.equal(h.input('original').props.checked, true); assert.equal(h.input('third').props.checked, true);
    assert.equal(h.button('Save').props.disabled, true);
    assert.match(text(h.tree), /Keep at least one Portal selected/);
    assert.doesNotMatch(text(h.tree), /Original Portal/);
    h.change('second', true); h.change('original', false);
    assert.equal(h.input('original').props.checked, false);
    assert.equal(h.button('Save').props.disabled, false);
    h.click('Save'); await h.flush();
    assert.deepEqual(h.saves, [['project-a', ['third', 'second']]]);
    assert.deepEqual(h.invalidations, ['invalidate']); assert.deepEqual(h.closed, ['close']);
  });
}

test('the final selected Portal is disabled and its handler also refuses a forced empty selection', async () => {
  const h = fixture(); await h.flush();
  assert.equal(h.input('original').props.disabled, true);
  h.change('original', false, true);
  assert.equal(h.input('original').props.checked, true);
  h.change('second', true); h.change('original', false);
  assert.equal(h.input('second').props.disabled, true);
  h.change('second', false, true);
  assert.equal(h.input('second').props.checked, true); assert.equal(h.input('original').props.checked, false);
});

test('returning to the original set disables Save regardless of selection order, without a service write', async () => {
  const h = fixture({ selected: ['original', 'third'] }); await h.flush();
  h.change('original', false); h.change('original', true);
  assert.equal(h.button('Save').props.disabled, true);
  h.click('Save'); await h.flush(); assert.deepEqual(h.saves, []);
  h.change('second', true); h.change('second', false);
  assert.equal(h.button('Save').props.disabled, true);
});

test('pending confirmation disables edits, blocks repeated Save and Cancel, and closes only after acknowledgement', async () => {
  const write = deferred(), h = fixture({ save: () => write.promise }); await h.flush();
  h.change('second', true); h.change('original', false); h.click('Save'); await h.flush();
  assert.equal(nodes(h.tree).find(node => node.type === 'fieldset').props.disabled, true);
  assert.equal(h.button('Saving…').props.disabled, true); assert.equal(h.button('Cancel').props.disabled, true);
  h.click('Saving…'); h.click('Cancel'); await h.flush();
  assert.equal(h.saves.length, 1); assert.deepEqual(h.closed, []); assert.deepEqual(h.invalidations, []);
  write.resolve(); await h.flush();
  assert.deepEqual(h.invalidations, ['invalidate']); assert.deepEqual(h.closed, ['close']);
});

test('a save failure preserves the selection and real confirmation error, then retries the same full set', async () => {
  let attempt = 0;
  const h = fixture({ save: () => ++attempt === 1 ? Promise.reject(new Error('Save failed; retry safely.')) : Promise.resolve() });
  await h.flush(); h.change('second', true); h.change('original', false); h.click('Save'); await h.flush();
  assert.equal(h.input('second').props.checked, true); assert.equal(h.input('original').props.checked, false);
  assert.match(text(nodes(h.tree).find(node => node.props.role === 'alert')), /Save failed; retry safely/);
  assert.equal(h.button('Save').props.disabled, false); assert.equal(h.button('Cancel').props.disabled, false);
  assert.deepEqual(h.closed, []); assert.deepEqual(h.invalidations, []);
  h.click('Save'); await h.flush();
  assert.deepEqual(h.saves, [['project-a', ['second']], ['project-a', ['second']]]);
  assert.deepEqual(h.closed, ['close']); assert.deepEqual(h.invalidations, ['invalidate']);
});

test('Cancel discards an unsaved placement edit without mutating or invalidating profiles', async () => {
  const h = fixture(); await h.flush(); h.change('second', true); h.click('Cancel');
  assert.deepEqual(h.closed, ['close']); assert.deepEqual(h.saves, []); assert.deepEqual(h.invalidations, []);
});

test('load failures expose retry and keep Save disabled until the complete membership snapshot resolves', async () => {
  let attempts = 0;
  const h = fixture({ get: () => ++attempts === 1 ? Promise.reject(new Error('Unavailable')) : Promise.resolve(membership(['original', 'second'])) });
  await h.flush(); assert.match(text(h.tree), /Your Portals could not be loaded/); assert.equal(h.button('Save').props.disabled, true);
  h.retryLoad(); await h.flush();
  assert.equal(h.input('original').props.checked, true); assert.equal(h.input('second').props.checked, true);
  assert.equal(h.button('Save').props.disabled, true); assert.equal(h.reads.length, 2);
});

test('guests and other accounts neither render owner controls nor read or write memberships', async () => {
  for (const options of [{ authenticated: false }, { viewer: 'other' }]) {
    const h = fixture(options); await h.flush();
    assert.equal(h.tree, null); assert.deepEqual(h.reads, []); assert.deepEqual(h.saves, []);
  }
});

test('a replaced project ignores its previous pending read and unmount ignores a late response', async () => {
  const a = deferred(), b = deferred();
  const h = fixture({ get: id => id === 'project-a' ? a.promise : b.promise });
  h.replaceProject({ ...project, id: 'project-b' });
  b.resolve(membership(['second'])); await h.flush();
  a.resolve(membership(['original'])); await h.flush();
  assert.equal(h.input('second').props.checked, true); assert.equal(h.input('original').props.checked, false);
  const late = deferred(), abandoned = fixture({ get: () => late.promise }); abandoned.dispose();
  late.resolve(membership()); await abandoned.flush(); assert.deepEqual(abandoned.saves, []);
});
