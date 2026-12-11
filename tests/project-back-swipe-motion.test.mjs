import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function harness({ main = false, eligible = true, previous = true, reduced = false, animated = true, frozenScroll = 1094,
  onInterrupt, onReveal } = {}) {
  const animations = [], placeholders = [], timers = new Map(), documentRoot = { dataset: {} };
  let interrupted = 0, prepared = 0, restored = 0, revealed = 0, finished = 0, timerId = 0;
  class Element {
    constructor() {
      this.isConnected = true; this.inert = false; this.scrollTop = 3; this.scrollLeft = 2;
      this.attrs = new Map(); this.properties = new Map(); this.parentElement = null; this.children = []; this.position = 'static';
      this.style = { setProperty: (key, value, priority = '') => this.properties.set(key, { value, priority }),
        getPropertyValue: key => this.properties.get(key)?.value ?? '',
        getPropertyPriority: key => this.properties.get(key)?.priority ?? '', removeProperty: key => this.properties.delete(key) };
      this.animate = animated ? (frames, options) => {
        let resolve, reject;
        const animation = { frames, options, canceled: 0, finished: new Promise((yes, no) => { resolve = yes; reject = no; }),
          finish: () => resolve(), cancel() { this.canceled++; reject(Error('Canceled')); } };
        animations.push(animation); return animation;
      } : undefined;
    }
    getAttribute(key) { return this.attrs.get(key) ?? null; }
    setAttribute(key, value) { this.attrs.set(key, value); }
    removeAttribute(key) { this.attrs.delete(key); }
    getBoundingClientRect() { return { top: -240, width: 420, height: 3000 }; }
    before(element) { placeholders.push(element); }
    remove() { this.removed = true; }
    closest(selector) {
      if (selector === '.screen-exit, [inert], [aria-hidden="true"]') return this.inactive ? this : null;
      return null;
    }
  }
  const foreground = new Element(), underlay = new Element(), surface = new Element();
  const flowContent = new Element(), fixedControl = new Element(), absoluteControl = new Element();
  flowContent.position = 'relative'; fixedControl.position = 'fixed'; absoluteControl.position = 'absolute';
  foreground.children = [fixedControl, flowContent, absoluteControl];
  underlay.scrollTop = 37; underlay.scrollLeft = 9; underlay.hidden = true;
  underlay.setAttribute('aria-hidden', 'true');
  foreground.parentElement = { querySelector: () => previous ? underlay : null };
  surface.closest = selector => selector === '.app-screen-layer[data-mobile-back-underlay]' ? main && eligible ? foreground : null
    : selector === '[data-mobile-project-view]' ? !main && eligible ? foreground : null : null;
  const window = { innerWidth: 420, visualViewport: { offsetTop: 0 },
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, delay }); return id; }, clearTimeout: id => timers.delete(id) };
  const document = { documentElement: documentRoot, createElement: () => new Element() };
  const interrupt = () => { interrupted++; onInterrupt?.({ foreground, underlay, surface }); };
  const api = sourceModule('src/components/media/projectBackSwipeMotion.ts', {
    '../../presentation/motion/motion': { interruptNavigationMotion: interrupt,
      motionMs: scale => reduced ? 0 : scale === 'slow' ? 260 : 180, motionEase: () => 'linear' },
    '../../presentation/mobile/pullDismissMotion': {
      preparePullSurface() { prepared++; interrupt(); foreground.scrollTop = frozenScroll; return { surface: foreground, restore: () => { restored++; foreground.scrollTop = 0; } }; },
      revealPullUnderlay() { revealed++; documentRoot.dataset.mobilePullDismiss = 'tracking'; onReveal?.({ foreground, underlay, surface }); },
      finishPullDismiss() { finished++; delete documentRoot.dataset.mobilePullDismiss; },
    },
  }, { document, window, HTMLElement: Element, getComputedStyle: node => ({ position: node.position }) });
  return { ...api, foreground, underlay, surface, flowContent, fixedControl, absoluteControl, documentRoot, placeholders, animations, timers,
    create(getter = !main && previous ? () => ({ element: underlay, x: 11, y: 640 }) : undefined) {
      return api.createProjectBackSwipeMotion(surface, getter);
    },
    tick() { for (const [id, timer] of [...timers]) { timers.delete(id); timer.fn(); } },
    get interrupted() { return interrupted; }, get prepared() { return prepared; }, get restored() { return restored; },
    get revealed() { return revealed; }, get finished() { return finished; },
  };
}
const flush = async () => { for (let index = 0; index < 4; index++) await Promise.resolve(); };

