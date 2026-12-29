import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

const api = sourceModule('src/components/media/openedProjectPageHistory.ts', {}, { URL, queueMicrotask });
const project = '/p/creator/c/portal/project';
const page = (attachmentId = 'document', number = 1) => ({ attachmentId, page: number });
const settle = () => new Promise(setImmediate);

test('private page-comment links adopt a page and strip only their transient intent on close', () => {
  for (const suffix of ['comments=1', 'comment=comment-one', 'commentId=comment-one']) {
    const value = `https://portalink.test${project}?via=friend&media=document&page=3&${suffix}`;
    assert.deepEqual(JSON.parse(JSON.stringify(api.readOpenedProjectPageTarget(value))), page('document', 3));
    assert.equal(api.projectHrefWithoutOpenedPage(value), `${project}?via=friend`);
  }
  assert.equal(api.readOpenedProjectPageTarget(`https://portalink.test${project}?comments=1`), null,
    'A whole-project notification never guesses a page');
  const moved = new URL(api.openedProjectPageHref(`https://portalink.test${project}?media=document&page=3&view=page&comments=1&comment=old`, page('document', 4)), 'https://portalink.test');
  assert.equal(moved.searchParams.get('comments'), '1');
  assert.equal(moved.searchParams.has('comment'), false);
  assert.equal(moved.searchParams.get('page'), '4');
});

function fixture(initial = `${project}?via=friend&filter=all#comments`, overrides = {}) {
  const usr = { fromTimeline: true, source: { scroll: 950 } };
  const entries = [{ href: 'https://external.test/start', state: null }, { href: new URL(initial, 'https://portalink.test').href, state: { usr, idx: 1, key: 'project-entry', custom: 'preserved' } }];
  const listeners = [], calls = [], requests = [];
  let index = 1, routerIndex = 1, key = 0, controller, options;
  const browser = { location: { get href() { return entries[index].href; } },
    history: { get state() { return entries[index].state; },
      pushState(state, _unused, url) { entries.splice(index + 1); entries.push({ state, href: new URL(url, browser.location.href).href }); index++; },
      replaceState(state, _unused, url) { entries[index] = { state, href: new URL(url, browser.location.href).href }; },
    },
    addEventListener(name, callback, capture) { assert.equal(name, 'popstate'); listeners.push({ callback, capture }); },
    removeEventListener(name, callback) { assert.equal(name, 'popstate'); const found = listeners.findIndex(listener => listener.callback === callback); if (found >= 0) listeners.splice(found, 1); },
  };
  const pop = delta => {
    const next = Math.max(0, Math.min(entries.length - 1, index + delta));
    if (next === index) return;
    index = next;
    const event = { state: browser.history.state };
    for (const listener of [...listeners].sort((a, b) => Number(Boolean(b.capture)) - Number(Boolean(a.capture)))) listener.callback(event);
  };
  browser.addEventListener('popstate', event => { routerIndex = event.state?.idx ?? 0; calls.push(['router-pop', event.state]); });
  const navigator = {
    push(url, state) { calls.push(['push', url, state]); browser.history.pushState({ usr: state, idx: ++routerIndex, key: `route-${++key}` }, '', url); },
    replace(url, state) { calls.push(['replace', url, state]); browser.history.replaceState({ usr: state, idx: routerIndex, key: `route-${++key}` }, '', url); },
    go(delta) { calls.push(['go', delta]); queueMicrotask(() => pop(delta)); },
  };
  const attach = () => { controller = new api.OpenedProjectPageHistoryController(browser); controller.attach(); };
  attach();
  options = { enabled: true, active: true, projectId: 'project', target: null, state: usr, navigator,
    onRequestOpen: target => requests.push(['open', target]), onRequestClose: () => requests.push(['close']), ...overrides };
  const update = changes => { options = { ...options, ...changes }; controller.update(options); };
  return { api, browser, navigator, calls, requests, entries, usr, update,
    get controller() { return controller; }, get index() { return index; }, get routerIndex() { return routerIndex; },
    back: () => pop(-1), forward: () => pop(1),
    reload() { controller.detach(); attach(); controller.update(options); },
    dispose() { controller.detach(); },
  };
}

