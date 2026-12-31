import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
const text = node => React.isValidElement(node) ? React.Children.toArray(node.props.children).map(text).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const marked = (tree, attr) => nodes(tree).find(node => Object.hasOwn(node.props, attr));

function fixture(patch = {}, presentation = 'web', initiallyActive = true) {
  const effects = [], layouts = [], slots = [], focus = [], calls = [], surfaces = [];
  let cursor = 0, screenActive = initiallyActive, tree, section, content, handlers;
  const document = { activeElement: null };
  class Element {
    constructor(tagName = 'DIV', parent = null, blocked = false) { this.tagName = tagName; this.parentElement = parent; this.blocked = blocked; this.inert = false; this.isConnected = true; this.attributes = new Map(); }
    closest(selector) { return this.blocked && selector.split(',').some(part => part.trim().toUpperCase() === this.tagName) ? this : null; }
    contains(node) { for (let value = node; value; value = value.parentElement) if (value === this) return true; return false; }
    getAttribute(key) { return this.attributes.get(key) ?? null; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    removeAttribute(key) { this.attributes.delete(key); }
    querySelectorAll() { return surfaces; }
    focus(options) { this.focusOptions = options; document.activeElement = this; }
  }
  const background = new Element(), retained = new Element(), overlay = new Element(), host = new Element(), dialog = new Element('SECTION', overlay);
  retained.inert = true; retained.setAttribute('aria-hidden', 'false');
  const stage = new Element('DIV', dialog), body = new Element('DIV', dialog); stage.parentElement = body;
  host.children = [background, retained, overlay]; overlay.parentElement = host;
  const ref = { current: null }, viewport = { current: overlay }, callback = () => calls.push('surface-double-click');
  const effect = (queue, run, deps) => { const index = cursor++, previous = slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        const slot = { deps }; slots[index] = slot;
        queue.push(() => { previous?.cleanup?.(); slot.cleanup = run(); });
      }
  };
  const react = { ...React, useRef: initial => slots[cursor++] ??= { current: initial }, useId: () => 'opened-title',
    useEffect: (run, deps) => effect(effects, run, deps), useLayoutEffect: (run, deps) => effect(layouts, run, deps),
  };
  const { InAppOpenedPageFrame } = sourceModule('src/components/media/InAppOpenedPageFrame.tsx', {
    react, 'lucide-react': { ChevronLeftIcon: 'previous', ChevronRightIcon: 'next', XIcon: 'close' },
    '../../hooks/useDialogViewport': { useDialogViewport: () => viewport },
    '../../hooks/useModalFocus': { useModalFocus: (...args) => focus.push(args) },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    '../../presentation/mobile/MobileBackNavigation': { useMobileScreenActive: () => screenActive },
    '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, '../ui/ModalPortal': { ModalPortal: 'ModalPortal' },
    './in-app-opened-page-frame.css': {}, '../../features/media-interactions/opened-page-actions.css': {},
  }, { document, HTMLElement: Element, Element, getComputedStyle: node => ({ objectFit: node.fit ?? 'fill' }) });
  const props = { projectTitle: 'Complete project title', current: 2, total: 3, onClose: () => calls.push('close'),
    onPrevious: () => calls.push('previous'), onNext: () => calls.push('next'), children: React.createElement('canvas'),
    actions: React.createElement('page-actions'), surfaceRef: ref, surfaceProps: { onDoubleClick: callback, tabIndex: 0 }, ...patch };
  const render = () => {
    cursor = 0; tree = InAppOpenedPageFrame(props);
    viewport.current = screenActive ? overlay : null;
    if (screenActive && !host.children.includes(overlay)) host.children.push(overlay);
    if (!screenActive) host.children = host.children.filter(node => node !== overlay);
    section = marked(tree, 'data-in-app-opened-page'); content = marked(tree, 'data-in-app-opened-page-stage');
    if (section) section.ref.current = dialog;
    content?.ref(stage); handlers = marked(tree, 'data-in-app-opened-page-body')?.props;
    layouts.splice(0).forEach(run => run()); effects.splice(0).forEach(run => run()); return tree;
  };
  render();
  const point = (target = stage, detail = {}) => ({ target, currentTarget: body, clientX: 20, clientY: 50, detail: 1,
    isPrimary: true, button: 0, pointerId: 1, defaultPrevented: false, ...detail });
  return { get tree() { return tree; }, props, calls, focus, ref, viewport, stage, body, dialog, document, host, background, retained, overlay, Element, surfaces,
    setActive(active) { screenActive = active; return render(); },
    setProps(patch) { Object.assign(props, patch); return render(); },
    click(target = stage, detail = {}, down = true) { const event = point(target, detail); if (down) handlers.onPointerDown(event); handlers.onClick(event); },
    down(target = stage, detail = {}) { handlers.onPointerDown(point(target, detail)); },
    cancel() { handlers.onPointerCancel(); },
    key(key, target = stage, patch = {}) { const event = { key, target, currentTarget: dialog, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...patch }; section.props.onKeyDown(event); return event; },
    cleanup() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('private opened-page chrome has a labelled modal, complete tooltip title, centered counter and the existing stage ref/handlers', () => {
  const h = fixture(); const section = marked(h.tree, 'data-in-app-opened-page');
  assert.equal(h.tree.type, 'ModalPortal'); assert.equal(section.props.role, 'dialog'); assert.equal(section.props['aria-modal'], 'true');
  const title = nodes(h.tree).find(node => node.type === 'h2'); assert.equal(title.props.id, section.props['aria-labelledby']);
  assert.equal(text(title), h.props.projectTitle); assert.equal(title.props.title, h.props.projectTitle);
  assert.equal(text(nodes(h.tree).find(node => node.props['aria-label'] === 'Page 2 of 3')), '2 / 3');
  assert.equal(h.ref.current, h.stage); marked(h.tree, 'data-in-app-opened-page-stage').props.onDoubleClick();
  assert.equal(h.calls.at(-1), 'surface-double-click'); assert.equal(h.focus[0][0], true); assert.equal(h.focus[0][2], h.props.onClose); assert.equal(h.focus[0][3], true);
  for (const [label, result] of [['Previous page', 'previous'], ['Next page', 'next'], ['Close page', 'close']]) {
    nodes(h.tree).find(node => node.props['aria-label'] === label).props.onClick(); assert.equal(h.calls.at(-1), result);
  }
  assert.ok(marked(h.tree, 'data-in-app-opened-page-actions')); h.cleanup();
});

test('explicit text-tooltip opt-out preserves opened-page names and mobile titles', () => {
  for (const presentation of ['web', 'mobile']) {
    const h = fixture({ showTextTooltips: false }, presentation);
    const title = nodes(h.tree).find(node => node.type === 'h2');
    const section = marked(h.tree, 'data-in-app-opened-page');
    assert.equal(title.props.title, presentation === 'mobile' ? h.props.projectTitle : undefined);
    assert.equal(text(title), h.props.projectTitle);
    assert.equal(section.props['aria-labelledby'], title.props.id);
    const close = nodes(h.tree).find(node => node.props['aria-label'] === 'Close page');
    close.props.onClick(); assert.equal(h.calls.at(-1), 'close');
    h.setProps({ showTextTooltips: true });
    assert.equal(nodes(h.tree).find(node => node.type === 'h2').props.title, h.props.projectTitle);
    h.cleanup();
  }
});

test('page endpoints hide only their unavailable direction and one-page content has no navigation buttons', () => {
  for (const [current, side] of [[1, 'previous'], [3, 'next']]) {
    const h = fixture({ current }); const arrow = nodes(h.tree).find(node => node.props['data-in-app-opened-page-arrow'] === side);
    assert.equal(arrow, undefined); h.cleanup();
  }
  const h = fixture({ current: 1, total: 1, actions: undefined });
  assert.equal(nodes(h.tree).some(node => node.props['data-in-app-opened-page-arrow']), false);
  assert.equal(marked(h.tree, 'data-in-app-opened-page-actions'), undefined); h.cleanup();
});

test('arrow keys navigate once including focused buttons, while editable fields, modifiers and child portal events retain their own keys', () => {
  const h = fixture(); assert.equal(h.key('ArrowLeft').defaultPrevented, true); assert.equal(h.key('ArrowRight').stopped, true);
  assert.deepEqual(h.calls, ['previous', 'next']);
  const button = new h.Element('BUTTON', h.dialog, true); h.key('ArrowRight', button);
  assert.deepEqual(h.calls, ['previous', 'next', 'next']);
  const input = new h.Element('INPUT', h.stage, true), external = new h.Element();
  h.key('ArrowLeft', input); h.key('ArrowRight', external); h.key('ArrowRight', h.stage, { ctrlKey: true });
  h.key('ArrowLeft', h.stage, { defaultPrevented: true }); h.key('Escape');
  assert.deepEqual(h.calls, ['previous', 'next', 'next']); h.cleanup();
});

test('background closure ignores the opening click, artwork, drags, cancelled gestures and control/page double-clicks', () => {
  const h = fixture(), image = new h.Element('IMG', h.stage);
  image.fit = 'contain'; image.naturalWidth = 100; image.naturalHeight = 200;
  image.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 200 }); h.surfaces.push(image);
  h.click(h.stage, {}, false); assert.deepEqual(h.calls, [], 'The opening event did not start inside the dialog');
  h.click(image, { clientX: 150 }); assert.deepEqual(h.calls, [], 'Contained artwork remains interactive');
  h.click(image, { clientX: 150, detail: 2 }); assert.deepEqual(h.calls, []);
  h.down(h.stage, { clientX: 10 }); h.click(h.stage, { clientX: 30 }, false); assert.deepEqual(h.calls, [], 'A pan is not a backdrop tap');
  h.down(); h.cancel(); h.click(h.stage, {}, false); assert.deepEqual(h.calls, []);
  h.click(new h.Element('BUTTON', h.body, true)); h.click(h.stage, { detail: 0 }); assert.deepEqual(h.calls, []);
  h.click(image, { clientX: 20 }); assert.deepEqual(h.calls, ['close'], 'Image letterboxing is real background'); h.cleanup();
});

