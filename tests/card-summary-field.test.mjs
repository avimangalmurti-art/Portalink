import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const rules = sourceModule('src/domain/projects/cardSummary.ts');
const { CardSummaryField } = sourceModule('src/components/publishing/CardSummaryField.tsx', {
  react: React,
  '../profile/ProfileField': { ProfileField: 'ProfileField' },
  '../../domain/projects/cardSummary': rules,
});
const CARD_SUMMARY_HINT = 'Shown when people hover over your project. If empty, we use the start of your description.';
const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];

test('Card summary reuses the existing optional field and exact description hint', () => {
  const field = CardSummaryField({ id: 'publish-cardSummary', onChange() {} });
  assert.equal(field.type, 'ProfileField');
  assert.equal(field.props.id, 'publish-cardSummary');
  assert.equal(field.props.label, 'Card summary');
  assert.equal(field.props.optional, true);
  assert.equal(field.props.value, '');
  assert.equal(field.props.multiline, undefined);
  assert.equal(field.props.hint, 'Shown when people hover over your project. If empty, we use the start of your description.');
  assert.equal(field.props.hint, CARD_SUMMARY_HINT);
  assert.equal(field.props.status, undefined);
});

test('the counter starts at64 characters and counts80 Unicode characters consistently', () => {
  const render = value => CardSummaryField({ id: 'field', value, onChange() {} });
  assert.equal(render('a'.repeat(63)).props.status, undefined);
  assert.equal(render('a'.repeat(64)).props.status.message, '64/80');
  assert.equal(render('🙂'.repeat(80)).props.status.message, '80/80');
  assert.match(render('🙂'.repeat(80)).props.status.icon.props.children, /Characters used/);
});

test('typing and paste values stay one line and clamp without splitting Unicode characters', () => {
  const changes = [];
  const field = CardSummaryField({ id: 'field', onChange: value => changes.push(value) });
  field.props.onChange('A thought\r\nwith another line\u2028and one more');
  assert.equal(changes[0], 'A thought with another line and one more');
  field.props.onChange('🙂'.repeat(81));
  assert.equal(changes[1], '🙂'.repeat(80));
  assert.equal(field.props.maxLength, undefined, 'Native UTF-16 limits must not reject half the supported emoji count');
  field.props.onChange(''); assert.equal(changes[2], '');
});

test('the existing field receives error, disabled, and platform optional-label state', () => {
  const field = CardSummaryField({ id: 'project-cardSummary', value: 'Summary', onChange() {}, disabled: true, error: 'Please use80 characters or fewer.', optionalParentheses: true });
  assert.equal(field.props.disabled, true);
  assert.equal(field.props.error, 'Please use80 characters or fewer.');
  assert.equal(field.props.optionalParentheses, true);
});

test('setup fields keep native single-line input styling and associated hint, counter and error', () => {
  const changes = [];
  const tree = CardSummaryField({ id: 'setup-summary', setup: true, value: 'a'.repeat(73), error: 'A field error', disabled: true, onChange: value => changes.push(value) });
  const all = nodes(tree), input = all.find(node => node.type === 'input');
  assert.equal(tree.props.className, 'project-setup-description');
  assert.equal(input.props.type, 'text');
  assert.equal(input.props['data-ui-shape'], 'field');
  assert.equal(input.props.disabled, true);
  assert.equal(input.props['aria-invalid'], true);
  assert.equal(input.props['aria-describedby'], 'setup-summary-hint setup-summary-count setup-summary-error');
  assert.equal(all.find(node => node.type === 'label').props.htmlFor, input.props.id);
  assert.equal(all.find(node => node.props.id === 'setup-summary-hint').props.children, CARD_SUMMARY_HINT);
  const count = all.find(node => node.props.id === 'setup-summary-count');
  assert.equal(count.props.role, 'status');
  assert.equal(count.props.children[1], '73/80');
  input.props.onChange({ target: { value: 'First\nSecond' } });
  assert.deepEqual(changes, ['First Second']);
});

test('short setup summaries expose no counter or empty counter description reference', () => {
  const tree = CardSummaryField({ id: 'short', setup: true, value: '', onChange() {} });
  assert.equal(nodes(tree).find(node => node.type === 'input').props['aria-describedby'], 'short-hint');
  assert.equal(nodes(tree).some(node => node.props.role === 'status'), false);
});
