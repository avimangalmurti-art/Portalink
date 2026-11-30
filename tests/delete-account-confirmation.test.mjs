import assert from 'node:assert/strict';
import React from 'react';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const text = tree => typeof tree === 'string' ? tree : React.isValidElement(tree) ? React.Children.toArray(tree.props.children).map(text).join('') : '';
const authTypes = sourceModule('src/types/auth.ts');

/** Real dialog, deletion hook and async action; only services and external UI are isolated. */
function fixture({ available = true, capability, deleteAccount, status = null } = {}) {
  const slots = [], calls = [], focused = [];
  let cursor = 0, effects = [], dirty = true, tree, escape, deletion;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = { ...React,
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, update => {
        const next = typeof update === 'function' ? update(slots[index].value) : update;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; }
      }];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useMemo(factory, dependencies) {
      const index = cursor++;
      if (!same(slots[index]?.dependencies, dependencies)) slots[index] = { dependencies, value: factory() };
      return slots[index].value;
    },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    useEffect(effect, dependencies) {
      const index = cursor++, prior = slots[index];
      if (!same(prior?.dependencies, dependencies)) {
        slots[index] = { dependencies };
        effects.push(() => { prior?.cleanup?.(); slots[index].cleanup = effect(); });
      }
    },
  };
  const props = { isOpen: true, onClose() { calls.push('close'); props.isOpen = false; dirty = true; } };
  const auth = { user: { id: 'owner', email: 'owner@example.test' }, completeAccountDeletion() { calls.push('complete'); } };
  const services = { auth: {
    getAccountDeletionCapability: async () => capability ?? { isAvailable: available, removes: ['Your profile and projects'] },
    getAccountDeletionStatus: async () => typeof status === 'function' ? status(auth.user.id) : status,
    deleteAccount(input) { calls.push(['delete', input]); return deleteAccount?.(input) ?? new Promise(() => {}); },
    cancelAccountDeletion: async () => { calls.push('cancel-pending'); return { isDeleted: false, status: 'cancelled', message: 'Cancelled.' }; },
  } };
  const asyncAction = sourceModule('src/hooks/useAsyncAction.ts', { react });
  const hook = sourceModule('src/features/auth/useAccountDeletion.ts', {
    react, '../../contexts/ServicesContext': { useServices: () => services },
    '../../hooks/useAsyncAction': asyncAction, '../../types/auth': authTypes,
  });
  const { DeleteAccountDialog } = sourceModule('src/features/auth/DeleteAccountDialog.tsx', {
    react, 'framer-motion': { motion: { div: 'motion-div' }, useReducedMotion: () => true },
    'lucide-react': { AlertTriangleIcon: 'warning', Loader2Icon: 'loader', XIcon: 'x' },
    '../../components/auth/AuthField': { AuthField: 'auth-field' }, '../../components/ui/Button': { Button: 'button' },
    '../../components/ui/InterfaceIcon': { InterfaceIcon: 'icon' },
    '../../components/ui/InteractionSafePresence': { InteractionSafePresence: 'presence' },
    '../../components/ui/ModalPortal': { ModalPortal: 'portal' },
    '../../contexts/AuthContext': { useAuth: () => auth },
    '../../hooks/useModalFocus': { useModalFocus(_open, _ref, cancel) { escape = cancel; } },
    './useAccountDeletion': { useAccountDeletion(options) { deletion = hook.useAccountDeletion(options); return deletion; } },
  });
  const render = () => {
    cursor = 0; effects = []; dirty = false; tree = DeleteAccountDialog(props);
    for (const node of nodes(tree)) if (node.ref && typeof node.ref === 'object') {
      node.ref.current = { focus() { focused.push(node.props['aria-label'] ?? text(node)); } };
    }
    for (const effect of effects) effect();
    return tree;
  };
  render();
  return {
    auth, calls, focused,
    get tree() { if (dirty) render(); return tree; },
    get deletion() { if (dirty) render(); return deletion; },
    button(label) { return nodes(this.tree).find(node => node.type === 'button' && (node.props['aria-label'] ?? text(node)) === label); },
    field() { return nodes(this.tree).find(node => node.type === 'auth-field'); },
    form() { return nodes(this.tree).find(node => node.type === 'form'); },
    enterEmail(value = auth.user.email) { this.field().props.onChange(value); },
    continue() { this.form().props.onSubmit({ preventDefault() {} }); },
    click(label, detail = 1) { const button = this.button(label); assert.ok(button, label); button.props.onClick({ detail }); },
    repeatKey(key = 'Enter') {
      let prevented = false;
      nodes(this.tree).find(node => node.type === 'section').props.onKeyDown({ key, repeat: true, preventDefault() { prevented = true; } });
      return prevented;
    },
    escape() { escape(); },
    reopen() { props.isOpen = true; dirty = true; },
    setOpen(value) { props.isOpen = value; dirty = true; },
    async flush() { for (let i = 0; i < 30; i++) { if (dirty) render(); await Promise.resolve(); } assert.equal(dirty, false, 'Dialog must settle'); },
    dispose() { for (const slot of slots) slot?.cleanup?.(); },
  };
}
const deletes = h => h.calls.filter(call => Array.isArray(call) && call[0] === 'delete');

