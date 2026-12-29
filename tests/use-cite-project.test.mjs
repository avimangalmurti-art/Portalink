import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

const item = projectId => ({ id: `project:${projectId}`, projectId, kind: 'project', attachmentId: null,
  number: null, creatorId: 'creator', creator: 'Creator', projectTitle: `Title ${projectId}`, madeOn: '2026-12-28', citable: true, storagePath: null });
function fixture() {
  const slots = [], calls = [], effects = [];
  const auth = { user: { id: 'account' }, viewerProfileId: 'viewer', loginSession: {} };
  let cursor = 0, dirty = true, result, projectId = 'a', presentation = 'web';
  let lookup = async id => `project:${id}`, resolve = async id => item(id.slice(8));
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = { ...React,
    useState(initial) { const index = cursor++; slots[index] ??= { value: initial };
      return [slots[index].value, next => { next = typeof next === 'function' ? next(slots[index].value) : next;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; } }]; },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useMemo(make, deps) { const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: make() }; return slots[index].value; },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(callback, deps) { const index = cursor++, previous = slots[index];
      if (!same(previous?.deps, deps)) { slots[index] = { deps }; effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = callback(); }); } },
  };
  const { useCiteProject } = sourceModule('src/features/citations/useCiteProject.tsx', {
    react, '../../contexts/AuthContext': { useAuth: () => auth },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    './CiteSheet': { CiteSheet: 'cite-sheet' },
    './service': { resolveProjectId(id) { calls.push(['project', id]); return lookup(id); },
      resolveCitationItem(id) { calls.push(['item', id]); return resolve(id); } },
  });
  const render = () => {
    for (let count = 0; count < 12; count++) {
      cursor = 0; dirty = false; result = useCiteProject(projectId);
      while (effects.length) effects.shift()();
      if (!dirty) return result;
    }
    assert.fail('Project citation hook did not settle');
  };
  render();
  return { auth, calls, render, get value() { return result; },
    lookup(fn) { lookup = fn; }, resolve(fn) { resolve = fn; },
    project(id) { projectId = id; return render(); }, presentation(value) { presentation = value; return render(); },
    async flush() { for (let count = 0; count < 12; count++) { await Promise.resolve(); if (dirty) render(); } return result; },
    dispose() { for (const slot of slots) slot?.cleanup?.(); },
  };
}

test('the project hook reads only on demand and opens the existing sheet immediately before canonical resolution', async () => {
  const h = fixture(), gate = deferred(), focuses = [];
  assert.deepEqual(h.calls, []); assert.equal(h.value.surface, null);
  h.lookup(() => gate.promise);
  const opening = h.value.open({ focus: options => focuses.push(options) }); h.render();
  assert.equal(h.value.isLoading, true); assert.equal(h.value.isOpen, true);
  assert.equal(h.value.surface.type, 'cite-sheet'); assert.equal(h.value.surface.props.item, null);
  assert.equal(focuses.length, 1); assert.equal(focuses[0].preventScroll, true); assert.deepEqual(h.calls, [['project', 'a']]);
  gate.resolve('project:a'); await opening; await h.flush();
  assert.deepEqual(h.calls, [['project', 'a'], ['item', 'project:a']]);
  assert.equal(h.value.surface.props.item.kind, 'project'); assert.equal(h.value.surface.props.item.projectId, 'a');
  assert.equal(h.value.isLoading, false); h.dispose();
});

test('private/unavailable projects have an explicit retry state and never fall back to a page', async () => {
  const h = fixture(); h.lookup(async () => null);
  await h.value.open(); await h.flush();
  assert.match(h.value.surface.props.opening.error, /project is unavailable/);
  assert.deepEqual(h.calls, [['project', 'a']]);
  const key = h.value.surface.key; h.lookup(async id => `project:${id}`);
  h.value.surface.props.opening.onRetry(); await h.flush();
  assert.equal(h.value.surface.props.item.projectId, 'a');
  assert.equal(h.value.surface.key, key, 'Retry keeps the sheet mounted and retains its original focus opener'); h.dispose();
});