test('only existing application background becomes inert and its exact state is restored; later child portals stay active', () => {
  const h = fixture({}, 'mobile'); assert.equal(h.background.inert, true); assert.equal(h.background.getAttribute('aria-hidden'), 'true');
  assert.equal(h.overlay.inert, false); assert.equal(h.stage.inert, false);
  const child = new h.Element(); h.host.children.push(child); assert.equal(child.inert, false);
  assert.equal(marked(h.tree, 'data-in-app-opened-page-layer').props['data-presentation'], 'mobile');
  h.cleanup(); assert.equal(h.background.inert, false); assert.equal(h.background.getAttribute('aria-hidden'), null);
  assert.equal(h.retained.inert, true); assert.equal(h.retained.getAttribute('aria-hidden'), 'false'); assert.equal(child.inert, false);
});

test('an inactive retained screen renders no opened-page portal or focus trap and restores background state on departure', () => {
  const h = fixture({}, 'mobile', false);
  assert.equal(h.tree, null); assert.equal(h.focus.at(-1)[0], false);
  assert.equal(h.background.inert, false); assert.equal(h.background.getAttribute('aria-hidden'), null);
  h.setActive(true); assert.ok(marked(h.tree, 'data-in-app-opened-page'));
  assert.equal(h.focus.at(-1)[0], true); assert.equal(h.background.inert, true);
  h.setActive(false); assert.equal(h.tree, null); assert.equal(h.focus.at(-1)[0], false);
  assert.equal(h.background.inert, false); assert.equal(h.background.getAttribute('aria-hidden'), null);
  assert.equal(h.retained.inert, true); assert.equal(h.retained.getAttribute('aria-hidden'), 'false');
  assert.deepEqual(h.calls, [], 'Retaining or deactivating a screen cannot synthesize a history close');
  h.setActive(true); assert.ok(marked(h.tree, 'data-in-app-opened-page')); assert.equal(h.background.inert, true);
  h.cleanup(); assert.equal(h.background.inert, false);
});

