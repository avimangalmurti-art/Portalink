import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';

const a = { id: 'a', participant: { id: 'alice' }, status: 'active', lastMessageAt: null, isUnread: false };
const b = { id: 'b', participant: { id: 'bob' }, status: 'active', lastMessageAt: null, isUnread: false };
const message = (id, conversationId = 'a') => ({ id, conversationId, senderProfileId: 'alice', body: id, createdAt: '2026-12-03T10:00:00.000Z' });
const ids = rows => Array.from(rows, row => row.id);

function fixture(mobileContinuity, overrides = {}, options = {}) {
  const calls = [], routes = [], subscriptions = [];
  const auth = { user: { id: 'account' }, viewerProfileId: 'viewer', loginSession: {} };
  const histories = new Map([['a', [message('a-history')]], ['b', [message('b-history', 'b')]]]);
  const messaging = {
    listConversations: async () => { calls.push('list'); return { conversations: [a, b], nextOffset: null }; },
    listMessages: async id => { calls.push(['messages', id]); return { messages: histories.get(id), before: null }; },
    getConversation: async id => id === 'a' ? a : b,
    getOrCreateConversation: async id => { calls.push(['start', id]); return id === 'alice' ? a : b; },
    searchConversations: async () => [a, b],
    getPreferences: async () => ({ permission: 'requests' }),
    subscribeToConversationChanges: () => () => {}, subscribeToTyping: () => () => {},
    subscribeToMessages(id, onMessage) { const subscription = { id, onMessage, closed: false }; subscriptions.push(subscription); return () => { subscription.closed = true; }; },
    archiveConversation: () => assert.fail('A profile-block refresh must not archive stored history'),
    deleteRequest: () => assert.fail('A profile-block refresh must not delete stored history'),
    ...overrides,
  };
  const hook = hookHarness(new URL('../src/features/messages/useMessaging.ts', import.meta.url), 'useMessaging', { messaging }, auth,
    { mobileContinuity, onConversationChange: (...args) => routes.push(args), ...options });
  return { hook, calls, routes, histories, auth, messaging, subscriptions,
    change(blocked, viewerProfileId = 'viewer', targetProfileId = 'alice') {
      hook.window.dispatchEvent(new CustomEvent('portalink:profile-block-changed', { detail: { viewerProfileId, targetProfileId, blocked } }));
    },
  };
}

