import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const text = tree => Array.isArray(tree) ? tree.map(text).join('') : React.isValidElement(tree) ? text(tree.props.children) : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';
const { ProfileModerationDialog } = sourceModule('src/components/profile/ProfileModerationDialog.tsx', {
  react: { ...React, useId: () => 'profile-report-reason' }, '../ui/ConfirmationDialog': { ConfirmationDialog: 'ConfirmationDialog' },
});
function fixture(patch = {}) {
  const calls = [];
  const moderation = { dialog: 'block', blocked: false, loadingBlock: false, loadError: null, pending: null, reason: '', error: null, success: null,
    close: () => calls.push('close'), retryBlockState: () => calls.push('retry'), setReason: value => calls.push({ reason: value }),
    confirmBlock: async () => { calls.push('block'); return true; }, submitReport: async () => { calls.push('report'); return true; }, ...patch };
  return { moderation, calls, render: () => ProfileModerationDialog({ name: 'Marco Lopez', moderation }) };
}

test('no selected moderation dialog renders no independent modal', () => {
  assert.equal(fixture({ dialog: null }).render(), null);
});

test('Block describes messages and hidden work, forwards confirmation callbacks and uses the shared decision component', async () => {
  const h = fixture(), tree = h.render();
  assert.equal(tree.type, 'ConfirmationDialog'); assert.equal(tree.props.title, 'Block Marco Lopez?'); assert.equal(tree.props.variant, 'destructive');
  assert.match(text(tree.props.description), /not be able to start or continue conversations/);
  assert.match(text(tree.props.description), /profile and projects will be hidden from your signed-in platform views/);
  assert.match(text(tree.props.description), /unblock them later/);
  assert.equal(tree.props.confirmLabel, 'Block'); assert.equal(tree.props.pendingLabel, 'Blocking…'); assert.equal(tree.props.cancelLabel, 'Cancel');
  assert.equal(tree.props.confirmDisabled, false); assert.equal(tree.props.onConfirm, h.moderation.confirmBlock); assert.equal(tree.props.onCancel, h.moderation.close);
  assert.equal(await tree.props.onConfirm(), true); tree.props.onCancel(); assert.deepEqual(h.calls, ['block', 'close']);
});

test('Unblock retains message privacy guidance and the standard confirmation treatment', () => {
  const tree = fixture({ blocked: true }).render();
  assert.equal(tree.props.title, 'Unblock Marco Lopez?'); assert.equal(tree.props.confirmLabel, 'Unblock'); assert.equal(tree.props.pendingLabel, 'Unblocking…'); assert.equal(tree.props.variant, 'standard');
  assert.match(text(tree.props.description), /work can appear again/); assert.match(text(tree.props.description), /message privacy settings/);
});

test('unknown/loading/error block states cannot confirm but retain a reachable read retry', () => {
  for (const patch of [{ blocked: null }, { blocked: null, loadingBlock: true }, { blocked: null, loadError: 'Block status unavailable.' }]) {
    const h = fixture(patch), tree = h.render(), description = nodes(tree.props.description);
    assert.equal(tree.props.confirmDisabled, true); assert.equal(tree.props.onConfirm, h.moderation.confirmBlock);
    const status = description.find(node => node.props.role === 'status');
    assert.equal(Boolean(status), Boolean(patch.loadingBlock)); if (status) assert.equal(text(status), 'Checking block status…');
    const retry = description.find(node => node.type === 'button');
    assert.equal(Boolean(retry), Boolean(patch.loadError));
    if (retry) { assert.equal(description.find(node => node.props.role === 'alert').props.children, patch.loadError); retry.props.onClick(); assert.deepEqual(h.calls, ['retry']); }
  }
});

test('Report has a labeled500-character reason, readable limit and the exact submission/change callbacks', async () => {
  const h = fixture({ dialog: 'report', reason: 'Suspicious content' }), tree = h.render(), description = nodes(tree.props.description);
  assert.equal(tree.props.title, 'Report Marco Lopez'); assert.equal(tree.props.variant, 'destructive'); assert.equal(tree.props.confirmLabel, 'Send report'); assert.equal(tree.props.pendingLabel, 'Sending…');
  assert.equal(tree.props.onConfirm, h.moderation.submitReport); assert.equal(tree.props.confirmDisabled, false);
  const textarea = description.find(node => node.type === 'textarea'), label = description.find(node => node.type === 'label');
  assert.equal(label.props.htmlFor, textarea.props.id); assert.equal(textarea.props.maxLength, 500); assert.equal(textarea.props.rows, 5);
  assert.equal(textarea.props.value, h.moderation.reason); assert.equal(textarea.props.disabled, false);
  const limit = description.find(node => node.props.id === textarea.props['aria-describedby']); assert.equal(text(limit), '18/500');
  textarea.props.onChange({ target: { value: 'Updated reason' } }); assert.deepEqual(h.calls, [{ reason: 'Updated reason' }]);
  assert.equal(await tree.props.onConfirm(), true); assert.equal(h.calls.at(-1), 'report');
  for (const reason of ['', '   ', 'x'.repeat(501)]) assert.equal(fixture({ dialog: 'report', reason }).render().props.confirmDisabled, true);
});

test('pending/error states are passed to the shared locking and error surface without inventing success', () => {
  for (const dialog of ['block', 'report']) {
    const h = fixture({ dialog, pending: dialog, reason: 'Concern', error: 'Retry this action.' }), tree = h.render();
    assert.equal(tree.props.pending, true); assert.equal(tree.props.error, 'Retry this action.'); assert.equal(tree.props.successLabel, undefined);
    assert.equal(tree.props.cancelLabel, 'Cancel'); assert.equal(tree.props.onCancel, h.moderation.close);
    const textarea = nodes(tree.props.description).find(node => node.type === 'textarea'); if (textarea) assert.equal(textarea.props.disabled, true);
  }
});

test('acknowledged Report keeps a visible receipt and Done without retaining an editable reason', () => {
  const h = fixture({ dialog: 'report', reason: '', success: 'Report submitted.' }), tree = h.render();
  assert.equal(tree.props.title, 'Report Marco Lopez'); assert.equal(tree.props.successLabel, 'Report submitted.'); assert.equal(tree.props.cancelLabel, 'Done');
  assert.match(text(tree.props.description), /report has been received/); assert.match(text(tree.props.description), /Blocking this person is a separate action/);
  assert.equal(nodes(tree.props.description).some(node => node.type === 'textarea'), false);
  tree.props.onCancel(); assert.deepEqual(h.calls, ['close']);
});

test('acknowledged Block and Unblock keep their explicit result until Done', () => {
  for (const blocked of [false, true]) {
    const success = blocked ? 'Profile blocked.' : 'Profile unblocked.', h = fixture({ blocked, success }), tree = h.render();
    assert.equal(tree.props.title, success); assert.equal(tree.props.successLabel, success); assert.equal(tree.props.cancelLabel, 'Done');
    assert.match(text(tree.props.description), blocked ? /manage blocked people in Messages/ : /message privacy settings still apply/);
    assert.equal(tree.props.onCancel, h.moderation.close);
  }
});
