import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

function fixture(extra = {}) {
  const slots = [], effects = [], reports = [], releases = [], exits = [];
  let cursor = 0, page = 3, title = 'Project', attachment = 'document', exitName = 'initial';
  let controller = { generation: 0, report: (owner, handle) => reports.push({ owner, handle }),
    release: owner => releases.push(owner), close() {}, target: (id, number) => ({ projectId: 'project', attachmentId: id, pageIndex: number - 1 }), ...extra };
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

test('an optional public action slot receives the controller canonical target and global counter without changing private defaults', () => {
  const calls = [], h = fixture({ audience: 'public', renderActions: (target, current, total) => { calls.push({ target, current, total }); return 'public-actions'; } });
  const first = h.render(); assert.equal(first.renderActions(8, 20), 'public-actions');
  assert.equal(calls[0].target.projectId, 'project'); assert.equal(calls[0].target.attachmentId, 'document');
  assert.equal(calls[0].target.pageIndex, 2); assert.equal(calls[0].current, 8); assert.equal(calls[0].total, 20);
  const next = h.render({ attachment: 'image', page: 1 }); next.renderActions(9, 20);
  assert.equal(calls[1].target.attachmentId, 'image'); assert.equal(calls[1].target.pageIndex, 0); assert.equal(calls[1].current, 9);
  h.dispose(); const privateReader = fixture(); assert.equal(privateReader.render().renderActions, undefined); privateReader.dispose();
});
