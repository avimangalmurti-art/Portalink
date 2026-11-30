import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { deferred, hookHarness } from './helpers/hook-harness.mjs';
import { authReturnOriginFixture } from './helpers/auth-return-origin-fixture.mjs';

const compile = (path) => ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

test('delete-account wires the verified handler with immediate processing and an emergency stop', () => {
  const source = readFileSync(new URL('../supabase/functions/delete-account/index.ts', import.meta.url), 'utf8');
  assert.match(source, /createDeletionHandler\(admin, \{\s*enabled: Deno\.env\.get\('ACCOUNT_DELETION_ENABLED'\) !== 'false',\s*processImmediately: true,/);
  assert.match(source, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(source, /console\./);
  const worker = readFileSync(new URL('../supabase/functions/account-deletion-worker/index.ts', import.meta.url), 'utf8');
  assert.match(worker, /token !== serviceKey/);
});

function authService(client, enabled = true, globals = {}) {
  const authTypes = {};
  vm.runInNewContext(compile('src/types/auth.ts'), { exports: authTypes });
  const exports = {};
  vm.runInNewContext(compile('src/services/supabase/authService.ts'), { exports, Response, ...globals, require(name) {
    if (name.endsWith('/socialRegistration')) return {socialRegistration: () => undefined};
    if (name.endsWith('/EntryChoices')) return {EntryChoices: 'EntryChoices'};
    if (name.endsWith('/ConfirmationDialog')) return {ConfirmationDialog: 'ConfirmationDialog'};

    if (name === './client') return { accountDeletionEnabled: enabled, requireSupabase: () => client, clearDeletedAccountStorage: () => client.clearStorage?.() };
    if (name.endsWith('/features/auth/registration')) return { readRegistrationProfile: () => undefined };
    if (name.endsWith('/types/auth')) return authTypes;
    if (name.endsWith('/utils/passwordRecoveryReturn')) return {};
    if (name.endsWith('/utils/authReturnOrigin')) return authReturnOriginFixture;
    throw new Error(name);
  } });
  return exports.supabaseAuthService;
}
test('client schedules only its verified account and keeps the session for cancellation', async () => {
 const calls=[];
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'a'},access_token:'fake-owner-access'}}}),getUser:async()=>({data:{user:{id:'a',email:'owner@example.test'}}}),signOut:async()=>{throw Error('Must keep session');}},functions:{invoke:async(name,options)=>{calls.push(options.body);return {data:{status:'pending',deleteAfter:'2030-01-03T00:00:00Z'}};}}};
 await assert.rejects(authService(client).deleteAccount({accountId:'other',confirmation:'owner@example.test'}));
 assert.equal(calls.length,0);
 const result=await authService(client).deleteAccount({accountId:'a',confirmation:'owner@example.test'});
 assert.equal(result.isDeleted,false);assert.equal(result.status,'pending');assert.deepEqual(calls.map(call=>call.action),['preflight','request']);
 await assert.rejects(authService(client,false).deleteAccount({accountId:'a',confirmation:'owner@example.test'}));
 assert.equal(calls.length,2);
});

test('client keeps server error details and does not sign out on a failed deletion', async () => {
  let signedOut = false;
  const service = authService({ auth: {
    getSession: async () => ({ data: { session: { user: { id: 'a' }, access_token: 'fake-owner-access' } } }),
    getUser: async () => ({ data: { user: { id: 'a', email: 'owner@example.com' } } }),
    signOut: async () => { signedOut = true; },
  }, functions: { invoke: async () => ({ error: { context: Response.json({ message: 'Sign in again.' }, { status: 401 }) } }) } });
  await assert.rejects(service.deleteAccount({ accountId: 'a', confirmation: 'owner@example.com' }), (error) => error.code === 'reauthentication_required' && error.message === 'Sign in again.');
  assert.equal(signedOut, false);
});

