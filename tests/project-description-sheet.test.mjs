import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

function nodes(node) { return React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : []; }
function harness(owner = false, props = {}, fullscreen = false) {
  let cursor = 0, closes = 0, escape, portalHost;
  const appHost = {}, fullscreenHost = {};
  const slots = [], calls = [];
  const style = { removeProperty(name) { delete this[name]; } };
  const panel = { style, getBoundingClientRect: () => ({ height: 400 }), setAttribute() {}, removeAttribute() {} };
  const viewport = { current: { getBoundingClientRect: () => ({ height: 800 }) } };
  const editor = { projectId: null, mode: 'details', phase: 'idle', metadata: { summary: 'Original' }, fieldErrors: {}, isDirty: false, isSaving: false,
    open(id, mode) { calls.push(['open', id, mode]); this.projectId = id; this.mode = mode; this.phase = 'editing'; },
    setField(key, value) { calls.push(['field', key, value]); this.metadata[key] = value; this.isDirty = true; },
    save() { calls.push(['save']); }, close() { calls.push(['close']); this.projectId = null; this.isDirty = false; return Promise.resolve(true); }, retryLoad() {} };
  const react = { ...React, useEffect() {}, useRef(value) { return slots[cursor++] ??= { current: value }; },
    useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; } };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/media/MobileProjectDescriptionSheet.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true }
  }).outputText, { exports, document: { querySelector: () => appHost, fullscreenElement: fullscreen ? fullscreenHost : null }, require(name) {
    if (name === 'react') return react;
    if (name === 'react-dom') return { createPortal: (element, host) => { portalHost = host; return element; } };
    if (name.endsWith('/ConfirmationDialog')) return { ConfirmationDialog: 'discard-layer' };
    if (name.endsWith('/TextFormattingToolbar')) return { TextFormattingToolbar: 'text-format-toolbar' };
    if (name.endsWith('/useDialogViewport')) return { useDialogViewport: () => viewport };
    if (name.endsWith('/useModalFocus')) return { useModalFocus: (_open, _ref, close, preventScroll) => {
      assert.equal(preventScroll, true, 'Sliding sheets must not scroll their overlay to the translated focus target');
      escape = close;
    } };
    return new Proxy({}, { get: () => () => null });
  } });
  const render = () => {
    cursor = 0;
    const tree = exports.MobileProjectDescriptionSheet({ projectId: 'work', description: 'Original', editor: owner ? editor : undefined, onClose: () => { closes++; }, ...props });
    nodes(tree).find(n => n.type === 'section').ref.current = panel;
    return tree;
  };
  const button = (label) => { const layer=nodes(render()).find(n=>n.type==='discard-layer');if(layer && (label===layer.props.cancelLabel||label===layer.props.confirmLabel))return {props:{onClick:label===layer.props.cancelLabel?layer.props.onCancel:layer.props.onConfirm}};return nodes(render()).find(n => n.type === 'button' && (n.props['aria-label'] === label || n.props.children === label));};
  const click = label => button(label).props.onClick({ stopPropagation() {} });
  return { render, button, click, editor, calls, panel, escape: () => escape(), get closes() { return closes; },
    get portalHost() { return portalHost; }, appHost, fullscreenHost };
}

test('project description uses a centered dialog without movable sheet controls', () => {
 const h=harness();const tree=h.render();
 const overlay=nodes(tree).find(n=>n.props['data-project-description-overlay']==='');
 assert.equal(overlay.props['data-centered-project'],true);
 assert.equal(h.button('Expand description sheet'),undefined);
 assert.equal(h.button('Description options'),undefined);
 h.escape();assert.equal(h.closes,1);
});

