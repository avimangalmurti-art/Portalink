import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function fixture({ mobile = false, reduced = false, surfaceTop = 64, headerBottom = null } = {}) {
  const attributes = new Map(), scrolls = [], animations = [];
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const state = { reduced };
  const host = { overflow: mobile ? 'visible' : 'auto', scrollTop: 100, scrollLeft: 0, clientHeight: 700, scrollHeight: 1500 };
  const document = { documentElement: { scrollHeight: 3000 } };
  const window = { innerWidth: 1000, innerHeight: 800, scrollY: 100,
    scrollTo(options) { scrolls.push(options); this.scrollY = options.top; } };
  let pages = [];
  const surface = {
    isConnected: true, parentElement: null,
    getBoundingClientRect: () => box(0, surfaceTop, 1000, mobile ? 3000 : 700),
    contains: node => node === surface || node === host || pages.includes(node),
    querySelectorAll: () => pages,
    closest: selector => selector === '[data-project-work-column]' && headerBottom !== null
      ? { querySelector: () => ({ getBoundingClientRect: () => ({ bottom: headerBottom }) }) }
      : mobile && selector.includes('[data-mobile-') ? { querySelector: () => null } : null,
    getAttribute: key => attributes.get(key) ?? null,
  };
  host.parentElement = surface;
  const page = (attachment, number, left, top, width = 400, height = 500, part = attachment) => {
    const record = { left, top, width, height };
    const node = { isConnected: true, parentElement: host, dataset: { reachAttachment: attachment, projectPageNumber: String(number) },
      closest: selector => selector === '[data-project-reading-part]' ? { dataset: { projectReadingPart: part } }
        : selector === '[data-project-page-number][data-project-page-total]' ? node : null,
      getBoundingClientRect: () => box(record.left, 64 + record.top - (mobile ? window.scrollY : host.scrollTop), record.width, record.height),
      animate(frames, options) { const entry = { node, frames, options, cancellations: 0, cancel() { this.cancellations++; } }; animations.push(entry); return entry; },
    };
    return { node, record };
  };
  const a = page('pdf-a', 1, 0, 0), b = page('pdf-b', 1, 500, 0);
  pages = [a.node, b.node];
  const api = sourceModule('src/components/media/inAppPageGridAnchor.ts', {
    './projectPageScroll': { projectPageSelector: '[data-project-page-number][data-project-page-total]' },
    '../../presentation/motion/motion': { motionMs: () => 120, motionEase: () => 'ease', reducedMotion: () => state.reduced },
  }, { window, document, getComputedStyle: element => ({ overflowY: element.overflow ?? 'visible', getPropertyValue: () => '0' }) });
  return { ...api, surface, host, window, document, state, a, b, page, attributes, scrolls, animations,
    replace(next) { pages = next; },
  };
}

test('a reflow restores a point inside the same nested-scroll page, including remounted pages with repeated numbers', () => {
  const h = fixture();
  const snapshot = h.captureInAppGridSnapshot(h.surface, { x: 600, y: 200 });
  assert.equal(snapshot.anchor.attachmentId, 'pdf-b'); assert.equal(snapshot.anchor.pageNumber, 1);
  assert.equal(snapshot.anchor.partId, 'pdf-b');
  h.b.node.isConnected = false;
  const replacement = h.page('pdf-b', 1, 450, 900, 450, 900);
  h.replace([h.a.node, replacement.node]);
  const before = replacement.node.getBoundingClientRect();
  const expected = h.host.scrollTop + before.top + before.height * snapshot.anchor.fraction.y - snapshot.anchor.point.y;
  assert.equal(h.restoreInAppGridAnchor(snapshot.anchor), true);
  assert.equal(h.host.scrollTop, expected);
  assert.equal(h.scrolls.length, 0, 'A desktop page must move its own scroller');
});

test('mobile anchoring scrolls the document and disconnected or missing pages do nothing', () => {
  const h = fixture({ mobile: true });
  const snapshot = h.captureInAppGridSnapshot(h.surface, { x: 100, y: 200 });
  h.a.record.top = 700;
  assert.equal(h.restoreInAppGridAnchor(snapshot.anchor), true);
  assert.equal(h.window.scrollY, 800);
  h.a.node.isConnected = false; h.replace([h.b.node]);
  assert.equal(h.restoreInAppGridAnchor(snapshot.anchor), false);
  h.surface.isConnected = false; assert.equal(h.captureInAppGridSnapshot(h.surface), null);
});

