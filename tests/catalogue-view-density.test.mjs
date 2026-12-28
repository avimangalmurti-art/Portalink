import assert from 'node:assert/strict';
import test from 'node:test';
import { hookHarness } from './helpers/hook-harness.mjs';

function setup(profile, entries = [], blocked = false) {
  const storage = new Map(entries), writes = [];
  const localStorage = {
    getItem(key) { if (blocked) throw Error('blocked'); return storage.get(key) ?? null; },
    setItem(key, value) { if (blocked) throw Error('blocked'); writes.push([key, value]); storage.set(key, value); },
  };
  const h = hookHarness(new URL('../src/features/profile/useCatalogueViewDensity.ts', import.meta.url), 'useCatalogueViewDensity', {}, {}, profile, {}, {}, { localStorage });
  return { h, storage, writes };
}

test('shared catalogue starts at five for an unset/legacy layout and never writes on entry', () => {
  for (const projectGridColumns of [undefined, 2, 0, 14, NaN]) {
    const profile = { id: 'creator', projectGridColumns };
    const { h, writes } = setup(profile);
    assert.equal(h.value.columns, 5);
    assert.deepEqual(writes, []);
    assert.equal(profile.projectGridColumns, projectGridColumns);
    h.dispose();
  }
});

test('saved in-app layouts are read, while public gestures only update a local view', () => {
  const profile = { id: 'creator', projectGridColumns: 7 };
  const { h, writes } = setup(profile);
  assert.equal(h.value.columns, 7);
  h.value.setColumns(10.3);
  assert.equal(h.value.columns, 10);
  assert.equal(profile.projectGridColumns, 7);
  assert.deepEqual(JSON.parse(writes[0][1]), { authored: 7, columns: 10 });
  h.value.setColumns(-20); assert.equal(h.value.columns, 3);
  h.value.setColumns(50); assert.equal(h.value.columns, 13);
  h.value.setColumns(NaN); assert.equal(writes.length, 3);
  h.dispose();
});

test('a later saved in-app edit supersedes an older local zoom and profiles cannot share state', () => {
  const entry = ['portalink.catalogue-zoom:web:creator', JSON.stringify({ authored: 7, columns: 11 })];
  const { h, writes } = setup({ id: 'creator', projectGridColumns: 7 }, [entry]);
  assert.equal(h.value.columns, 11);
  h.options({ id: 'creator', projectGridColumns: 6 });
  assert.equal(h.value.columns, 6);
  assert.equal(writes.length, 0);
  h.options({ id: 'different', projectGridColumns: 4 });
  assert.equal(h.value.columns, 4);
  h.value.setColumns(8);
  assert.equal(writes[0][0], 'portalink.catalogue-zoom:web:different');
  h.options({ id: 'creator', projectGridColumns: 7 });
  assert.equal(h.value.columns, 11);
  h.dispose();
});

test('storage denial and corrupt entries do not disable view-only zoom', () => {
  for (const [entries, blocked] of [[[], true], [[['portalink.catalogue-zoom:web:creator', '{broken']], false]]) {
    const { h } = setup({ id: 'creator', projectGridColumns: 5 }, entries, blocked);
    assert.equal(h.value.columns, 5);
    h.value.setColumns(9); assert.equal(h.value.columns, 9);
    h.dispose();
  }
});