test('profile Bio edits, saves and cancels within the same sheet without project services or navigation', async () => {
  const editor = { isEditing: false, phase: 'idle', value: '', isDirty: false, isSaving: false, maxLength: 80,
    open() { this.isEditing = true; this.phase = 'editing'; },
    onChange(value) { this.value = value; this.isDirty = true; },
    save() { this.phase = 'saved'; this.savedValue = this.value; this.isDirty = false; },
    async close() { this.isEditing = false; this.phase = 'idle'; this.isDirty = false; return true; },
  };
  const h = harness(false, { contentLabel: 'Bio', description: '', emptyMessage: 'No bio yet.', textEditor: editor });
  const section = () => nodes(h.render()).find(node => node.type === 'section');
  assert.equal(section().props['data-expanded'], undefined);
  assert.ok(nodes(h.render()).some(node => node.type === 'h2' && node.props.children === 'Bio'));
  assert.ok(nodes(h.render()).some(node => node.props.text === 'No bio yet.'));
  h.click('Expand bio sheet');
  assert.equal(section().props['data-expanded'], true);
  h.click('Bio options'); h.click('Edit bio');
  assert.equal(h.closes, 0);
  let input = nodes(h.render()).find(n => n.type === 'textarea');
  assert.equal(input.props['aria-label'], 'Bio'); assert.equal(input.props.maxLength, 80);
  input.props.onChange({ target: { value: 'New bio' } });
  h.click('Cancel'); assert.ok(h.button('Keep editing'));
  await h.click('Discard changes'); assert.equal(h.closes, 0); assert.ok(h.button('Bio options'));
  h.click('Bio options'); h.click('Edit bio');
  input = nodes(h.render()).find(n => n.type === 'textarea');
  input.props.onChange({ target: { value: 'Saved bio' } });
  nodes(h.render()).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.ok(nodes(h.render()).some(n => n.props.text === 'Saved bio'));
  assert.ok(nodes(h.render()).some(n => n.props.role === 'status' && React.Children.toArray(n.props.children).join('') === 'Bio saved'));
  h.click('Done'); assert.equal(h.closes, 0);
  assert.deepEqual(h.calls, [], 'Bio does not invoke project editing services');
  h.click('Close bio');
  assert.equal(h.closes, 1);
});

test('owner menu uses the existing editor and dirty close requires an explicit discard', async () => {
  const h = harness(true); h.click('Description options'); h.click('Edit description');
  assert.deepEqual(h.calls, [['open', 'work', 'description']]);
  nodes(h.render()).find(n => n.type === 'textarea').props.onChange({ target: { value: 'Changed description' } });
  h.click('Close description'); assert.equal(h.closes, 0);
  assert.ok(h.button('Keep editing')); h.click('Keep editing');
  assert.equal(nodes(h.render()).find(n => n.type === 'textarea').props.value, 'Changed description');
  const form = nodes(h.render()).find(n => n.type === 'form'); form.props.onSubmit({ preventDefault() {} });
  assert.deepEqual(h.calls.at(-1), ['save']);
  h.editor.failure = { message: 'Try again later' };
  assert.ok(nodes(h.render()).some(n => n.props.role === 'alert' && n.props.children === 'Try again later'));
  h.editor.isSaving = true; h.escape(); assert.equal(h.closes, 0);
  h.editor.isSaving = false; h.click('Close description'); await h.click('Discard changes'); assert.equal(h.closes, 1);
});

test('a saved description is shown from the canonical result', () => {
 const h=harness(true);
 h.click('Description options');h.click('Edit description');
 h.editor.phase='saved';h.editor.result={project:{summary:'Stored description'}};
 assert.ok(nodes(h.render()).some(n=>n.props.text==='Stored description'));
 assert.ok(h.button('Done'));
});

