import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const selector = '[data-in-app-page-cell]';
const marker = 'data-web-bento-page-grid';
const pixels = (node, name) => Number.parseFloat(node.style.getPropertyValue(`--packed-page-${name}`));

function fixture({ columns = 3, enabled = true } = {}) {
  const frames = new Map(), hostListeners = new Map(), windowListeners = new Map(), observers = [], queries = [];
  let effect, cleanup, frameId = 0, items = [], jitter = false;
  const element = (kind, height = 0, parentElement = null, initial = {}) => {
    const attributes = new Map(Object.entries(initial)), styles = new Map();
    const node = { kind, height, offsetHeight: height, parentElement,
      hasAttribute: name => attributes.has(name), getAttribute: name => attributes.get(name) ?? null,
      setAttribute: (name, value) => attributes.set(name, value), removeAttribute: name => attributes.delete(name),
      matches: value => value === selector && kind === 'cell',
      closest(value) { assert.equal(value, '[hidden]'); for (let item = node; item; item = item.parentElement) if (item.hasAttribute?.('hidden')) return item; return null; },
      style: { getPropertyValue: name => styles.get(name) ?? '', removeProperty: name => styles.delete(name),
        setProperty(name, value) { styles.set(name, value); if (jitter) host.scrollTop += 7; } },
    };
    return node;
  };
  const host = { ...element('host', 0, { scrollTop: 1300 }, { [marker]: '' }), clientWidth: 992, scrollTop: 700,
    querySelectorAll(query) { queries.push(query); return items; },
    addEventListener: (name, callback) => hostListeners.set(name, callback), removeEventListener: name => hostListeners.delete(name),
    appendChild() { assert.fail('Packing must retain source-order nodes'); },
  };
  class Observer {
    observed = new Set(); disconnected = false;
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(node, options) { this.observed.add(node); this.options = options; }
    unobserve(node) { this.observed.delete(node); }
    disconnect() { this.disconnected = true; this.observed.clear(); }
  }
  const { useDesktopPagePacking } = sourceModule('src/components/media/useDesktopPagePacking.ts', {
    react: { useLayoutEffect(callback) { effect = callback; } },
  }, { ResizeObserver: Observer, MutationObserver: Observer,
    getComputedStyle: node => ({ blockSize: `${node.height}px`, paddingInlineStart: '16px', paddingInlineEnd: '16px', paddingBlockStart: '16px' }),
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame: id => frames.delete(id),
    window: { addEventListener: (name, callback) => windowListeners.set(name, callback), removeEventListener: name => windowListeners.delete(name) },
  });
  const ref = { current: host };
  return { host, frames, hostListeners, windowListeners, observers, queries, element,
    add(kind, height, parent = host, attributes = {}) { const node = element(kind, height, parent, attributes); items.push(node); return node; },
    remove(node) { items = items.filter(item => item !== node); },
    start(nextColumns = columns, nextEnabled = enabled) { cleanup?.(); useDesktopPagePacking(ref, nextEnabled, nextColumns, 0, selector); cleanup = effect(); },
    setJitter(value) { jitter = value; },
    flush() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); },
    stop() { cleanup?.(); },
  };
}

test('mixed image and PDF pages fill short columns inside the padded desktop scroll host without changing source identity', () => {
  const h = fixture();
  const sources = [['portrait-image', 1, 480], ['pdf', 1, 160], ['landscape-image', 1, 160], ['pdf', 2, 320], ['pdf', 3, 160], ['last-image', 1, 160]];
  const pages = sources.map(([id, page, height]) => h.add('cell', height, h.host, {
    'data-in-app-page-cell': '', 'data-reach-attachment': id, 'data-project-page-number': String(page),
  }));
  const identities = pages.map(page => [page, page.getAttribute('data-reach-attachment'), page.getAttribute('data-project-page-number')]);
  h.setJitter(true); h.start();
  assert.equal(pixels(h.host, 'width'), 320, 'Two 16px gutters are excluded from the three page columns');
  assert.equal(pixels(h.host, 'content-width'), 960);
  assert.deepEqual(pages.map(page => [pixels(page, 'left'), pixels(page, 'top')]), [
    [16, 16], [336, 16], [656, 16], [336, 176], [656, 176], [656, 336],
  ]);
  assert.equal(pixels(h.host, 'height'), 480); assert.equal(h.host.scrollTop, 700);
  assert.equal(h.host.parentElement.scrollTop, 1300, 'Reflow restores the actual scroll host rather than its parent');
  assert.deepEqual(pages.map(page => [page, page.getAttribute('data-reach-attachment'), page.getAttribute('data-project-page-number')]), identities);
  assert.ok(pages.every(page => page.getAttribute('data-packed-page') === 'cell'));
  assert.ok(h.queries[0].startsWith(selector + ', '));
  h.stop();
});