test('comments occupy their own column and Escape closes the panel before the page, restoring its trigger focus', () => {
  const h = fixture(), opener = new h.Element('BUTTON', h.dialog, true); opener.focus();
  const closeComments = () => { h.calls.push('comments-close'); h.setProps({ commentsPanel: undefined }); };
  h.setProps({ commentsPanel: React.createElement('comments-panel'), commentsPanelWidth: 360, onCloseComments: closeComments });
  const frame = marked(h.tree, 'data-in-app-opened-page');
  assert.equal(frame.props['data-in-app-opened-comments'], true); assert.equal(frame.props.style['--opened-page-comments-width'], '360px');
  const main = marked(h.tree, 'data-in-app-opened-page-main'), comments = marked(h.tree, 'data-in-app-opened-page-comments');
  assert.ok(main); assert.ok(comments); assert.equal(nodes(main).some(node => node.type === 'comments-panel'), false);
  assert.equal(nodes(comments).some(node => node.type === 'comments-panel'), true);
  assert.equal(nodes(h.tree).filter(node => node.props.role === 'dialog').length, 1, 'The comments column does not create another trap');
  assert.equal(h.focus.at(-1)[2], closeComments); new h.Element('BUTTON', h.dialog, true).focus();
  h.focus.at(-1)[2](); assert.deepEqual(h.calls, ['comments-close']);
  assert.equal(marked(h.tree, 'data-in-app-opened-page-comments'), undefined); assert.equal(h.document.activeElement, opener);
  assert.equal(opener.focusOptions.preventScroll, true); h.focus.at(-1)[2](); assert.deepEqual(h.calls, ['comments-close', 'close']); h.cleanup();
});

