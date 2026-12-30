import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';

function execute(path, require) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(`../src/components/${path}`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require });
  return exports;
}
const { LoadingSkeleton } = execute('ui/StateViews.tsx', name => name === 'react' ? React : new Proxy({}, { get: () => () => null }));
function harness() {
  const loaded = [];
  const components = Object.fromEntries(['MediaFrame', 'ImageAttachment', 'GenericFileCard', 'ProcessingNotice',
    'AudioAttachment', 'AudioPlayer', 'DocumentAttachment', 'PdfViewer', 'VideoAttachment', 'ModelAttachment'].map(name => [name, () => null]));
  const deferredPaths = new Map(['AudioAttachment', 'DocumentAttachment', 'VideoAttachment', 'ModelAttachment'].map(name => [`./${name}`, name]));
  deferredPaths.set('../profile/AudioPlayer', 'AudioPlayer');
  deferredPaths.set('../profile/PdfViewer', 'PdfViewer');
  const { AttachmentRenderer } = execute('media/AttachmentRenderer.tsx', name => {
    if (name.endsWith('.css')) return {};
    if (name === 'react') return { ...React, lazy: load => Object.assign(() => null, { load }) };
    if (name === '../ui/StateViews') return { LoadingSkeleton };
    if (deferredPaths.has(name)) {
      loaded.push(name);
      const component = deferredPaths.get(name);
      return { [component]: components[component] };
    }
    const component = name.slice(2);
    assert.ok(['MediaFrame', 'ImageAttachment', 'GenericFileCard', 'ProcessingNotice'].includes(component), `Unexpected eager import ${name}`);
    return { [component]: components[component] };
  });
  const attachment = { id: 'file', displayName: 'Selected work', fileName: 'work', kind: 'image', status: 'ready', sourceUrl: '/work' };
  const render = (props = {}) => AttachmentRenderer({ projectId: 'project', projectTitle: 'Title', onClose() {}, ...props, attachment: { ...attachment, ...props.attachment } });
  return { render, loaded, components };
}
const boundary = tree => tree.type === React.Suspense ? tree : tree.props.children;
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const textContent = tree => React.isValidElement(tree) ? React.Children.toArray(tree.props.children).map(textContent).join('') : String(tree ?? '');

test('text tooltip policy defaults to on and passes only an explicit opt-out to file-name renderers', () => {
  for (const showTextTooltips of [undefined, false]) {
    const h = harness(), props = { memoryScope: 'shared', showTextTooltips };
    const expected = showTextTooltips !== false;
    const generic = h.render({ ...props, attachment: { kind: 'unknown' } }).props.children;
    const processing = h.render({ ...props, attachment: { kind: 'audio', status: 'processing' } }).props.children;
    const audio = boundary(h.render({ ...props, attachment: { kind: 'audio' } })).props.children;
    const document = boundary(h.render({ ...props, attachment: { kind: 'document' } })).props.children;
    const image = h.render({ ...props, attachment: { kind: 'image' } }).props.children;
    for (const renderer of [generic, processing, audio, document, image]) assert.equal(renderer.props.showTextTooltips, expected);
    assert.deepEqual(h.loaded, [], 'Changing tooltip policy must not eagerly initialize media renderers');
  }
});

test('unavailable and processing file names keep visible and accessible text when their native tooltip is disabled', () => {
  const imports = { react: React, 'lucide-react': new Proxy({}, { get: () => 'icon' }), '../ui/Button': { Button: 'button' },
    '../../features/publishing/mediaRules': { formatFileSize: bytes => `${bytes} bytes` }, '../../features/publishing/assetTypes': { processingLabel: () => null } };
  const attachment = { displayName: 'Project source', fileName: 'original-project-source.zip', typeLabel: 'Archive', sizeBytes: 100, sourceUrl: '/original.zip' };
  const retry = () => {};
  for (const [path, name] of [['media/GenericFileCard.tsx', 'GenericFileCard'], ['media/ProcessingNotice.tsx', 'ProcessingNotice']]) {
    const Component = execute(path, name => imports[name]);
    const props = { attachment, state: 'processing-failed', message: null, canRetry: true, isRetrying: false, onRetry: retry };
    const render = extra => nodes(Component[name]({ ...props, ...extra }));
    const filename = list => list.find(node => node.type === 'p' && node.props.className.includes('truncate'));
    const original = render();
    assert.equal(filename(original).props.title, attachment.fileName);
    assert.equal(textContent(filename(original)), attachment.displayName);
    const suppressed = render({ showTextTooltips: false });
    assert.equal(filename(suppressed).props.title, undefined);
    assert.equal(filename(suppressed).props.children[0], attachment.displayName);
    assert.equal(textContent(suppressed.find(node => node.props.className === 'sr-only')), ` (${attachment.fileName})`);
    assert.ok(suppressed.some(node => node.type === 'button' && textContent(node) === 'Open file'));
    if (name === 'ProcessingNotice') assert.equal(suppressed.find(node => node.type === 'button' && node.props.onClick === retry).props.disabled, false);
  }
});

