import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';

const { restoreInAppPageFocus } = sourceModule('src/components/media/inAppPageEntry.ts');

function returnEffect(renderer, overrides = {}) {
  const source = readFileSync(new URL(`../src/components/media/${renderer}.tsx`, import.meta.url), 'utf8');
  const file = ts.createSourceFile('renderer.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect;
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useLayoutEffect'
      && node.arguments[0]?.getText(file).includes('restoreInAppPageFocus')) effect = node.arguments[0].getText(file);
    ts.forEachChild(node, visit);
  };
  visit(file); assert.ok(effect, `${renderer} owns its opt-in focus return`);
  const focused = [], queries = [];
  const tile = { focus: options => focused.push(options) };
  const surface = { querySelector(selector) { queries.push(selector); return tile; } };
  const context = { focusReturnRef: { current: { scope: 'project:one', page: null } }, memoryKey: 'project:one',
    focusedPageIndex: renderer === 'ImageAttachment' ? -1 : null, focusedPageNumber: null, inAppPageGrid: true,
    zoomSurfaceRef: { current: surface }, scrollRootRef: { current: surface }, restoreInAppPageFocus, ...overrides };
  const run = vm.runInNewContext(ts.transpileModule(`(${effect});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return { context, focused, queries, run,
    enter(page) { context.focusedPageIndex = page - 1; context.focusedPageNumber = page; run(); },
    exit() { context.focusedPageIndex = renderer === 'ImageAttachment' ? -1 : null; context.focusedPageNumber = null; run(); } };
}

for (const renderer of ['ImageAttachment', 'DocumentAttachment', 'PdfImageDocument']) {
  test(`${renderer} restores the same in-app page's keyboard focus after exit without scrolling`, () => {
    const h = returnEffect(renderer); h.run(); assert.deepEqual(h.focused, []);
    h.enter(120); assert.deepEqual(h.focused, []);
    h.exit();
    assert.deepEqual(h.queries, ['[data-project-page-number="120"]']);
    assert.equal(h.focused.length, 1); assert.equal(h.focused[0].preventScroll, true);
    h.run(); assert.equal(h.focused.length, 1, 'A later overview render cannot steal focus again');
    h.enter(72); h.exit();
    assert.deepEqual(h.queries, ['[data-project-page-number="120"]', '[data-project-page-number="72"]']);
  });

  test(`${renderer} leaves public focus and cross-project transitions unchanged`, () => {
    const publicView = returnEffect(renderer, { inAppPageGrid: false });
    publicView.enter(120); publicView.exit();
    assert.deepEqual(publicView.focused, []); assert.deepEqual(publicView.queries, []);
    const nextProject = returnEffect(renderer); nextProject.enter(120);
    nextProject.context.memoryKey = 'project:two'; nextProject.exit();
    assert.deepEqual(nextProject.focused, []); assert.deepEqual(nextProject.queries, []);
  });
}

test('focus restoration tolerates a removed page without moving focus or throwing', () => {
  restoreInAppPageFocus(null, 120);
  const queries = [];
  restoreInAppPageFocus({ querySelector: selector => { queries.push(selector); return null; } }, 120);
  assert.deepEqual(queries, ['[data-project-page-number="120"]']);
});
