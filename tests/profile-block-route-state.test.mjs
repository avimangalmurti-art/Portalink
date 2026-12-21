import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const { ProfileServiceError } = sourceModule('src/types/profile.ts');
const { RouteError, routeErrorKind } = sourceModule('src/components/ui/RouteError.tsx', {
  react: React,
  'lucide-react': { ChevronLeftIcon: () => React.createElement('svg', { 'aria-hidden': true }) },
  './InterfaceIcon': { InterfaceIcon: ({ icon: Icon }) => React.createElement(Icon) },
  './route-error.css': {},
});

function buttons(element) {
  if (!React.isValidElement(element)) return [];
  return [
    ...(element.type === 'button' ? [element] : []),
    ...React.Children.toArray(element.props.children).flatMap(buttons),
  ];
}

test('a confirmed block followed by the service refusal renders a truthful blocked outcome with recovery guidance', () => {
  const refusal = new ProfileServiceError('blocked', 'You blocked this creator. Unblock them in Messages → Blocked people to view their work.');
  const kind = routeErrorKind(refusal.message);
  assert.equal(kind, 'blocked');
  const html = renderToStaticMarkup(React.createElement(RouteError, { kind, onBack() {}, onHome() {} }));
  assert.match(html, /data-error-kind="blocked"/);
  assert.match(html, /Creator blocked/);
  assert.match(html, /hidden from your signed-in views/);
  assert.match(html, /Messages → Blocked people/);
  assert.match(html, /role="alert"/);
  assert.match(html, /route-error-card/);
  assert.equal((html.match(/<button/g) ?? []).length, 2);
  assert.doesNotMatch(html, /Connection unavailable|This page could not be loaded|Try again/);
});

test('the blocked outcome retains working Back and Home exits rather than reopening blocked content', () => {
  let back = 0, home = 0;
  const tree = RouteError({ kind: 'blocked', onBack: () => back++, onHome: () => home++ });
  const actions = buttons(tree);
  assert.equal(actions.length, 2);
  assert.equal(actions[0].props['aria-label'], 'Back');
  assert.equal(actions[1].props.children, 'Go to Home');
  actions[0].props.onClick(); actions[1].props.onClick();
  assert.equal(back, 1); assert.equal(home, 1);
});

test('ordinary classified failures keep their existing distinctions and arbitrary blocked requests remain network failures', () => {
  for (const [message, expected] of [
    ['Link expired', 'expired'], ['Access denied', 'no-access'], ['Forbidden', 'no-access'],
    ['That creator profile could not be found.', 'not-found'], ['not found', 'not-found'],
    ['fetch failed', 'network'], ['Request blocked by the network', 'network'],
    ['This destination is blocked', 'network'], [null, 'network'], [undefined, 'network'],
  ]) assert.equal(routeErrorKind(message), expected, String(message));
});