test('dirty description confirmation is outside the resized sheet inside its visible viewport and fullscreen portal', async () => {
  for (const fullscreen of [false, true]) {
    const h = harness(true, {}, fullscreen);
    h.click('Description options'); h.click('Edit description');
    nodes(h.render()).find(node => node.type === 'textarea').props.onChange({ target: { value: 'Keep this draft' } });
    h.panel.style.height = '320px';
    h.click('Close description');
    let tree = h.render();
    const viewport = nodes(tree).find(node => node.props['data-project-description-overlay'] === '');
    const sheet = nodes(tree).find(node => node.type === 'section');
    let layer = nodes(tree).find(node => node.type === 'discard-layer');
    assert.ok(layer);
    assert.equal(React.Children.toArray(viewport.props.children).some(node => node.props === layer.props), true);
    assert.equal(nodes(sheet).some(node => node.type === 'discard-layer'), false, 'The resized/transformed sheet cannot bound the confirmation');
    assert.equal(sheet.props['data-expanded'], true);
    assert.equal(layer.props.title, 'Discard your description changes?');
    assert.equal(layer.props.host, fullscreen ? h.fullscreenHost : h.appHost);
    assert.match(viewport.props.style.top, /dialog-viewport-top/);
    assert.match(viewport.props.style.height, /dialog-viewport-height/);
    assert.equal(h.portalHost, fullscreen ? h.fullscreenHost : h.appHost);
    assert.equal(h.closes, 0);
    assert.equal(nodes(tree).some(node => node.type === 'form'), false);
    layer.props.onCancel(); tree = h.render();
    assert.equal(nodes(tree).some(node => node.type === 'discard-layer'), false);
    assert.equal(nodes(tree).find(node => node.type === 'textarea').props.value, 'Keep this draft');
    assert.equal(h.panel.style.height, '320px', 'Keeping edits does not reset the sheet snap/drag size');
    assert.equal(h.closes, 0);
    h.click('Close description'); tree = h.render();
    layer = nodes(tree).find(node => node.type === 'discard-layer');
    await layer.props.onConfirm();
    assert.equal(h.closes, 1);
    assert.deepEqual(h.calls.at(-1), ['close']);
    assert.equal(nodes(h.render()).some(node => node.type === 'discard-layer'), false);
  }
});

test('failed discard keeps its confirmation and draft until Keep editing or a successful retry', async () => {
  const h = harness(true);
  h.click('Description options'); h.click('Edit description');
  nodes(h.render()).find(node => node.type === 'textarea').props.onChange({ target: { value: 'Unsaved text' } });
  let attempts = 0;
  h.editor.close = async () => { attempts++; return attempts > 1; };
  h.click('Close description'); await h.click('Discard changes');
  assert.equal(h.closes, 0);
  assert.equal(attempts, 1);
  assert.ok(nodes(h.render()).find(node => node.type === 'discard-layer'));
  h.click('Keep editing');
  assert.equal(nodes(h.render()).find(node => node.type === 'textarea').props.value, 'Unsaved text');
  assert.equal(attempts, 1, 'Keep editing must not retry cleanup or discard');
  h.click('Close description'); await h.click('Discard changes');
  assert.equal(h.closes, 1);
  assert.equal(attempts, 2);
});
test('mobile Bio writing uses its full screen and returns to reading after save or cancel', async () => {
  const editor = { isEditing: false, phase: 'idle', value: 'Original', isDirty: false, isSaving: false,
    open() { this.isEditing = true; this.phase = 'editing'; },
    onChange(value) { this.value = value; this.isDirty = true; },
    save() { this.phase = 'saved'; this.savedValue = this.value; this.isDirty = false; },
    async close() { this.isEditing = false; this.phase = 'idle'; this.isDirty = false; return true; },
  };
  const h = harness(false, { contentLabel: 'Bio', fullScreenEditor: true, textEditor: editor });
  const section = () => nodes(h.render()).find(n => n.type === 'section');
  h.click('Bio options'); h.click('Edit bio');
  assert.equal(section().props['data-writing-screen'], true);
  const formatting = nodes(h.render()).find(n => n.type === 'text-format-toolbar');
  assert.equal(formatting.props.variant, 'dropdown');
  assert.equal(nodes(nodes(h.render()).find(n => n.type === 'header')).filter(n => n.type === 'text-format-toolbar').length, 1);
  assert.equal(nodes(nodes(h.render()).find(n => n.type === 'form')).filter(n => n.type === 'text-format-toolbar').length, 0);
  assert.equal(h.button('Reduce bio sheet'), undefined);
  h.click('Cancel');
  assert.equal(section().props['data-writing-screen'], undefined);
  h.click('Bio options'); h.click('Edit bio');
  nodes(h.render()).find(n => n.type === 'textarea').props.onChange({ target: { value: 'Updated' } });
  h.escape(); assert.ok(h.button('Keep editing'));
  h.click('Keep editing');
  assert.equal(section().props['data-writing-screen'], true);
  nodes(h.render()).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(section().props['data-writing-screen'], undefined);
  assert.ok(h.button('Done'));
  const web = harness(false, { contentLabel: 'Bio', textEditor: { ...editor, phase: 'editing' } });
  assert.equal(nodes(web.render()).find(n => n.type === 'section').props['data-writing-screen'], undefined);
  assert.ok(web.button('Expand bio sheet'));
});