test('a missing genuine predecessor leaves the reader and document entirely untouched', () => {
  for (const options of [{ main: true, previous: false }, { main: false, previous: false }, { main: true, eligible: false }]) {
    const h = harness(options);
    assert.equal(h.create(), null);
    assert.equal(h.interrupted, 0); assert.equal(h.prepared, 0); assert.equal(h.revealed, 0);
    assert.equal(h.foreground.attrs.size, 0); assert.deepEqual(h.documentRoot.dataset, {});
  }
  const h = harness(); h.underlay.isConnected = false;
  assert.equal(h.create(), null); assert.equal(h.interrupted, 0);
});

test('a main reader uses its existing retained frame and bounds compositor movement to the viewport', () => {
  const h = harness({ main: true }); const motion = h.create();
  assert.ok(motion); assert.equal(h.prepared, 1); assert.equal(h.interrupted, 1); assert.equal(h.revealed, 1);
  assert.equal(h.foreground.getAttribute('data-reader-back-swipe'), '');
  assert.equal(h.foreground.getAttribute('data-reader-back-swipe-local'), null);
  assert.equal(h.underlay.inert, true); assert.equal(h.underlay.getAttribute('aria-hidden'), 'true');
  for (const [offset, expected] of [[85, '85px'], [-9, '0px'], [900, '420px'], [NaN, '0px']]) {
    motion.update(offset); assert.equal(h.foreground.style.getPropertyValue('--reader-back-swipe-offset'), expected);
  }
  motion.dispose(); motion.dispose();
  assert.equal(h.restored, 1); assert.equal(h.finished, 1); assert.equal(h.underlay.inert, false);
  assert.equal(h.foreground.getAttribute('data-reader-back-swipe'), null);
});

test('the visitor preview paints the retained catalogue at its real origin and preserves reader document geometry', () => {
  const h = harness(); const motion = h.create();
  assert.ok(motion); assert.equal(h.prepared, 0); assert.equal(h.interrupted, 1);
  assert.equal(h.foreground.getAttribute('data-reader-back-swipe-local'), '');
  assert.equal(h.foreground.scrollTop, 0);
  assert.equal(h.foreground.style.getPropertyValue('--reader-back-swipe-scroll-y'), '243px');
  assert.equal(h.placeholders.length, 1); assert.equal(h.placeholders[0].style.height, '3000px');
  assert.equal(h.underlay.getAttribute('data-reader-back-swipe-underlay'), '');
  assert.equal(h.underlay.scrollTop, 640); assert.equal(h.underlay.scrollLeft, 11);
  assert.equal(h.underlay.hidden, true); assert.equal(h.underlay.getAttribute('aria-hidden'), 'true');
  assert.equal(h.underlay.inert, true);
  motion.dispose();
  assert.equal(h.foreground.scrollTop, 3); assert.equal(h.foreground.scrollLeft, 2);
  assert.equal(h.placeholders[0].removed, true); assert.equal(h.underlay.scrollTop, 37); assert.equal(h.underlay.scrollLeft, 9);
  assert.equal(h.underlay.getAttribute('data-reader-back-swipe-underlay'), null);
  assert.equal(h.underlay.inert, false); assert.equal(h.underlay.hidden, true);
});

test('commit finishes one horizontal exit before Back and retains its presentation until navigation owns cleanup', async () => {
  const h = harness({ main: true }), motion = h.create(); let back = 0;
  motion.update(135); motion.commit(() => back++); motion.commit(() => back++);
  assert.equal(h.animations.length, 1); assert.equal(back, 0);
  assert.equal(h.documentRoot.dataset.mobilePullDismiss, 'committing');
  assert.deepEqual(Array.from(h.animations[0].frames, frame => frame.transform), ['translate3d(135px, 0, 0)', 'translate3d(420px, 0, 0)']);
  assert.equal(h.animations[0].options.fill, 'forwards'); assert.equal(h.animations[0].options.duration, 260);
  h.animations[0].finish(); await flush();
  assert.equal(back, 1); assert.equal(h.restored, 0); assert.equal(h.documentRoot.dataset.mobilePullDismiss, 'committing');
  h.tick(); assert.equal(h.restored, 1); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
  motion.dispose(); assert.equal(back, 1); assert.equal(h.restored, 1);
});

test('a canceled drag settles back and restores only its own styles and prior inert state', async () => {
  const h = harness(); h.foreground.style.setProperty('--reader-back-swipe-offset', '11px', 'important');
  h.foreground.setAttribute('data-reader-back-swipe', 'prior'); h.underlay.inert = true;
  const motion = h.create(); motion.update(39); motion.cancel();
  assert.equal(h.animations.length, 1); assert.equal(h.animations[0].frames.at(-1).transform, 'translate3d(0px, 0, 0)');
  assert.equal(h.placeholders[0].removed, undefined);
  h.animations[0].finish(); await flush();
  assert.equal(h.foreground.style.getPropertyValue('--reader-back-swipe-offset'), '11px');
  assert.equal(h.foreground.style.getPropertyPriority('--reader-back-swipe-offset'), 'important');
  assert.equal(h.foreground.getAttribute('data-reader-back-swipe'), 'prior');
  assert.equal(h.underlay.inert, true); assert.equal(h.placeholders[0].removed, true);
  assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
});

