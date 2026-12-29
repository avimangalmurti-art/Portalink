import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function fixture() {
  const slots = [], effects = [];
  let cursor = 0, dirty = false, projectId = 'a', active = true, state;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const react = {
    useState(initial) {
      const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, update => {
        const next = typeof update === 'function' ? update(slots[i].value) : update;
        if (!Object.is(next, slots[i].value)) { slots[i].value = next; dirty = true; }
      }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(callback, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { deps, callback };
      return slots[i].callback;
    },
    useLayoutEffect(callback, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(callback); }
    },
  };
  const { useProjectDetailsTabs } = sourceModule('src/components/media/useProjectDetailsTabs.ts', { react });
  const render = () => {
    for (let count = 0; count < 12; count++) {
      cursor = 0; dirty = false; state = useProjectDetailsTabs(projectId, active);
      effects.splice(0).forEach(callback => callback());
      if (!dirty) return state;
    }
    assert.fail('Project details state must settle');
  };
  return { render, project(next) { projectId = next; return render(); }, active(next) { active = next; return render(); } };
}

test('a project starts on About at the top and retains its chosen tab and independent positions while its panel is closed', () => {
  const h = fixture(); let state = h.render();
  assert.equal(state.tab, 'about'); assert.equal(state.positions.current.about, 0); assert.equal(state.positions.current.comments, 0);
  state.positions.current.about = 120; state.select('comments'); state = h.render(); state.positions.current.comments = 850;
  for (let i = 0; i < 8; i++) {
    state = h.render();
    assert.equal(state.tab, 'comments'); assert.equal(state.positions.current.about, 120); assert.equal(state.positions.current.comments, 850);
  }
  state.select('about'); state = h.render();
  assert.equal(state.tab, 'about'); assert.equal(state.positions.current.comments, 850);
});

test('changing projects resets the selected tab and both positions without reviving another project on return', () => {
  const h = fixture(); let state = h.render();
  state.select('comments'); state = h.render(); state.positions.current.about = 55; state.positions.current.comments = 700;
  state = h.project('b');
  assert.equal(state.tab, 'about'); assert.equal(state.positions.current.about, 0); assert.equal(state.positions.current.comments, 0);
  state.select('comments'); state = h.render(); state.positions.current.comments = 400;
  state = h.project('a');
  assert.equal(state.tab, 'about'); assert.equal(state.positions.current.about, 0); assert.equal(state.positions.current.comments, 0);
});

test('a retained inactive screen resets About and positions, ignores inactive selection, and returns at the top', () => {
  const h = fixture(); let state = h.render();
  state.select('comments'); state = h.render(); state.positions.current.about = 200; state.positions.current.comments = 1600;
  state = h.active(false);
  assert.equal(state.tab, 'about'); assert.equal(state.positions.current.about, 0); assert.equal(state.positions.current.comments, 0);
  state.select('comments'); state = h.render(); assert.equal(state.tab, 'about');
  state = h.active(true);
  assert.equal(state.tab, 'about'); assert.equal(state.positions.current.about, 0); assert.equal(state.positions.current.comments, 0);
});

test('handled posts persist across panel renders and retained inactivity, then reset for another project', () => {
  const h = fixture(); let state = h.render();
  assert.equal(state.handledPost.current, null); state.handledPost.current = 7;
  state = h.render(); assert.equal(state.handledPost.current, 7);
  state = h.active(false); assert.equal(state.handledPost.current, 7);
  state = h.active(true); assert.equal(state.handledPost.current, 7);
  state = h.project('b'); assert.equal(state.handledPost.current, null);
  state = h.project('a'); assert.equal(state.handledPost.current, null);
});
