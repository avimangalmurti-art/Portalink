import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
function fixture({ mobile = false, native = true } = {}) {
  const slots = [], effects = [], copies = [], shares = [];
  let cursor = 0, dirty = false, result, mounted = true, writesAfterUnmount = 0;
  let presentation = mobile ? 'mobile' : 'web', copy = async () => {}, share = async () => {};
  const props = { projectId: 'project-a', title: 'Whole project', url: 'https://portalinknetworks.com/share/creator/c/portal/project-a', enabled: true };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const react = { ...React,
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) { const i = cursor++; slots[i] ??= { value: initial };
      return [slots[i].value, next => { if (!mounted) { writesAfterUnmount++; return; }
        const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; } }]; },
    useMemo(make, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: make() }; return slots[i].value; },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(callback, deps) { const i = cursor++, previous = slots[i];
      if (!same(previous?.deps, deps)) { slots[i] = { deps }; effects.push(() => { previous?.cleanup?.(); slots[i].cleanup = callback(); }); } },
  };
  const navigator = native ? { share(value) { shares.push(value); return share(value); } } : {};
  const { usePublicProjectShare } = sourceModule('src/features/sharing/usePublicProjectShare.tsx', {
    react, '../../presentation/usePresentation': { usePresentation: () => presentation },
    '../../utils/copyPublicLink': { copyPublicLink(value) { copies.push(value); return copy(value); } },
  }, { navigator });
  const render = patch => {
    Object.assign(props, patch);
    for (let pass = 0; pass < 12; pass++) { dirty = false; cursor = 0; result = usePublicProjectShare(props);
      effects.splice(0).forEach(run => run()); if (!dirty) return result; }
    assert.fail('Public share state must settle');
  };
  render();
  return { props, copies, shares, render, get value() { return result; }, get writesAfterUnmount() { return writesAfterUnmount; },
    copy(fn) { copy = fn; }, native(fn) { share = fn; }, presentation(value) { presentation = value; return render(); },
    async flush() { for (let i = 0; i < 8; i++) { await Promise.resolve(); if (dirty && mounted) render(); } return result; },
    unmount() { mounted = false; slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('desktop public Share copies the exact project URL through the existing helper and announces Link copied', async () => {
  const h = fixture(); assert.equal(h.value.feedback, null);
  const pending = h.value.share(); assert.deepEqual(h.copies, [h.props.url]); assert.equal(h.shares.length, 0);
  await pending; await h.flush(); assert.equal(h.value.feedback.type, 'p');
  assert.equal(h.value.feedback.props.role, 'status'); assert.equal(h.value.feedback.props.children, 'Link copied');
  h.unmount();
});

test('phone public Share calls the native menu during activation with only the original project title and URL', async () => {
  const h = fixture({ mobile: true }), gate = deferred(); h.native(() => gate.promise);
  const pending = h.value.share(); assert.equal(h.shares.length, 1, 'Native Share starts before the first await.');
  assert.equal(h.shares[0].title, 'Whole project'); assert.equal(h.shares[0].url, h.props.url);
  assert.deepEqual(Object.keys(h.shares[0]).sort(), ['title', 'url']);
  await h.value.share(); assert.equal(h.shares.length, 1, 'A second tap cannot start a duplicate native menu.');
  gate.resolve(); await pending; await h.flush(); assert.equal(h.value.feedback, null); assert.deepEqual(h.copies, []); h.unmount();
});

test('native cancellation stays silent and missing or rejected native sharing falls back to copying the same public URL', async () => {
  const cancelled = fixture({ mobile: true }); cancelled.native(async () => { throw Object.assign(new Error('Cancelled'), { name: 'AbortError' }); });
  await cancelled.value.share(); await cancelled.flush(); assert.equal(cancelled.value.feedback, null); assert.deepEqual(cancelled.copies, []); cancelled.unmount();
  for (const native of [false, true]) {
    const h = fixture({ mobile: true, native }); h.native(async () => { throw new Error('Unavailable'); });
    await h.value.share(); await h.flush(); assert.deepEqual(h.copies, [h.props.url]);
    assert.equal(h.value.feedback.props.children, 'Link copied'); h.unmount();
  }
});

test('failed copy displays a selectable complete URL instead of a false success or internal account-sharing surface', async () => {
  const h = fixture(); h.copy(async () => { throw new Error('Clipboard blocked'); });
  await h.value.share(); await h.flush(); const feedback = h.value.feedback;
  assert.equal(feedback.props.role, 'status'); assert.equal(nodes(feedback).find(node => node.type === 'p').props.children, 'Copy this link:');
  const input = nodes(feedback).find(node => node.type === 'input');
  assert.equal(input.props.readOnly, true); assert.equal(input.props.value, h.props.url); assert.equal(input.props['aria-label'], 'Public project link');
  let selected = 0; input.props.onFocus({ currentTarget: { select() { selected++; } } }); input.props.onClick({ currentTarget: { select() { selected++; } } });
  assert.equal(selected, 2); assert.equal(h.shares.length, 0); h.unmount();
});

test('public page sharing can name its manual-copy field without changing the canonical copy lifecycle', async () => {
  const h = fixture(); h.render({ linkLabel: 'Public page link', url: h.props.url + '?media=pdf&page=4&view=page' });
  h.copy(async () => { throw new Error('Clipboard blocked'); }); await h.value.share(); await h.flush();
  const input = nodes(h.value.feedback).find(node => node.type === 'input');
  assert.equal(input.props['aria-label'], 'Public page link'); assert.equal(input.props.value, h.props.url);
  assert.deepEqual(h.copies, [h.props.url]); h.unmount();
});

test('disabled or unavailable project scopes cannot issue clipboard or native operations', async () => {
  for (const patch of [{ enabled: false }, { projectId: null }, { url: '' }]) {
    const h = fixture({ mobile: true }); h.render(patch); await h.value.share(); await h.flush();
    assert.deepEqual(h.copies, []); assert.deepEqual(h.shares, []); assert.equal(h.value.feedback, null); h.unmount();
  }
});

for (const mobile of [false, true]) for (const change of ['project', 'url', 'disabled', 'presentation', 'unmount']) {
  test(`${mobile ? 'native' : 'copy'} completion cannot update a stale public scope after ${change}`, async () => {
    const h = fixture({ mobile }), gate = deferred();
    if (mobile) h.native(() => gate.promise); else h.copy(() => gate.promise);
    const oldShare = h.value.share, pending = oldShare();
    if (change === 'project') h.render({ projectId: 'project-b', url: 'https://portalinknetworks.com/share/creator/c/portal/project-b' });
    else if (change === 'url') h.render({ url: h.props.url + '?via=public' });
    else if (change === 'disabled') h.render({ enabled: false });
    else if (change === 'presentation') h.presentation(mobile ? 'web' : 'mobile');
    else h.unmount();
    gate.resolve(); await pending; await h.flush();
    if (change !== 'unmount') assert.equal(h.value.feedback, null);
    const operations = h.copies.length + h.shares.length;
    await oldShare(); await h.flush(); assert.equal(h.copies.length + h.shares.length, operations);
    assert.equal(h.writesAfterUnmount, 0); if (change !== 'unmount') h.unmount();
  });
}

test('a rejected old native request cannot copy its old URL after a project change', async () => {
  const h = fixture({ mobile: true }), gate = deferred(); h.native(() => gate.promise);
  const pending = h.value.share(); h.render({ projectId: 'project-b', url: 'https://portalinknetworks.com/share/creator/c/portal/project-b' });
  gate.reject(new Error('Old native rejection')); await pending; await h.flush();
  assert.deepEqual(h.copies, []); assert.equal(h.value.feedback, null); h.unmount();
});
