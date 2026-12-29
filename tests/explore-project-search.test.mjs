import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const { matchesExploreProject } = sourceModule('src/components/home/exploreProjectSearch.ts');
const view = (id, title = id, summary = '') => ({ project: { id, title, summary }, creator: { name: 'Creator' } });
const settle = async () => { for (let index = 0; index < 8; index++) await Promise.resolve(); };

function harness(remote = true) {
  const slots = [];
  let cursor = 0;
  let effects = [];
  let timerId = 0;
  const timers = new Map();
  const requests = [];
  const auth = { user: { id: 'account' }, loginSession: {} };
  const profile = { scope: {} };
  const discovery = remote ? { matchExploreProjects(ids, query) {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    requests.push({ ids: Array.from(ids), query, resolve, reject });
    return promise;
  } } : {};
  const equal = (left, right) => Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])));
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], update => { slots[index] = typeof update === 'function' ? update(slots[index]) : update; }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useMemo(factory, deps) {
      const index = cursor++;
      if (!equal(slots[index]?.deps, deps)) slots[index] = { deps, value: factory() };
      return slots[index].value;
    },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!equal(slots[index]?.deps, deps)) {
        const previous = slots[index];
        slots[index] = { deps, cleanup: previous?.cleanup };
        effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = effect(); });
      }
    },
  };
  const exports = {};
  const source = readFileSync(new URL('../src/components/home/useExploreProjectSearch.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, Set,
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    require(name) {
      if (name === 'react') return react;
      if (name.endsWith('/AuthContext')) return { useAuth: () => auth };
      if (name.endsWith('/ProfileDataContext')) return { useProfileData: () => profile };
      if (name.endsWith('/ServicesContext')) return { useServices: () => ({ discovery }) };
      if (name === './exploreProjectSearch') return { matchesExploreProject };
      throw new Error(`Unexpected import ${name}`);
    },
  });
  let projects = [view('first', 'Local title'), view('second', 'Other title')];
  let query = '';
  let enabled = true;
  return {
    auth, profile, discovery, requests, timers,
    setProjects(value) { projects = value; },
    setQuery(value) { query = value; },
    setEnabled(value) { enabled = value; },
    render() { cursor = 0; return exports.useExploreProjectSearch(projects, query, enabled); },
    flushEffects() { const current = effects; effects = []; current.forEach(effect => effect()); },
    runTimers() { const current = Array.from(timers); timers.clear(); current.forEach(([, timer]) => timer.callback()); },
  };
}
const ids = result => Array.from(result.projects, item => item.project.id);
function start(h, query) { h.setQuery(query); const result = h.render(); h.flushEffects(); h.runTimers(); return result; }

test('prototype services retain immediate complete-record search, and disabled search leaves the feed intact', () => {
  const h = harness(false);
  h.setProjects([view('first', 'Local title', 'Complete description contains distantword'), view('second')]);
  h.setQuery('distantword');
  assert.deepEqual(ids(h.render()), ['first']);
  assert.equal(h.render().pending, false);
  h.setEnabled(false);
  assert.deepEqual(ids(h.render()), ['first', 'second']);
  h.flushEffects(); h.runTimers();
  assert.equal(h.requests.length, 0);
});

test('remote matching debounces by 150ms, returns only supplied feed rows, and preserves their order', async () => {
  const h = harness();
  h.setQuery('a'); h.render(); h.flushEffects();
  assert.equal(h.requests.length, 0);
  assert.deepEqual(Array.from(h.timers.values(), timer => timer.delay), [150]);
  h.setQuery('ab'); const pending = h.render(); h.flushEffects();
  assert.equal(h.timers.size, 1);
  assert.equal(pending.pending, true);
  h.runTimers();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].query, 'ab');
  h.requests[0].resolve(['outside', 'second', 'first']); await settle();
  assert.deepEqual(ids(h.render()), ['first', 'second']);
  assert.equal(h.render().pending, false);
});

test('large loaded feeds match sequential batches of at most 200 IDs without changing card order', async () => {
  const h = harness();
  h.setProjects(Array.from({ length: 401 }, (_, index) => view(`p${index}`)));
  start(h, 'query');
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].ids.length, 200);
  h.requests[0].resolve(['p4', 'p0']); await settle();
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].ids.length, 200);
  h.requests[1].resolve(['p399', 'p200']); await settle();
  assert.equal(h.requests.length, 3);
  assert.deepEqual(h.requests[2].ids, ['p400']);
  h.requests[2].resolve(['p400']); await settle();
  assert.deepEqual(ids(h.render()), ['p0', 'p4', 'p200', 'p399', 'p400']);
});

test('query ABA and render-before-cleanup never publish an old matching response', async () => {
  const h = harness();
  start(h, 'A');
  start(h, 'B');
  h.setQuery('A');
  assert.deepEqual(ids(h.render()), []);
  h.requests[0].resolve(['first']); h.requests[1].resolve(['first']); await settle();
  assert.deepEqual(ids(h.render()), []);
  assert.equal(h.render().pending, true);
  h.flushEffects(); h.runTimers();
  h.requests[2].resolve(['second']); await settle();
  assert.deepEqual(ids(h.render()), ['second']);
});

test('account, login session, scope and project-list changes each invalidate pending responses immediately', async () => {
  for (const change of [
    h => { h.auth.user = { id: 'different' }; },
    h => { h.auth.loginSession = {}; },
    h => { h.profile.scope = {}; },
    h => h.setProjects([view('first', 'Changed'), view('third')]),
  ]) {
    const h = harness(); start(h, 'query');
    change(h); h.render();
    h.requests[0].resolve(['first']); await settle();
    assert.deepEqual(ids(h.render()), []);
    assert.equal(h.render().pending, true);
    h.flushEffects(); h.runTimers();
    h.requests[1].resolve([]); await settle();
    assert.equal(h.render().pending, false);
  }
});

test('remote errors stay visible without a partial local fallback, and retry starts a new matching request', async () => {
  const h = harness(); start(h, 'Local title');
  h.requests[0].reject(new Error('RPC missing')); await settle();
  const failed = h.render();
  assert.deepEqual(ids(failed), []);
  assert.equal(failed.pending, false);
  assert.match(failed.error, /unavailable/);
  failed.retry(); h.render(); h.flushEffects(); h.runTimers();
  assert.equal(h.requests.length, 2);
  h.requests[1].resolve(['first']); await settle();
  assert.deepEqual(ids(h.render()), ['first']);
  assert.equal(h.render().error, null);
});

test('clearing or disabling search restores loaded cards and prevents late matching results', async () => {
  for (const clear of [h => h.setQuery(''), h => h.setEnabled(false)]) {
    const h = harness(); start(h, 'query');
    clear(h); assert.deepEqual(ids(h.render()), ['first', 'second']);
    h.requests[0].resolve(['first']); await settle();
    assert.deepEqual(ids(h.render()), ['first', 'second']);
    h.flushEffects(); h.runTimers();
    assert.equal(h.requests.length, 1);
  }
});
