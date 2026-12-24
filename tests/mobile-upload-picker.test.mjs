import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const compiled = ts.transpileModule(readFileSync(new URL('../src/components/publishing/MediaPicker.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;
const nodes = tree => !React.isValidElement(tree) ? [] : [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)];
const text = tree => typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree) ? tree.map(text).join('') : React.isValidElement(tree) ? text(tree.props.children) : '';
const find = (tree, name) => nodes(tree).find(node => node.type === name || node.type?.name === name);
const assets = Array.from({ length: 6 }, (_, index) => ({ id: `file-${index}`, fileName: `art-${index}.png`, displayTitle: `Art ${index}`, family: 'image', typeLabel: 'Image', previewUrl: `blob:image-${index}`, sizeBytes: 100, isCover: index === 4, metadata: { projectRole: 'gallery' } }));

function harness({ presentation = 'mobile', items = [...assets], disabled = false, upload = {}, isFull = false, previewFirst = true, mobileFileManager = true, error, state = 'ready', capability } = {}) {
  let owner = 'picker', cursor = 0;
  const slots = new Map(), calls = [], exports = {};
  const stateSlots = () => { if (!slots.has(owner)) slots.set(owner, []); return slots.get(owner); };
  vm.runInNewContext(compiled, { exports, window: { prompt: () => 'Renamed title' }, require(name) {
    if (name === 'react') return { ...React,
      useState(initial) { const values = stateSlots(), index = cursor++; if (!(index in values)) values[index] = initial; return [values[index], next => { values[index] = typeof next === 'function' ? next(values[index]) : next; }]; },
      useRef(initial) { const values = stateSlots(), index = cursor++; return values[index] ??= { current: initial }; },
      useEffect() {}, useLayoutEffect() {},
    };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/useModalFocus')) return { useModalFocus() {} };
    if (name.endsWith('/mediaRules')) return { formatFileSize: () => '100 B' };
    if (name.endsWith('/assetTypes')) return { canBeCover: () => true, processingLabel: () => '', supportedFormatGroups: [] };
    if (name.endsWith('/imageMetadata')) return { imageDimensionsLabel: () => '', imageResolutionNotice: () => null };
    return new Proxy({}, { get: (_, key) => key });
  } });
  const media = { items, isFull, error, state, capability,
    select: (...args) => calls.push(['select', ...args]),
    reorder(from, to) { const next = [...media.items], [moved] = next.splice(from, 1); next.splice(to, 0, moved); media.items = next; calls.push(['reorder', from, to]); },
    remove(id) { media.items = media.items.filter(item => item.id !== id); calls.push(['remove', id]); },
    rename: (...args) => calls.push(['rename', ...args]), setCoverPage: (...args) => calls.push(['cover', ...args]), clear() { media.items = []; },
  };
  const invoke = (node, key) => { owner = key; cursor = 0; return node.type(node.props); };
  const render = () => { owner = 'picker'; cursor = 0; const tree = exports.MediaPicker({ media, upload: { phase: 'idle', itemProgress: {}, ...upload }, disabled, compact: true, expanded: true, mobileFileManager, previewFirst }); const inputs = nodes(tree).filter(node => node.type === 'input'); for (const input of inputs) input.ref.current = { click: () => calls.push(['picker', input.props.multiple ? 'add' : 'replace']) }; return tree; };
  const tile = (tree, index, activator = {}) => { const grid = find(tree, 'MobileReorderList'); return invoke(grid.props.renderItem(media.items[index], activator), `row-${media.items[index].id}`); };
  const preview = tree => invoke(find(tree, 'LocalAssetPreview'), 'preview');
  return { media, calls, render, tile, preview, invoke };
}

test('blank empty preview has a primary full-width Select files action on the existing native batch-input path', () => {
  const h = harness({ items: [] }), tree = h.render();
  assert.equal(tree.props['data-mobile-upload-picker'], true);
  assert.doesNotMatch(text(tree), /Add project files|Choose files|from your device|0 selected|Your selected files will appear here|Project files/);
  assert.equal(tree.props['aria-label'], 'Project files');
  const blankPreview = nodes(tree).find(node => node.props.className === 'mobile-upload-preview');
  assert.ok(blankPreview); assert.equal(text(blankPreview), '');
  assert.equal(find(tree, 'LocalAssetPreview'), undefined);
  assert.equal(nodes(tree).find(node => node.type === 'Button' && text(node) === 'Remove'), undefined);
  assert.equal(find(tree, 'MobileReorderList'), undefined);
  const select = nodes(tree).find(node => node.type === 'Button' && text(node) === 'Select files');
  assert.equal(select.props.variant, 'primary'); assert.equal(select.props.fullWidth, true);
  assert.equal(select.props.className, 'mobile-upload-select-files'); assert.equal(select.props.disabled, false);
  assert.match(text(tree), /Images, videos, audio, documents and more\./);
  select.props.onClick();
  assert.deepEqual(h.calls, [['picker', 'add']]);
  const input = nodes(tree).find(node => node.type === 'input' && node.props.multiple), files = [{ name: 'phone.png' }, { name: 'notes.pdf' }], target = { files, value: 'picked' };
  input.props.onChange({ target });
  assert.equal(h.calls.at(-1)[1], files); assert.equal(target.value, ''); assert.equal(input.props.accept, undefined);
  const chosen = harness(), populated = chosen.render();
  const addMore = nodes(populated).find(node => node.type === 'Button' && text(node) === 'Add more files');
  assert.equal(addMore.props.variant, 'secondary'); assert.equal(addMore.props.fullWidth, false);
  assert.doesNotMatch(text(populated), /Images, videos, audio, documents and more/);
  addMore.props.onClick();
  assert.deepEqual(chosen.calls, [['picker', 'add']]);
});

test('thumbnail taps select a contained preview without changing cover, roles or file order', () => {
  const h = harness(), initial = h.render(), originalOrder = h.media.items.map(item => item.id);
  assert.equal(find(initial, 'LocalAssetPreview').props.asset.id, assets[0].id);
  const third = h.tile(initial, 2), trigger = nodes(third).find(node => node.type === 'button' && node.props.className === 'mobile-file-grid-preview');
  assert.equal(trigger.props['aria-pressed'], false); trigger.props.onClick();
  const selected = h.render();
  assert.equal(find(selected, 'LocalAssetPreview').props.asset.id, assets[2].id);
  assert.equal(h.tile(selected, 2).props['data-preview-selected'], true);
  assert.deepEqual(h.media.items.map(item => item.id), originalOrder);
  assert.equal(h.media.items[4].isCover, true); assert.equal(h.calls.length, 0);
  assert.equal(find(h.preview(selected), 'ResponsiveImage').props.src, assets[2].previewUrl);
});

test('hold-grid commits to shared reorder once and preserves explicit and initial preview identity', () => {
  const h = harness(); let tree = h.render();
  const selected = h.tile(tree, 2), button = nodes(selected).find(node => node.props.className === 'mobile-file-grid-preview'); button.props.onClick();
  tree = h.render();
  find(tree, 'MobileReorderList').props.onReorder([], { from: 2, to: 0 }); tree = h.render();
  assert.deepEqual(h.calls, [['reorder', 2, 0]]);
  assert.equal(find(tree, 'LocalAssetPreview').props.asset.id, assets[2].id);
  h.media.remove(assets[2].id); tree = h.render();
  assert.equal(find(tree, 'LocalAssetPreview').props.asset.id, assets[0].id);
  h.media.clear(); tree = h.render(); assert.equal(find(tree, 'LocalAssetPreview'), undefined); assert.ok(nodes(tree).find(node => node.type === 'Button' && text(node) === 'Select files'));
  const initial = harness();
  find(initial.render(), 'MobileReorderList').props.onReorder([], { from: 0, to: 3 });
  assert.equal(find(initial.render(), 'LocalAssetPreview').props.asset.id, assets[0].id);
});

test('single thumbnail stays tappable without a menu; keyboard alternatives preserve selected file identity', () => {
  const h = harness({ items: [assets[0]] }), tree = h.render(), tile = h.tile(tree, 0);
  assert.equal(nodes(tile).find(node => node.props.className === 'mobile-file-grid-preview').props.disabled, false);
  assert.equal(nodes(tile).some(node => node.props['aria-haspopup'] === 'menu'), false);
  assert.equal(nodes(tree).some(node => node.props.className === 'mobile-upload-grid-hint'), false);
  const multiple = harness(), selected = multiple.render();
  const later = nodes(selected).find(node => node.props['aria-label'] === 'Move Art 0 later');
  assert.match(later.props.className, /sr-only/); later.props.onClick();
  assert.deepEqual(multiple.calls, [['reorder', 0, 1]]);
  assert.equal(find(multiple.render(), 'LocalAssetPreview').props.asset.id, assets[0].id);
  const activateTouch = () => {}, activeTile = multiple.tile(multiple.render(), 1, { onTouchStart: activateTouch });
  assert.equal(nodes(activeTile).find(node => node.props.className === 'mobile-file-grid-preview').props.onTouchStart, activateTouch);
});

test('mobile additions, replacement and mutation controls respect capacity and transport locks', () => {
  for (const options of [{ disabled: true }, { upload: { phase: 'uploading' } }, { upload: { phase: 'cancelling' } }, { upload: { phase: 'uploaded' } }]) {
    const h = harness(options), tree = h.render();
    assert.equal(find(tree, 'MobileReorderList').props.disabled, true);
    for (const input of nodes(tree).filter(node => node.type === 'input')) { assert.equal(input.props.disabled, true); input.props.onChange({ target: { files: [{ name: 'late.png' }], value: 'picked' } }); }
    for (const button of nodes(h.tile(tree, 0)).filter(node => node.type === 'button')) assert.equal(button.props.disabled, true);
    const remove = nodes(tree).find(node => node.type === 'Button' && text(node) === 'Remove');
    assert.equal(remove.props.disabled, true); remove.props.onClick();
    find(tree, 'MobileReorderList').props.onReorder([], { from: 0, to: 1 });
    assert.deepEqual(h.calls, []);
  }
  const full = harness({ isFull: true }), tree = full.render();
  assert.equal(nodes(tree).find(node => node.type === 'Button' && text(node) === 'Add more files').props.disabled, true);
  assert.equal(nodes(tree).find(node => node.type === 'input' && node.props.multiple).props.disabled, true);
  assert.equal(nodes(tree).find(node => node.type === 'input' && !node.props.multiple).props.disabled, false, 'Capacity does not prevent replacing one existing file');
});

test('native media controls and honest source fallback never autoplay or claim a transfer', () => {
  for (const family of ['video', 'audio']) {
    const h = harness({ items: [{ ...assets[0], family, typeLabel: family }] }), preview = h.preview(h.render());
    const player = nodes(preview).find(node => node.type === family); assert.ok(player); assert.equal(player.props.controls, true); assert.equal(player.props.autoPlay, undefined);
    player.props.onError(); const failed = h.preview(h.render()); assert.match(text(failed), /Preview unavailable here/); assert.equal(find(failed, family), undefined);
  }
  const source = harness({ items: [{ ...assets[0], family: 'document', typeLabel: 'PDF', previewUrl: 'blob:pdf' }], error: 'File refused', state: 'upload-unavailable', capability: { reason: 'Storage is unavailable' } }), tree = source.render();
  assert.match(text(source.preview(tree)), /PDF · 100 B/); assert.match(text(tree), /File refused/); assert.match(text(tree), /Storage is unavailable/);
  assert.equal(nodes(tree).some(node => node.props.role === 'progressbar'), false);
});

test('Remove selects adjacent files and the last removal restores the blank preview and primary Select files', () => {
  const h = harness({ items: assets.slice(0, 3) }); let tree = h.render();
  nodes(h.tile(tree, 1)).find(node => node.props.className === 'mobile-file-grid-preview').props.onClick();
  const remove = () => { nodes(h.render()).find(node => node.type === 'Button' && text(node) === 'Remove').props.onClick(); return h.render(); };
  tree = remove(); assert.equal(find(tree, 'LocalAssetPreview').props.asset.id, assets[2].id);
  assert.deepEqual(h.media.items.map(item => item.id), [assets[0].id, assets[2].id]);
  tree = remove(); assert.equal(find(tree, 'LocalAssetPreview').props.asset.id, assets[0].id);
  tree = remove(); assert.equal(h.media.items.length, 0); assert.equal(find(tree, 'LocalAssetPreview'), undefined);
  const select = nodes(tree).find(node => node.type === 'Button' && text(node) === 'Select files');
  assert.ok(select); assert.equal(select.props.variant, 'primary');
  const blankPreview = nodes(tree).find(node => node.props.className === 'mobile-upload-preview');
  assert.ok(blankPreview); assert.equal(text(blankPreview), '');
  assert.doesNotMatch(text(tree), /Add project files|Choose files|from your device/);
  assert.equal(nodes(tree).find(node => node.type === 'Button' && text(node) === 'Remove'), undefined);
  assert.equal(find(tree, 'MobileReorderList'), undefined);
});

test('mixed file tiles identify each original and type without inventing live document, model or archive previews', () => {
  const mixed = [
    { family: 'image', fileName: 'Cover.png', typeLabel: 'Image', previewUrl: 'blob:cover' },
    { family: 'document', fileName: 'Notes.pdf', typeLabel: 'PDF', previewUrl: 'blob:pdf' },
    { family: 'audio', fileName: 'Soundtrack.mp3', typeLabel: 'Audio', previewUrl: 'blob:audio' },
    { family: 'video', fileName: 'Film.mp4', typeLabel: 'Video', previewUrl: 'blob:video' },
    { family: 'model', fileName: 'Sculpture.glb', typeLabel: '3D model', previewUrl: null },
    { family: 'archive', fileName: 'Source files.zip', typeLabel: 'Archive', previewUrl: null },
  ].map((item, index) => ({ ...assets[index], ...item }));
  const h = harness({ items: mixed }), tree = h.render();
  const image = h.tile(tree, 0); assert.equal(find(image, 'ResponsiveImage').props.src, mixed[0].previewUrl);
  assert.equal(nodes(image).find(node => node.props.className === 'mobile-upload-file-tile'), undefined);
  const icons = { document: 'FileTextIcon', audio: 'MusicIcon', video: 'VideoIcon', model: 'BoxIcon', archive: 'FileIcon' };
  for (let index = 1; index < mixed.length; index++) {
    const item = mixed[index], tile = h.tile(tree, index), identity = nodes(tile).find(node => node.props.className === 'mobile-upload-file-tile');
    assert.ok(identity); assert.equal(identity.props['data-asset-family'], item.family);
    assert.ok(find(identity, icons[item.family]));
    assert.equal(nodes(identity).find(node => node.type === 'strong').props.children, item.fileName);
    assert.equal(nodes(identity).find(node => node.type === 'span' && typeof node.props.children === 'string').props.children, item.typeLabel);
    assert.equal(find(tile, 'ResponsiveImage'), undefined);
    assert.equal(nodes(tile).some(node => ['video', 'audio', 'iframe', 'object', 'canvas', 'model-viewer'].includes(node.type)), false);
    nodes(tile).find(node => node.props.className === 'mobile-file-grid-preview').props.onClick();
    assert.equal(find(h.render(), 'LocalAssetPreview').props.asset.id, item.id);
  }
  assert.deepEqual(h.calls, [], 'Preview selection does not mutate file identity, roles or order');
  const web = harness({ presentation: 'web', items: mixed }), webTree = web.render();
  for (const [index, row] of nodes(webTree).filter(node => node.type?.name === 'AssetRow').entries()) {
    const legacy = web.invoke(row, `legacy-mixed-${index}`);
    assert.equal(nodes(legacy).find(node => node.props.className === 'mobile-upload-file-tile'), undefined);
    assert.ok(nodes(legacy).find(node => node.props['aria-haspopup'] === 'menu'));
    assert.ok(text(legacy).includes(mixed[index].displayTitle), 'WEB retains its existing display-title row');
  }
  for (const options of [{ disabled: true }, { upload: { phase: 'uploading' } }, { isFull: true }]) {
    const empty = harness({ items: [], ...options }), emptyTree = empty.render();
    assert.equal(nodes(emptyTree).find(node => node.type === 'Button' && text(node) === 'Select files').props.disabled, true);
    nodes(emptyTree).find(node => node.type === 'input' && node.props.multiple).props.onChange({ target: { files: [{ name: 'late.png' }], value: 'picked' } });
    assert.deepEqual(empty.calls, []);
  }
});

test('simplified MOBILE has only file actions, numbered previews and a reorder hint with no expansion/counter/dots', () => {
  const h = harness(), tree = h.render();
  assert.doesNotMatch(text(tree), /Project files|selected|Tap to preview|\d \/ \d/);
  assert.equal(find(tree, 'ExpandedAssetPreview'), undefined); assert.equal(find(tree, 'ProjectFilesMenu'), undefined);
  assert.equal(nodes(tree).some(node => node.props.className === 'mobile-upload-expand' || node.props.className === 'mobile-upload-preview-count'), false);
  assert.match(text(tree), /Hold to reorder/);
  for (let index = 0; index < h.media.items.length; index++) {
    const tile = h.tile(tree, index); assert.equal(nodes(tile).some(node => node.props['aria-haspopup'] === 'menu'), false);
    assert.equal(text(nodes(tile).find(node => node.props.className === 'mobile-file-grid-position')), String(index + 1));
  }
});

test('preview-first presentation is absent on WEB and existing picker callers unless explicitly opted in', () => {
  for (const options of [{ presentation: 'web' }, { previewFirst: false }, { mobileFileManager: false }]) {
    const h = harness(options), tree = h.render(); assert.equal(tree.props['data-mobile-upload-picker'], undefined);
    assert.equal(find(tree, 'LocalAssetPreview'), undefined); assert.equal(find(tree, 'MobileReorderList'), undefined);
    assert.ok(nodes(tree).some(node => node.type?.name === 'AssetRow'));
    assert.ok(find(tree, 'ProjectFilesMenu'));
    const legacyRow = h.invoke(find(tree, 'AssetRow'), 'legacy-row');
    assert.ok(nodes(legacyRow).find(node => node.props['aria-haspopup'] === 'menu'));
  }
});