test('network failures use the existing sheet retry while malformed targets are refused', async () => {
  const h = fixture(); h.lookup(async () => { throw new Error('Offline'); });
  await h.value.open(); await h.flush(); assert.match(h.value.surface.props.opening.error, /Check your connection/);
  h.lookup(async id => `project:${id}`); h.value.surface.props.opening.onRetry(); await h.flush();
  assert.equal(h.value.surface.props.item.kind, 'project'); h.value.close(); h.render();
  for (const wrong of [null, { ...item('a'), kind: 'page' }, item('b'), { ...item('a'), id: 'image-id' }]) {
    h.resolve(async () => wrong); await h.value.open(); await h.flush();
    assert.equal(h.value.surface.props.item, null); assert.match(h.value.surface.props.opening.error, /project is unavailable/);
  }
  h.dispose();
});

test('closing a pending sheet cancels its results and its retained retry/close cannot affect a later opening', async () => {
  const h = fixture(), gate = deferred(); h.lookup(() => gate.promise);
  const pending = h.value.open(); h.render();
  const old = h.value.surface.props; old.onClose(); h.render(); assert.equal(h.value.surface, null);
  gate.resolve('project:a'); await pending; await h.flush(); assert.equal(h.value.surface, null);
  assert.deepEqual(h.calls, [['project', 'a']]);
  h.lookup(async id => `project:${id}`); await h.value.open(); await h.flush();
  const before = h.calls.length; old.opening.onRetry(); old.onClose(); await h.flush();
  assert.equal(h.calls.length, before); assert.equal(h.value.isOpen, true);
  h.value.surface.props.onClose(); h.render(); assert.equal(h.value.isOpen, false); h.dispose();
});

for (const change of ['project', 'account', 'login session', 'viewer profile', 'presentation', 'disabled', 'unmounted']) {
  test(`a delayed project result and retained callbacks are invalidated after ${change} changes`, async () => {
    const h = fixture(), gate = deferred(); h.resolve(() => gate.promise);
    const pending = h.value.open(); await h.flush(); const old = h.value.surface.props, oldOpen = h.value.open;
    if (change === 'project') h.project('b');
    else if (change === 'account') { h.auth.user = { id: 'other-account' }; h.render(); }
    else if (change === 'login session') { h.auth.loginSession = {}; h.render(); }
    else if (change === 'viewer profile') { h.auth.viewerProfileId = 'other-viewer'; h.render(); }
    else if (change === 'presentation') h.presentation('mobile');
    else if (change === 'disabled') h.project(null);
    else h.dispose();
    gate.resolve(item('a')); await pending; await h.flush();
    if (change !== 'unmounted') assert.equal(h.value.surface, null);
    const before = h.calls.length; old.opening.onRetry(); old.onClose(); await oldOpen(); await h.flush();
    assert.equal(h.calls.length, before, 'Old callbacks cannot start a new request or reopen an old project');
    h.dispose();
  });
}

test('switching project during ID lookup does not start old metadata reads and a new opening can resolve', async () => {
  const h = fixture(), old = deferred(); h.lookup(id => id === 'a' ? old.promise : Promise.resolve(`project:${id}`));
  const pending = h.value.open(); h.render(); h.project('b'); await h.value.open(); await h.flush();
  old.resolve('project:a'); await pending; await h.flush();
  assert.deepEqual(h.calls, [['project', 'a'], ['project', 'b'], ['item', 'project:b']]);
  assert.equal(h.value.surface.props.item.projectId, 'b'); h.dispose();
});

test('mobile and unavailable header scopes never issue project-citation reads', async () => {
  const h = fixture(); h.presentation('mobile'); await h.value.open(); await h.flush();
  h.presentation('web'); h.project(null); await h.value.open(); await h.flush();
  assert.deepEqual(h.calls, []); assert.equal(h.value.surface, null); h.dispose();
});