test('opening once and changing page/file keeps one Router-owned entry and preserves unrelated URL/state', () => {
  const h = fixture();
  try {
    const base = h.browser.location.href, state = h.browser.history.state;
    h.update({}); h.controller.open(page('path/作品 +?.pdf', 3)); h.update({ target: page('path/作品 +?.pdf', 3) });
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1); assert.equal(h.index, 2);
    assert.equal(h.browser.history.state.usr, h.usr); assert.equal(h.browser.history.state.idx, 2); assert.match(h.browser.history.state.key, /^route-/);
    assert.equal(api.isOpenedProjectPageEntry(h.browser.history.state, 'project'), true);
    const opened = new URL(h.browser.location.href);
    assert.equal(opened.searchParams.get('media'), 'path/作品 +?.pdf'); assert.equal(opened.searchParams.get('page'), '3');
    assert.equal(opened.searchParams.get('filter'), 'all'); assert.equal(opened.searchParams.get('via'), 'friend'); assert.equal(opened.hash, '#comments');
    h.controller.open(page('path/作品 +?.pdf', 3));
    assert.equal(h.requests.length, 1, 'Repeated renderer registration is idempotent');
    h.update({ target: page('other.pdf', 80) }); h.update({ target: page('other.pdf', 79) });
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1); assert.equal(h.calls.filter(call => call[0] === 'replace').length, 2);
    assert.equal(h.entries[1].href, base); assert.equal(h.entries[1].state, state);
    assert.equal(api.readOpenedProjectPageTarget(h.browser.location.href).page, 79);
  } finally { h.dispose(); }
});

test('a directly entered comment link retains its intent above a clean project predecessor', async () => {
  const h = fixture(`${project}?media=document&page=3&comments=1&comment=target-row&via=notice`);
  try {
    h.update({});
    const opened = new URL(h.browser.location.href);
    assert.equal(opened.searchParams.get('comments'), '1');
    assert.equal(opened.searchParams.get('comment'), 'target-row');
    assert.equal(opened.searchParams.get('view'), 'page');
    assert.deepEqual(JSON.parse(JSON.stringify(h.requests.at(-1))), ['open', page('document', 3)]);
    h.update({ target: page('document', 3) }); h.controller.close(); await settle();
    assert.equal(new URL(h.browser.location.href).search, '?via=notice');
  } finally { h.dispose(); }
});

test('correcting an image historical ordinal preserves its comment through refresh, while page navigation clears it', () => {
  const h = fixture(`${project}?media=image&page=1&comments=1&comment=target-row`);
  try {
    h.update({}); h.controller.replace(page('image', 3), true, true);
    assert.equal(new URL(h.browser.location.href).searchParams.get('comment'), 'target-row');
    h.reload();
    assert.equal(new URL(h.browser.location.href).searchParams.get('comment'), 'target-row');
    h.controller.replace(page('next-image', 4));
    assert.equal(new URL(h.browser.location.href).searchParams.has('comment'), false);
  } finally { h.dispose(); }
});

test('browser Back closes exactly once and Forward restores the same page entry without another push', () => {
  const h = fixture();
  try {
    const base = h.browser.location.href;
    h.update({}); h.controller.open(page('document', 80)); h.update({ target: page('document', 80) });
    h.back(); assert.equal(h.browser.location.href, base); assert.equal(h.routerIndex, 1);
    assert.equal(h.requests.filter(call => call[0] === 'close').length, 1);
    h.update({ target: null }); h.forward();
    assert.equal(h.requests.at(-1)[0], 'open'); assert.equal(h.requests.at(-1)[1].page, 80);
    h.update({ target: page('document', 80) });
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
    h.back(); h.update({ target: null }); h.back();
    assert.equal(h.browser.location.href, 'https://external.test/start');
    assert.equal(h.requests.filter(call => call[0] === 'close').length, 2, 'The later ordinary Back is not trapped');
  } finally { h.dispose(); }
});

