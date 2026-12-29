import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => React.isValidElement(node) ? React.Children.toArray(node.props.children).map(text).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const find = (tree, type) => nodes(tree).find(node => node.type === type);
const action = (tree, name) => nodes(tree).find(node => node.props['data-opened-page-action'] === name);

function fixture({ mobile = false, openedPage = true, comments = 2, label = 'Uploaded name' } = {}) {
  const slots = [], effects = [], calls = []; let cursor = 0, dirty = false, tree;
  const pageContext = {}, pageComments = { open: false, count: () => comments,
    show() { this.open = true; calls.push(['showPageComments']); dirty = true; },
    toggle() { this.open = !this.open; calls.push(['togglePageComments']); dirty = true; },
    close() { this.open = false; calls.push(['closePageComments']); dirty = true; } };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const effect = (run, deps) => { const index = cursor++, previous = slots[index]; if (!same(previous?.deps, deps)) {
    const slot = { deps }; slots[index] = slot; effects.push(() => { previous?.cleanup?.(); slot.cleanup = run(); });
  } };
  const react = { ...React,
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, update => { const value = typeof update === 'function' ? update(slots[index].value) : update;
        if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }]; },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; }, useContext: context => context === pageContext ? { comments: pageComments } : null, useId: () => 'page-comments',
    useMemo(make, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: make() }; return slots[index].value; },
    useCallback(callback, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: callback }; return slots[index].value; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const activity = { record: { engaged: { save: false, like: false }, counts: { save: 7, like: 0 }, comments: Array.from({ length: comments }, (_, index) => ({ id: `comment-${index}`, authorName: 'Author', authorAvatarUrl: null, body: 'Existing page comment', canDelete: false })) },
    isResolvingEngagement: false, pendingKind: null, failure: null, isLoading: false, isPostingComment: false, commentResumeToken: 0,
    shareState: 'idle', retry: () => calls.push(['retry']), dismissFailure: () => calls.push(['dismiss']),
    toggle: kind => { calls.push(['toggle', kind]); activity.record.engaged[kind] = !activity.record.engaged[kind]; },
    saveWithCreator: async () => { calls.push(['saveWithCreator']); activity.record.engaged.save = true; return true; },
    share: async () => calls.push(['share']), postComment: async body => { calls.push(['post', body]); return false; },
    deleteComment: async id => { calls.push(['delete', id]); return false; },
  };
  const { MediaInteractionBar } = sourceModule('src/features/media-interactions/MediaInteractionBar.tsx', {
    react, '../references/ownCitation': {}, '../citations/useCiteTarget': { useCiteTarget: (...args) => { calls.push(['citationTarget', ...args]); return { surface: null, citedIn: null, open: async () => calls.push(['cite']) }; } },
    '../../components/ui/ConfirmationDialog': { ConfirmationDialog: 'confirmation' }, '../auth/registration': { readSharedReturnPath: () => undefined },
    '../../contexts/AuthContext': { useAuth: () => ({ isAuthenticated: true, isInitializing: false, phase: 'authenticated', user: { id: 'account' }, viewerProfileId: 'viewer' }) },
    './MobilePageContext': { MobilePageContext: {} }, './ProjectSharePathContext': { ProjectSharePathContext: {} },
    '../../components/media/InAppOpenedPageContext': { InAppOpenedPageContext: pageContext },
    '../../presentation/mobile/MobileContextActions': { useMobileScreenActions() {} }, '../../presentation/mobile/contextActions': { contextActions: () => null },
    'lucide-react': new Proxy({}, { get: (_, key) => key }), '../../components/ui/InterfaceIcon': { InterfaceIcon: 'icon' },
    './useMediaInteractions': { useMediaInteractions: (...args) => { calls.push(['activityTarget', ...args]); return activity; } },
    './mediaToolbarLayout': { mediaToolbarLayout: () => ({ width: 200, unit: 1 }), mobileFocusedMediaToolbarLayout: () => ({ width: 200, unit: 1 }) },
    '../../presentation/usePresentation': { usePresentation: () => mobile ? 'mobile' : 'web' },
    './useMediaPageSize': { useMediaPageSize: () => ({ ref: { current: null }, pageWidth: 0, hostWidth: 0, isVisible: false }) },
    './MediaCommentsPopover': { MediaCommentsPopover: 'popover' }, './OpenedPageOwnerMenu': { OpenedPageOwnerMenu: 'owner-menu' }, '../media/publicMediaUrl': { publicMediaUrl: value => value },
  }, { window: { location: { search: '', pathname: '/project' } }, setTimeout: () => 1, clearTimeout() {} });
  const target = { projectId: 'project', attachmentId: 'file', pageIndex: 2, label };
  const render = () => { for (let count = 0; count < 12; count++) {
    cursor = 0; dirty = false; tree = MediaInteractionBar({ target, placement: 'focused', openedPage });
    while (effects.length) effects.shift()(); if (!dirty) return tree;
  } assert.fail('Page actions failed to settle'); };
  return { render, calls, activity, target, pageComments };
}

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} page pill exposes four real actions and positive Comments count without visible tooltip titles`, async () => {
  const h = fixture({ mobile }), tree = h.render();
  assert.equal(tree.props['data-opened-page-actions'], true); assert.equal(tree.props.style, undefined);
  const group = nodes(tree).find(node => node.props.role === 'group');
  assert.deepEqual(nodes(group).filter(node => node.type === 'button').map(node => node.props['data-opened-page-action']), ['save', 'comment', 'cite', 'share']);
  assert.ok(nodes(group).filter(node => node.type === 'button').every(node => node.props.title === undefined && node.props['aria-label']));
  assert.equal(text(action(tree, 'save')), ''); assert.equal(text(action(tree, 'comment')), '2');
  assert.equal(group.props.style, undefined, 'The private pill does not inherit page-proportional toolbar sizing');
  await action(tree, 'cite').props.onClick(); await action(tree, 'share').props.onClick();
  assert.ok(h.calls.some(call => call[0] === 'cite')); assert.ok(h.calls.some(call => call[0] === 'share'));
  assert.ok(h.calls.some(call => call[0] === 'citationTarget' && call[1] === 'file' && call[2] === 2 && call[3] === true));
  assert.ok(h.calls.some(call => call[0] === 'activityTarget' && call[1].attachmentId === 'file' && call[1].pageIndex === 2 && call[2] === true && call[4] === true));
});

test('zero Comments count stays hidden and the legacy toolbar retains its prior sizing, Save count and native titles', () => {
  const privateBar = fixture({ comments: 0 }); assert.equal(text(action(privateBar.render(), 'comment')), '');
  const legacy = fixture({ openedPage: false }), tree = legacy.render();
  assert.equal(tree.props['data-opened-page-actions'], undefined); assert.match(tree.props.className, /absolute/);
  assert.ok(nodes(tree).some(node => node.type === 'button' && node.props.title === 'Save: 7'));
  assert.equal(nodes(tree).find(node => node.props.role === 'group').props.style.width, 200);
  assert.ok(nodes(tree).some(node => node.props.className?.includes('media-item-action-count') && text(node) === '7'));
  assert.ok(legacy.calls.some(call => call[0] === 'activityTarget' && call[4] === false), 'Legacy actions do not opt into opened-page share URLs');
});

test('the private pill preserves a safe global PageN label while actions still address the exact attachment/local page', () => {
  const h = fixture({ label: 'Page 19' }), tree = h.render();
  assert.equal(nodes(tree).find(node => node.props.role === 'group').props['aria-label'], 'Actions for Page 19');
  const target = h.calls.find(call => call[0] === 'activityTarget')[1];
  assert.equal(target.label, 'Page 19'); assert.equal(target.attachmentId, 'file'); assert.equal(target.pageIndex, 2);
  assert.ok(action(tree, 'share').props['aria-label'].includes('Page 19'));
  for (const label of ['Uploaded extraction text', 'Page 0', 'page 19', 'Page 19 original.pdf']) {
    const unsafe = fixture({ label }); unsafe.render(); assert.equal(unsafe.calls.find(call => call[0] === 'activityTarget')[1].label, 'Page 3');
  }
  const legacy = fixture({ openedPage: false, label: 'Page 19' }); legacy.render();
  assert.equal(legacy.calls.find(call => call[0] === 'activityTarget')[1].label, 'Page 3');
});

test('private action buttons let page-navigation arrow keys reach their frame while legacy toolbar keys stay contained', () => {
  for (const openedPage of [false, true]) {
    const h = fixture({ openedPage }), tree = h.render();
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      const event = { key, stopPropagation() { this.stopped = true; } };
      tree.props.onKeyDown?.(event);
      assert.equal(Boolean(event.stopped), !openedPage, 'A focused private action is not a typing field');
    }
  }
});

for (const mobile of [false, true]) test(`${mobile ? 'MOBILE' : 'WEB'} Save keeps canonical confirmation, semantic filled state and rollback instead of a local cosmetic toggle`, async () => {
  const h = fixture({ mobile }); let tree = h.render(); action(tree, 'save').props.onClick(); tree = h.render();
  const confirmation = find(tree, 'confirmation'); assert.equal(confirmation.props.confirmLabel, 'Save');
  assert.equal(h.activity.record.engaged.save, false); assert.equal(h.calls.some(call => call[0] === 'toggle'), false);
  await confirmation.props.onConfirm(); tree = h.render();
  assert.equal(action(tree, 'save').props['aria-pressed'], true); assert.equal(action(tree, 'save').props['data-opened-page-saved'], true);
  assert.equal(find(action(tree, 'save'), 'icon').props.fill, 'currentColor');
  assert.ok(h.calls.some(call => call[0] === (mobile ? 'saveWithCreator' : 'toggle')));
  h.activity.pendingKind = 'save'; tree = h.render(); assert.equal(action(tree, 'save').props.disabled, true);
  h.activity.pendingKind = null; h.activity.record.engaged.save = false; tree = h.render();
  assert.equal(action(tree, 'save').props['aria-pressed'], false); assert.equal(action(tree, 'save').props['data-opened-page-saved'], undefined);
  assert.equal(find(action(tree, 'save'), 'icon').props.fill, 'none');
});

test('the legacy Comments action retains its existing child popup/composer and failed draft', async () => {
  const h = fixture({ openedPage: false }); let tree = h.render();
  nodes(tree).find(node => node.props['aria-label']?.startsWith('Show comments')).props.onClick(); tree = h.render();
  let popup = find(tree, 'popover'); assert.equal(popup.props.modal, undefined); assert.equal(popup.props.mobileMotion, true);
  let content = popup.props.children(() => {}); find(content, 'textarea').props.onChange({ target: { value: 'Keep this exact page draft' } });
  tree = h.render(); popup = find(tree, 'popover'); content = popup.props.children(() => {});
  await find(content, 'form').props.onSubmit({ preventDefault() {} }); tree = h.render();
  content = find(tree, 'popover').props.children(() => {}); assert.equal(find(content, 'textarea').props.value, 'Keep this exact page draft');
  assert.ok(h.calls.some(call => call[0] === 'post' && call[1] === 'Keep this exact page draft'));
  find(tree, 'popover').props.onClose(); assert.equal(find(h.render(), 'popover'), undefined);
});

test('private Comments delegates visibility and exact count to the project panel without mounting a second composer', () => {
  const h = fixture(); let tree = h.render(); action(tree, 'comment').props.onClick(); tree = h.render();
  assert.equal(action(tree, 'comment').props['aria-pressed'], true);
  assert.equal(action(tree, 'comment').props['aria-controls'], 'opened-page-comments-panel');
  assert.equal(find(tree, 'popover'), undefined); assert.equal(find(tree, 'textarea'), undefined);
  h.pageComments.count = () => 17; tree = h.render(); assert.equal(text(action(tree, 'comment')), '17');
  h.pageComments.count = () => null; assert.equal(text(action(h.render(), 'comment')), '', 'Unknown panel totals cannot fall back to old page activity');
  action(tree, 'comment').props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(action(h.render(), 'comment').props['aria-pressed'], false);
  assert.ok(h.calls.some(call => call[0] === 'togglePageComments')); assert.ok(h.calls.some(call => call[0] === 'closePageComments'));
  assert.equal(h.calls.some(call => call[0] === 'post'), false);
});

test('a canonical page-action failure remains announced after an optimistic rollback in private chrome', () => {
  const h = fixture(); h.activity.record.engaged.save = true; h.render();
  h.activity.record.engaged.save = false; h.activity.failure = 'Your page could not be saved. Try again.';
  const tree = h.render(); assert.equal(action(tree, 'save').props['aria-pressed'], false);
  assert.equal(text(nodes(tree).find(node => node.props.role === 'alert')), h.activity.failure);
  const legacy = fixture({ openedPage: false }); legacy.activity.failure = h.activity.failure;
  assert.equal(nodes(legacy.render()).some(node => node.props['data-opened-page-action-error'] !== undefined), false);
});

test('private pill CSS fixes36px round actions and18px white glyphs, with pink saved paint and theme repaint protection', () => {
  const css = readFileSync(new URL('../src/features/media-interactions/opened-page-actions.css', import.meta.url), 'utf8');
  assert.match(css, /grid-template-columns:\s*repeat\(4, 36px\)/); assert.match(css, /width:\s*36px;\s*height:\s*36px/);
  assert.match(css, /--interface-icon-size:\s*18px/); assert.match(css, /data-opened-page-saved[^}]*var\(--system-pink\)/);
  assert.match(css, /media-item-action-count\s*\{[^}]*position:\s*static[^}]*margin-inline-start:\s*3px/, 'Positive count stays beside its icon');
  assert.match(css, /border-radius:\s*50%\s*!important/); assert.match(css, /color:\s*#fff\s*!important/);
  assert.match(css, /data-opened-page-action='comment'\]\[aria-pressed='true'\]\s*\{\s*background:\s*rgb\(255 255 255 \/ 12%\)\s*!important/, 'The open Comments control keeps the same lighter fill as hover');
  assert.doesNotMatch(css, /(?:^|\})\s*\.(?:media-item-engagement|media-item-action)(?:\s|\{|\[)/m);
});

test('legacy WEB comments stay anchored and MOBILE keeps its existing dialog and fullscreen-aware portal host', () => {
  for (const presentation of ['web', 'mobile']) {
    const focus = [], host = {};
    const react = { ...React, useRef: initial => ({ current: initial }), useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
      useEffect() {}, useLayoutEffect() {}, useCallback: callback => callback };
    const { MediaCommentsPopover } = sourceModule('src/features/media-interactions/MediaCommentsPopover.tsx', {
      react, 'react-dom': { createPortal: (node, target) => ({ node, target }) }, './mediaCommentsPosition': {},
      '../../presentation/usePresentation': { usePresentation: () => presentation }, '../../hooks/useDialogViewport': { useDialogViewport: () => ({ current: null }) },
      '../../hooks/useModalFocus': { useModalFocus: (...args) => focus.push(args) },
      '../../presentation/motion/useSheetMotion': { useSheetMotion: () => ({ closing: false, finish() {}, close() {} }) },
      '../../presentation/motion/motion': { reducedMotion: () => false }, './media-comments-motion.css': {}, './mobile-comments-sheet.css': {},
    }, { document: { fullscreenElement: null, querySelector: () => host, body: host } });
    const selected = MediaCommentsPopover({ id: 'comments', label: 'Page comments', anchorRef: { current: null }, triggerRef: { current: null }, onClose() {}, children: 'Canonical comments' });
    const portal = selected.type(selected.props), section = nodes(portal.node).find(node => node.type === 'section');
    if (presentation === 'web') {
      assert.equal(section.props.role, undefined); assert.equal(section.props['aria-modal'], undefined);
      assert.equal(section.props.style.zIndex, undefined); assert.ok(focus.every(call => call[0] === false));
    } else { assert.equal(portal.node.props.style?.zIndex, undefined); assert.equal(focus[0][0], true); }
    assert.equal(portal.target, host); assert.equal(text(section), 'Canonical comments');
  }
});