test('project information uses the actual title rather than a Description heading', () => {
  const h = harness(false, { projectTitle: 'Triple Helvetica' });
  const tree = h.render();
  assert.equal(nodes(tree).find(node => node.type === 'h2').props.children, 'Triple Helvetica');
  assert.equal(nodes(tree).find(node => node.type === 'section').props['aria-labelledby'], 'project-description-title');
  assert.equal(nodes(tree).filter(node => node.type === 'h2' && node.props.children === 'Description').length, 0);
});

test('mobile bio opens directly with top Save, no footer and protected Close', async () => {
  let saves = 0;
  const editor = { isEditing: false, phase: 'idle', value: 'Bio', isDirty: false, isSaving: false,
    open() { this.isEditing = true; this.phase = 'editing'; },
    save() { saves++; }, async close() { this.isEditing = false; return true; },
    onChange(value) { this.value = value; this.isDirty = true; }, retryLoad() {},
  };
  const h = harness(false, { contentLabel: 'Bio', textEditor: editor, fullScreenEditor: true, directEditAction: true });
  h.click('Edit bio');
  assert.equal(nodes(h.render()).find(n => n.type === 'section').props['data-top-editor-actions'], true);
  assert.equal(nodes(h.render()).some(n => n.type === 'footer'), false);
  assert.equal(h.button('Save').props.disabled, true);
  editor.onChange('Changed');
  const heading = nodes(h.render()).find(n => n.type === 'header');
  assert.ok(nodes(heading).some(n => n.type === 'button' && n.props.children === 'Save'));
  h.click('Save'); assert.equal(saves, 1);
  h.click('Close bio'); assert.equal(h.closes, 0);
  assert.ok(h.button('Keep editing'));
  await h.click('Discard changes'); assert.equal(h.closes, 1);
});

test('project description editing uses full visible screen with formatting and Save above text', () => {
  const h = harness(true);
  h.click('Description options'); h.click('Edit description');
  const tree = nodes(h.render());
  assert.equal(tree.find(n => n.type === 'section').props['data-writing-screen'], true);
  const header = tree.find(n => n.type === 'header');
  assert.ok(nodes(header).some(n => n.type === 'text-format-toolbar' && n.props.variant === 'dropdown'));
  assert.ok(nodes(header).some(n => n.type === 'button' && n.props.children === 'Save'));
  const form = tree.find(n => n.type === 'form');
  assert.ok(nodes(form).some(n => n.type === 'textarea'));
  assert.equal(nodes(form).some(n => n.type === 'footer'), false);
});


test('owner controls are hidden until the description three-dot menu opens', () => {
  const actions = React.createElement('button', { type: 'button' }, 'Edit title');
  const h = harness(true, { ownerActions: actions });
  assert.equal(h.button('Edit title'), undefined);
  h.click('Description options');
  assert.ok(h.button('Edit title'));
  assert.equal(h.button('Edit description'), undefined, 'No duplicate description action');
  h.click('Description options');
  assert.equal(h.button('Edit title'), undefined);
});

test('project engagement is a footer sibling, outside the scrolling description', () => {
 const engagement=React.createElement('div',{'data-test-engagement':''},'Real engagement slot');
 const tree=harness(false,{details:engagement}).render();
 const body=nodes(tree).find(n=>n.props.className==='project-description-body scrollbar-overlay');
 const footer=nodes(tree).find(n=>n.props.className==='project-description-details project-description-footer');
 assert.ok(body);assert.ok(footer);
 assert.equal(nodes(body).some(n=>'data-test-engagement' in n.props),false);
 assert.equal(nodes(footer).filter(n=>'data-test-engagement' in n.props).length,1);
 const panel=nodes(tree).find(n=>n.type==='section');
 const reading=React.Children.toArray(panel.props.children).find(n=>React.isValidElement(n)&&n.type===React.Fragment);
 assert.ok(reading);
 const siblings=React.Children.toArray(reading.props.children);
 assert.equal(siblings.filter(n=>n.props.className==='project-description-details project-description-footer').length,1);
 assert.equal(siblings.filter(n=>n.props.className==='project-description-body scrollbar-overlay').length,1);
});