test('unavailable document fallback forwards the explicit policy and keeps both layout defaults', () => {
  for (const isMobile of [false, true]) {
    const react = { ...React, useEffect() {}, useLayoutEffect() {}, useCallback: callback => callback, useRef: value => ({ current: value }),
      useState: value => [typeof value === 'function' ? value() : value, () => {}] };
    const imports = { react, './GenericFileCard': { GenericFileCard: 'generic-file-card' },
      './useSinglePageZoom': { useSinglePageZoom: () => 1 }, './viewerMemory': { readViewerMemory: () => ({}) },
      './useFocusedPageSwipe': { useFocusedPageSwipe: () => ({ isMobile, swipeStyle: {}, swipeHandlers: {} }) },
      './MobileFocusedPageSequence': { useMobileFocusedPageSequence: options => options },
      '../../features/projects/pageLayout': { MAX_PAGES_PER_ROW: 9, MOBILE_MAX_PAGES_PER_ROW: 13, normalizePagesPerRow: value => value, normalizeMobilePagesPerRow: value => value } };
    const { DocumentAttachment } = execute('media/DocumentAttachment.tsx', name => imports[name] ?? new Proxy({}, { get: () => () => null }));
    for (const showTextTooltips of [undefined, false]) {
      const tree = DocumentAttachment({ attachment: { id: 'unavailable', sourceUrl: null }, projectId: 'project', showTextTooltips });
      const fallback = nodes(tree).find(node => node.type === 'generic-file-card');
      assert.equal(fallback.props.showTextTooltips, showTextTooltips !== false);
      if (isMobile) assert.equal(tree.props['data-reader-media-state'], 'error');
    }
  }
});

test('the image renderer static module graph contains no runtime document or playback import', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const visited = new Set();
  function visit(file) {
    if (visited.has(file)) return;
    visited.add(file);
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
      if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier) || node.isTypeOnly) continue;
      const clause = node.importClause;
      if (clause?.isTypeOnly || (clause && !clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings)
        && clause.namedBindings.elements.every(item => item.isTypeOnly))) continue;
      const specifier = node.moduleSpecifier.text;
      if (!specifier.startsWith('.')) continue;
      const target = resolve(dirname(file), specifier);
      const match = [target, `${target}.ts`, `${target}.tsx`, `${target}.js`, resolve(target, 'index.ts'), resolve(target, 'index.tsx')]
        .find(candidate => existsSync(candidate) && ['.ts', '.tsx', '.js', '.mjs'].includes(extname(candidate)));
      if (match) visit(match);
    }
  }
  visit(resolve(root, 'src/components/media/AttachmentRenderer.tsx'));
  assert.ok(visited.has(resolve(root, 'src/components/media/ImageAttachment.tsx')));
  for (const name of ['PdfPage', 'PdfImageDocument', 'DocumentAttachment', 'VideoAttachment', 'ModelAttachment', 'AudioAttachment']) {
    assert.equal(visited.has(resolve(root, `src/components/media/${name}.tsx`)), false, `${name} must load only for its media kind`);
  }
  assert.equal(visited.has(resolve(root, 'src/components/profile/PdfViewer.tsx')), false);
  assert.equal(visited.has(resolve(root, 'src/components/profile/AudioPlayer.tsx')), false);
});

