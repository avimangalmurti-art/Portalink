import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

/** Execute the real destination wrapper, controlling only frames and its two child surfaces. */
function fixture(change = {}) {
  const slots = [], frames = new Map();
  const destinationNode = { inert: false };
  let cursor = 0, next = 0, effects = [], dirty = true, tree, complete = 0;
  const content = React.createElement('professional-entry', { identity: 'one-about-destination' });
  const props = { introPending: true, hidden: false, loading: false,
    onComplete() { complete++; }, landing: { ready: true, hideMedia: true, content }, ...change };
  const react = { ...React,
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useState(initial) {
      const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, update => { const value = typeof update === 'function' ? update(slots[i].value) : update;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; } }];
    },
    useLayoutEffect(effect, deps) {
      const i = cursor++, prior = slots[i];
      if (!prior || deps.some((dep, n) => !Object.is(dep, prior.deps[n]))) {
        slots[i] = { deps }; effects.push(() => { prior?.cleanup?.(); slots[i].cleanup = effect(); });
      }
    },
  };
  const { MobileAboutOpening } = sourceModule('src/components/ui/MobileAboutOpening.tsx', {
    react, './PortalinkSplashLoader': { PortalinkSplashLoader: 'landing-host' },
    './MobileAboutSplash': { MobileAboutSplash: 'hello-world-splash' },
  }, { window: { requestAnimationFrame(callback) { frames.set(++next, callback); return next; },
    cancelAnimationFrame(id) { frames.delete(id); } } });
  const render = () => {
    for (let count = 0; dirty && count < 10; count++) {
      cursor = 0; effects = []; dirty = false; tree = MobileAboutOpening(props);
      tree.props.children[0].ref.current = destinationNode;
      effects.forEach(effect => effect());
    }
    assert.equal(dirty, false, 'Destination wrapper must settle');
    return tree;
  };
  return { props, content, frames,
    get complete() { return complete; },
    get destination() { return render().props.children[0]; },
    get destinationNode() { render(); return destinationNode; },
    get landing() { return this.destination.props.children; },
    get splash() { return render().props.children[1]; },
    update(nextProps) { Object.assign(props, nextProps); dirty = true; render(); },
    paint() { render(); const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); render(); },
    dispose() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}

test('Hello World waits for the one committed About destination while its hidden controls cannot take focus', () => {
  const f = fixture();
  assert.equal(f.destination.props['data-mobile-about-destination'], '');
  assert.equal(f.destination.props['aria-hidden'], true); assert.equal(f.destinationNode.inert, true);
  assert.equal(f.landing.type, 'landing-host'); assert.equal(f.landing.props.landing.content, f.content);
  assert.equal(f.landing.props.landing.hideMedia, true); assert.equal(f.landing.props.landing.suspendFocus, true);
  assert.equal(f.landing.props.onComplete, undefined, 'The decorative landing host cannot finish the dedicated intro');
  assert.equal(f.splash.type, 'hello-world-splash'); assert.equal(f.splash.props.loading, true);
  f.paint(); assert.equal(f.splash.props.loading, true, 'One animation frame is not a committed destination paint');
  f.paint(); assert.equal(f.splash.props.loading, false);
  assert.equal(f.complete, 0); f.dispose(); assert.equal(f.frames.size, 0);
});

test('completing Hello World releases the same About child without replaying generic media or duplicating the destination', () => {
  const f = fixture(); f.paint(); f.paint();
  const host = f.landing, destinationNode = f.destinationNode;
  f.splash.props.onComplete(); assert.equal(f.complete, 1);
  f.update({ introPending: false });
  assert.equal(f.splash, false);
  assert.equal(f.destinationNode, destinationNode); assert.equal(f.destinationNode.inert, false); assert.equal(f.destination.props['aria-hidden'], undefined);
  assert.equal(f.landing.type, host.type); assert.equal(f.landing.key, host.key);
  assert.equal(f.landing.props.landing.content, f.content, 'The real About subtree retains its reconciliation position and identity');
  assert.equal(f.landing.props.landing.hideMedia, true, 'The released destination never starts a second Hello World video');
  assert.equal(f.landing.props.landing.suspendFocus, undefined); assert.equal(f.frames.size, 0);
  assert.equal(f.complete, 1); f.dispose();
});

test('external loading and destination readiness both gate the throw without creating another destination', () => {
  const f = fixture({ loading: true, landing: { ready: false, hideMedia: true, content: React.createElement('professional-entry') } });
  assert.equal(f.splash.props.loading, true); assert.equal(f.frames.size, 0);
  f.update({ landing: { ...f.props.landing, ready: true } }); f.paint(); f.paint();
  assert.equal(f.splash.props.loading, true, 'Auth revalidation still owns its readiness');
  f.update({ loading: false }); assert.equal(f.splash.props.loading, false);
  assert.equal(f.landing.props.landing.content, f.props.landing.content); assert.equal(f.complete, 0); f.dispose();
});

test('hiding, becoming unready and unmounting cancel destination paint callbacks without stale readiness or completion', () => {
  for (const change of ['hidden', 'unready', 'unmount']) {
    const f = fixture(); f.paint();
    const latePaint = [...f.frames.values()][0]; assert.equal(typeof latePaint, 'function');
    if (change === 'unmount') f.dispose();
    else if (change === 'hidden') f.update({ hidden: true });
    else f.update({ landing: { ...f.props.landing, ready: false } });
    assert.equal(f.frames.size, 0); latePaint();
    assert.equal(f.complete, 0);
    if (change !== 'unmount') {
      assert.equal(f.splash.props.loading, true); assert.equal(f.splash.props.hidden, change === 'hidden');
      f.update({ hidden: false, landing: { ...f.props.landing, ready: true } });
      f.paint(); assert.equal(f.splash.props.loading, true); f.paint(); assert.equal(f.splash.props.loading, false);
      f.dispose();
    }
  }
});

test('a later About/account form without an intro remains immediately interactive and preserves focus suspension', () => {
  const f = fixture({ introPending: false, hidden: true, landing: { ready: true, hideMedia: true, suspendFocus: true } });
  assert.equal(f.splash, false); assert.equal(f.destinationNode.inert, false);
  assert.equal(f.landing.props.hidden, true); assert.equal(f.landing.props.landing.suspendFocus, true);
  assert.equal(f.frames.size, 0); assert.equal(f.complete, 0); f.dispose();
});

test('a temporarily missing destination cannot start generic Hello World playback beneath the dedicated opening', () => {
  const f = fixture(); f.paint(); f.paint();
  const destination = f.props.landing, host = f.landing, root = f.destinationNode;
  f.update({ landing: undefined, loading: true });
  assert.equal(f.destinationNode, root); assert.equal(f.destinationNode.inert, true);
  assert.equal(f.landing.type, host.type); assert.equal(f.landing.key, host.key);
  assert.equal(f.landing.props.hidden, true); assert.equal(f.landing.props.stillOnly, true, 'No generic video node/decoder can appear during a missing-destination interval');
  assert.equal(f.landing.props.onComplete, undefined); assert.equal(f.splash.props.loading, true);
  f.update({ landing: destination, loading: false });
  assert.equal(f.landing.props.hidden, false); assert.equal(f.landing.props.stillOnly, false);
  assert.equal(f.landing.props.landing.content, f.content); assert.equal(f.splash.props.loading, true);
  f.paint(); assert.equal(f.splash.props.loading, true); f.paint(); assert.equal(f.splash.props.loading, false);
  assert.equal(f.complete, 0); f.dispose();
});
