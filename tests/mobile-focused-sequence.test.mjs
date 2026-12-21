import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/media/MobileFocusedPageSequence.tsx', import.meta.url), 'utf8');
const image = { id: 'cover', kind: 'image', order: 0, sourceUrl: 'cover.jpg' };
const firstPdf = { id: 'first', kind: 'document', order: 1, metadata: { pageCount: 2 } };
const secondPdf = { id: 'second', kind: 'document', order: 2, metadata: { pageCount: 3 } };

function harness({ presentation = 'mobile', provider = true, attachments = [secondPdf, image, firstPdf], resolvedDocumentPageCounts, readingPartPreviews, memory = new Map() } = {}) {
  const slots = new Map(), hooks = new Map(), values = new Map(), events = [], scrubSessions = [];
  let owner, cursor, context = null, dirty = true;
  const pending = { layout: [], passive: [] };
  const same = (first, second) => first && second && first.length === second.length && first.every((value, index) => Object.is(value, second[index]));
  const react = { ...React,
    createContext: () => ({ Provider: 'sequence-context' }),
    useContext: () => context,
    useRef(initial) {
      const state = slots.get(owner), index = cursor++;
      return state[index] ??= { current: initial };
    },
    useState(initial) {
      const state = slots.get(owner), index = cursor++;
      state[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [state[index].value, next => {
        const value = typeof next === 'function' ? next(state[index].value) : next;
        if (!Object.is(value, state[index].value)) { state[index].value = value; dirty = true; }
      }];
    },
    useMemo(run, dependencies) {
      const state = slots.get(owner), index = cursor++;
      if (!same(state[index]?.dependencies, dependencies)) state[index] = { value: run(), dependencies };
      return state[index].value;
    },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    scheduleEffect(phase, run, dependencies) {
      const state = slots.get(owner), index = cursor++, previous = state[index];
      if (same(previous?.dependencies, dependencies)) return;
      state[index] = { dependencies };
      pending[phase].push(() => { previous?.cleanup?.(); state[index].cleanup = run(); });
    },
    useEffect(run, dependencies) { return react.scheduleEffect('passive', run, dependencies); },
    useLayoutEffect(run, dependencies) { return react.scheduleEffect('layout', run, dependencies); },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText, { exports, require(name) {
    if (name === 'react') return react;
    if (name === './FocusedPageExitControl') return { FocusedPageExitControl: 'focused-exit-control' };
    if (name === './useMobileThumbnailScrub') return { createMobileThumbnailScrubSession() {
      const session = { destroyed: 0, destroy() { this.destroyed++; } }; scrubSessions.push(session); return session;
    } };
    if (name === './viewerMemory') return {
      readViewerMemory: key => memory.get(key) ?? {},
      updateViewerMemory: (key, patch) => memory.set(key, { ...memory.get(key), ...patch }),
    };
    assert.equal(name, '../../presentation/usePresentation');
    return { usePresentation: () => presentation };
  } });
  const props = { scope: 'workspace:project:piece', attachments, resolvedDocumentPageCounts, readingPartPreviews,
    onFocusAttachment: id => events.push(['owner', id]), children: 'unchanged children' };
  const enter = id => { owner = id; cursor = 0; if (!slots.has(id)) slots.set(id, []); };
  const api = {
    events, props, values, hooks, memory, scrubSessions,
    fallback: () => exports.MobileFocusedSequenceExitFallback(),
    schedulePassive: callback => pending.passive.push(callback),
    dispose() { for (const state of slots.values()) for (const slot of state) slot?.cleanup?.(); },
    add(id, details) {
      const hook = { attachmentId: id, current: 0, total: 1, previewSources: [], ...details };
      hook.onSelect = page => { if (hook.current === page) return; events.push(['select', id, page]); hook.current = page; dirty = true; };
      hook.onExit = () => { if (hook.current === 0) return; events.push(['exit', id]); hook.current = 0; dirty = true; };
      hooks.set(id, hook); return hook;
    },
    flush() {
      dirty = true;
      for (let turns = 0; turns < 20; turns++) {
        dirty = false;
        enter('provider');
        const tree = provider ? exports.MobileFocusedPageSequenceProvider(props) : null;
        context = tree?.props.value ?? null;
        for (const [id, hook] of hooks) {
          enter(id);
          if (hook.mountOverviewReset) react.useEffect(() => { hook.current = 0; dirty = true; }, []);
          values.set(id, exports.useMobileFocusedPageSequence(hook));
        }
        while (pending.layout.length) pending.layout.shift()();
        while (pending.passive.length) pending.passive.shift()();
        if (!dirty) return tree;
      }
      assert.fail('Sequence and local renderer requests must settle without loops');
    },
  };
  return api;
}

test('mixed project pages keep attachment order, authoritative counts and each PDF preview document', () => {
  const document = { numPages: 4 };
  const h = harness({ resolvedDocumentPageCounts: { second: 4 }, readingPartPreviews: {
    first: { sources: ['one.png', 'two.png'] }, second: { sources: [], document },
  } });
  h.add('first', { current: 2, total: 2 });
  h.add('second', { total: 4 });
  const tree = h.flush(), first = h.values.get('first');
  assert.equal(tree.props.children, 'unchanged children', 'The provider introduces no layout DOM');
  assert.equal(first.current, 3);
  assert.equal(first.total, 7);
  assert.equal(first.previewPages[0].source, 'cover.jpg');
  assert.equal(first.previewPages[1].source, 'one.png');
  assert.equal(first.previewPages[2].source, 'two.png');
  assert.equal(first.previewPages[3].documentPage, 1);
  assert.equal(first.previewPages[6].documentPage, 4);
  assert.equal(first.previewPages[6].pdfDocument, document);
});

test('a cross-file jump transfers visible ownership before exiting the old page and selecting the new local page', () => {
  const h = harness();
  const first = h.add('first', { current: 2, total: 2 });
  const second = h.add('second', { total: 3 });
  h.flush(); h.events.length = 0; h.values.get('first').onSelect(5); h.flush();
  assert.deepEqual(h.events, [['owner', 'second'], ['exit', 'first'], ['select', 'second', 2]]);
  assert.equal(first.current, 0);
  assert.equal(second.current, 2);
  assert.equal(h.values.get('second').current, 5);
  h.flush(); h.flush();
  assert.equal(h.events.length, 3, 'New preview/context objects do not replay handled requests');
  h.values.get('second').onSelect(2); h.flush();
  assert.equal(first.current, 1);
  assert.equal(second.current, 0);
  assert.equal(h.values.get('first').current, 2);
});

test('the project owns one scrub session across files and destroys it on exit, scope change and unmount', () => {
  const h = harness();
  h.add('first', { current: 1, total: 2 }); h.add('second', { total: 3 }); h.flush();
  const session = h.values.get('first').thumbnailScrubSession;
  assert.equal(session, h.values.get('second').thumbnailScrubSession);
  h.values.get('first').onSelect(5); h.flush();
  assert.equal(h.values.get('second').thumbnailScrubSession, session);
  assert.equal(session.destroyed, 0, 'Switching files preserves the active input owner');
  h.values.get('second').onExit(); h.flush();
  assert.equal(session.destroyed, 1);
  h.props.scope = 'shared:project:other'; h.flush();
  const next = h.values.get('first').thumbnailScrubSession;
  assert.notEqual(next, session); assert.equal(session.destroyed, 2);
  h.dispose(); assert.equal(next.destroyed, 1);
});

test('project exit clears every focused attachment and lets a fresh overview selection open normally', () => {
  const h = harness();
  const first = h.add('first', { current: 2, total: 2 });
  const second = h.add('second', { current: 1, total: 3 });
  h.flush(); h.events.length = 0; h.values.get('first').onExit(); h.flush();
  assert.deepEqual(h.events, [['owner', null], ['exit', 'first'], ['exit', 'second']]);
  assert.equal(first.current, 0); assert.equal(second.current, 0);
  first.current = 1; h.flush();
  assert.equal(first.current, 1, 'The consumed exit does not close a subsequent user selection');
});

test('tap-hidden controls remain hidden across file transitions and reset for a fresh focused session', () => {
  const h = harness();
  h.add('first', { current: 1, total: 2 }); h.add('second', { total: 3 }); h.flush();
  assert.equal(h.values.get('first').controlsVisible, true);
  h.values.get('first').onControlsVisibleChange(false); h.flush();
  h.values.get('first').onSelect(5); h.flush();
  assert.equal(h.values.get('second').controlsVisible, false);
  h.values.get('second').onSelect(2); h.flush();
  assert.equal(h.values.get('first').controlsVisible, false);
  h.values.get('first').onControlsVisibleChange(true); h.flush();
  assert.equal(h.values.get('second').controlsVisible, true);
  h.values.get('first').onControlsVisibleChange(false); h.flush();
  h.values.get('first').onExit(); h.flush();
  assert.equal(h.values.get('first').controlsVisible, true);
  h.values.get('first').onControlsVisibleChange(false); h.flush();
  h.props.scope = 'shared:project:other'; h.flush();
  assert.equal(h.values.get('first').controlsVisible, true, 'A different viewer scope starts with its controls visible');
});

test('an empty rendered-document parent yields its request to the loaded live PDF child', () => {
  const h = harness();
  h.add('rendered-parent', { attachmentId: 'second', total: 0 });
  const live = h.add('live-child', { attachmentId: 'second', total: 3 });
  h.add('first', { current: 1, total: 2 });
  h.flush(); h.events.length = 0; h.values.get('first').onSelect(6); h.flush();
  assert.equal(live.current, 3);
  assert.equal(h.events.some(event => event[1] === 'rendered-parent'), false);
  assert.equal(h.events.filter(event => event[0] === 'select').length, 1);
});

test('cross-file selection waits for the target document total before applying its local page exactly once', () => {
  const h = harness();
  h.add('first', { current: 1, total: 2 });
  const pending = h.add('second', { total: 0 });
  h.flush(); h.events.length = 0; h.values.get('first').onSelect(5); h.flush();
  assert.deepEqual(h.events, [['owner', 'second'], ['exit', 'first']]);
  pending.total = 3; h.flush();
  assert.equal(pending.current, 2);
  h.flush();
  assert.deepEqual(h.events.at(-1), ['select', 'second', 2]);
  assert.equal(h.events.filter(event => event[0] === 'select').length, 1);
});

test('pending and failed cross-file transports retain an escape until actual focused state mounts', () => {
  const h = harness();
  h.add('first', { current: 1, total: 2 }); h.add('second', { total: 0 }); h.flush();
  assert.equal(h.fallback(), null);
  h.values.get('first').onSelect(5); h.flush();
  const pending = h.fallback();
  assert.equal(pending.props['data-mobile-focused-sequence-fallback'], '');
  h.flush(); assert.notEqual(h.fallback(), null, 'An unresolved or failed target leaves its return control available');
  pending.props.children.props.onExit(); h.flush();
  assert.equal(h.fallback(), null);
  assert.equal(h.hooks.get('first').current, 0);
  assert.equal(h.hooks.get('second').current, 0);
  h.hooks.get('second').total = 3; h.values.get('first').onSelect(5); h.flush();
  assert.equal(h.hooks.get('second').current, 2);
  assert.equal(h.fallback(), null, 'The normal focused shell owns the exit after the target focus settles');
});

test('invalid and out-of-range project page requests leave focus unchanged', () => {
  const h = harness();
  const first = h.add('first', { current: 1, total: 2 }); h.flush(); h.events.length = 0;
  for (const page of [0, -1, 7, 2.5, NaN, Infinity]) h.values.get('first').onSelect(page);
  h.flush();
  assert.deepEqual(h.events, []);
  assert.equal(first.current, 1);
});

test('changing project/account viewing scope discards a pending request from the old scope', () => {
  const h = harness();
  h.add('first', { current: 1, total: 2 });
  const second = h.add('second', { total: 0 });
  h.flush(); h.values.get('first').onSelect(5); h.flush();
  h.props.scope = 'shared:project:other'; second.total = 3;
  h.flush();
  assert.equal(second.current, 0);
  assert.equal(h.events.filter(event => event[0] === 'select').length, 0);
});

test('partial rendered PDFs expose only the same addressable source sequence as their renderer', () => {
  const partial = { ...firstPdf, metadata: { pageCount: 5, renderedPages: [
    { withinDocumentIndex: 1, sourceUrl: 'first.png' }, { withinDocumentIndex: 2, sourceUrl: null },
    { withinDocumentIndex: 3, sourceUrl: 'third.png' },
  ] } };
  const h = harness({ attachments: [image, partial], resolvedDocumentPageCounts: { first: 5 },
    readingPartPreviews: { first: { sources: ['first.png', 'third.png'] } } });
  h.add('first', { current: 1, total: 2 }); h.flush();
  const view = h.values.get('first');
  assert.equal(view.total, 3);
  assert.equal(view.previewPages[2].source, 'third.png');
  h.events.length = 0; view.onSelect(3); h.flush();
  assert.equal(h.hooks.get('first').current, 2);
  assert.equal(h.values.get('first').current, 3);
  assert.equal(h.values.get('first').total, 3);
});

test('manual focused entry is checkpointed and restored after the ordered viewer unmounts', () => {
  const memory = new Map(), h = harness({ memory });
  h.add('first', { current: 2, total: 2 }); h.add('second', { total: 3 }); h.flush();
  assert.deepEqual(memory.get('workspace:project:piece:focused-pages'), { activeAttachmentId: 'first', focusedPageNumber: 2 });
  h.dispose();
  const resumed = harness({ memory });
  const first = resumed.add('first', { total: 2 }); resumed.add('second', { total: 3 }); resumed.flush();
  assert.equal(first.current, 2);
  assert.equal(resumed.values.get('first').current, 3);
  assert.deepEqual(resumed.events, [['owner', 'first'], ['select', 'first', 2]]);
  resumed.values.get('first').onSelect(5); resumed.flush();
  assert.deepEqual(memory.get('workspace:project:piece:focused-pages'), { activeAttachmentId: 'second', focusedPageNumber: 2 });
  resumed.values.get('second').onExit(); resumed.flush(); resumed.dispose();
  const closed = harness({ memory });
  closed.add('first', { total: 2 }); closed.add('second', { total: 3 }); closed.flush();
  assert.deepEqual(closed.events, []);
  assert.equal(closed.hooks.get('first').current, 0);
  assert.equal(closed.hooks.get('second').current, 0);
});

test('a mounting passive overview reset cannot consume the still-pending restored focus request', () => {
  const memory = new Map([['workspace:project:piece:focused-pages', { activeAttachmentId: 'first', focusedPageNumber: 2 }]]);
  const h = harness({ memory });
  const first = h.add('first', { total: 2 }); h.add('second', { total: 3 });
  const select = first.onSelect;
  let mounting = true;
  first.onSelect = page => {
    select(page);
    if (mounting) {
      mounting = false;
      h.schedulePassive(() => {
        first.current = 0;
        // ProjectMediaViewer republishes its preview/context after mounting.
        h.props.readingPartPreviews = {};
      });
    }
  };
  h.flush();
  assert.equal(first.current, 2);
  assert.equal(h.values.get('first').current, 3);
  assert.equal(h.fallback(), null, 'The request is acknowledged only after the actual requested focus survives');
  assert.deepEqual(h.events.filter(event => event[0] === 'select'), [['select', 'first', 2], ['select', 'first', 2]]);
  h.flush();
  assert.equal(h.events.filter(event => event[0] === 'select').length, 2, 'A settled request is not retried');
});

test('passive replay follows the renderer mount reset even when layout and reset batch back to unchanged overview', () => {
  const memory = new Map([['workspace:project:piece:focused-pages', { activeAttachmentId: 'first', focusedPageNumber: 2 }]]);
  const h = harness({ memory });
  const first = h.add('first', { total: 2, mountOverviewReset: true });
  h.add('second', { total: 3 });
  const select = first.onSelect;
  let selections = 0;
  first.onSelect = page => { selections++; select(page); };
  h.flush();
  assert.equal(first.current, 2);
  assert.equal(h.values.get('first').current, 3);
  assert.equal(h.fallback(), null);
  assert.equal(selections, 2, 'Layout selects first; passive replay selects again after the earlier renderer reset');
  h.flush();
  assert.equal(selections, 2, 'Acknowledged focus performs no further replay');
});

test('an outgoing passive focus restore is exited again while the incoming request is pending', () => {
  const h = harness();
  const first = h.add('first', { current: 1, total: 2 });
  const second = h.add('second', { total: 0 }); h.flush();
  const exit = first.onExit;
  let restoring = true;
  first.onExit = () => {
    exit();
    if (restoring) {
      restoring = false;
      h.schedulePassive(() => { first.current = 1; h.props.readingPartPreviews = {}; });
    }
  };
  h.values.get('first').onSelect(5); h.flush();
  assert.equal(first.current, 0);
  assert.equal(h.events.filter(event => event[0] === 'exit').length, 2);
  second.total = 3; h.flush();
  assert.equal(second.current, 2);
  assert.equal(h.values.get('second').current, 5);
});

test('restored focus waits for the live PDF, rejects stale pages and stays scoped to its project', () => {
  const key = 'workspace:project:piece:focused-pages';
  const memory = new Map([[key, { activeAttachmentId: 'second', focusedPageNumber: 3 }]]);
  const resumed = harness({ memory });
  const pending = resumed.add('second', { total: 0 }); resumed.add('first', { total: 2 }); resumed.flush();
  assert.deepEqual(resumed.events, [['owner', 'second']]);
  pending.total = 3; resumed.flush();
  assert.equal(pending.current, 3);
  assert.equal(resumed.values.get('second').current, 6);
  for (const stored of [{ activeAttachmentId: 'removed', focusedPageNumber: 1 },
    { activeAttachmentId: 'second', focusedPageNumber: 4 }, { activeAttachmentId: 'second', focusedPageNumber: -1 }]) {
    const invalid = harness({ memory: new Map([[key, stored]]) });
    invalid.add('second', { total: 3 }); invalid.flush();
    assert.equal(invalid.hooks.get('second').current, 0);
    assert.deepEqual(invalid.events, []);
  }
  const shared = harness({ memory }); shared.props.scope = 'shared:project:piece';
  shared.add('second', { total: 3 }); shared.flush();
  assert.equal(shared.hooks.get('second').current, 0);
  assert.deepEqual(shared.events, []);
});

for (const options of [{ presentation: 'web' }, { provider: false }]) test(`${options.presentation ?? 'standalone MOBILE'} retains its local page mapping and callbacks`, () => {
  const h = harness(options), document = { numPages: 2 };
  h.add('first', { current: 1, total: 2, previewSources: ['local-one', 'local-two'], pdfDocument: document });
  h.flush(); const view = h.values.get('first');
  assert.equal(view.current, 1); assert.equal(view.total, 2);
  assert.equal(view.previewPages[1].source, 'local-two');
  assert.equal(view.previewPages[1].pdfDocument, document);
  assert.equal(view.controlsVisible, undefined);
  assert.equal(view.onControlsVisibleChange, undefined, 'Local and WEB readers retain their existing visibility owner');
  view.onSelect(2); h.flush();
  assert.deepEqual(h.events, [['select', 'first', 2]]);
  view.onExit(); h.flush();
  assert.deepEqual(h.events.at(-1), ['exit', 'first']);
});

test('incoming project ownership rejects outgoing focus cleanup until the explicit sequence exit', () => {
  const path = '../src/components/media/ProjectMediaViewer.tsx';
  const file = ts.createSourceFile(path, readFileSync(new URL(path, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const callbacks = {};
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ['handleReadingPartFocus', 'handleSequenceFocusAttachment'].includes(node.name.getText(file))) {
      callbacks[node.name.getText(file)] = node.initializer.arguments[0].getText(file);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  const reports = [], focusedReadingPartRef = { current: 'first' }, focusedSequenceOwnerRef = { current: null };
  const scope = { exports: {}, focusedReadingPartRef, focusedSequenceOwnerRef, setFocusedReadingPart: value => reports.push(['part', value]),
    setIsImmersive: value => reports.push(['immersive', value]), onPageFocusModeChange: value => reports.push(['focused', value]) };
  vm.runInNewContext(ts.transpileModule(Object.entries(callbacks).map(([name, callback]) => `export const ${name} = ${callback};`).join('\n'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, scope);
  scope.exports.handleSequenceFocusAttachment('second');
  const transferred = reports.length;
  scope.exports.handleReadingPartFocus('first', false);
  scope.exports.handleReadingPartFocus('first', true);
  scope.exports.handleReadingPartFocus('second', false);
  scope.exports.handleReadingPartFocus('second', true);
  assert.equal(reports.length, transferred);
  assert.equal(focusedReadingPartRef.current, 'second');
  scope.exports.handleSequenceFocusAttachment(null);
  assert.equal(focusedSequenceOwnerRef.current, null);
  assert.deepEqual(reports.at(-1), ['focused', false]);
  scope.exports.handleReadingPartFocus('first', true);
  assert.equal(focusedReadingPartRef.current, 'first', 'Fresh overview focus uses the ordinary renderer reports');
});