/** Browser transport is isolated; every token below is a deliberately fake fixture value. */
function deletionTransport({ pauseAt, observeChanges = true } = {}) {
  const reached = deferred(), resume = deferred(), invocations = [], activity = [], verifiedTokens = [];
  const users = { a: { id: 'a', email: 'owner@example.test' }, b: { id: 'b', email: 'replacement@example.test' } };
  let owner = 'a', ownerToken = 'fake-owner-access', observer, reads = 0;
  const session = () => ({ user: users[owner], access_token: owner === 'a' ? ownerToken : 'fake-replacement-access' });
  const pause = async stage => { if (pauseAt === stage) { reached.resolve(); await resume.promise; } };
  const client = { auth: {
    async getSession() {
      reads++;
      if (reads === 1) await pause('initial-session');
      if (invocations.some(call => call.action === 'preflight') && activity.length === 0) await pause('account-check');
      return { data: { session: session() } };
    },
    async getUser(token) {
      verifiedTokens.push(token); await pause('verification');
      return { data: { user: token === 'fake-replacement-access' ? users.b : users.a } };
    },
    onAuthStateChange(callback) { observer = callback; return { data: { subscription: { unsubscribe() {} } } }; },
  }, functions: {
    async invoke(_name, options) {
      invocations.push({ action: options.body.action, bearer: options.headers?.Authorization });
      if (options.body.action === 'preflight') { await pause('preflight'); return { data: { isAvailable: true } }; }
      return { data: { status: 'completed', isDeleted: true } };
    },
  } };
  const service = authService(client, true, { window: { setTimeout() {} }, fetch: async (url, options) => {
    assert.equal(url, '/api/account/interactions'); assert.equal(options.method, 'DELETE');
    activity.push(options.headers.authorization); await pause('activity');
    return Response.json({ deleted: true });
  } });
  const unsubscribe = service.onAuthStateChange(() => {});
  observer('SIGNED_IN', session());
  return { service, reached: reached.promise, release: () => resume.resolve(), invocations, activity, verifiedTokens,
    replace() { owner = 'b'; if (observeChanges) observer('SIGNED_IN', session()); },
    refreshOwnerToken() { ownerToken = 'fake-refreshed-owner-access'; observer('TOKEN_REFRESHED', session()); },
    restartOwnerSession() { observer('SIGNED_OUT', null); ownerToken = 'fake-refreshed-owner-access'; observer('SIGNED_IN', session()); },
    dispose: unsubscribe,
  };
}

test('deletion verifies and binds the same captured bearer across preflight, D1 and the final edge request', async () => {
  const h = deletionTransport({ pauseAt: 'preflight' });
  const deleting = h.service.deleteAccount({ accountId: 'a', confirmation: 'owner@example.test' });
  await h.reached; h.refreshOwnerToken(); h.release();
  assert.equal((await deleting).isDeleted, true);
  assert.deepEqual(h.verifiedTokens, ['fake-owner-access']);
  assert.deepEqual(h.invocations, [
    { action: 'preflight', bearer: 'Bearer fake-owner-access' },
    { action: 'request', bearer: 'Bearer fake-owner-access' },
  ]);
  assert.deepEqual(h.activity, ['Bearer fake-owner-access']); h.dispose();
});

for (const pauseAt of ['initial-session', 'verification', 'preflight', 'account-check', 'activity']) {
  for (const observeChanges of [true, false]) test(`an account switch during ${pauseAt} cannot retarget deletion${observeChanges ? '' : ' before its auth event'}`, async () => {
    const h = deletionTransport({ pauseAt, observeChanges });
    const deleting = h.service.deleteAccount({ accountId: 'a', confirmation: 'owner@example.test' });
    await h.reached; h.replace(); h.release();
    await assert.rejects(deleting, error => error.code === 'reauthentication_required');
    assert.equal(h.invocations.some(call => call.action === 'request'), false);
    assert.ok(h.invocations.every(call => call.bearer === 'Bearer fake-owner-access'));
    assert.deepEqual(h.activity, pauseAt === 'activity' ? ['Bearer fake-owner-access'] : []);
    h.dispose();
  });
}

test('signing out and returning to the same account revokes a deletion awaiting preflight', async () => {
  const h = deletionTransport({ pauseAt: 'preflight' });
  const deleting = h.service.deleteAccount({ accountId: 'a', confirmation: 'owner@example.test' });
  await h.reached; h.restartOwnerSession(); h.release();
  await assert.rejects(deleting, error => error.code === 'reauthentication_required');
  assert.equal(h.invocations.length, 1); assert.deepEqual(h.activity, []); h.dispose();
});

test('a cached session identity cannot substitute another account’s bearer for the confirmed owner', async () => {
  let requests = 0;
  const client = { auth: {
    getSession: async () => ({ data: { session: { user: { id: 'a' }, access_token: 'fake-replacement-access' } } }),
    getUser: async token => { assert.equal(token, 'fake-replacement-access'); return { data: { user: { id: 'b', email: 'replacement@example.test' } } }; },
  }, functions: { invoke: async () => { requests++; } } };
  await assert.rejects(authService(client).deleteAccount({ accountId: 'a', confirmation: 'owner@example.test' }), error => error.code === 'confirmation_mismatch');
  assert.equal(requests, 0);
});

test('confirmation cannot bypass unavailable capability or submit the deletion twice', async () => {
  const capability = deferred();
  const deletion = deferred();
  let calls = 0;
  const h = hookHarness(new URL('../src/features/auth/useAccountDeletion.ts', import.meta.url), 'useAccountDeletion', { auth: {
    getAccountDeletionCapability: () => capability.promise,
    deleteAccount: () => { calls++; return deletion.promise; },
  } }, {}, { accountId: 'a', accountEmail: 'owner@example.com' });
  await h.flush();
  h.value.setConfirmation('owner@example.com');
  assert.equal(h.value.submit(), false);
  capability.resolve({ isAvailable: true, removes: [] });
  await h.flush();
  assert.equal(h.value.submit(), true);
  assert.equal(h.value.submit(), false);
  assert.equal(calls, 1);
  deletion.resolve({ isDeleted: true, message: 'Deleted.' });
  await h.flush();
  assert.equal(h.value.submit(), false);
  assert.equal(calls, 1);
  h.dispose();
});

