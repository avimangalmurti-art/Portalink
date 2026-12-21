import assert from 'node:assert/strict';
import test from 'node:test';
import { projectPresentation as plans, projectPresentationPages as pages } from './helpers/project-presentation.mjs';

const file = (id, name, role, metadata = {}) => ({ id, fileName: name, kind: name.endsWith('.pdf') ? 'document' : 'image', metadata: { projectRole: role, ...metadata } });
const tagged = (type, files) => plans.applyProjectPresentation(plans.createPresentationPlan(type, files), files);

test('legacy projects retain their existing count and header behavior', () => {
  const legacy = [file('old', 'old.pdf', undefined, { pageCount: 8 })];
  assert.equal(pages.projectPresentationPageCount(legacy), undefined);
  assert.equal(pages.presentationSupportsPages(legacy), true);
});

test('reader counts include appended images but exclude supporting documents and cover identity', () => {
  const assets = tagged('reader', [file('pdf', 'portfolio.pdf', 'page', { pageCount: 12 }), file('image', 'site.jpg', 'page'), file('support', 'notes.pdf', 'support', { pageCount: 40 })]);
  assets[2].isCover = true;
  assert.equal(pages.projectPresentationPageCount(assets), 13);
  assert.equal(pages.presentationSupportsPages(assets), true);
});

test('unknown PDF totals stay unknown until the actual reader resolves them', () => {
  const assets = tagged('reader', [file('pdf', 'portfolio.pdf', 'page'), file('image', 'site.jpg', 'page')]);
  assert.equal(pages.projectPresentationPageCount(assets), null);
  assert.equal(pages.projectPresentationPageCount(assets, id => id === 'pdf' ? 12 : 0), 13);
});

test('source packages and case studies do not expose page controls for their PDF previews', () => {
  for (const [type, role] of [['package', 'preview'], ['case-study', 'section']]) {
    const assets = tagged(type, [file('pdf', 'intro.pdf', role, { pageCount: 12 })]);
    assert.equal(pages.presentationSupportsPages(assets), false);
    assert.equal(pages.projectPresentationPageCount(assets), null);
  }
});
