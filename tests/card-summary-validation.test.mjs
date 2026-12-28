import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const { CARD_SUMMARY_LIMIT, cardSummaryLength, normalizeCardSummary, limitCardSummary, validateCardSummary } = sourceModule('src/domain/projects/cardSummary.ts');

test('optional summaries accept exactly80 characters including non-BMP characters', () => {
  const paint = String.fromCodePoint(0x1f3a8);
  assert.equal(CARD_SUMMARY_LIMIT, 80);
  for (const value of [undefined, '', ' ', 'a'.repeat(80), paint.repeat(80)]) assert.equal(validateCardSummary(value), null);
  assert.equal(cardSummaryLength(paint.repeat(80)), 80);
  assert.equal(validateCardSummary('a'.repeat(81)), 'Use 80 characters or fewer.');
  assert.equal(validateCardSummary(paint.repeat(81)), 'Use 80 characters or fewer.');
});

test('typing and paste stay single-line without splitting characters', () => {
  const paint = String.fromCodePoint(0x1f3a8);
  assert.equal(normalizeCardSummary('One\r\n\nparagraph\u2028two\u2029three'), 'One paragraph two three');
  assert.equal(limitCardSummary(paint.repeat(81)), paint.repeat(80));
  assert.equal(limitCardSummary(' a  note '), ' a  note ');
  for (const newline of ['\n', '\r', '\u2028', '\u2029']) assert.equal(validateCardSummary(`One${newline}two`), 'Use one line for the card summary.');
});