test('full-width notices separate mixed pages while hidden ancestors and nested notices occupy no duplicate space', () => {
  const h = fixture({ columns: 2 }), image = h.add('cell', 300), pdf = h.add('cell', 100);
  const notice = h.add('notice', 40), nested = h.add('notice', 10, notice);
  const hiddenPart = h.element('part', 0, h.host, { hidden: '' }), hidden = h.add('cell', 500, hiddenPart);
  const later = [h.add('cell', 80), h.add('cell', 80)];
  h.start();
  assert.deepEqual([image, pdf, notice, ...later].map(node => [pixels(node, 'left'), pixels(node, 'top')]), [
    [16, 16], [496, 16], [16, 316], [16, 356], [496, 356],
  ]);
  assert.equal(notice.getAttribute('data-packed-page'), 'notice');
  assert.equal(pixels(h.host, 'content-width'), 960); assert.equal(pixels(h.host, 'height'), 420);
  for (const node of [hidden, nested]) assert.equal(node.hasAttribute('data-packed-page'), false);
  const [resize, mutation] = h.observers;
  assert.equal(resize.observed.has(hidden), false); assert.equal(resize.observed.has(nested), false);
  assert.equal(mutation.options.attributes, true); assert.ok(mutation.options.attributeFilter.includes('hidden'));
  hiddenPart.removeAttribute('hidden'); mutation.callback(); h.flush();
  assert.equal(hidden.getAttribute('data-packed-page'), 'cell');
  hiddenPart.setAttribute('hidden', ''); mutation.callback(); h.flush();
  assert.equal(hidden.hasAttribute('data-packed-page'), false); assert.equal(hidden.style.getPropertyValue('--packed-page-top'), '');
  assert.equal(resize.observed.has(hidden), false);
  h.stop();
});

test('resize, page sizing and density changes retain nodes and remove all packing state when disabled', () => {
  const h = fixture(), pages = [300, 100, 120, 80].map(height => h.add('cell', height));
  h.start(); h.host.clientWidth = 800; pages[1].height = 50;
  h.observers[0].callback(); h.hostListeners.get('load')(); h.windowListeners.get('resize')();
  assert.equal(h.frames.size, 1, 'One frame coalesces page-load and canvas resize measurements');
  h.flush();
  assert.equal(pixels(h.host, 'width'), 256);
  assert.deepEqual(pages.map(page => pixels(page, 'left')), [16, 272, 528, 272]);
  assert.equal(pixels(pages[3], 'top'), 66);
  const removed = pages.pop(); h.remove(removed); h.observers[1].callback(); h.flush();
  assert.equal(removed.hasAttribute('data-packed-page'), false); assert.equal(removed.style.getPropertyValue('--packed-page-left'), '');
  assert.equal(h.observers[0].observed.has(removed), false);
  const oldObservers = [...h.observers]; h.hostListeners.get('load')(); h.start(2);
  assert.ok(oldObservers.every(observer => observer.disconnected)); assert.equal(h.frames.size, 0);
  assert.equal(pixels(h.host, 'width'), 384);
  assert.deepEqual(pages.map(page => pixels(page, 'left')), [16, 400, 400]);
  h.hostListeners.get('load')(); h.start(2, false);
  assert.equal(h.frames.size, 0); assert.equal(h.hostListeners.size, 0); assert.equal(h.windowListeners.size, 0);
  assert.ok(h.observers.every(observer => observer.disconnected));
  assert.equal(h.host.hasAttribute('data-page-packing-ready'), false);
  for (const name of ['width', 'height', 'content-width']) assert.equal(h.host.style.getPropertyValue(`--packed-page-${name}`), '');
  assert.ok(pages.every(page => !page.hasAttribute('data-packed-page') && page.style.getPropertyValue('--packed-page-top') === ''));
});