for (const method of ['imperative', 'controlled']) {
  test(`${method} frame close consumes the one page entry and restores the exact project URL`, async () => {
    const h = fixture();
    try {
      const base = h.browser.location.href, baseState = h.browser.history.state;
      h.update({}); h.controller.open(page()); h.update({ target: page() });
      if (method === 'imperative') { h.controller.close(); h.controller.close(); }
      else h.update({ target: null });
      assert.equal(h.requests.filter(call => call[0] === 'close').length, 1);
      await settle(); h.update({ target: null });
      assert.equal(h.browser.location.href, base); assert.equal(h.browser.history.state, baseState);
      assert.equal(h.calls.filter(call => call[0] === 'go').length, 1);
    } finally { h.dispose(); }
  });
}

test('a pasted page seeds one safe project stop and refresh reuses its owned entry', async () => {
  const h = fixture(`${project}?via=friend&media=long%2Fpath.pdf&page=9&view=page#anchor`);
  try {
    h.update({});
    assert.equal(h.requests[0][0], 'open'); assert.equal(h.requests[0][1].page, 9);
    assert.equal(h.calls.filter(call => call[0] === 'replace').length, 1); assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
    assert.equal(new URL(h.entries[1].href).search, '?via=friend');
    h.update({ target: page('long/path.pdf', 9) }); h.reload();
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1, 'Refresh does not add another page stop');
    h.update({ target: page('long/path.pdf', 9) }); h.controller.close(); await settle(); h.update({ target: null });
    const base = new URL(h.browser.location.href);
    assert.equal(base.pathname, project); assert.equal(base.search, '?via=friend'); assert.equal(base.hash, '#anchor'); assert.equal(h.index, 1);
  } finally { h.dispose(); }
});

test('direct-page browser Back returns to the project even with an external predecessor', () => {
  const h = fixture(`${project}?media=image&page=2&view=page`);
  try { h.update({}); h.update({ target: page('image', 2) }); h.back(); assert.equal(new URL(h.browser.location.href).pathname, project); assert.equal(h.index, 1); }
  finally { h.dispose(); }
});

test('a newly navigated direct link in the same mounted project opens its target and gets a safe project predecessor', async () => {
  const h = fixture();
  try {
    h.update({}); h.controller.open(page('first', 1)); h.update({ target: page('first', 1) });
    h.navigator.push(`${project}?media=second&page=8&view=page&via=reference`, h.usr);
    h.update({ target: page('first', 1) });
    assert.equal(h.requests.at(-1)[0], 'open'); assert.equal(h.requests.at(-1)[1].attachmentId, 'second');
    h.update({ target: page('first', 1) });
    assert.equal(api.readOpenedProjectPageTarget(h.browser.location.href).attachmentId, 'second', 'The retained outgoing renderer cannot replace a pending direct target');
    h.update({ target: page('second', 8) }); h.controller.close(); await settle(); h.update({ target: null });
    const current = new URL(h.browser.location.href);
    assert.equal(current.pathname, project); assert.equal(current.search, '?via=reference');
  } finally { h.dispose(); }
});

test('only the matching renderer acknowledges a pending page/file request', () => {
  const h = fixture();
  try {
    h.update({}); h.controller.open(page('outgoing', 2)); h.update({ target: page('outgoing', 2) });
    h.controller.replace(page('incoming', 80));
    const requested = h.browser.location.href, replaces = h.calls.filter(call => call[0] === 'replace').length;
    h.update({ target: page('outgoing', 2) }); h.update({ target: page('outgoing', 3) });
    assert.equal(h.browser.location.href, requested);
    assert.equal(h.calls.filter(call => call[0] === 'replace').length, replaces);
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
    h.update({ target: page('incoming', 80) });
    h.update({ target: page('incoming', 81) });
    assert.equal(api.readOpenedProjectPageTarget(h.browser.location.href).attachmentId, 'incoming');
    assert.equal(api.readOpenedProjectPageTarget(h.browser.location.href).page, 81, 'Ordinary next-page reports resume after the matching acknowledgement');
  } finally { h.dispose(); }
});