test('email confirmation and Continue only open the separate, safely focused final decision', async () => {
  const h = fixture(); await h.flush();
  assert.equal(h.button('Continue').props.disabled, true);
  h.enterEmail('different@example.test'); h.continue(); await h.flush();
  assert.ok(h.form()); assert.equal(deletes(h).length, 0);
  h.enterEmail(); assert.equal(h.button('Continue').props.disabled, false);
  h.continue(); await h.flush();
  assert.equal(deletes(h).length, 0);
  assert.equal(h.form(), undefined, 'Enter in the email form cannot submit the final decision');
  assert.ok(text(h.tree).includes('Permanently delete your account?'));
  assert.ok(text(h.tree).includes('cannot be undone'));
  assert.equal(h.focused.at(-1), 'Keep account');
  assert.equal(h.button('Permanently delete account').props.type, 'button');
  const buttons = nodes(h.tree).filter(node => node.type === 'button');
  assert.equal(text(buttons.at(-1)), 'Keep account', 'The safe action occupies the former rightmost Continue position');
  h.dispose();
});

test('only a fresh final action deletes; repeated Enter, double-clicks and stale first-stage submits cannot cross both asks', async () => {
  const pending = deferred(), h = fixture({ deleteAccount: () => pending.promise }); await h.flush();
  h.enterEmail(); const firstSubmit = h.form().props.onSubmit;
  firstSubmit({ preventDefault() {} }); firstSubmit({ preventDefault() {} }); await h.flush();
  assert.equal(deletes(h).length, 0);
  assert.equal(h.repeatKey(), true); assert.equal(h.repeatKey(' '), true);
  h.click('Permanently delete account', 2); assert.equal(deletes(h).length, 0, 'The second click of the opening gesture is rejected');
  const final = h.button('Permanently delete account');
  final.props.onClick({ detail: 1 }); final.props.onClick({ detail: 1 }); h.escape();
  assert.equal(deletes(h).length, 1); assert.equal(h.calls.includes('close'), false);
  await h.flush();
  assert.equal(h.button('Deleting…').props.isLoading, true);
  assert.equal(h.button('Keep account').props.disabled, true);
  pending.resolve({ isDeleted: true, status: 'completed', message: 'Deleted.' }); await h.flush();
  final.props.onClick({ detail: 1 });
  assert.equal(deletes(h).length, 1); assert.equal(h.calls.filter(call => call === 'complete').length, 1);
  h.dispose();
});

