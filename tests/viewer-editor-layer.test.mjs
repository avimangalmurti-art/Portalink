import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import postcss from 'postcss';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
function fixture(presentation) {
  const focus = [], closes = [], saves = [];
  const react = { ...React, useRef: value => ({ current: value }), useState: initial => [initial, () => {}],
    useEffect() {}, useLayoutEffect() {}, useId: () => 'editor-dialog' };
  const shared = { react, 'lucide-react': { XIcon: 'x-icon', ArrowLeftIcon: 'back-icon' },
    '../../hooks/useModalFocus': { useModalFocus(open, ref, close) { assert.equal(open, true); focus.push(close); } },
    '../../hooks/useDialogViewport': { useDialogViewport: () => ({ current: null }) },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    '../ui/InterfaceIcon': { InterfaceIcon: 'icon' }, '../ui/ModalPortal': { ModalPortal: 'portal' },
  };
  const { ImageRepositionDialog } = sourceModule('src/components/media/ImageRepositionDialog.tsx', {
    ...shared, './ImageRepositioner': { ImageRepositioner: 'repositioner' },
    '../ui/StateViews': { ErrorState: 'error', LoadingState: 'loading' }, '../publishing/project-dialog.css': {},
  }, { React });
  const { ProjectCoverRepositionDialog } = sourceModule('src/components/media/ProjectCoverRepositionDialog.tsx', {
    react, './ImageRepositionDialog': { ImageRepositionDialog }, './projectPreviewSource': { projectPreviewSource() { assert.fail('Images need no PDF/video preparation.'); } },
    '../../utils/coverFrame': { normalizeProjectCoverFrame: frame => frame ?? { x: .5, y: .5, zoom: 1 } },
    '../../presentation/usePresentation': shared['../../presentation/usePresentation'], '../ui/Button': { Button: 'button' },
  }, { React });
  const { ProjectFormDialog } = sourceModule('src/components/publishing/ProjectFormDialog.tsx', {
    ...shared, 'framer-motion': { motion: { div: 'motion-div', section: 'motion-section' }, useReducedMotion: () => true },
    '../../hooks/useTouchTap': { useTouchTap: () => ({}) }, './useAuthoringFocus': { useAuthoringFocus() {} },
    '../ui/ConfirmationDialog': { ConfirmationDialog: 'confirmation' }, './project-dialog.css': {}, './onboarding-publish.css': {},
  }, { React });
  return { focus, closes, saves,
    form(options = {}) { return ProjectFormDialog({ title: 'Edit project', titleId: 'edit-project', children: 'Existing editor', onClose: () => closes.push('form'), ...options }); },
    cover(options = {}) {
      const child = ProjectCoverRepositionDialog({ source: '/existing-image.png', alt: 'Existing cover',
        onClose: () => closes.push('cover'), onSave: value => saves.push(value), ...options });
      return { child, tree: ImageRepositionDialog(child.props) };
    },
  };
}

test('form and canonical cover opt-ins retain the original shells, focus dismissal and default caller behavior', () => {
  for (const presentation of ['mobile', 'web']) for (const viewerLayer of [undefined, false, true]) {
    const h = fixture(presentation), props = viewerLayer === undefined ? {} : { viewerLayer };
    const form = h.form(props), overlay = nodes(form).find(node => node.props.className?.startsWith('project-form-overlay'));
    assert.equal(overlay.props['data-project-viewer-layer'], viewerLayer ? '' : undefined);
    assert.equal(nodes(form).find(node => node.type === 'motion-section').props.children.at(-1), 'Existing editor');
    assert.equal(nodes(form).some(node => node.type === 'dialog'), false, 'Viewer layering preserves the established modal/focus stack.');
    h.focus.at(-1)(); assert.equal(h.closes.at(-1), 'form');
    h.form({ ...props, closeDisabled: true }); const before = h.closes.length; h.focus.at(-1)(); assert.equal(h.closes.length, before);
    const { child, tree } = h.cover(props);
    assert.equal(child.props.viewerLayer, Boolean(viewerLayer));
    const crop = nodes(tree).find(node => node.props.className?.startsWith('image-reposition-overlay'));
    assert.equal(crop.props['data-project-viewer-layer'], viewerLayer ? '' : undefined);
    const backdrop = nodes(tree).find(node => node.props.className === 'mobile-upload-surface-backdrop');
    if (presentation === 'mobile') assert.equal(backdrop.props['data-project-viewer-cover-layer'], viewerLayer ? '' : undefined);
    else assert.equal(backdrop, undefined);
    const image = nodes(tree).find(node => node.type === 'repositioner');
    assert.equal(image.props.viewerLayer, undefined, 'A modal placement prop must not leak to the image editing engine.');
    image.props.onSavingChange(true); h.focus.at(-1)(); assert.equal(h.closes.length, before);
    image.props.onSavingChange(false); h.focus.at(-1)(); assert.equal(h.closes.at(-1), 'cover');
    const position = { x: .2, y: .8, zoom: 2 }, result = { position, crop: { width: 320, height: 180 } };
    image.props.onSave(result); assert.equal(h.saves[0].position, position); assert.equal(h.saves[0].frame.aspectRatio, 16 / 9);
  }
});

test('viewer-only editor and nested cover layers override phone authoring specificity while ordinary dialogs remain unchanged', () => {
  const css = postcss.parse(readFileSync(new URL('../src/components/publishing/project-dialog.css', import.meta.url), 'utf8'));
  const z = selector => { let value; css.walkRules(rule => { if (rule.selectors.includes(selector)) rule.walkDecls('z-index', declaration => { value = declaration; }); }); return value; };
  for (const [selector, expected] of [
    ['.project-form-overlay[data-project-viewer-layer]', '120'],
    ['.mobile-project-editor-screen[data-mobile-upload-surface][data-project-viewer-layer]', '120'],
    ['.mobile-upload-surface-backdrop[data-project-viewer-layer]', '119'],
    ['.image-reposition-overlay[data-project-viewer-layer]', '130'],
    ['.mobile-upload-surface-backdrop[data-project-viewer-cover-layer]', '129'],
  ]) { assert.equal(z(selector)?.value, expected); assert.equal(z(selector)?.important, true); }
  assert.equal(z('.project-form-overlay'), undefined); assert.equal(z('.image-reposition-overlay'), undefined);
});