test('superseded completion cannot navigate or clear a newly tracking swipe', async () => {
  const h = harness({ main: true }); let back = 0;
  const first = h.create(); first.update(80); first.commit(() => back++);
  const oldAnimation = h.animations[0]; const second = h.create(); second.update(32);
  oldAnimation.finish(); await flush();
  assert.equal(back, 0); assert.equal(h.documentRoot.dataset.mobilePullDismiss, 'tracking');
  assert.equal(h.foreground.style.getPropertyValue('--reader-back-swipe-offset'), '32px');
  first.dispose(); assert.equal(h.documentRoot.dataset.mobilePullDismiss, 'tracking');
  second.dispose(); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
});

test('mode cleanup and stale scope cancel both the animation and pending navigation', async () => {
  for (const stale of [false, true]) {
    const h = harness(); let back = 0, current = true;
    const motion = h.create(); motion.update(75); motion.commit(() => back++, () => current);
    if (stale) current = false; else motion.dispose();
    h.animations[0].finish(); await flush();
    assert.equal(back, 0); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
    assert.equal(h.placeholders[0].removed, true); assert.equal(h.underlay.inert, false);
    assert.equal(h.timers.size, 0);
  }
});

test('reduced motion and unavailable animation finish without a delayed or duplicate Back', () => {
  for (const options of [{ reduced: true }, { animated: false }]) {
    const h = harness(options); let back = 0;
    const motion = h.create(); motion.update(100); motion.commit(() => back++); motion.commit(() => back++);
    assert.equal(back, 1); assert.equal(h.animations.length, 0); motion.dispose();
    assert.equal(h.timers.size, 0); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
    const cancel = h.create(); cancel.update(20); cancel.cancel();
    assert.equal(h.placeholders.at(-1).removed, true); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
  }
});

test('an unrelated existing pull keeps ownership and blocked-navigation recovery cannot disturb an exited screen', async () => {
  const h = harness(); h.documentRoot.dataset.mobilePullDismiss = 'tracking';
  assert.equal(h.create(), null); assert.equal(h.interrupted, 0);
  delete h.documentRoot.dataset.mobilePullDismiss;
  const motion = h.create(); motion.update(120); motion.commit(() => undefined);
  h.animations[0].finish(); await flush(); h.foreground.inactive = true; h.tick();
  assert.equal(h.documentRoot.dataset.mobilePullDismiss, 'committing');
  assert.equal(h.placeholders[0].removed, undefined);
  motion.dispose(); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
});

test('tracking and canceling a swipe leave the reader chrome hidden state untouched', async () => {
  const h = harness({ main: true });
  h.foreground.setAttribute('data-project-reading', ''); h.foreground.setAttribute('data-project-reading-persistent', '');
  const motion = h.create(); motion.update(60); motion.cancel();
  h.animations[0].finish(); await flush();
  assert.equal(h.foreground.getAttribute('data-project-reading'), '');
  assert.equal(h.foreground.getAttribute('data-project-reading-persistent'), '');
  assert.equal(h.foreground.getAttribute('data-reader-back-swipe'), null);
});

test('deep reader artwork is offset independently of fixed controls and its prior marker ownership is restored', async () => {
  for (const main of [true, false]) {
    const h = harness({ main, frozenScroll: 1094 });
    h.foreground.style.setProperty('--reader-back-swipe-scroll-y', '7px', 'important');
    h.flowContent.setAttribute('data-reader-back-swipe-content', 'previous');
    h.fixedControl.style.setProperty('transform', 'none');
    const nestedFixed = new h.fixedControl.constructor(); nestedFixed.position = 'fixed'; h.flowContent.children.push(nestedFixed);
    const motion = h.create();
    assert.equal(h.foreground.scrollTop, 0, 'The transformed viewport never scrolls fixed Back/counter controls away');
    assert.equal(h.foreground.style.getPropertyValue('--reader-back-swipe-scroll-y'), main ? '1094px' : '243px');
    assert.equal(h.flowContent.getAttribute('data-reader-back-swipe-content'), '');
    for (const control of [h.fixedControl, h.absoluteControl, nestedFixed]) {
      assert.equal(control.getAttribute('data-reader-back-swipe-content'), null);
      assert.equal(control.style.getPropertyValue('--reader-back-swipe-scroll-y'), '');
    }
    assert.equal(h.fixedControl.style.getPropertyValue('transform'), 'none', 'No nested fixed containing block is introduced on controls');
    motion.update(100); motion.cancel(); h.animations[0].finish(); await flush();
    assert.equal(h.foreground.style.getPropertyValue('--reader-back-swipe-scroll-y'), '7px');
    assert.equal(h.foreground.style.getPropertyPriority('--reader-back-swipe-scroll-y'), 'important');
    assert.equal(h.flowContent.getAttribute('data-reader-back-swipe-content'), 'previous');
    assert.equal(h.fixedControl.style.getPropertyValue('transform'), 'none');
    assert.equal(h.foreground.scrollTop, main ? 0 : 3);
  }
});