for (const mobile of [false, true]) {
  const mode = mobile ? 'MOBILE' : 'WEB';

  test(`${mode}: acknowledged profile block immediately closes its cached composer, removes only that peer and preserves stored history`, async () => {
    const h = fixture(mobile); await h.hook.flush();
    await h.hook.value.openConversation(a); await h.hook.flush();
    const before = h.histories.get('a');
    h.change(true);
    assert.equal(h.hook.value.activeConversation, null);
    assert.deepEqual(ids(h.hook.value.messages), []);
    assert.deepEqual(ids(h.hook.value.conversations), ['b']);
    await h.hook.flush();
    assert.deepEqual(ids(h.hook.value.conversations), ['b'], 'A stale list containing the blocked peer cannot repopulate it');
    await h.hook.value.openConversation(a);
    assert.equal(await h.hook.value.startConversation('alice'), false);
    assert.equal(await h.hook.value.sendMessage('No composer'), false);
    assert.equal(h.hook.value.activeConversation, null);
    assert.equal(h.histories.get('a'), before, 'Only local cache/display state was removed');
    assert.deepEqual(ids(await h.hook.value.searchConversations('alice')), ['b']);
    const readsBefore = h.calls.filter(call => Array.isArray(call) && call[0] === 'messages').length;
    h.change(false); await h.hook.flush();
    assert.deepEqual(ids(h.hook.value.conversations), ['a', 'b']);
    await h.hook.value.openConversation(a); await h.hook.flush();
    assert.deepEqual(ids(h.hook.value.messages), ['a-history']);
    assert.ok(h.calls.filter(call => Array.isArray(call) && call[0] === 'messages').length > readsBefore, 'Unblocked history is revalidated after its cache was evicted');
    h.hook.dispose();
  });

  test(`${mode}: another viewer’s events and an old listener after account change/unmount cannot mutate this account`, async () => {
    const h = fixture(mobile); await h.hook.flush(); await h.hook.value.openConversation(a); await h.hook.flush();
    const reads = h.calls.filter(call => call === 'list').length;
    h.change(true, 'someone-else'); await h.hook.flush();
    assert.equal(h.hook.value.activeConversation.id, 'a');
    assert.equal(h.calls.filter(call => call === 'list').length, reads);
    h.auth.user = { id: 'new-account' }; h.auth.viewerProfileId = 'new-viewer'; h.auth.loginSession = {};
    h.hook.rerender(); await h.hook.flush();
    await h.hook.value.openConversation(b); await h.hook.flush();
    h.change(true, 'viewer', 'bob'); await h.hook.flush();
    assert.equal(h.hook.value.activeConversation.id, 'b');
    h.hook.dispose();
    const after = h.calls.length;
    h.change(true, 'new-viewer', 'bob');
    assert.equal(h.calls.length, after);
  });

  test(`${mode}: an offscreen retained thread clears its cache/composer without navigating away from the current screen`, async () => {
    const h = fixture(mobile); await h.hook.flush(); await h.hook.value.openConversation(a); await h.hook.flush();
    const before = h.routes.length;
    h.hook.options({ mobileContinuity: mobile, active: false, onConversationChange: (...args) => h.routes.push(args) });
    await h.hook.flush();
    h.change(true); await h.hook.flush();
    assert.equal(h.hook.value.activeConversation, null);
    assert.deepEqual(ids(h.hook.value.messages), []);
    assert.equal(h.routes.length, before, 'Only visible Messages may update its own routed conversation');
    assert.deepEqual(ids(h.hook.value.conversations), ['b']);
    h.hook.dispose();
  });

  test(`${mode}: a send confirmed after block/unblock stays truthful without restoring its stale cache or disturbing another send`, async () => {
    const sentA = deferred(), sentB = deferred();
    const h = fixture(mobile, { sendMessage: id => id === 'a' ? sentA.promise : sentB.promise });
    await h.hook.flush(); await h.hook.value.openConversation(a); await h.hook.flush();
    const pendingA = h.hook.value.sendMessage('For Alice'); await h.hook.flush();
    h.change(true); h.change(false); await h.hook.flush();
    await h.hook.value.openConversation(b); await h.hook.flush();
    const pendingB = h.hook.value.sendMessage('For Bob'); await h.hook.flush();
    sentA.resolve(message('a-confirmed'));
    assert.equal(await pendingA, true, 'A server-confirmed send remains confirmed; only stale presentation is discarded');
    await h.hook.flush();
    assert.equal(h.hook.value.activeConversation.id, 'b');
    assert.equal(h.hook.value.messages.some(item => item.id === 'a-confirmed'), false);
    assert.equal(h.hook.value.isSending, true, 'Bob’s pending send retains its own busy state');
    sentB.resolve(message('b-confirmed', 'b'));
    assert.equal(await pendingB, true); await h.hook.flush();
    assert.equal(h.hook.value.isSending, false);
    assert.ok(h.hook.value.messages.some(item => item.id === 'b-confirmed'));
    await h.hook.value.openConversation(a); await h.hook.flush();
    assert.deepEqual(ids(h.hook.value.messages), ['a-history']);
    h.hook.dispose();
  });

  test(`${mode}: late starts and routed lookups cannot reopen a peer after its block/unblock cycle`, async () => {
    const start = deferred();
    const h = fixture(mobile, { getOrCreateConversation: () => start.promise }); await h.hook.flush();
    const pending = h.hook.value.startConversation('alice'); await h.hook.flush();
    h.change(true); h.change(false); await h.hook.flush();
    start.resolve(a); assert.equal(await pending, false); await h.hook.flush();
    assert.equal(h.hook.value.activeConversation, null);
    assert.equal(h.hook.value.isStarting, false);
    assert.deepEqual(h.routes, []);
    h.hook.dispose();

    const lookup = deferred();
    const routed = fixture(mobile, { getConversation: () => lookup.promise }, { initialConversationId: 'a' }); await routed.hook.flush();
    routed.change(true); routed.change(false); await routed.hook.flush();
    lookup.resolve(a); await routed.hook.flush();
    assert.equal(routed.hook.value.activeConversation, null);
    assert.deepEqual(routed.routes, []);
    routed.hook.dispose();
  });

  test(`${mode}: blocking an inactive peer leaves the active peer’s pending history/send sequence intact`, async () => {
    const sent = deferred();
    const h = fixture(mobile, { sendMessage: () => sent.promise });
    await h.hook.flush(); await h.hook.value.openConversation(b); await h.hook.flush();
    const pending = h.hook.value.sendMessage('Only Bob'); await h.hook.flush();
    h.change(true); await h.hook.flush();
    assert.equal(h.hook.value.activeConversation.id, 'b');
    sent.resolve(message('b-sent', 'b'));
    assert.equal(await pending, true); await h.hook.flush();
    assert.ok(h.hook.value.messages.some(item => item.id === 'b-sent'));
    assert.deepEqual(ids(h.hook.value.conversations), ['b']);
    h.hook.dispose();
  });
}
