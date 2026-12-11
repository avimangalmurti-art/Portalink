import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const { timelineScrollRange, timelineScrollProgress, timelineScrollTarget, timelinePointerProgress } = sourceModule('src/features/journey/timelineFastScrollGeometry.ts');

test('document Timeline scrolling stays between the profile top and final content, inside native limits', () => {
  const range = timelineScrollRange({ scrollTop: 600, maximum: 8000, scopeTop: -600, contentBottom: 5400, viewportTop: 180, viewportBottom: 820 });
  assert.equal(range.minimum, 0);
  assert.equal(range.maximum, 5180);
  assert.equal(timelineScrollTarget(0, range), 0, 'Returning to the beginning restores the full profile header.');
  assert.equal(timelineScrollTarget(1, range), 5180, 'The bottom stops at Timeline content, before unrelated trailing content.');
  const bounded = timelineScrollRange({ scrollTop: 600, maximum: 4600, scopeTop: -600, contentBottom: 5400, viewportTop: 180, viewportBottom: 820 });
  assert.equal(bounded.maximum, 4600);
});

test('nested scrolling honours an offset profile and the clipped reading viewport', () => {
  const range = timelineScrollRange({ scrollTop: 700, maximum: 7000, scopeTop: -100, contentBottom: 4900, viewportTop: 180, viewportBottom: 760 });
  assert.equal(range.minimum, 420);
  assert.equal(range.maximum, 4840);
  assert.equal(timelineScrollProgress(420, range), 0);
  assert.equal(timelineScrollProgress(4840, range), 1);
  assert.equal(timelineScrollTarget(0.5, range), 2630);
});

test('short or non-scrollable Timelines cannot create a fake range or divide by zero', () => {
  for (const maximum of [0, -200, 5000]) {
    const range = timelineScrollRange({ scrollTop: 0, maximum, scopeTop: 0, contentBottom: 700, viewportTop: 180, viewportBottom: 820 });
    assert.equal(range.minimum, 0);
    assert.equal(range.maximum, 0);
    assert.equal(timelineScrollProgress(120, range), 0);
    assert.equal(timelineScrollTarget(0.5, range), 0);
  }
  assert.equal(timelinePointerProgress(500, 100, 40, 40), 0);
  assert.equal(timelinePointerProgress(500, 100, 20, 40), 0);
});

test('a captured drag keeps its grip, reaches both endpoints, and clamps movement beyond the track', () => {
  const top = 200, height = 480, thumb = 40, grab = 8;
  assert.equal(timelinePointerProgress(top + grab, top, height, thumb, grab), 0);
  assert.equal(timelinePointerProgress(top + 220 + grab, top, height, thumb, grab), 0.5);
  assert.equal(timelinePointerProgress(top + height - thumb + grab, top, height, thumb, grab), 1);
  assert.equal(timelinePointerProgress(-500, top, height, thumb, grab), 0);
  assert.equal(timelinePointerProgress(5000, top, height, thumb, grab), 1);
  assert.equal(timelinePointerProgress(top + 220 + thumb / 2, top, height, thumb), 0.5);
});

test('long Timelines map continuous forward and reverse movements monotonically without losing precision', () => {
  const range = { minimum: 120, maximum: 250120 };
  let previous = -Infinity;
  for (let index = 0; index <= 1000; index++) {
    const progress = index / 1000;
    const target = timelineScrollTarget(progress, range);
    assert.ok(target >= previous);
    assert.ok(Math.abs(timelineScrollProgress(target, range) - progress) < 1e-12);
    previous = target;
  }
  assert.equal(timelineScrollTarget(-0.4, range), 120);
  assert.equal(timelineScrollTarget(1.7, range), 250120);
  assert.equal(timelineScrollProgress(-100, range), 0);
  assert.equal(timelineScrollProgress(900000, range), 1);
});