test('optional reading introduction appears before text inside the existing scroll body, never the editor', () => {
  const intro = React.createElement('div', { 'data-test-profile-stats': '' }, '33 projects · 5 followers · 10 following');
  const h = harness(true, { contentLabel: 'About', intro });
  const reading = h.render();
  const body = nodes(reading).find(node => node.props.className === 'project-description-body scrollbar-overlay');
  const content = React.Children.toArray(body.props.children);
  assert.equal(content.length, 2);
  assert.equal(content[0].props['data-test-profile-stats'], '');
  assert.equal(content[1].props.text, 'Original');
  assert.equal(nodes(reading).filter(node => node.props['data-test-profile-stats'] !== undefined).length, 1);
  assert.equal(nodes(reading).some(node => node.props.className === 'project-description-details project-description-footer'), false,
    'Introductory profile totals belong above the bio, not in the footer');
  h.click('About options'); h.click('Edit about');
  const writing = h.render();
  assert.ok(nodes(writing).some(node => node.type === 'textarea'));
  assert.equal(nodes(writing).some(node => node.props['data-test-profile-stats'] !== undefined), false);
  assert.equal(nodes(writing).some(node => node.props.className === 'project-description-body scrollbar-overlay'), false);
});

test('ordinary description callers keep just their existing text when no introduction is supplied', () => {
  const body = nodes(harness().render()).find(node => node.props.className === 'project-description-body scrollbar-overlay');
  const content = React.Children.toArray(body.props.children);
  assert.equal(content.length, 1);
  assert.equal(content[0].props.text, 'Original');
});

test('centered owner menu is opt-in and stays scoped to the overlay', () => {
 const ordinary = harness(false).render();
 assert.equal(nodes(ordinary).find(n => 'data-project-description-overlay' in n.props).props['data-centered-owner-menu'], undefined);
 const home = harness(false, {centeredOwnerMenu:true}).render();
 assert.equal(nodes(home).find(n => 'data-project-description-overlay' in n.props).props['data-centered-owner-menu'], true);
});

test('desktop Bio panel presents the current text with one leading Close and no mobile grabber', () => {
  const bio = 'A creator biography.\n\nA second paragraph with Unicode 🌍.';
  const h = harness(false, { contentLabel: 'Bio', description: bio, desktopSidePanel: true });
  const tree = h.render(), all = nodes(tree);
  const overlay = all.find(node => 'data-project-description-overlay' in node.props);
  const heading = all.find(node => node.type === 'header');
  const body = all.find(node => node.props['aria-label'] === 'Bio text');
  assert.equal(overlay.props['data-desktop-side-panel'], true);
  assert.equal(overlay.props['data-presentation'], 'web');
  assert.equal(all.find(node => node.type === 'section').props['aria-labelledby'], 'project-description-title');
  assert.equal(React.Children.toArray(heading.props.children)[0].props['aria-label'], 'Close bio');
  assert.equal(all.filter(node => node.type === 'button' && node.props['aria-label'] === 'Close bio').length, 1);
  assert.equal(h.button('Expand bio sheet'), undefined);
  assert.equal(h.button('Reduce bio sheet'), undefined);
  assert.equal(h.button('Bio options'), undefined, 'Read-only profiles cannot expose owner editing');
  assert.ok(nodes(body).some(node => node.props.text === bio));
});

test('desktop panel is absent from default project and mobile Bio/About sheets', () => {
  for (const contentLabel of ['Description', 'Bio', 'About']) {
    const h = harness(false, { contentLabel }), tree = h.render();
    const overlay = nodes(tree).find(node => 'data-project-description-overlay' in node.props);
    assert.equal(overlay.props['data-desktop-side-panel'], undefined);
    assert.equal(overlay.props['data-presentation'], undefined);
    assert.equal(tree.props['data-presentation'], 'mobile', 'The existing base presentation remains intact');
    if (contentLabel !== 'Description') assert.ok(h.button(`Expand ${contentLabel.toLowerCase()} sheet`));
  }
});