test('image, generic and processing presentations do not request any other media renderer', () => {
  const h = harness();
  const pages = [{ id: 'first' }, { id: 'second' }], focus = () => {};
  const image = h.render({ imagePages: pages, imageColumns: 1, onFocusModeChange: focus, controlsVisible: false,
    showMediaInteractions: false, isOwner: true, memoryScope: 'shared', pageViewToggleRequest: 9 }).props.children;
  assert.equal(image.type, h.components.ImageAttachment);
  assert.equal(image.props.pages, pages);
  assert.equal(image.props.columns, 1);
  assert.equal(image.props.onFocusModeChange, focus);
  assert.equal(image.props.controlsVisible, false);
  assert.equal(image.props.showMediaInteractions, false);
  assert.equal(image.props.memoryScope, 'shared');
  assert.equal(image.props.pageViewToggleRequest, 9);
  assert.equal(h.render({ attachment: { kind: 'unknown' } }).props.children.type, h.components.GenericFileCard);
  const waiting = h.render({ attachment: { kind: 'document', status: 'processing', sourceUrl: null },
    processing: { state: 'processing', canRetry: true } }).props.children;
  assert.equal(waiting.type, h.components.ProcessingNotice);
  assert.equal(waiting.props.canRetry, false);
  assert.deepEqual(h.loaded, []);
});

test('each real media kind requests only its renderer and retains a polite loading surface', async () => {
  for (const [kind, module, name] of [
    ['document', './DocumentAttachment', 'DocumentAttachment'], ['video', './VideoAttachment', 'VideoAttachment'],
    ['model3d', './ModelAttachment', 'ModelAttachment'], ['audio', './AudioAttachment', 'AudioAttachment'],
  ]) {
    const h = harness();
    const tree = h.render({ attachment: { kind }, videoActive: false });
    assert.equal(tree.type, h.components.MediaFrame);
    const pending = boundary(tree);
    assert.equal(pending.type, React.Suspense);
    assert.deepEqual(h.loaded, []);
    const fallback = pending.props.fallback;
    const loading = kind === 'document' ? fallback.props.children : fallback;
    assert.equal(fallback.props['data-page-loading'], kind === 'document' ? '' : undefined);
    assert.equal(fallback.props['data-initial-page-loading'], kind === 'document' ? '' : undefined,
      'only the document page boundary opts into the initial reader loading surface');
    assert.equal(loading.type, LoadingSkeleton);
    const status = LoadingSkeleton(loading.props);
    assert.equal(status.props.role, 'status');
    assert.equal(status.props['aria-live'], 'polite');
    assert.match(loading.props.label, /Selected work/);
    const resolved = await pending.props.children.type.load();
    assert.equal(resolved.default, h.components[name]);
    assert.deepEqual(h.loaded, [module]);
    assert.equal(pending.props.children.props.attachment.kind, kind);
    if (kind === 'video' || kind === 'audio') assert.equal(pending.props.children.props.active, false);
  }
});

test('seeded document and audio players are deferred without changing their existing inputs', async () => {
  for (const [kind, module, name] of [['document', '../profile/PdfViewer', 'PdfViewer'], ['audio', '../profile/AudioPlayer', 'AudioPlayer']]) {
    const h = harness(), close = () => {};
    const pending = h.render({ attachment: { kind, sourceUrl: null, metadata: { pageCount: 12, durationSeconds: 87 } },
      onClose: close, artwork: { url: '/cover.webp', alt: 'Cover art' } });
    assert.equal(pending.type, React.Suspense);
    assert.equal(pending.props.fallback.type, h.components.MediaFrame);
    assert.equal(pending.props.fallback.props.children.props['data-initial-page-loading'], kind === 'document' ? '' : undefined);
    assert.deepEqual(h.loaded, []);
    const renderer = pending.props.children;
    assert.equal((await renderer.type.load()).default, h.components[name]);
    assert.deepEqual(h.loaded, [module]);
    assert.equal(renderer.props.onClose, close);
    assert.equal(renderer.props.fileName, 'Selected work');
    if (kind === 'document') assert.equal(renderer.props.pageCount, 12);
    else { assert.equal(renderer.props.duration, 87); assert.equal(renderer.props.artworkUrl, '/cover.webp'); }
  }
});