test('closing an unacknowledged page request still consumes only its owned entry', async () => {
  const h = fixture();
  try {
    const base = h.browser.location.href;
    h.update({}); h.controller.open(page('slow-pdf', 80));
    h.update({ target: null });
    assert.equal(api.readOpenedProjectPageTarget(h.browser.location.href).page, 80);
    h.controller.close(); h.controller.close(); await settle(); h.update({ target: null });
    assert.equal(h.browser.location.href, base);
    assert.equal(h.requests.filter(request => request[0] === 'close').length, 1);
    assert.equal(h.calls.filter(call => call[0] === 'go').length, 1);
  } finally { h.dispose(); }
});

test('StrictMode replay and hidden/disabled project scopes never add entries or rewrite another destination', () => {
  const h = fixture();
  try {
    h.update({}); h.controller.open(page()); h.update({ target: page() });
    h.controller.detach(); h.controller.attach(); h.update({ target: page() });
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
    h.update({ active: false }); const count = h.calls.length;
    h.controller.open(page('other', 5)); h.controller.replace(page('other', 6)); h.controller.close();
    assert.equal(h.calls.length, count);
    h.navigator.push('/settings?section=appearance', h.usr); const href = h.browser.location.href;
    h.update({ active: true, target: null }); h.controller.open(page()); h.controller.close();
    assert.equal(h.browser.location.href, href);
  } finally { h.dispose(); }
});

for (const path of ['/share/creator/c/portal/project?media=a&page=1&view=page', '/auth/callback?media=a&page=1&view=page', '/p/creator/c/portal/other?media=a&page=1&view=page']) {
  test(`page history leaves unrelated/public routes untouched: ${path}`, () => {
    const h = fixture(path);
    try { const before = h.browser.location.href; h.update({}); h.controller.open(page()); h.controller.replace(page()); h.controller.close(); assert.equal(h.calls.length, 0); assert.equal(h.requests.length, 0); assert.equal(h.browser.location.href, before); }
    finally { h.dispose(); }
  });
}

test('malformed targets do not write history and grid query parameters remain unchanged when no page is open', () => {
  const h = fixture(`${project}?page=4&media=filter&view=projects&keep=yes`);
  try {
    h.update({});
    for (const target of [page('', 1), page('document', 0), page('document', 1.5), page('document', Infinity)]) h.controller.open(target);
    assert.equal(h.calls.length, 0); assert.equal(h.requests.length, 0);
    assert.equal(api.projectHrefWithoutOpenedPage(h.browser.location.href), `${project}?page=4&media=filter&view=projects&keep=yes`);
  } finally { h.dispose(); }
});

test('a close followed immediately by a new page open waits for the base before creating one new owned stop', async () => {
  const h = fixture();
  try {
    const base = h.browser.location.href;
    h.update({}); h.controller.open(page()); h.update({ target: page() });
    h.controller.close(); h.update({ target: null }); h.controller.open(page('next', 7));
    await settle(); h.update({ target: page('next', 7) });
    assert.equal(h.requests.at(-1)[0], 'open'); assert.equal(h.requests.at(-1)[1].page, 7);
    assert.equal(h.index, 2); assert.equal(h.entries[1].href, base);
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 2);
  } finally { h.dispose(); }
});

const publicOptions = { publicRoute: true, validateTarget: () => 'valid' };
const publicProjects = ['/share/creator/c/portal/project', '/creator.work/c/portal/project'];

test('pending public Forward waits for validation and reuses its existing entry after catalog resolution', () => {
  let status = 'valid'; const h = fixture(publicProjects[0], { publicRoute: true, validateTarget: () => status });
  try {
    h.update({}); h.controller.open(page('pdf', 80)); h.update({ target: page('pdf', 80) }); h.back(); h.update({ target: null });
    status = 'pending'; const opens = h.requests.filter(item => item[0] === 'open').length; h.forward(); h.update({});
    assert.equal(h.requests.filter(item => item[0] === 'open').length, opens); assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
    status = 'valid'; h.update({}); assert.equal(h.requests.at(-1)[0], 'open'); assert.equal(h.requests.at(-1)[1].page, 80);
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
  } finally { h.dispose(); }
});