test('desktop Bio reading dismisses by Close, Escape or backdrop while clicks within the panel stay open', () => {
  for (const action of ['close', 'escape', 'backdrop']) {
    const h = harness(false, { contentLabel: 'Bio', desktopSidePanel: true });
    const overlay = nodes(h.render()).find(node => 'data-project-description-overlay' in node.props);
    const backdrop = {};
    let stopped = 0, prevented = 0;
    const pointerEvent = target => ({ target, currentTarget: backdrop, stopPropagation() { stopped++; }, preventDefault() { prevented++; } });
    overlay.props.onPointerDown(pointerEvent({}));
    assert.equal(h.closes, 0, 'Panel content must not trigger backdrop dismissal');
    assert.equal(prevented, 0, 'Panel controls keep their normal pointer focus');
    if (action === 'close') h.click('Close bio');
    else if (action === 'escape') h.escape();
    else overlay.props.onPointerDown(pointerEvent(backdrop));
    assert.equal(h.closes, 1, action);
    assert.equal(prevented, action === 'backdrop' ? 1 : 0, 'Desktop backdrop dismissal protects restored opener focus');
    assert.ok(stopped > 0);
  }
  const mobile = harness(false, { contentLabel: 'About' });
  const overlay = nodes(mobile.render()).find(node => 'data-project-description-overlay' in node.props);
  const backdrop = {};
  let prevented = false;
  overlay.props.onPointerDown({ target: backdrop, currentTarget: backdrop, stopPropagation() {}, preventDefault() { prevented = true; } });
  assert.equal(mobile.closes, 1);
  assert.equal(prevented, false, 'The existing mobile backdrop pointer behavior is preserved');
});

