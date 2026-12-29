import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

function fixture() {
  const slots = [], effects = [], reports = [], releases = [], exits = [];
  let cursor = 0, page = 3, title = 'Project', attachment = 'document', exitName = 'initial';
  let controller = { generation: 0, report: (owner, handle) => reports.push({ owner, handle }),
    release: owner => releases.push(owner), close() {}, target: (_id, number) => ({ pageIndex: number - 1 }) };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = { ...React, useContext: () => controller,
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useEffect(run, deps) {
      const i = cursor++, old = slots[i];
      if (!same(old?.deps, deps)) { slots[i] = { deps }; effects.push(() => { old?.cleanup?.(); slots[i].cleanup = run(); }); }
    },
  };
  const { useInAppOpenedPage } = sourceModule('src/components/media/InAppOpenedPageContext.tsx', { react });
  return { reports, releases, exits,
    render(changes = {}) {
      if ('page' in changes) page = changes.page;
      if ('title' in changes) title = changes.title;
      if ('attachment' in changes) attachment = changes.attachment;
      if ('exitName' in changes) exitName = changes.exitName;
      if ('generation' in changes) controller = { ...controller, generation: changes.generation };
      const currentExit = exitName;
      cursor = 0;
      const result = useInAppOpenedPage(title, attachment, page, () => { exits.push(currentExit); page = 0; });
      while (effects.length) effects.shift()();
      return result;
    },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('a project close generation exits the child before it can report a late focused page again', () => {
  const h = fixture(); h.render(); assert.equal(h.reports.length, 1);
  h.render({ generation: 1, exitName: 'current' });
  assert.deepEqual(h.exits, ['current']); assert.equal(h.releases.length, 1);
  assert.equal(h.reports.length, 1, 'The closing render cannot re-adopt the frame it is dismissing');
  h.render(); assert.equal(h.reports.length, 1, 'The exited renderer remains in the grid after the generation settles');
  h.render({ page: 4 }); assert.equal(h.reports.length, 2, 'A later intentional page entry still registers');
  assert.equal(h.reports[1].handle.page, 4); h.dispose();
});

test('registered handles use the latest renderer exit callback without reopening public or inactive pages', () => {
  const h = fixture(); h.render(); const original = h.reports[0];
  h.render({ exitName: 'latest' }); assert.equal(h.reports.length, 1);
  original.handle.onExit(); assert.deepEqual(h.exits, ['latest']); h.render();
  h.render({ title: undefined, page: 2 }); assert.equal(h.reports.length, 1, 'Legacy/public renderers never report private frame ownership');
  h.render({ title: 'Project', attachment: 'next-document', page: 1 });
  assert.equal(h.reports.length, 2); assert.equal(h.reports[1].owner, original.owner);
  assert.equal(h.reports[1].handle.attachmentId, 'next-document'); h.dispose();
});