test('passive resize retains a pinned visible page even when an earlier page shares equal coverage', () => {
  const h = fixture();
  assert.equal(h.captureInAppGridSnapshot(h.surface).anchor.attachmentId, 'pdf-a');
  h.attributes.set('data-in-app-anchor-page', '1');
  h.attributes.set('data-in-app-anchor-attachment', 'pdf-b');
  h.attributes.set('data-in-app-anchor-part', 'pdf-b');
  assert.equal(h.captureInAppGridSnapshot(h.surface).anchor.attachmentId, 'pdf-b');
  h.b.record.top = 1500;
  assert.equal(h.captureInAppGridSnapshot(h.surface).anchor.attachmentId, 'pdf-a', 'A pin cannot select an offscreen page');
});

test('reading-end anchoring follows the last visible page while explicit pins and focal points retain priority', () => {
  for (const mobile of [false, true]) {
    const h = fixture({ mobile });
    if (mobile) h.window.scrollY = h.document.documentElement.scrollHeight - h.window.innerHeight;
    else h.host.scrollTop = h.host.scrollHeight - h.host.clientHeight;
    h.a.record.top = h.b.record.top = mobile ? h.window.scrollY : h.host.scrollTop;
    h.a.record.height = 650; h.b.record.height = 200;
    const bottom = h.captureInAppGridSnapshot(h.surface);
    assert.equal(bottom.anchor.attachmentId, 'pdf-b', 'A shorter final page stays current at the reading end');
    h.attributes.set('data-in-app-anchor-page', '1');
    h.attributes.set('data-in-app-anchor-attachment', 'pdf-a');
    h.attributes.set('data-in-app-anchor-part', 'pdf-a');
    assert.equal(h.captureInAppGridSnapshot(h.surface).anchor.attachmentId, 'pdf-a', 'An explicit visible pin takes priority');
    assert.equal(h.captureInAppGridSnapshot(h.surface, { x: 600, y: 120 }).anchor.attachmentId, 'pdf-b', 'Gesture focus takes priority over the pin');
    assert.equal(h.captureInAppGridSnapshot(h.surface, { x: 100, y: 120 }).anchor.attachmentId, 'pdf-a', 'Gesture focus can choose an earlier page at the reading end');
  }
});

test('an activated shorter PDF tile overrides the larger overview page and retains its in-page reading point', () => {
  const h = fixture();
  h.a.node.dataset.projectPageNumber = '79'; h.b.node.dataset.projectPageNumber = '80';
  h.a.record.height = 650; h.b.record.height = 200;
  assert.equal(h.captureInAppGridSnapshot(h.surface).anchor.pageNumber, 79);
  for (const point of [{ x: 600, y: 120 }, undefined]) {
    const activated = h.captureActivatedInAppGridSnapshot(h.surface, h.b.node, point);
    assert.equal(activated.anchor.pageNumber, 80);
    const beforeY = activated.anchor.point.y;
    h.b.record.top += 500;
    h.restoreInAppGridAnchor(activated.anchor);
    const restored = h.b.node.getBoundingClientRect();
    assert.equal(restored.top + activated.anchor.fraction.y * restored.height, beforeY);
  }
  assert.equal(h.captureActivatedInAppGridSnapshot(h.surface, { closest: () => null }), null);
});

test('a shorter viewport clamps the retained content point inside the new visible reading area', () => {
  const h = fixture();
  const snapshot = h.captureInAppGridSnapshot(h.surface, { x: 100, y: 450 });
  h.window.innerHeight = 260;
  h.restoreInAppGridAnchor(snapshot.anchor);
  const rect = h.a.node.getBoundingClientRect();
  const contentY = rect.top + rect.height * snapshot.anchor.fraction.y;
  assert.equal(contentY, 236);
});

test('desktop header underlap cannot anchor content hidden behind the reading bar', () => {
  const h = fixture({ surfaceTop: 0, headerBottom: 64 });
  const snapshot = h.captureInAppGridSnapshot(h.surface);
  assert.equal(snapshot.anchor.point.y, 64);
});

test('FLIP changes only page paint, honors the shared reduced-motion policy and remains cancellable', () => {
  const h = fixture();
  const snapshot = h.captureInAppGridSnapshot(h.surface);
  h.a.record.width = 250; h.a.record.top = 80;
  const stop = h.animateInAppGridChange(snapshot);
  assert.equal(h.animations.length, 1); assert.match(h.animations[0].frames[0].transform, /scale\(1.6, 1\)/);
  stop(); assert.equal(h.animations[0].cancellations, 1);
  h.state.reduced = true;
  h.animateInAppGridChange(snapshot);
  assert.equal(h.animations.length, 1, 'Shared native/class reduced-motion state disables WAAPI motion');
});