test('desktop Bio owner editing keeps its draft and dirty-discard protection inside the same panel', async () => {
  const editor = { isEditing: false, phase: 'idle', value: 'Saved biography', isDirty: false, isSaving: false,
    open() { this.isEditing = true; this.phase = 'editing'; },
    onChange(value) { this.value = value; this.isDirty = true; },
    save() { this.phase = 'saved'; this.savedValue = this.value; this.isDirty = false; },
    async close() { this.isEditing = false; this.phase = 'idle'; this.isDirty = false; return true; },
  };
  const h = harness(false, { contentLabel: 'Bio', desktopSidePanel: true, textEditor: editor });
  h.click('Bio options'); h.click('Edit bio');
  const input = () => nodes(h.render()).find(node => node.type === 'textarea');
  assert.equal(input().props['aria-label'], 'Bio');
  input().props.onChange({ target: { value: 'Keep this draft\nAcross dismissal attempts.' } });
  h.click('Close bio');
  assert.equal(h.closes, 0);
  assert.ok(h.button('Keep editing'));
  h.click('Keep editing');
  assert.equal(input().props.value, editor.value);
  h.escape();
  assert.equal(h.closes, 0);
  assert.ok(h.button('Keep editing'));
  h.click('Keep editing');
  editor.isSaving = true;
  h.click('Close bio'); h.escape();
  assert.equal(h.closes, 0);
  assert.equal(h.button('Keep editing'), undefined, 'A pending save must not offer a competing discard');
  editor.isSaving = false;
  nodes(h.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.ok(nodes(h.render()).some(node => node.props.text === editor.savedValue));
  h.click('Done');
  assert.equal(h.closes, 0, 'Saving returns to reading in the same panel');
  assert.equal(nodes(h.render()).find(node => 'data-project-description-overlay' in node.props).props['data-desktop-side-panel'], true);
  assert.deepEqual(h.calls, [], 'Profile Bio must not invoke project editor services');
  h.click('Bio options'); h.click('Edit bio');
  input().props.onChange({ target: { value: 'Discard this change' } });
  h.click('Close bio'); await h.click('Discard changes');
  assert.equal(h.closes, 1);
});


const profileHeader = calls => React.createElement('div', { 'data-test-profile-stats': '' },
  ...['33 projects', '5 followers', '10 following'].map(value => React.createElement('button', {
    key: value, type: 'button', onClick: () => calls.push(value),
  }, value)));
const headingFor = tree => nodes(tree).find(node => node.type === 'header');
const descriptionBody = tree => nodes(tree).find(node => node.props.className === 'project-description-body scrollbar-overlay');
const assertCustomProfileHeader = (tree, contentLabel, expectedStats = 1) => {
  const all = nodes(tree), header = headingFor(tree), section = all.find(node => node.type === 'section');
  assert.equal(header.props['data-reading-header'], true);
  const title = nodes(header).find(node => node.type === 'h2');
  assert.equal(title.props.children, contentLabel);
  assert.ok(title.props.className?.split(' ').includes('sr-only'), 'The dialog retains its accessible name without a visible Bio/About title');
  assert.equal(section.props['aria-labelledby'], title.props.id);
  assert.equal(all.filter(node => node.type === 'h2').length, 1);
  assert.equal(all.some(node => node.type === 'h2' && !node.props.className?.split(' ').includes('sr-only')), false);
  assert.equal(all.some(node => node.type === 'button' && node.props['aria-label'] === `Close ${contentLabel.toLowerCase()}`), false);
  assert.equal(nodes(header).filter(node => node.props['data-test-profile-stats'] !== undefined).length, expectedStats);
  assert.equal(all.filter(node => node.props['data-test-profile-stats'] !== undefined).length, expectedStats);
  assert.equal(nodes(descriptionBody(tree)).some(node => node.props['data-test-profile-stats'] !== undefined), false);
};
function profileTextEditor() {
  return { isEditing: false, phase: 'idle', value: 'Saved biography', isDirty: false, isSaving: false,
    open() { this.isEditing = true; this.phase = 'editing'; },
    onChange(value) { this.value = value; this.isDirty = true; },
    save() { this.phase = 'saved'; this.savedValue = this.value; this.isDirty = false; },
    async close() { this.isEditing = false; this.phase = 'idle'; this.isDirty = false; return true; },
  };
}

test('custom Bio/About reading headers show supplied counts once above the biography and retain owner editing availability', () => {
  for (const contentLabel of ['Bio', 'About']) for (const desktopSidePanel of [false, true]) for (const owner of [false, true]) {
    const statsCalls = [], readingHeader = profileHeader(statsCalls);
    const textEditor = owner ? profileTextEditor() : undefined;
    const h = harness(false, { contentLabel, desktopSidePanel, readingHeader, textEditor });
    const tree = h.render();
    assertCustomProfileHeader(tree, contentLabel);
    assert.equal(Boolean(h.button(`${contentLabel} options`)), owner);
    assert.ok(nodes(descriptionBody(tree)).some(node => node.props.text === 'Original'));
    h.click('33 projects'); h.click('5 followers'); h.click('10 following');
    assert.deepEqual(statsCalls, ['33 projects', '5 followers', '10 following']);
    assert.equal(h.closes, 0, 'Existing count actions remain independent of sheet dismissal');
    assert.deepEqual(h.calls, [], 'Profile reading never calls project editing services');
  }
});

test('an explicitly empty profile reading header removes visible Bio/About title and Close while keeping an accessible dialog', () => {
  for (const contentLabel of ['Bio', 'About']) for (const desktopSidePanel of [false, true]) {
    const h = harness(false, { contentLabel, desktopSidePanel, readingHeader: null });
    assertCustomProfileHeader(h.render(), contentLabel, 0);
    const content = React.Children.toArray(descriptionBody(h.render()).props.children);
    assert.equal(content.length, 1); assert.equal(content[0].props.text, 'Original');
    h.escape(); assert.equal(h.closes, 1);
  }
});

test('custom profile readers dismiss through Escape or backdrop, while internal actions and the owner menu stay scoped', () => {
  for (const contentLabel of ['Bio', 'About']) for (const desktopSidePanel of [false, true]) for (const action of ['escape', 'backdrop']) {
    const h = harness(false, { contentLabel, desktopSidePanel, readingHeader: profileHeader([]), textEditor: profileTextEditor() });
    const overlay = nodes(h.render()).find(node => node.props['data-project-description-overlay'] === '');
    const backdrop = {};
    let stopped = 0, prevented = 0;
    const event = target => ({ target, currentTarget: backdrop, stopPropagation() { stopped++; }, preventDefault() { prevented++; } });
    overlay.props.onPointerDown(event({}));
    overlay.props.onClick(event({}));
    assert.equal(h.closes, 0); assert.equal(prevented, 0);
    h.click(`${contentLabel} options`);
    assert.ok(h.button(`Edit ${contentLabel.toLowerCase()}`));
    h.escape();
    assert.equal(h.closes, 0, 'First Escape dismisses the menu before the reading sheet');
    assert.equal(h.button(`Edit ${contentLabel.toLowerCase()}`), undefined);
    if (action === 'escape') h.escape();
    else overlay.props.onPointerDown(event(backdrop));
    assert.equal(h.closes, 1, action);
    assert.equal(prevented, action === 'backdrop' && desktopSidePanel ? 1 : 0);
    assert.ok(stopped > 0);
  }
});

test('profile editing retains visible title, protected Close and dirty/busy/save lifecycles before restoring the custom reading header', async () => {
  for (const [contentLabel, desktopSidePanel] of [['Bio', true], ['About', false]]) {
    const textEditor = profileTextEditor();
    const h = harness(false, { contentLabel, desktopSidePanel, fullScreenEditor: !desktopSidePanel,
      directEditAction: !desktopSidePanel, readingHeader: profileHeader([]), textEditor });
    const label = contentLabel.toLowerCase();
    const edit = () => {
      if (desktopSidePanel) { h.click(`${contentLabel} options`); h.click(`Edit ${label}`); }
      else h.click(`Edit ${label}`);
    };
    assertCustomProfileHeader(h.render(), contentLabel);
    edit();
    let tree = h.render();
    const header = headingFor(tree), title = nodes(header).find(node => node.type === 'h2');
    assert.equal(header.props['data-reading-header'], undefined);
    assert.equal(title.props.children, contentLabel);
    assert.equal(title.props.className?.split(' ').includes('sr-only') ?? false, false);
    assert.ok(h.button(`Close ${label}`), 'Writing keeps an explicit protected exit, including full-screen MOBILE');
    assert.equal(nodes(tree).some(node => node.props['data-test-profile-stats'] !== undefined), false);
    assert.equal(nodes(tree).find(node => node.type === 'section').props['data-writing-screen'], desktopSidePanel ? undefined : true);
    nodes(tree).find(node => node.type === 'textarea').props.onChange({ target: { value: 'Keep this biography draft' } });
    h.click(`Close ${label}`); assert.equal(h.closes, 0); assert.ok(h.button('Keep editing'));
    h.click('Keep editing');
    assert.equal(nodes(h.render()).find(node => node.type === 'textarea').props.value, 'Keep this biography draft');
    textEditor.isSaving = true;
    h.click(`Close ${label}`); h.escape(); assert.equal(h.closes, 0);
    assert.equal(h.button('Keep editing'), undefined, 'Saving cannot open a competing discard');
    textEditor.isSaving = false;
    nodes(h.render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
    tree = h.render(); assertCustomProfileHeader(tree, contentLabel);
    assert.ok(nodes(descriptionBody(tree)).some(node => node.props.text === textEditor.savedValue));
    assert.ok(nodes(tree).some(node => node.props.role === 'status' && React.Children.toArray(node.props.children).join('') === `${contentLabel} saved`));
    h.click('Done'); assert.equal(h.closes, 0);
    assertCustomProfileHeader(h.render(), contentLabel);
    edit();
    nodes(h.render()).find(node => node.type === 'textarea').props.onChange({ target: { value: 'Discard this separate draft' } });
    const overlay = nodes(h.render()).find(node => node.props['data-project-description-overlay'] === '');
    const backdrop = {};
    overlay.props.onPointerDown({ target: backdrop, currentTarget: backdrop, stopPropagation() {}, preventDefault() {} });
    assert.ok(h.button('Keep editing')); assert.equal(h.closes, 0);
    await h.click('Discard changes'); assert.equal(h.closes, 1);
    assert.deepEqual(h.calls, [], 'The shared sheet never substitutes project editing for the profile editor');
  }
});

test('default project and direct Bio/About sheet callers retain their existing visible header and Close controls', () => {
  for (const contentLabel of ['Description', 'Bio', 'About']) {
    const h = harness(false, { contentLabel, projectTitle: contentLabel === 'Description' ? 'A project title' : undefined });
    const tree = h.render(), header = headingFor(tree), title = nodes(header).find(node => node.type === 'h2');
    assert.equal(header.props['data-reading-header'], undefined);
    assert.equal(title.props.children, contentLabel === 'Description' ? 'A project title' : contentLabel);
    assert.equal(title.props.className?.split(' ').includes('sr-only') ?? false, false);
    assert.ok(h.button(`Close ${contentLabel.toLowerCase()}`));
    h.click(`Close ${contentLabel.toLowerCase()}`); assert.equal(h.closes, 1);
  }
});