test('visitor authority revocation or replacement cannot update, commit or finish a stale screen', async () => {
  for (const stage of ['update', 'commit', 'completion']) {
    for (const revoke of ['origin', 'element', 'position', 'root', 'surface', 'foreground', 'underlay']) {
      const h = harness(); let back = 0;
      let origin = { element: h.underlay, x: 11, y: 640 };
      const motion = h.create(() => origin); motion.update(90);
      if (stage === 'completion') motion.commit(() => back++);
      if (revoke === 'origin') origin = null;
      if (revoke === 'element') origin = { ...origin, element: new h.underlay.constructor() };
      if (revoke === 'position') origin = { ...origin, y: 641 };
      if (revoke === 'root') h.surface.closest = () => new h.foreground.constructor();
      if (revoke === 'surface') h.surface.isConnected = false;
      if (revoke === 'foreground') h.foreground.isConnected = false;
      if (revoke === 'underlay') h.underlay.isConnected = false;
      if (stage === 'update') motion.update(120);
      if (stage === 'commit') motion.commit(() => back++);
      if (stage === 'completion') { h.animations[0].finish(); await flush(); }
      motion.commit(() => back++);
      assert.equal(back, 0, `${stage}/${revoke} cannot navigate a replacement account or origin`);
      assert.equal(h.foreground.getAttribute('data-reader-back-swipe'), null);
      assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
      assert.equal(h.underlay.inert, false); assert.equal(h.placeholders[0].removed, true);
      assert.equal(h.timers.size, 0);
    }
  }
});

test('the main reader must retain the same eligible frame and exact predecessor through commit', async () => {
  for (const stage of ['update', 'commit', 'completion']) {
    for (const revoke of ['eligibility', 'sibling', 'foreground', 'underlay']) {
      const h = harness({ main: true }); let back = 0;
      const motion = h.create(); motion.update(90);
      if (stage === 'completion') motion.commit(() => back++);
      if (revoke === 'eligibility') h.surface.closest = () => null;
      if (revoke === 'sibling') h.foreground.parentElement.querySelector = () => new h.underlay.constructor();
      if (revoke === 'foreground') h.foreground.isConnected = false;
      if (revoke === 'underlay') h.underlay.isConnected = false;
      if (stage === 'update') motion.update(120);
      if (stage === 'commit') motion.commit(() => back++);
      if (stage === 'completion') { h.animations[0].finish(); await flush(); }
      assert.equal(back, 0, `${stage}/${revoke}`);
      assert.equal(h.restored, 1); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
      assert.equal(h.timers.size, 0);
    }
  }
});

test('synchronous navigation interruption or underlay reveal cannot expose an obsolete reader', () => {
  const local = harness({ onInterrupt: ({ surface }) => { surface.isConnected = false; } });
  assert.equal(local.create(), null);
  assert.equal(local.placeholders.length, 0); assert.equal(local.revealed, 0);
  assert.equal(local.foreground.attrs.size, 0); assert.deepEqual(local.documentRoot.dataset, {});

  const main = harness({ main: true, onInterrupt: ({ underlay }) => { underlay.isConnected = false; } });
  assert.equal(main.create(), null); assert.equal(main.restored, 1); assert.equal(main.revealed, 0);
  assert.equal(main.foreground.attrs.size, 0); assert.deepEqual(main.documentRoot.dataset, {});

  const revealed = harness({ onReveal: ({ surface }) => { surface.isConnected = false; } });
  assert.equal(revealed.create(), null); assert.equal(revealed.placeholders[0].removed, true);
  assert.equal(revealed.foreground.attrs.size, 0); assert.equal(revealed.underlay.inert, false);
  assert.deepEqual(revealed.documentRoot.dataset, {});
});

test('post-Back blocked-navigation cleanup remains available when the trusted visitor origin becomes busy', async () => {
  const h = harness(); let origin = { element: h.underlay, x: 11, y: 640 }, back = 0;
  const motion = h.create(() => origin); motion.update(120);
  motion.commit(() => { back++; origin = null; });
  h.animations[0].finish(); await flush();
  assert.equal(back, 1); assert.equal(h.timers.size, 1);
  h.tick(); assert.equal(h.placeholders[0].removed, true); assert.equal(h.documentRoot.dataset.mobilePullDismiss, undefined);
});