test('retry revalidates confirmation, and reset clears previously typed consent', async () => {
  let calls = 0;
  const h = hookHarness(new URL('../src/features/auth/useAccountDeletion.ts', import.meta.url), 'useAccountDeletion', { auth: {
    getAccountDeletionCapability: async () => ({ isAvailable: true, removes: [] }),
    deleteAccount: async () => { calls++; throw new Error('offline'); },
  } }, {}, { accountId: 'a', accountEmail: 'owner@example.com' });
  await h.flush();
  h.value.setConfirmation('owner@example.com');
  h.value.submit();
  await h.flush();
  h.value.setConfirmation('other@example.com');
  assert.equal(h.value.retry(), false);
  assert.equal(calls, 1);
  h.value.setConfirmation('owner@example.com');
  h.value.reset();
  assert.equal(h.value.confirmation, '');
  assert.equal(h.value.canSubmit, false);
  h.dispose();
});

test('pending deletion survives closing the dialog and can be cancelled with new requests disabled', async () => {
  const h=hookHarness(new URL('../src/features/auth/useAccountDeletion.ts',import.meta.url),'useAccountDeletion',{auth:{
    getAccountDeletionCapability:async()=>({isAvailable:false,removes:[]}),
    getAccountDeletionStatus:async()=>({isDeleted:false,status:'pending',deleteAfter:'2030-01-03',message:'Scheduled'}),
    cancelAccountDeletion:async()=>({isDeleted:false,status:'cancelled',message:'Restored'}),
  }},{},{accountId:'a',accountEmail:'owner@example.test'});
  await h.flush();await h.value.refreshStatus();await h.flush();
  h.value.reset();await h.flush();assert.equal(h.value.result.status,'pending');assert.equal(h.value.canSubmit,false);
  await h.value.cancel();await h.flush();assert.equal(h.value.result.status,'cancelled');assert.equal(h.value.result.isDeleted,false);
  h.dispose();
});

function component(file, name, props) {
  let cursor = 0;
  const state = [];
  const exports = {};
  vm.runInNewContext(compile(file), { exports, require(dependency) {
    if (dependency === 'react/jsx-runtime') return jsxRuntime;
    if (dependency === 'react') return { ...React, useEffect() {}, useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    } };
    if (dependency.endsWith('navButtonTokens')) return {
      findNavAccent: () => ({ label: 'Pink', dark: '#ff375f', light: '#ff375f' }),
      findSystemGray: () => ({ label: 'System Gray 6' }), navAccents: [], systemGrays: [],
    };
    if (dependency === 'framer-motion') return { useReducedMotion: () => true };
    if (dependency.endsWith('/usePresentation')) return { usePresentation: () => 'mobile' };
    return new Proxy({}, { get: (_, key) => key });
  } });
  return () => { cursor = 0; return exports[name](props); };
}
function nodes(tree) {
  return !tree || typeof tree !== 'object' ? [] : [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
}
test('Appearance rows request routed controls without local expansion', () => {
 const opened=[],props={theme:'dark',appearanceMode:'dark',accentColor:'#ff375f',selectedSection:null,onSectionOpen:id=>opened.push(id)};
 const render=component('src/components/settings/NavigationButtonsPanel.tsx','NavigationButtonsPanel',props);
 const choices=()=>nodes(render()).filter(node=>node.props?.section&&node.props?.onOpen);
 assert.equal(choices().length,2);assert.ok(choices().every(node=>node.props.active===null));
 const row=choices()[1],button=nodes(row.type(row.props)).find(node=>node.type==='button');
 assert.equal(button.props['aria-expanded'],undefined);button.props.onClick();assert.deepEqual(opened,['appearance']);assert.ok(choices().every(node=>node.props.active===null));
 props.selectedSection='appearance';assert.equal(choices()[0].type(choices()[0].props),null);assert.ok(choices()[1].type(choices()[1].props));
});
test('client accepts completed deletion only with explicit server confirmation',async()=>{
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'a'},access_token:'fake-owner-access'}}}),getUser:async()=>({data:{user:{id:'a',email:'owner@example.test'}}})},functions:{invoke:async()=>({data:{status:'completed',isDeleted:true}})}};
 const result=await authService(client).deleteAccount({accountId:'a',confirmation:'owner@example.test'});
 assert.equal(result.isDeleted,true);assert.equal(result.status,'completed');
 client.functions.invoke=async()=>({data:{status:'completed',isDeleted:false}});
 await assert.rejects(authService(client).deleteAccount({accountId:'a',confirmation:'owner@example.test'}));
 client.functions.invoke=async()=>({data:{status:'processing'}});
 assert.equal((await authService(client).deleteAccount({accountId:'a',confirmation:'owner@example.test'})).isDeleted,false);
});
