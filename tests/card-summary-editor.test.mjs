import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const helpers = sourceModule('src/domain/projects/cardSummary.ts');
const source = ts.createSourceFile('management.ts', readFileSync(new URL('../src/features/projects/useProjectManagement.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const callbacks = new Map();
function visit(node) {
  if (ts.isVariableDeclaration(node) && ['hydrate', 'setMetadataField', 'validate', 'isDirty'].includes(node.name.getText(source))) callbacks.set(node.name.getText(source), node.initializer.arguments[0].getText(source));
  ts.forEachChild(node, visit);
}
visit(source);
function callback(name, globals) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(`exports.run=${callbacks.get(name)}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, { exports, ...helpers, ...globals });
  return exports.run;
}

test('editor hydrates authored card summaries and older projects remain empty', () => {
  let metadata, original;
  const hydrate = callback('hydrate', {
    loadedProjectRef: { current: null }, setAddedCoverId() {}, setPreviewAspectRatio() {}, getProjectAspectRatio: () => 1,
    setMetadata: value => { metadata = value; }, setOriginalMetadata: value => { original = value; }, setOriginalAttachments() {}, setAttachmentEdits() {},
  });
  hydrate({ title: 'Project', summary: 'The full description', cardSummary: 'A brief introduction' });
  assert.equal(metadata.cardSummary, 'A brief introduction');
  assert.equal(original.cardSummary, 'A brief introduction');
  assert.equal(metadata.summary, 'The full description');
  hydrate({ title: 'Old project', summary: 'Still works' });
  assert.equal(metadata.cardSummary, '');
});

test('editor input applies the single-line80character rule without changing the description', () => {
  let metadata = { title: 'Project', summary: 'Line one\nLine two', cardSummary: '' }, errors;
  const set = callback('setMetadataField', {
    setMetadata: update => { metadata = update(metadata); }, setFieldErrors: update => { errors = update({}); }, setSaveResult() {},
  });
  set('cardSummary', 'Short\r\nnote');
  assert.equal(metadata.cardSummary, 'Short note');
  set('cardSummary', 'x'.repeat(81));
  assert.equal(metadata.cardSummary.length, 80);
  assert.equal(metadata.summary, 'Line one\nLine two');
  assert.equal(errors.cardSummary, undefined);
});

test('card-summary-only changes enable saving and whitespace-only changes stay clean', () => {
  const original = { title: 'Project', summary: 'Full description', cardSummary: 'Saved intro' };
  const dirty = cardSummary => callback('isDirty', {
    metadata: { ...original, cardSummary }, originalMetadata: original, originalAttachments: [], attachmentEdits: [], addedMedia: { items: [] },
  })();
  assert.equal(dirty('Updated intro'), true);
  assert.equal(dirty(''), true);
  assert.equal(dirty(' Saved intro '), false);
});

test('invalid recovered summaries focus their field while legacy metadata remains valid', () => {
  let fields;
  const validate = metadata => callback('validate', { metadata, validateTitle: () => null, setFieldErrors: value => { fields = value; } })();
  assert.equal(validate({ title: 'Project', summary: '', cardSummary: 'x'.repeat(81) }), 'cardSummary');
  assert.equal(fields.cardSummary, 'Use 80 characters or fewer.');
  assert.equal(validate({ title: 'Project', summary: '', cardSummary: 'Two\nlines' }), 'cardSummary');
  assert.equal(validate({ title: 'Old project', summary: '' }), null);
});