test('a disabled packing caller leaves its pages, observers and scrolling untouched', () => {
  const h = fixture({ enabled: false }), page = h.add('cell', 300);
  h.start();
  assert.equal(h.observers.length, 0); assert.equal(h.queries.length, 0); assert.equal(h.frames.size, 0);
  assert.equal(h.hostListeners.size + h.windowListeners.size, 0);
  assert.equal(page.hasAttribute('data-packed-page'), false); assert.equal(h.host.scrollTop, 700);
});

test('the actual viewer enables bento for main and shared WEB overviews while preserving legacy MOBILE packing arguments', () => {
  const path = 'src/components/media/ProjectMediaViewer.tsx';
  const file = ts.createSourceFile(path, readFileSync(new URL('../' + path, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map(); let packing, bento;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) declarations.set(node.name.text, node.initializer?.getText(file));
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useDesktopPagePacking') packing = node.getText(file);
    if (ts.isJsxAttribute(node) && node.name.getText(file) === marker) bento = node.initializer.expression.condition.getText(file);
    ts.forEachChild(node, visit);
  }
  visit(file); assert.ok(packing); assert.ok(bento); assert.ok(declarations.has(bento));
  const evaluate = overrides => {
    const context = { readOnlyShare: false, publicLayout: false, customPresentation: false, explicitPageLink: false,
      orderedReading: false, active: { kind: 'image' }, isMobileViewer: false, isImmersive: false, hasPageLayout: true,
      pageGrid: { columns: 4 }, pageSurfaceRef: { current: null }, normalizedPagesPerRow: 5, mobilePagesPerRow: 2,
      projectPageSelector: '[data-project-page-number][data-project-page-total]', useDesktopPagePacking: (...args) => args, ...overrides };
    const code = ['inAppPageGrid', 'inAppGridOverview', 'webOrderedReading', 'webOrderedPageGrid', 'mobileOrderedPageGrid', bento]
      .map(name => `const ${name} = ${declarations.get(name)};`).join('\n') + `\nresult = { marker: ${bento}, args: ${packing} };`;
    vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
    return context.result;
  };
  for (const shared of [false, true]) {
    const scope = { readOnlyShare: shared, publicLayout: shared, orderedReading: true };
    const desktop = evaluate(scope); assert.equal(desktop.marker, true); assert.equal(desktop.args[1], true);
    assert.equal(desktop.args[2], 4); assert.equal(desktop.args[3], 0); assert.equal(desktop.args[4], selector);
    assert.equal(evaluate({ ...scope, hasPageLayout: false }).args[2], 1);
    for (const guard of [{ isMobileViewer: true }, { isImmersive: true }, { customPresentation: true, orderedReading: false }]) {
      const result = evaluate({ ...scope, ...guard }); assert.equal(result.marker, false); assert.equal(result.args[1], false);
    }
  }
  const mobile = evaluate({ readOnlyShare: true, publicLayout: false, orderedReading: true, isMobileViewer: true });
  assert.equal(mobile.marker, false); assert.equal(mobile.args[1], true); assert.equal(mobile.args[2], 2); assert.equal(mobile.args[3], 0);
  assert.equal(mobile.args[4], '[data-project-page-number][data-project-page-total]');
});

function returnFixture({ mobile = false, publicLayout = false, inAppPageGrid = true } = {}) {
  const path = 'src/components/media/ProjectMediaViewer.tsx';
  const file = ts.createSourceFile(path, readFileSync(new URL('../' + path, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let callback;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'restoreOpenedGrid') callback = node.initializer.arguments[0];
    ts.forEachChild(node, visit);
  }
  visit(file); assert.ok(callback);
  const { resolveCommentPage } = sourceModule('src/components/media/projectCommentPage.ts');
  const frames = [], jumps = [], adoptions = [], focus = [];
  const attachments = [{ id: 'first-image', kind: 'image', order: 0 }, { id: 'small-image', kind: 'image', order: 1 },
    { id: 'report', kind: 'document', order: 2, metadata: { pageCount: 4 } }];
  const surface = { scrollTop: 692, clientHeight: 600, querySelectorAll: () => cells };
  const cell = (attachmentId, page, top) => ({ dataset: { reachAttachment: attachmentId, projectPageNumber: String(page) },
    top, getBoundingClientRect: () => ({ top: 64 + top - surface.scrollTop, bottom: 144 + top - surface.scrollTop }),
    focus(options) { assert.equal(options.preventScroll, true); focus.push(this); } });
  const cells = [cell('first-image', 1, 0), cell('small-image', 1, 120), cell('report', 1, 260), cell('report', 3, 460)];
  const openedHandle = { current: null }, runtime = { current: { projectId: 'project', attachments, orderedReading: true, resolvedDocumentPageCounts: {} } };
  const context = { publicLayout, isMobileViewer: mobile, inAppPageGrid, projectId: 'project', openedHandle,
    pageSurfaceRef: { current: surface }, openedRuntime: runtime, resolveCommentPage,
    projectPageSelector: '[data-project-page-number][data-project-page-total]',
    jumpToProjectPage(host, number) { assert.equal(host, surface); jumps.push(number); host.scrollTop = number === 2 ? 120 : 460; },
    adoptGridOverview(page) { adoptions.push(page); }, requestAnimationFrame(run) { frames.push(run); return frames.length; },
  };
  vm.runInNewContext(ts.transpileModule(`result = (${callback.getText(file)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return { frames, jumps, adoptions, focus, surface, cells, openedHandle, runtime,
    restore: context.result, flushFrame() { const run = frames.shift(); assert.ok(run); run(); } };
}

test('private WEB image return overrides competing overview scroll corrections for three frames before focusing the exact tile', () => {
  const h = returnFixture(), target = h.cells[1];
  h.restore({ attachmentId: 'small-image', page: 2 });
  for (let pass = 0; pass < 3; pass++) {
    h.flushFrame();
    assert.equal(h.jumps.length, pass + 1); assert.equal(h.jumps.at(-1), 2);
    assert.equal(h.adoptions.at(-1), target, 'Attachment identity wins even when each image cell has local page1');
    assert.equal(h.surface.scrollTop, 120);
    if (pass < 2) {
      assert.equal(h.focus.length, 0); assert.equal(h.frames.length, 1);
      h.surface.scrollTop = 692; // An older overview-memory/layout effect competes with the return jump.
    }
  }
  assert.deepEqual(h.adoptions, [target, target, target]); assert.deepEqual(h.focus, [target]); assert.equal(h.frames.length, 0);
  const rect = target.getBoundingClientRect(); assert.ok(rect.top >= 64 && rect.bottom <= 664, 'The focused small image remains visible after competing corrections');
});

test('private MOBILE return preserves its original single jump, unnamed overview adoption and immediate focus', () => {
  const h = returnFixture({ mobile: true });
  h.restore({ attachmentId: 'small-image', page: 2 }); h.flushFrame();
  assert.deepEqual(h.jumps, [2]); assert.deepEqual(h.adoptions, [undefined]); assert.deepEqual(h.focus, [h.cells[1]]);
  assert.equal(h.frames.length, 0);
});

test('public PDF return retains three exact-page passes on WEB and MOBILE', () => {
  for (const mobile of [false, true]) {
    const h = returnFixture({ mobile, publicLayout: true }), target = h.cells[3];
    h.restore({ attachmentId: 'report', page: 3 });
    h.flushFrame(); h.flushFrame(); assert.equal(h.focus.length, 0); h.flushFrame();
    assert.deepEqual(h.jumps, [5, 5, 5]); assert.deepEqual(h.adoptions, [target, target, target]);
    assert.deepEqual(h.focus, [target]); assert.equal(h.frames.length, 0);
  }
});

test('a newer opened page or project change cancels the remaining private WEB return passes', () => {
  for (const change of ['opened-page', 'project']) {
    const h = returnFixture(); h.restore({ attachmentId: 'small-image', page: 2 }); h.flushFrame();
    if (change === 'opened-page') h.openedHandle.current = { projectId: 'project', handle: { attachmentId: 'report', page: 3 } };
    else h.runtime.current.projectId = 'another-project';
    h.flushFrame();
    assert.deepEqual(h.jumps, [2]); assert.deepEqual(h.adoptions, [h.cells[1]]); assert.equal(h.focus.length, 0); assert.equal(h.frames.length, 0);
  }
});
