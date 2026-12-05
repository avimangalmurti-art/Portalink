import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const { MobilePortalCollectionHistory } = sourceModule('src/presentation/mobile/useMobilePortalCollectionReturn.ts', {
  react: {}, 'react-router-dom': {},
});
const app = ts.createSourceFile('App.tsx', readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = new Map();
const visit = node => {
  if (ts.isFunctionDeclaration(node) && ['returnToPortalCollection', 'returnFromPortal', 'returnFromPortalCollection'].includes(node.name?.text)) functions.set(node.name.text, node.getText(app));
  ts.forEachChild(node, visit);
};
visit(app);
const returns = ts.transpileModule([...functions.values()].join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const category = '/p/creator/c/art';
const collection = { categoryPath: category, profilePath: '/p/creator', owner: true };

function harness({ mobile = true, owner = true, shared = false, initial = '/p/creator', initialState = null, index = 0, scope = 'owner:false', record = true } = {}) {
  const history = new MobilePortalCollectionHistory(), traversals = [], replacements = [];
  let sequence = 0, location, browser, current = index, identity = scope, delayed = false;
  const entries = Array.from({ length: index }, (_, i) => ({ path: `/unknown/${i}`, key: `unknown:${i}` }));
  const entry = value => { const parsed = new URL(value, 'https://portalink.test'); return { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash }; };
  function commit(action = 'POP', shouldRecord = true) {
    const value = entries[current];
    location = { ...entry(value.path), key: value.key, state: value.state ?? null };
    browser = { ...entry(value.path), state: { idx: current, key: value.key, usr: value.state ?? null } };
    if (shouldRecord) history.observe(identity, location, action, browser);
  }
  function push(value, state = null) {
    entries.splice(current + 1);
    entries.push({ path: value, key: `entry:${++sequence}`, state }); current++;
    commit('PUSH');
  }
  function replace(value) {
    replacements.push(value); entries[current] = { path: value, key: `entry:${++sequence}` }; commit('REPLACE');
  }
  function go(delta) {
    traversals.push(delta);
    if (delayed) return;
    assert.ok(Number.isInteger(delta) && current + delta >= 0 && current + delta < entries.length, 'Traversal stays in actual observed history');
    current += delta; commit('POP');
  }
  const buildPath = (name, values = {}) => name === 'home' ? '/' : name === 'portals' ? '/portals' :
    `${name.startsWith('shared') ? '/share' : '/p'}/${values.profileId}${name.endsWith('Category') ? `/c/${values.categoryId}` : ''}`;
  const context = { URLSearchParams, presentation: mobile ? 'mobile' : 'web', activeCategoryId: 'art', activeCategory: null, viewedProfileId: 'creator', isOwnerMode: owner, isSharedRoute: shared, buildPath,
    nav: { back: () => go(-1), to: (value, isReplacement) => isReplacement ? replace(value) : push(value) },
    returnToMobilePortalCollection: options => history.returnToCollection(identity, location, browser, options, go),
    closeMobileProfilePortals: profilePath => history.closeProfileCollection(identity, location, browser, profilePath, go),
    window: { history: { get state() { return browser.state; } } },
  };
  Object.defineProperties(context, { pathname: { get: () => location.pathname }, search: { get: () => location.search }, screenLocation: { get: () => location } });
  vm.createContext(context); vm.runInContext(returns, context);
  entries.push({ path: initial, key: 'initial', state: initialState }); commit('POP', record);
  return { history, entries, traversals, replacements, context, push, replace, go,
    get path() { return entries[current].path; }, get index() { return current; }, get location() { return location; }, get browser() { return browser; },
    close: () => context.returnToPortalCollection(), closeProfile: () => context.returnFromPortalCollection(), back: () => context.returnFromPortal(),
    switchScope(value) { identity = value; commit('POP'); },
    delay() { delayed = true; },
    native(value) { browser = value; },
    observe(action = 'POP') { history.observe(identity, location, action, browser); },
  };
}

test('MOBILE reader Back restores category, then chooser dismissal restores the original profile Portals entry without a duplicate alias', () => {
  const h = harness(); h.push('/p/creator?view=portals'); h.push(category); h.push(`${category}/pdf`);
  h.back(); assert.equal(h.path, category);
  h.close(); assert.equal(h.path, '/p/creator?view=portals');
  assert.deepEqual(h.traversals, [-1, -1]); assert.deepEqual(h.replacements, []);
  h.back(); assert.equal(h.path, '/p/creator');
  assert.deepEqual(h.traversals, [-1, -1, -1]);
  assert.equal(h.entries.some(entry => entry.path === '/portals'), false);
});

test('an owner who opens from /portals returns to that exact collection and its query', () => {
  const h = harness({ initial: '/portals?sort=recent' }); h.push(category); h.close();
  assert.equal(h.path, '/portals?sort=recent'); assert.deepEqual(h.traversals, [-1]); assert.deepEqual(h.replacements, []);
});

test('closing a sub-portal returns to its parent with real history or a direct-link fallback', () => {
  const parent = '/p/creator/c/design';
  const opened = harness({ initial: parent + '?layout=grid' });
  opened.context.activeCategory = { parentId: 'design' };
  opened.push(category);
  opened.close();
  assert.equal(opened.path, parent + '?layout=grid');
  assert.deepEqual(opened.traversals, [-1]);
  assert.deepEqual(opened.replacements, []);

  const direct = harness({ initial: category });
  direct.context.activeCategory = { parentId: 'design' };
  direct.close();
  assert.equal(direct.path, parent);
  assert.deepEqual(direct.replacements, [parent]);
});

test('category query replacement and contiguous sort entries return with one bounded traversal', () => {
  const h = harness({ initial: '/p/creator?view=portals&layout=list#portals' });
  h.push(category); h.replace(`${category}?sort=title`); h.push(`${category}?sort=newest`); h.push(`${category}?layout=grid`);
  h.close(); assert.equal(h.path, '/p/creator?view=portals&layout=list#portals');
  assert.deepEqual(h.traversals, [-3]); assert.equal(h.replacements.length, 1, 'Only the actual sort replacement rewrites an entry');
});

test('browser Back and Forward keep the category and reader entries intact', () => {
  const h = harness({ initial: '/p/creator?view=portals' }); h.push(category); h.push(`${category}/pdf`);
  h.go(-1); h.close(); assert.equal(h.path, '/p/creator?view=portals');
  h.go(1); assert.equal(h.path, category); h.go(1); assert.equal(h.path, `${category}/pdf`);
  h.back(); h.close(); assert.equal(h.path, '/p/creator?view=portals');
  assert.deepEqual(h.replacements, []);
});

test('a new PUSH after Back discards old forward observations instead of trusting overwritten history', () => {
  const h = harness({ initial: '/p/creator?view=portals' }); h.push(category); h.push(`${category}/pdf`);
  h.go(-2); h.push('/messages'); h.push(category); h.close();
  assert.equal(h.path, '/portals'); assert.deepEqual(h.replacements, ['/portals']);
  assert.deepEqual(h.traversals, [-2]);
});

test('direct or reloaded category entries use owner and public fallbacks without guessing a predecessor', () => {
  for (const configuration of [{ owner: true, shared: false, initial: category, fallback: '/portals' },
    { owner: false, shared: false, initial: category, fallback: '/p/creator?view=portals' },
    { owner: false, shared: true, initial: '/share/creator/c/art', fallback: '/share/creator' }]) {
    const h = harness({ ...configuration, index: 8 }); h.close();
    assert.equal(h.path, configuration.fallback); assert.deepEqual(h.traversals, []);
    assert.deepEqual(h.replacements, [configuration.fallback]);
  }
});

test('the same-profile public opener is restored, while another profile or non-collection tab is not borrowed', () => {
  const shared = harness({ owner: false, shared: true, initial: '/share/creator?view=portals', scope: 'guest:true' });
  shared.push('/share/creator/c/art'); shared.close();
  assert.equal(shared.path, '/share/creator?view=portals'); assert.deepEqual(shared.traversals, [-1]);
  for (const initial of ['/p/other?view=portals', '/p/creator?view=followers', '/messages', '/portals']) {
    const h = harness({ owner: false, initial }); h.push(category); h.close();
    assert.equal(h.path, '/p/creator?view=portals'); assert.deepEqual(h.traversals, []);
  }
});

test('signout, account changes and WEB release all recorded Portal return ownership', () => {
  for (const next of [null, 'another-account:false', 'guest:false']) {
    const h = harness({ initial: '/p/creator?view=portals' }); h.push(category); h.switchScope(next); h.close();
    assert.equal(h.path, '/portals'); assert.deepEqual(h.traversals, []);
  }
  const web = harness({ mobile: false, initial: '/p/creator?view=portals' }); web.push(category); web.close();
  assert.equal(web.path, '/portals'); assert.deepEqual(web.traversals, []); assert.deepEqual(web.replacements, ['/portals']);
});

test('foreign/unobserved native state cannot justify traversal and an unfinished commit cannot consume another return', () => {
  const direct = harness({ initial: category, index: 4, record: false });
  direct.native({ ...direct.browser, state: { idx: 4, key: 'foreign' } }); direct.close();
  assert.equal(direct.path, '/portals'); assert.deepEqual(direct.traversals, []);
  const pending = harness({ initial: '/p/creator?view=portals' }); pending.push(category);
  pending.native({ pathname: `${category}/pdf`, search: '', hash: '', state: { idx: 2, key: 'not-yet-committed' } });
  pending.close(); assert.deepEqual(pending.traversals, []); assert.deepEqual(pending.replacements, []);
  pending.observe(); assert.equal(pending.history.returnToCollection('owner:false', pending.location, pending.browser, collection, delta => pending.traversals.push(delta)), true);
});

test('repeated dismissal before POP commits traverses only once', () => {
  const h = harness({ initial: '/p/creator?view=portals' }); h.push(category); h.delay(); h.close(); h.close();
  assert.deepEqual(h.traversals, [-1]); assert.deepEqual(h.replacements, []);
});

test('the bounded entry budget falls back rather than skipping an unobserved predecessor', () => {
  const h = harness({ initial: '/p/creator?view=portals' });
  for (let index = 0; index < 33; index++) h.push(`${category}?sort=${index}`);
  h.close(); assert.equal(h.path, '/portals'); assert.deepEqual(h.traversals, []);
});

test('existing direct-reader fallback remains owner Portals/public profile and WEB Back remains native', () => {
  for (const [owner, shared, fallback] of [[true, false, '/portals'], [false, false, '/p/creator'], [false, true, '/share/creator']]) {
    const h = harness({ owner, shared, initial: `${shared ? '/share' : '/p'}/creator/c/art/pdf` }); h.back();
    assert.equal(h.path, fallback); assert.deepEqual(h.traversals, []);
  }
  const web = harness({ mobile: false }); web.push(category); web.push(`${category}/pdf`); web.back();
  assert.equal(web.path, category); assert.deepEqual(web.traversals, [-1]); assert.deepEqual(web.replacements, []);
});

test('closing MOBILE profile Portals restores its opener so one profile Back reaches the exact source screen', () => {
  for (const source of ['/?feed=recent#saved-position', '/search?q=Portalink', '/portalink/san-francisco', '/messages/conversation']) {
    const h = harness({ owner: false, initial: source }); h.push('/p/creator'); h.push('/p/creator?view=portals');
    h.closeProfile(); assert.equal(h.path, '/p/creator'); assert.equal(h.index, 1);
    h.back(); assert.equal(h.path, source); assert.equal(h.index, 0);
    assert.deepEqual(h.traversals, [-1, -1]); assert.deepEqual(h.replacements, []);
    assert.equal(h.entries.filter(entry => entry.path === '/p/creator').length, 1, 'Closing adds no duplicate profile entry');
  }
});

test('repeated profile Portals open and close cycles do not lengthen the route back to the source', () => {
  const h = harness({ owner: false, initial: '/search?q=creator' }); h.push('/p/creator');
  for (let cycle = 0; cycle < 4; cycle++) {
    h.push('/p/creator?view=portals'); h.closeProfile();
    assert.equal(h.path, '/p/creator'); assert.equal(h.index, 1); assert.equal(h.entries.length, 3);
  }
  h.back(); assert.equal(h.path, '/search?q=creator');
  assert.deepEqual(h.traversals, [-1, -1, -1, -1, -1]); assert.deepEqual(h.replacements, []);
});

test('a category and reader roundtrip retains the original profile opener through both chooser dismissals', () => {
  const h = harness({ owner: false, initial: '/portalink/san-francisco' });
  h.push('/p/creator'); h.push('/p/creator?view=portals'); h.push(category); h.push(`${category}/pdf`);
  h.back(); assert.equal(h.path, category);
  h.close(); assert.equal(h.path, '/p/creator?view=portals');
  h.closeProfile(); assert.equal(h.path, '/p/creator');
  h.back(); assert.equal(h.path, '/portalink/san-francisco');
  assert.deepEqual(h.traversals, [-1, -1, -1, -1]); assert.deepEqual(h.replacements, []);
});

test('profile close POP preserves the full search, connection, hash and dock state of its exact opener', () => {
  for (const opener of ['/p/creator?fromSearch=%2Fsearch%3Fq%3Ddesign#wall', '/p/creator?fromConnections=owner&connectionList=followers#connections', '/p/creator?view=projects&layout=grid#catalogue']) {
    const state = { profileFromDock: true, returnFocus: 'creator-card', extra: { preserved: true } };
    const h = harness({ owner: false, initial: '/search?q=design' }); h.push(opener, state);
    const portal = new URL(opener, 'https://portalink.test'); portal.searchParams.set('view', 'portals');
    h.push(portal.pathname + portal.search + portal.hash); h.closeProfile();
    assert.equal(h.path, opener); assert.equal(h.location.state, state); assert.equal(h.browser.state.usr, state);
    assert.equal(h.location.key, 'entry:1'); assert.deepEqual(h.replacements, []);
  }
});

test('direct profile Portals closes only its view query without traversing unknown history', () => {
  for (const record of [true, false]) {
    const h = harness({ owner: false, initial: '/p/creator?view=portals&fromSearch=%2Fsearch%3Fq%3Ddesign&layout=grid#wall', index: 4, record });
    h.closeProfile(); assert.equal(h.path, '/p/creator?fromSearch=%2Fsearch%3Fq%3Ddesign&layout=grid#wall');
    assert.deepEqual(h.traversals, []); assert.deepEqual(h.replacements, ['/p/creator?fromSearch=%2Fsearch%3Fq%3Ddesign&layout=grid#wall']);
  }
});

test('profile chooser close trusts only the immediately preceding same-profile projects entry', () => {
  for (const previous of ['/messages', '/p/other', '/p/creator?view=followers', '/p/creator?view=portals', '/p/creator?view=projects&view=projects']) {
    const h = harness({ owner: false, initial: '/p/creator' }); h.push(previous); h.push('/p/creator?view=portals&layout=list#wall');
    assert.equal(h.history.closeProfileCollection('owner:false', h.location, h.browser, '/p/creator', () => assert.fail('An unrelated predecessor must not be traversed')), false);
    h.closeProfile(); assert.equal(h.path, '/p/creator?layout=list#wall');
    assert.deepEqual(h.traversals, []); assert.deepEqual(h.replacements, ['/p/creator?layout=list#wall']);
  }
  for (const current of ['/p/creator', '/p/creator?view=followers', '/p/creator?view=portals&view=portals', '/p/other?view=portals']) {
    const h = harness({ owner: false }); h.push(current);
    assert.equal(h.history.closeProfileCollection('owner:false', h.location, h.browser, '/p/creator', () => assert.fail('Only one current Portals view is eligible')), false);
  }
});

test('profile chooser double-close and native movement before React commit never consume a second history entry', () => {
  const h = harness({ owner: false, initial: '/search?q=creator' }); h.push('/p/creator'); h.push('/p/creator?view=portals');
  h.delay(); h.closeProfile(); h.closeProfile();
  assert.deepEqual(h.traversals, [-1]); assert.deepEqual(h.replacements, []);
  h.native({ pathname: '/p/creator', search: '', hash: '', state: { idx: 1, key: 'entry:1' } });
  h.closeProfile(); assert.deepEqual(h.traversals, [-1]); assert.deepEqual(h.replacements, []);
  const moving = harness({ owner: false }); moving.push('/p/creator?view=portals');
  moving.native({ pathname: '/p/creator', search: '', hash: '', state: { idx: 0, key: 'initial' } });
  moving.closeProfile(); assert.deepEqual(moving.traversals, []); assert.deepEqual(moving.replacements, []);
});

test('profile close releases stale account ownership and leaves WEB and the owner Portals route on their existing Back flow', () => {
  for (const scope of [null, 'different-account:false', 'guest:false']) {
    const h = harness({ owner: false }); h.push('/p/creator?view=portals'); h.switchScope(scope); h.closeProfile();
    assert.equal(h.path, '/p/creator'); assert.deepEqual(h.traversals, []); assert.deepEqual(h.replacements, ['/p/creator']);
  }
  for (const options of [{ mobile: false, initial: '/p/creator' }, { initial: '/search?q=owner' }]) {
    const h = harness(options); h.push(options.mobile === false ? '/p/creator?view=portals' : '/portals'); h.closeProfile();
    assert.equal(h.path, options.initial); assert.deepEqual(h.traversals, [-1]); assert.deepEqual(h.replacements, []);
  }
});

test('MOBILE Portal Search dismissal restores the exact observed search entry for own and other creators', () => {
  for (const owner of [true, false]) {
    const search = '/portal-search?q=graphic%20design&sort=recent#portal-card-42';
    const state = { origin: 'discover', returnFocus: 'portal-card-42', extra: { preserved: true } };
    const h = harness({ owner, initial: search, initialState: state });
    const searchKey = h.location.key;
    h.push(category); h.close();
    assert.equal(h.path, search);
    assert.equal(h.index, 0);
    assert.equal(h.location.key, searchKey, 'Native POP reveals the original retained screen rather than a reconstructed search');
    assert.equal(h.location.state, state);
    assert.equal(h.browser.state.usr, state);
    assert.deepEqual(h.traversals, [-1]);
    assert.deepEqual(h.replacements, []);
    assert.equal(h.entries.length, 2, 'Dismissal adds no profile or chooser alias that could reopen later');
  }
});

test('a child portal opened directly from Portal Search returns to search rather than inventing its parent', () => {
  const h = harness({ owner: false, initial: '/portal-search?q=application#results' });
  h.context.activeCategory = { parentId: 'design' };
  h.push(category); h.close();
  assert.equal(h.path, '/portal-search?q=application#results');
  assert.deepEqual(h.traversals, [-1]);
  assert.deepEqual(h.replacements, []);
});

test('a searched portal keeps child-to-parent drilldown before the root chooser returns to search', () => {
  const search = '/portal-search?q=design#portals';
  const parent = `${category}?layout=grid#parent-card`;
  const state = { selectedPortal: 'art', returnFocus: 'child-card' };
  const h = harness({ owner: false, initial: search });
  h.push(parent, state);
  const parentKey = h.location.key;
  h.push('/p/creator/c/icons');
  h.context.activeCategoryId = 'icons'; h.context.activeCategory = { parentId: 'art' };
  h.close();
  assert.equal(h.path, parent); assert.equal(h.location.key, parentKey); assert.equal(h.location.state, state);
  h.context.activeCategoryId = 'art'; h.context.activeCategory = null;
  h.close();
  assert.equal(h.path, search); assert.equal(h.index, 0);
  assert.deepEqual(h.traversals, [-1, -1]); assert.deepEqual(h.replacements, []);
});

test('reader Back reveals its searched category and category dismissal returns to the original search', () => {
  const search = '/portal-search?q=photography#portal-12';
  const h = harness({ owner: false, initial: '/?feed=recent' });
  h.push(search);
  const searchKey = h.location.key;
  h.push(category, { fromPortalSearch: true });
  const categoryKey = h.location.key;
  h.push(`${category}/pdf`);
  h.back(); assert.equal(h.path, category); assert.equal(h.location.key, categoryKey);
  h.close(); assert.equal(h.path, search); assert.equal(h.location.key, searchKey);
  assert.deepEqual(h.traversals, [-1, -1]); assert.deepEqual(h.replacements, []);
  h.go(-1);
  assert.equal(h.path, '/?feed=recent', 'The directory Back reaches its own predecessor without reopening a dismissed chooser');
  assert.deepEqual(h.traversals, [-1, -1, -1]);
});

test('category query and sort entries return to their observed Portal Search origin in one bounded traversal', () => {
  const search = '/portal-search?q=design&layout=cards#saved-position';
  const h = harness({ owner: false, initial: search });
  h.push(category); h.replace(`${category}?sort=title`); h.push(`${category}?sort=newest`);
  h.close();
  assert.equal(h.path, search); assert.equal(h.location.key, 'initial');
  assert.deepEqual(h.traversals, [-2]);
  assert.deepEqual(h.replacements, [`${category}?sort=title`], 'Only the deliberate sort replacement rewrites an entry');
});

test('double dismissal and native movement before React commit consume a searched chooser only once', () => {
  const h = harness({ owner: false, initial: '/?feed=recent' });
  h.push('/portal-search?q=design'); h.push(category); h.delay(); h.close(); h.close();
  assert.deepEqual(h.traversals, [-1]); assert.deepEqual(h.replacements, []);
  h.native({ pathname: '/portal-search', search: '?q=design', hash: '', state: { idx: 1, key: 'entry:1' } });
  h.close();
  assert.deepEqual(h.traversals, [-1], 'A retained close callback cannot consume the search or its predecessor');
  assert.deepEqual(h.replacements, []);
});

test('Portal Search return never borrows stale account, missing, overwritten or unrelated predecessors', () => {
  for (const nextScope of [null, 'another-account:false', 'guest:false']) {
    const h = harness({ owner: false, initial: '/portal-search?q=design' });
    h.push(category); h.switchScope(nextScope); h.close();
    assert.equal(h.path, '/p/creator?view=portals'); assert.deepEqual(h.traversals, []);
  }
  const missing = harness({ owner: false, initial: '/portal-search?q=design', record: false });
  missing.push(category); missing.close();
  assert.equal(missing.path, '/p/creator?view=portals'); assert.deepEqual(missing.traversals, []);
  for (const previous of ['/portal-search-other?q=design', '/search?q=design&from=%2Fportal-search', '/messages?returnTo=%2Fportal-search']) {
    const h = harness({ owner: false, initial: '/portal-search?q=old' });
    h.push(previous); h.push(category); h.close();
    assert.equal(h.path, '/p/creator?view=portals'); assert.deepEqual(h.traversals, []);
  }
  const overwritten = harness({ owner: false, initial: '/portal-search?q=old' });
  overwritten.push(category); overwritten.go(-1); overwritten.push('/messages'); overwritten.push(category); overwritten.close();
  assert.equal(overwritten.path, '/p/creator?view=portals'); assert.deepEqual(overwritten.traversals, [-1]);
});

test('WEB category dismissal does not opt into the MOBILE Portal Search return path', () => {
  const h = harness({ mobile: false, owner: false, initial: '/portal-search?q=design' });
  h.push(category); h.close();
  assert.equal(h.path, '/p/creator?view=portals');
  assert.deepEqual(h.traversals, []); assert.deepEqual(h.replacements, ['/p/creator?view=portals']);
});

test('the real hook records only committed native entries and releases its history when MOBILE ownership ends', () => {
  let saved, pending, location, native, scope = 'owner:false';
  const navigations = [];
  const browser = { history: { get state() { return native; } }, location: { pathname: '/p/creator', search: '?view=portals', hash: '' } };
  const { useMobilePortalCollectionReturn } = sourceModule('src/presentation/mobile/useMobilePortalCollectionReturn.ts', {
    react: { useRef: value => saved ??= { current: value }, useLayoutEffect: effect => { pending = effect; } },
    'react-router-dom': { useNavigate: () => delta => navigations.push(delta) },
  }, { window: browser });
  function render(action, commit = true) {
    const close = useMobilePortalCollectionReturn(scope, location, action);
    if (commit) pending();
    return close;
  }
  location = { ...browser.location, key: 'default' }; native = { idx: 0 };
  render('POP');
  browser.location = { pathname: category, search: '', hash: '' }; native = { idx: 1, key: 'category' };
  const notCommitted = render('PUSH');
  assert.equal(notCommitted.returnToCollection(collection), true); assert.deepEqual(navigations, [], 'An old React location cannot traverse native history already moving ahead');
  location = { ...browser.location, key: 'category' };
  const close = render('PUSH'); close.returnToCollection(collection); close.returnToCollection(collection);
  assert.deepEqual(navigations, [-1], 'The actual hook delegates one bounded traversal through useNavigate');
  scope = null; render('POP'); scope = 'owner:false';
  const resumed = render('POP'); assert.equal(resumed.returnToCollection(collection), false, 'Returning from WEB does not reuse old MOBILE predecessors');
  assert.deepEqual(navigations, [-1]);
});

test('the real hook exposes one bounded profile close and rejects old account predecessors', () => {
  let saved, pending, scope = 'visitor:false';
  const navigations = [], browser = { history: { state: { idx: 0 } }, location: { pathname: '/p/creator', search: '?fromSearch=%2Fsearch', hash: '#wall' } };
  let location = { ...browser.location, key: 'default' };
  const { useMobilePortalCollectionReturn } = sourceModule('src/presentation/mobile/useMobilePortalCollectionReturn.ts', {
    react: { useRef: value => saved ??= { current: value }, useLayoutEffect: effect => { pending = effect; } },
    'react-router-dom': { useNavigate: () => delta => navigations.push(delta) },
  }, { window: browser });
  const render = action => { const actions = useMobilePortalCollectionReturn(scope, location, action); pending(); return actions; };
  render('POP');
  browser.location = { ...browser.location, search: '?fromSearch=%2Fsearch&view=portals' }; browser.history.state = { idx: 1, key: 'portals' };
  location = { ...browser.location, key: 'portals' };
  const actions = render('PUSH'); actions.closeProfileCollection('/p/creator'); actions.closeProfileCollection('/p/creator');
  assert.deepEqual(navigations, [-1]);
  scope = 'different-account:false';
  assert.equal(render('POP').closeProfileCollection('/p/creator'), false); assert.deepEqual(navigations, [-1]);
});