test('a persisted audio file without a resolved URL cannot show demo playback controls', async () => {
  const h = harness();
  const tree = h.render({ attachment: { kind: 'audio', sourceUrl: null, storagePath: 'creator/project/upload.wav', metadata: { durationSeconds: 87 } } });
  assert.equal(tree.type, h.components.MediaFrame);
  const renderer = boundary(tree).props.children;
  assert.equal((await renderer.type.load()).default, h.components.AudioAttachment);
  assert.deepEqual(h.loaded, ['./AudioAttachment']);
  assert.equal(renderer.props.attachment.sourceUrl, null);
  assert.equal(renderer.props.attachment.storagePath, 'creator/project/upload.wav');
});

test('the real audio boundary retains uploaded artwork and the viewer playback checkpoint', () => {
  const h = harness(), artwork = { url: '/uploaded-cover.jpg', alt: 'Uploaded track cover' };
  const changes = [], onAudioPositionChange = seconds => changes.push(seconds);
  const renderer = boundary(h.render({ attachment: { kind: 'audio' }, artwork,
    audioInitialPosition: 27.5, onAudioPositionChange })).props.children;
  assert.equal(renderer.props.artwork, artwork);
  assert.equal(renderer.props.initialPosition, 27.5);
  renderer.props.onPositionChange(41);
  assert.deepEqual(changes, [41]);
});

test('document processing, page reporting and focused-reader controls survive the deferred boundary', async () => {
  const h = harness(), reports = [], preview = () => {}, focus = () => {}, retry = () => {};
  const renderer = boundary(h.render({ attachment: { kind: 'document', status: 'processing-failed' }, imageColumns: 1,
    processing: { state: 'processing-failed', message: 'Retry conversion', canRetry: true, isRetrying: false, onRetry: retry },
    onDocumentPageCountResolved: (...args) => reports.push(args), onPreviewDocument: preview, onFocusModeChange: focus,
    showMediaInteractions: false, isOwner: true, memoryScope: 'shared', pageViewToggleRequest: 3 })).props.children;
  assert.equal((await renderer.type.load()).default, h.components.DocumentAttachment);
  renderer.props.onPageCountResolved(8);
  assert.deepEqual(reports, [['file', 8]]);
  assert.equal(renderer.props.processing.onRetry, retry);
  assert.equal(renderer.props.processing.state, 'processing-failed');
  assert.equal(renderer.props.onPreviewDocument, preview);
  assert.equal(renderer.props.onFocusModeChange, focus);
  assert.equal(renderer.props.columns, 1);
  assert.equal(renderer.props.memoryScope, 'shared');
  assert.equal(renderer.props.pageViewToggleRequest, 3);
  assert.equal(renderer.props.showMediaInteractions, false);
});

test('private opened-page readers admit authorized range-only and stored-page PDFs while public defaults remain unchanged', async () => {
  const openPdfRanges = async () => ({ length: 1024, read: async () => new Uint8Array() });
  const variants = [
    { openPdfRanges },
    { metadata: { pageCount: 3, renderedPages: [{ sourceUrl: '/page-1.png', withinDocumentIndex: 1 }] } },
  ];
  for (const variant of variants) {
    const h = harness(), attachment = { kind: 'document', sourceUrl: null, ...variant };
    const privateTree = h.render({ attachment, openedPageTitle: 'Full project title' });
    const privateRenderer = boundary(privateTree).props.children;
    assert.equal((await privateRenderer.type.load()).default, h.components.DocumentAttachment);
    assert.equal(privateRenderer.props.openedPageTitle, 'Full project title');
    assert.equal(privateRenderer.props.openPdfRanges, variant.openPdfRanges);
    const publicDefault = h.render({ attachment });
    assert.equal(publicDefault.type, React.Suspense);
    assert.equal((await publicDefault.props.children.type.load()).default, h.components.PdfViewer,
      'The private opt-in does not change existing public/default renderer selection');
    const publicRanges = boundary(h.render({ attachment, usePdfRanges: true })).props.children;
    assert.equal((await publicRanges.type.load()).default, h.components.DocumentAttachment,
      'Existing explicit public range/stored-page support remains available');
    assert.equal(publicRanges.props.openedPageTitle, undefined);
  }
});