test('Keep account and Escape cancel without deleting and reopening requires fresh email consent', async () => {
  for (const cancel of ['Keep account', 'Escape']) {
    const h = fixture(); await h.flush(); h.enterEmail(); h.continue(); await h.flush();
    const final = h.button('Permanently delete account');
    if (cancel === 'Escape') h.escape(); else h.click(cancel);
    await h.flush(); final.props.onClick({ detail: 1 });
    assert.equal(deletes(h).length, 0); assert.equal(h.calls.filter(call => call === 'close').length, 1);
    h.reopen(); await h.flush();
    assert.equal(h.field().props.value, ''); assert.equal(h.button('Continue').props.disabled, true);
    assert.equal(h.button('Permanently delete account'), undefined);
    h.dispose();
  }
});

test('controlled closing and reopening cannot replay the final confirmation', async () => {
  const h = fixture(); await h.flush(); h.enterEmail(); h.continue(); await h.flush();
  h.setOpen(false); await h.flush(); h.reopen(); await h.flush();
  assert.ok(h.form()); assert.equal(h.button('Permanently delete account'), undefined); assert.equal(deletes(h).length, 0);
  h.dispose();
});

test('identity changes and lost email validation revoke the final decision, including its old event handler', async () => {
  for (const change of ['account', 'email', 'validation']) {
    const h = fixture(); await h.flush(); h.enterEmail(); h.continue(); await h.flush();
    const final = h.button('Permanently delete account');
    if (change === 'validation') h.deletion.setConfirmation('wrong@example.test');
    else {
      h.auth.user = { ...h.auth.user, ...(change === 'account' ? { id: 'other-owner' } : { email: 'new@example.test' }) };
      h.setOpen(true);
    }
    await h.flush(); final.props.onClick({ detail: 1 });
    assert.equal(deletes(h).length, 0); assert.ok(h.form());
    assert.equal(h.button('Continue').props.disabled, true);
    h.enterEmail(); await h.flush();
    assert.ok(h.form(), 'Restored validity does not restore the final stage');
    h.dispose();
  }
});

test('unavailable or unresolved capability never exposes a usable final action', async () => {
  const pending = deferred(), checking = fixture({ capability: pending.promise }); await checking.flush();
  assert.equal(checking.form(), undefined); assert.equal(checking.button('Continue'), undefined);
  assert.equal(checking.button('Permanently delete account'), undefined); assert.equal(deletes(checking).length, 0);
  pending.resolve({ isAvailable: true, removes: [] }); await checking.flush();
  assert.equal(checking.button('Continue').props.disabled, true, 'Availability never bypasses matching email consent');
  checking.dispose();
  const h = fixture({ available: false }); await h.flush();
  assert.equal(h.form(), undefined); assert.equal(h.button('Continue'), undefined);
  assert.equal(h.button('Permanently delete account'), undefined); assert.equal(deletes(h).length, 0);
  h.dispose();
});

test('a failed deletion remains explicit and retryable without optimistic success or automatic resubmission', async () => {
  let attempts = 0;
  const h = fixture({ deleteAccount: async () => { attempts++; throw new authTypes.AuthServiceError('network', 'Check your deletion status.'); } });
  await h.flush(); h.enterEmail(); h.continue(); await h.flush(); h.click('Permanently delete account'); await h.flush();
  assert.equal(attempts, 1); assert.equal(h.calls.includes('complete'), false);
  assert.ok(nodes(h.tree).some(node => node.props.role === 'alert' && text(node) === 'Check your deletion status.'));
  assert.ok(h.button('Permanently delete account')); assert.equal(h.button('Keep account').props.disabled, false);
  await h.flush(); assert.equal(attempts, 1);
  h.click('Permanently delete account'); await h.flush(); assert.equal(attempts, 2);
  h.dispose();
});

test('a server confirmation mismatch returns to email entry instead of retaining an armed final action', async () => {
  const h = fixture({ deleteAccount: async () => { throw new authTypes.AuthServiceError('confirmation_mismatch', 'Confirm your current email.'); } });
  await h.flush(); h.enterEmail(); h.continue(); await h.flush(); h.click('Permanently delete account'); await h.flush();
  assert.equal(h.field().props.error, 'Confirm your current email.'); assert.equal(h.button('Permanently delete account'), undefined);
  assert.equal(deletes(h).length, 1); h.dispose();
});

