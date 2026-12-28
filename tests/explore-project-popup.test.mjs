import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

/** Render and effect commit stay separate to check the pre-effect identity guard. */
function popupHarness() {
  const slots = [], requests = [];
  let cursor = 0, dirty = false, mounted = true, effects = [], tree, writesAfterUnmount = 0;
  let props = {
    project: { id: 'first', categoryId: 'portal', title: 'Project title', summary: 'Bounded preview...', attachments: [] },
    creator: { id: 'creator', name: 'Example Creator' },
    onClose() {},
    onOpenComments() {},
  };
  let auth = { loginSession: {} };
  const makeService = label => ({
    getProject(id) {
      const request = deferred();
      requests.push({ ...request, id, service: label });
      return request.promise;
    },
  });
  const services = { projects: makeService('original') };
  const same = (left, right) => left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
  const react = {
    ...React,
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, next => {
        if (!mounted) { writesAfterUnmount++; return; }
        slots[index].value = typeof next === 'function' ? next(slots[index].value) : next;
        dirty = true;
      }];
    },
    useEffect(run, deps) {
      const index = cursor++, prior = slots[index];
      if (!same(prior?.deps, deps)) {
        slots[index] = { deps };
        effects.push(() => { prior?.cleanup?.(); slots[index].cleanup = run(); });
      }
    },
  };
  const { ExploreProjectPopup } = sourceModule('src/components/home/ExploreProjectPopup.tsx', {
    react,
    '../../contexts/ServicesContext': { useServices: () => services },
    '../../contexts/AuthContext': { useAuth: () => auth },
    '../media/MobileProjectPopup': { MobileProjectPopup: 'project-popup' },
  });
  const render = () => {
    cursor = 0; dirty = false; effects = [];
    tree = ExploreProjectPopup(props);
    return tree;
  };
  const commit = () => { for (const run of effects.splice(0)) run(); };
  return {
    requests, render, commit,
    get tree() { return tree; },
    get originalProps() { return props; },
    get writesAfterUnmount() { return writesAfterUnmount; },
    change(kind) {
      if (kind === 'project') props = { ...props, project: { ...props.project, id: 'second', title: 'Next project' } };
      else if (kind === 'session') auth = { loginSession: {} };
      else if (kind === 'service') services.projects = makeService('replacement');
      else throw Error(`Unknown change ${kind}`);
      return render();
    },
    async flush() {
      for (let index = 0; index < 20; index++) {
        await Promise.resolve();
        if (mounted && dirty) { render(); commit(); }
      }
      return tree;
    },
    dispose() {
      for (const slot of slots) slot?.cleanup?.();
      mounted = false;
    },
  };
}

test('explicit details mounts one full-description request and forwards popup actions while loading', async () => {
  const h = popupHarness();
  const tree = h.render();
  assert.equal(tree.type, 'project-popup');
  assert.equal(tree.props.project.summary, 'Loading description…');
  assert.equal(h.requests.length, 0, 'Rendering does not perform a service read');
  assert.equal(tree.props.creator, h.originalProps.creator);
  assert.equal(tree.props.onClose, h.originalProps.onClose);
  assert.equal(tree.props.onOpenComments, h.originalProps.onOpenComments);
  assert.equal(h.originalProps.project.summary, 'Bounded preview...', 'The bounded card record remains unchanged');
  h.commit(); await h.flush();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].id, 'first');
  h.render(); h.commit(); await h.flush();
  assert.equal(h.requests.length, 1, 'A stable rerender does not request the description twice');
  h.dispose();
});

test('resolved popup description retains the entire note, including line breaks and later words', async () => {
  const h = popupHarness(); h.render(); h.commit();
  const full = Array.from({ length: 500 }, (_, index) => `word${index + 1}`).join(' ') + '\n\nFinal paragraph.';
  h.requests[0].resolve({ ...h.originalProps.project, summary: full });
  const tree = await h.flush();
  assert.equal(tree.props.project.summary, full);
  assert.equal(tree.props.project.title, h.originalProps.project.title);
  assert.equal(tree.props.project.attachments, h.originalProps.project.attachments);
  assert.equal(h.requests.length, 1);
  assert.equal(h.originalProps.project.summary, 'Bounded preview...');
  h.dispose();
});

test('a failed explicit description read shows an honest short message instead of the preview or internal error', async () => {
  const h = popupHarness(); h.render(); h.commit();
  h.requests[0].reject(new Error('Internal service diagnostic'));
  const tree = await h.flush();
  assert.equal(tree.props.project.summary, 'Description could not be loaded. Open the project to try again.');
  assert.ok(!tree.props.project.summary.includes('Internal service diagnostic'));
  assert.equal(h.requests.length, 1);
  h.dispose();
});

for (const outcome of ['success', 'failure']) {
  test(`unmount ignores a late description ${outcome}`, async () => {
    const h = popupHarness(); h.render(); h.commit(); h.dispose();
    if (outcome === 'success') h.requests[0].resolve({ summary: 'Late description' });
    else h.requests[0].reject(new Error('Late failure'));
    await h.flush();
    assert.equal(h.writesAfterUnmount, 0);
    assert.equal(h.tree.props.project.summary, 'Loading description…');
  });
}

for (const kind of ['project', 'session', 'service']) {
  test(`a changed ${kind} hides the previous description before effects and loads the current identity`, async () => {
    const h = popupHarness(); h.render(); h.commit();
    h.requests[0].resolve({ summary: 'Previously confirmed description' }); await h.flush();
    assert.equal(h.tree.props.project.summary, 'Previously confirmed description');
    const next = h.change(kind);
    assert.equal(next.props.project.summary, 'Loading description…', 'Old text is hidden during render before cleanup/new reads');
    assert.equal(h.requests.length, 1);
    h.commit();
    assert.equal(h.requests.length, 2);
    assert.equal(h.requests[1].id, kind === 'project' ? 'second' : 'first');
    assert.equal(h.requests[1].service, kind === 'service' ? 'replacement' : 'original');
    h.requests[1].resolve({ summary: 'Current description' }); await h.flush();
    assert.equal(h.tree.props.project.summary, 'Current description');
    h.dispose();
  });

  for (const outcome of ['success', 'failure']) {
    test(`a changed ${kind} ignores an older ${outcome} arriving after the current description`, async () => {
      const h = popupHarness(); h.render(); h.commit();
      h.change(kind); h.commit();
      assert.equal(h.requests.length, 2);
      h.requests[1].resolve({ summary: 'Current identity description' }); await h.flush();
      assert.equal(h.tree.props.project.summary, 'Current identity description');
      if (outcome === 'success') h.requests[0].resolve({ summary: 'Stale description' });
      else h.requests[0].reject(new Error('Stale failure'));
      await h.flush();
      assert.equal(h.tree.props.project.summary, 'Current identity description');
      assert.equal(h.requests.length, 2);
      h.dispose();
    });
  }
}