test('public opt-in leaves private/auth/unrelated/disabled routes untouched and private history ignores public validation', () => {
  for (const path of [`${project}?media=pdf&page=2&view=page`, '/item/project?media=pdf&page=2&view=page', '/auth/callback?media=pdf&page=2&view=page', '/share/creator/c/portal/other?media=pdf&page=2&view=page']) {
    const h = fixture(path, publicOptions);
    try { const before = h.browser.location.href; h.update({}); h.controller.open(page()); h.controller.close(); assert.equal(h.calls.length, 0); assert.equal(h.browser.location.href, before); } finally { h.dispose(); }
  }
  const hidden = fixture(`${publicProjects[0]}?view=page`, { ...publicOptions, active: false });
  try { hidden.update({}); assert.equal(hidden.calls.length, 0); assert.equal(hidden.requests.length, 0); } finally { hidden.dispose(); }
  const privateReader = fixture(project, { validateTarget: () => { throw Error('Public-only validator must not run'); } });
  try { privateReader.update({}); privateReader.controller.open(page()); assert.equal(privateReader.calls.filter(call => call[0] === 'push').length, 1); } finally { privateReader.dispose(); }
});

test('public malformed, missing and deleted page URLs normalize by replace without a push or private destination', () => {
  for (const query of ['view=page', 'page=2', 'media=pdf&page=0&view=page', 'media=pdf&page=nope', 'media=pdf&page=1.5&view=page', 'media=removed&page=3&view=page', 'media=pdf&page=99&view=page']) {
    const path = publicProjects[1], h = fixture(`${path}?${query}&keep=yes#reading`, { publicRoute: true,
      validateTarget: target => target.attachmentId === 'pdf' && target.page <= 6 ? 'valid' : 'invalid' });
    try {
      h.update({}); assert.equal(h.browser.location.href, `https://portalink.test${path}?keep=yes#reading`, query);
      assert.equal(h.calls.filter(call => call[0] === 'push').length, 0); assert.equal(h.index, 1);
      assert.deepEqual(h.requests, [['close']]); assert.equal(h.browser.history.state.usr, h.usr);
      assert.equal(api.isOpenedProjectPageEntry(h.browser.history.state, 'project'), false);
      h.update({}); assert.deepEqual(h.requests, [['close']]);
    } finally { h.dispose(); }
  }
});

test('public validation waits for document bounds before history changes, then adopts or refuses the target', () => {
  for (const result of ['valid', 'invalid']) {
    let status = 'pending'; const h = fixture(`${publicProjects[0]}?media=pdf&page=80&view=page&keep=yes`, { publicRoute: true, validateTarget: () => status });
    try {
      h.update({}); h.update({}); assert.equal(h.calls.length, 0); assert.equal(h.requests.length, 0);
      assert.equal(new URL(h.browser.location.href).searchParams.get('page'), '80');
      status = result; h.update({});
      assert.equal(h.calls.filter(call => call[0] === 'push').length, result === 'valid' ? 1 : 0);
      assert.equal(h.requests.at(-1)[0], result === 'valid' ? 'open' : 'close');
      assert.equal(new URL(h.browser.location.href).pathname, publicProjects[0]);
    } finally { h.dispose(); }
  }
  const missing = fixture(`${publicProjects[0]}?media=pdf&page=2`, { publicRoute: true });
  try { missing.update({}); assert.equal(missing.calls.length, 0); assert.equal(missing.requests.length, 0); } finally { missing.dispose(); }
});

test('a deleted active public page is normalized and cannot reopen through its outgoing renderer', () => {
  let status = 'valid'; const path = publicProjects[0], h = fixture(path, { publicRoute: true, validateTarget: () => status });
  try {
    h.update({}); h.controller.open(page('pdf', 6)); h.update({ target: page('pdf', 6) }); status = 'invalid'; h.update({});
    assert.equal(h.browser.location.href, `https://portalink.test${path}`); assert.equal(h.requests.at(-1)[0], 'close');
    assert.equal(api.isOpenedProjectPageEntry(h.browser.history.state, 'project'), false);
    const calls = h.calls.length; h.update({ target: page('pdf', 6) }); assert.equal(h.calls.length, calls);
    h.update({ target: null }); assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
  } finally { h.dispose(); }
  const invalid = fixture(path, { publicRoute: true, validateTarget: () => 'invalid' });
  try { invalid.update({ target: page('removed', 1) }); assert.equal(invalid.requests.at(-1)[0], 'close'); assert.equal(invalid.calls.length, 0); } finally { invalid.dispose(); }
});