test('an existing pending deletion retains its cancellation/status flow without another request', async () => {
  const h = fixture({ available: false, status: { isDeleted: false, status: 'pending', deleteAfter: '2030-01-03', message: 'Deletion scheduled.' } });
  await h.flush(); assert.ok(h.button('Cancel deletion')); assert.equal(h.form(), undefined);
  h.click('Cancel deletion'); await h.flush();
  assert.equal(h.calls.includes('cancel-pending'), true); assert.equal(deletes(h).length, 0);
  h.dispose();
});

test('a pending deletion cannot complete or display its outcome under a replacement account, even in the same batch', async () => {
  for (const batch of ['identity-first', 'same-batch']) {
    const pending = deferred(), h = fixture({ deleteAccount: () => pending.promise });
    await h.flush(); h.enterEmail(); h.continue(); await h.flush(); h.click('Permanently delete account'); await h.flush();
    h.auth.user = { id: 'replacement', email: 'replacement@example.test' }; h.setOpen(true);
    if (batch === 'identity-first') await h.flush();
    pending.resolve({ isDeleted: true, status: 'completed', message: 'Old account deleted.' });
    if (batch === 'same-batch') { await Promise.resolve(); await Promise.resolve(); }
    await h.flush();
    assert.equal(h.calls.includes('complete'), false, batch);
    assert.equal(h.deletion.result, null, batch);
    assert.equal(h.deletion.isDeleting, false, batch);
    assert.equal(text(h.tree).includes('Old account deleted.'), false, batch);
    assert.equal(h.field().props.value, '', 'The replacement account starts without the prior email consent');
    h.dispose();
  }
});

test('late status responses cannot show another account’s pending deletion or trigger completion', async () => {
  for (const outcome of [
    { isDeleted: false, status: 'pending', deleteAfter: '2030-01-03', message: 'Old deletion scheduled.' },
    { isDeleted: true, status: 'completed', message: 'Old deletion completed.' },
  ]) {
    const oldStatus = deferred(), h = fixture({ status: id => id === 'owner' ? oldStatus.promise : null });
    await h.flush();
    h.auth.user = { id: 'replacement', email: 'replacement@example.test' }; h.setOpen(true); await h.flush();
    oldStatus.resolve(outcome); await h.flush();
    assert.equal(h.calls.includes('complete'), false);
    assert.equal(h.deletion.result, null);
    assert.equal(h.button('Cancel deletion'), undefined);
    assert.ok(h.form()); assert.equal(deletes(h).length, 0);
    h.dispose();
  }
});

test('an old request cannot unlock or replace a new account’s separately confirmed pending request', async () => {
  const first = deferred(), second = deferred();
  const h = fixture({ deleteAccount: input => input.accountId === 'owner' ? first.promise : second.promise });
  await h.flush(); h.enterEmail(); h.continue(); await h.flush(); h.click('Permanently delete account'); await h.flush();
  h.auth.user = { id: 'replacement', email: 'replacement@example.test' }; h.setOpen(true); await h.flush();
  h.enterEmail(); h.continue(); await h.flush(); h.click('Permanently delete account'); await h.flush();
  first.resolve({ isDeleted: true, status: 'completed', message: 'Old account deleted.' }); await h.flush();
  assert.equal(h.calls.includes('complete'), false); assert.equal(h.deletion.result, null);
  assert.equal(h.deletion.isDeleting, true);
  h.button('Deleting…').props.onClick({ detail: 1 });
  assert.deepEqual(deletes(h).map(call => call[1].accountId), ['owner', 'replacement']);
  second.resolve({ isDeleted: true, status: 'completed', message: 'Current account deleted.' }); await h.flush();
  assert.equal(h.calls.filter(call => call === 'complete').length, 1);
  assert.equal(h.deletion.result.message, 'Current account deleted.');
  h.dispose();
});