test('mobile comments allocate a lower row while both header/actions stay with the shrinking page above', () => {
  const h = fixture({ commentsPanel: React.createElement('comments-panel') }, 'mobile');
  const main = marked(h.tree, 'data-in-app-opened-page-main');
  assert.ok(marked(main, 'data-in-app-opened-page-header')); assert.ok(marked(main, 'data-in-app-opened-page-actions'));
  assert.equal(marked(main, 'data-in-app-opened-page-comments'), undefined);
  const css = readFileSync(new URL('../src/components/media/in-app-opened-page-frame.css', import.meta.url), 'utf8');
  assert.match(css, /data-presentation='mobile'[^}]*data-in-app-opened-comments[^}]*grid-template-rows:\s*minmax\(180px, 1fr\) minmax\(0, 2fr\)/);
  assert.match(css, /in-app-opened-page-comments\s*\{[^}]*box-sizing:\s*border-box[^}]*height:\s*100%/);
  assert.doesNotMatch(css, /in-app-opened-page-comments\s*\{[^}]*(?:position:\s*(?:absolute|fixed)|z-index)/);
  h.cleanup();
});

test('frame geometry reserves independent header/footer and navigation gutters at63/42px without motion or public selectors', () => {
  const css = readFileSync(new URL('../src/components/media/in-app-opened-page-frame.css', import.meta.url), 'utf8');
  assert.match(css, /in-app-opened-page-header\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto minmax\(0, 1fr\)[^}]*63px/);
  assert.match(css, /in-app-opened-page-arrow\s*\{[^}]*width:\s*42px;\s*height:\s*42px/);
  assert.match(css, /in-app-opened-page-stage\s*\{[^}]*grid-column:\s*2[^}]*overflow:\s*auto[^}]*overscroll-behavior:\s*contain/);
  assert.match(css, /in-app-opened-page-footer\s*\{[^}]*flex:\s*none/);
  assert.match(css, /max\(50px, calc\(42px \+ env\(safe-area-inset-left\)\)\)/);
  assert.doesNotMatch(css, /(?:^|\})\s*(?:body|aside|button|header|img|canvas)\s*\{/m);
  assert.doesNotMatch(css, /(?:animation|transition)\s*:/);
});