test('media-only public audio/video/file selections stay untouched, while focused images get a clean Back predecessor', () => {
  const path = publicProjects[0];
  for (const id of ['audio', 'video', 'support-file', 'missing-image']) {
    const h = fixture(`${path}?media=${id}&keep=yes`, publicOptions);
    try { const before = h.browser.location.href; h.update({}); assert.equal(h.browser.location.href, before); assert.equal(h.calls.length, 0); assert.equal(h.requests.length, 0); } finally { h.dispose(); }
  }
  const h = fixture(`${path}?media=image&keep=yes`, publicOptions);
  try {
    h.update({}); assert.equal(h.calls.length, 0); h.update({ target: page('image', 2) });
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1); assert.equal(h.entries[1].href, `https://portalink.test${path}?keep=yes`);
    h.back(); h.update({ target: page('image', 2) }); h.update({ target: null }); h.update({ target: null });
    assert.equal(h.browser.location.href, `https://portalink.test${path}?keep=yes`); assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
  } finally { h.dispose(); }
});

test('public parsing accepts legacy media/page and public cleanup strips malformed page intent only', () => {
  const value = 'https://portalink.test/creator/c/portal/project?media=pdf&page=3&via=friend#reading';
  assert.equal(api.readOpenedProjectPageTarget(value), null, 'Private/default parsing remains unchanged');
  assert.deepEqual(JSON.parse(JSON.stringify(api.readOpenedProjectPageTarget(value, true))), page('pdf', 3));
  assert.equal(api.projectHrefWithoutOpenedPage(value, true), '/creator/c/portal/project?via=friend#reading');
  assert.equal(api.readOpenedProjectPageTarget(value.replace('page=3', 'page=not-a-page'), true), null);
  assert.equal(api.projectHrefWithoutOpenedPage('https://portalink.test/creator/c/portal/project?media=removed&page=bad&view=page&commentId=row&keep=yes#reading', true), '/creator/c/portal/project?keep=yes#reading');
});

for (const path of publicProjects) test(`public page turns keep one entry and Back returns to the same public project: ${path}`, async () => {
  const h = fixture(`${path}?via=friend&keep=all#reading`, publicOptions);
  try {
    const base = h.browser.location.href; h.update({}); h.controller.open(page('first image', 1)); h.update({ target: page('first image', 1) });
    h.update({ target: page('document', 80) }); h.update({ target: page('document', 79) });
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1); assert.equal(h.index, 2);
    assert.equal(h.browser.history.state.usr, h.usr); assert.equal(new URL(h.browser.location.href).pathname, path);
    assert.equal(new URL(h.browser.location.href).searchParams.get('page'), '79');
    h.back(); h.update({ target: null }); assert.equal(h.browser.location.href, base); assert.equal(h.index, 1);
    assert.equal(h.requests.filter(item => item[0] === 'close').length, 1);
    h.forward(); h.update({ target: page('document', 79) });
    assert.equal(h.calls.filter(call => call[0] === 'push').length, 1); assert.equal(h.requests.at(-1)[1].page, 79);
    h.controller.close(); await settle(); assert.equal(h.browser.location.href, base);
  } finally { h.dispose(); }
});

for (const view of ['', '&view=page']) test(`a public direct link seeds a public predecessor before an external page (${view || 'legacy'})`, async () => {
  const path = publicProjects[0], h = fixture(`${path}?media=document&page=3${view}&via=notice#reading`, publicOptions);
  try {
    h.update({}); assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
    assert.equal(h.entries[1].href, `https://portalink.test${path}?via=notice#reading`);
    h.update({ target: page('document', 3) }); const length = h.entries.length; h.reload();
    assert.equal(h.entries.length, length); assert.equal(h.calls.filter(call => call[0] === 'push').length, 1);
    h.controller.close(); await settle(); assert.equal(h.browser.location.href, h.entries[1].href); assert.equal(h.index, 1);
  } finally { h.dispose(); }
});
