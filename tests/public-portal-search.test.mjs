import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';
import { deferred } from './helpers/hook-harness.mjs';

const routes = sourceModule('src/app/routes.ts', { '../components/navigation': { navigationDestinations: [] } });
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const links = tree => nodes(tree).filter(node => node.type === 'route-link');
const density = tree => nodes(tree).find(node => node.type === 'density-separator');
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && node.props.children === label);
const portal = (id, profileId = 'creator-a', label = `Portal ${id}`) => ({ id, profileId, label, iconName: 'camera', creator: { id: profileId, name: `Creator ${profileId}`, handle: profileId, avatar: `/${profileId}.jpg` } });

function harness(initialQuery = '', account = 'account-a', options = {}) {
  let cursor = 0, dirty = true, mounted = true, tree, params = new URLSearchParams(initialQuery), timer = 0, back = 0;
  let effects = [];
  const slots = [], timers = new Map(), calls = [], navigations = [], coverCalls = [];
  const environment = { presentation: options.presentation ?? 'web' };
  const auth = { isAuthenticated: Boolean(account), isInitializing: false, phase: 'authenticated', user: account ? { id: account } : null, loginSession: {}, requestAuth(view) { navigations.push(view); } };
  const discovery = { listPublicPortals(query, offset) { const response = deferred(); calls.push({ query, offset, response }); return response.promise; } };
  const profileData = { scope: {} };
  const same = (left, right) => left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
  const react = {
    ...React,
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, value => {
        if (!mounted) return;
        const next = typeof value === 'function' ? value(slots[index].value) : value;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; }
      }];
    },
    useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index]; },
    useMemo(factory, dependencies) {
      const index = cursor++;
      if (!same(slots[index]?.dependencies, dependencies)) slots[index] = { dependencies, value: factory() };
      return slots[index].value;
    },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    useLayoutEffect(callback, dependencies) { return react.useEffect(callback, dependencies); },
    useEffect(effect, dependencies) {
      const index = cursor++;
      if (!same(slots[index]?.dependencies, dependencies)) {
        const previous = slots[index]; slots[index] = { dependencies };
        effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = effect(); });
      }
    },
  };
  const { PublicPortalSearchPage } = sourceModule('src/features/portals/PublicPortalSearchPage.tsx', {
    react,
    'react-router-dom': { Link: 'route-link', useNavigate: () => (path, options) => navigations.push({ path, options }), useLocation: () => ({ pathname: '/portal-search', search: params.toString() ? `?${params}` : '', state: { origin: 'profile' } }), useSearchParams: () => [params, (next, options) => { params = new URLSearchParams(next); navigations.push({ search: params.toString(), options }); dirty = true; }] },
    'lucide-react': { ChevronLeftIcon: 'back-icon', SearchIcon: 'search-icon' },
    '../../app/routes': routes,
    '../../contexts/AuthContext': { useAuth: () => auth },
    '../../contexts/ServicesContext': { useServices: () => ({ discovery }) },
    '../../contexts/ProfileDataContext': { useProfileData: () => profileData },
    '../../components/ui/DensitySeparator': { DensitySeparator: 'density-separator' },
    '../../components/ui/InterfaceIcon': { InterfaceIcon: 'interface-icon' },
    '../../components/ui/ResponsiveImage': { ResponsiveImage: 'responsive-image' },
    '../../components/ui/StateViews': { EmptyState: 'empty', ErrorState: 'error', LoadingState: 'loading' },
    '../../presentation/usePresentation': { usePresentation: () => environment.presentation },
    '../../presentation/mobile/MobileBackNavigation': { ScreenBack: 'screen-back', useMobileScreenActive: () => true },
    '../../presentation/mobile/MobileContextActions': { MobileContextButton: 'context-button' },
    './observePortalSearchHeader': { observePortalSearchHeader: () => undefined },
    './public-portal-search.css': {},
    './WebPortalSearchPopup': { WebPortalSearchPopup: 'web-portal-popup' },
    './usePortalCoverBackdrops': { usePortalCoverBackdrops(portals, enabled, boundary) {
      coverCalls.push({ portals, enabled, boundary });
      return { backdrops: options.backdrops ?? {}, onError(key, src) {
        if (options.backdrops?.[key]?.src === src) { delete options.backdrops[key]; dirty = true; }
      } };
    } },
  }, { window: { setTimeout(callback, delay) { timers.set(++timer, { callback, delay }); return timer; }, clearTimeout(id) { timers.delete(id); } } });
  const render = () => {
    cursor = 0; dirty = false; effects = [];
    tree = PublicPortalSearchPage({ onBack() { back++; } });
    for (const effect of effects) effect();
    return tree;
  };
  return {
    calls, auth, navigations, timers, environment, coverCalls,
    get tree() { if (dirty) render(); return tree; },
    get back() { return back; },
    rerender() { dirty = true; return this.tree; },
    visibility() { profileData.scope = {}; dirty = true; return this.tree; },
    search(query) { nodes(this.tree).find(node => node.type === 'input' && node.props.type === 'search').props.onChange({ currentTarget: { value: query } }); return this.tree; },
    runTimers() { const pending = [...timers.values()]; timers.clear(); for (const task of pending) task.callback(); },
    async flush() { for (let index = 0; index < 20; index++) { if (dirty) render(); await Promise.resolve(); } return tree; },
    dispose() { for (const slot of slots) slot?.cleanup?.(); mounted = false; },
  };
}

for (const presentation of ['mobile', 'web']) {
  test(`${presentation} visibility replacement clears portal results and old pagination before a fresh directory read`, async () => {
    const h = harness('', 'account-a', { presentation });
    h.tree; h.runTimers();
    h.calls[0].response.resolve({ items: [portal('blocked')], nextOffset: 30 }); await h.flush();
    assert.equal(links(h.tree).length, 1);
    let retainedPopup;
    if (presentation === 'web') {
      links(h.tree)[0].props.onClick({ button: 0, preventDefault() {}, defaultPrevented: false });
      retainedPopup = nodes(h.tree).find(node => node.type === 'web-portal-popup');
      assert.ok(retainedPopup);
    }
    button(h.tree, 'Show more').props.onClick(); await h.flush();
    assert.equal(h.calls.length, 2);
    const first = h.visibility();
    assert.equal(links(first).length, 0);
    assert.equal(nodes(first).some(node => node.type === 'web-portal-popup'), false);
    retainedPopup?.props.onSelect('creator-a', 'blocked', 'old-project');
    assert.equal(h.navigations.length, 0, 'A callback retained from the hidden popup cannot navigate');
    h.runTimers(); assert.equal(h.calls.length, 3);
    h.calls[1].response.resolve({ items: [portal('stale')], nextOffset: null }); await h.flush();
    assert.equal(links(h.tree).length, 0);
    h.calls[2].response.resolve({ items: [portal('allowed', 'creator-b')], nextOffset: null }); await h.flush();
    assert.deepEqual(links(h.tree).map(node => node.props.to), ['/p/creator-b/c/allowed']);
    h.dispose();
  });
}

test('the portal directory keeps one visible Back control and registers its action only for the active MOBILE screen', () => {
  const h = harness(); const tree = h.tree;
  const wrapper = nodes(tree).find(node => node.type === 'screen-back');
  const back = nodes(tree).filter(node => node.type === 'button' && node.props['aria-label'] === 'Go back');
  assert.ok(wrapper); assert.equal(wrapper.props.visibleOnMobile, true); assert.equal(back.length, 1);
  assert.equal(wrapper.props.action, back[0].props.onClick);
  for (const [presentation, active, enabled, shouldRegister] of [['mobile', true, true, true], ['mobile', false, true, false], ['mobile', true, false, false], ['web', true, true, false]]) {
    const effects = [], registered = [];
    const navigation = { register(action) { registered.push(action); return () => {}; }, registerSwipe() { return () => {}; } };
    const { ScreenBack } = sourceModule('src/presentation/mobile/MobileBackNavigation.tsx', {
      react: { ...React, createContext: initial => ({ initial }), useContext: context => context.initial === null ? navigation : { active, enabled }, useLayoutEffect: effect => effects.push(effect) },
      '../usePresentation': { usePresentation: () => presentation },
      './useMobileBackSwipe': { useMobileBackSwipe() {} },
    });
    const rendered = ScreenBack(wrapper.props); effects.forEach(effect => effect());
    assert.equal(registered.length, shouldRegister ? 1 : 0, `${presentation}/${active}/${enabled}`);
    assert.equal(nodes(rendered).filter(node => node.type === 'button' && node.props['aria-label'] === 'Go back').length, 1);
    if (shouldRegister) registered[0]();
  }
  assert.equal(h.back, 1); back[0].props.onClick(); assert.equal(h.back, 2); h.dispose();
});

test('public portal grid uses creator backdrops, portal names and canonical category links without portal icons', async () => {
  const h = harness();
  assert.equal(nodes(h.tree).some(node => node.type === 'loading'), true);
  h.runTimers(); assert.equal(h.calls.length, 1); assert.equal(h.calls[0].offset, 0);
  h.calls[0].response.resolve({ items: [portal('a'), portal('b', 'creator-b', 'Typography')], nextOffset: null });
  const tree = await h.flush();
  assert.deepEqual(links(tree).map(node => node.props.to), ['/p/creator-a/c/a', '/p/creator-b/c/b']);
  assert.deepEqual(links(tree).map(node => node.props.title), ['Portal a by Creator creator-a', 'Typography by Creator creator-b']);
  assert.deepEqual(nodes(tree).filter(node => node.type === 'responsive-image').map(node => node.props.src), ['/creator-a.jpg', '/creator-b.jpg']);
  assert.deepEqual(nodes(tree).filter(node => node.props.className === 'public-portal-creator-name').map(node => node.props.children), ['by Creator creator-a', 'by Creator creator-b']);
  assert.equal(nodes(tree).some(node => ['public-portal-mark', 'public-portal-glyph', 'public-portal-avatar'].includes(node.props.className)), false);
  assert.equal(button(tree, 'Show more'), undefined);
  nodes(tree).find(node => node.props['aria-label'] === 'Go back').props.onClick(); assert.equal(h.back, 1);
  h.dispose();
});

test('creator accents do not recolor frosted portal cards, captions or the viewer interface', async () => {
  const h = harness(); h.tree; h.runTimers();
  const first = portal('a'), second = portal('b', 'creator-b'), legacy = portal('c', 'creator-c');
  first.creator.accentColor = '#AF1e55'; second.creator.accentColor = '#007a31';
  h.calls[0].response.resolve({ items: [first, second, legacy], nextOffset: null });
  const tree = await h.flush();
  assert.equal(nodes(tree).some(node => node.props.className === 'public-portal-glyph'), false);
  assert.deepEqual(nodes(tree).filter(node => node.type === 'responsive-image').map(node => node.props.src), ['/creator-a.jpg', '/creator-b.jpg', '/creator-c.jpg']);
  assert.ok(links(tree).every(node => node.props.style === undefined));
  assert.ok(nodes(tree).filter(node => node.type === 'responsive-image' || node.props.className === 'profile-collection-name' || node.props.className === 'public-portal-creator-name').every(node => node.props.style === undefined));
  assert.equal(tree.props.style['--portal-search-columns'], 5);
  h.dispose();
});

test('both presentations use the ready creator backdrop and shared title/byline with neutral missing-avatar fallback', async () => {
  const item = portal('long', 'creator-b', 'A long structural engineering portal name');
  const legacy = portal('legacy', 'creator-c', 'Legacy portal');
  const unnamed = portal('unnamed', 'creator-d', 'Uncredited portal');
  item.creator.name = ' A creator with a longer public name ';
  item.creator.avatar = ' /creator-b.jpg ';
  item.creator.accentColor = '#8a44bb';
  legacy.creator.name = ' ';
  legacy.creator.handle = ' creator-c ';
  legacy.creator.avatar = ' ';
  unnamed.creator.name = ' ';
  unnamed.creator.handle = ' ';
  unnamed.creator.avatar = null;
  for (const presentation of ['mobile', 'web']) {
    const h = harness('', 'account-a', { presentation });
    assert.equal(nodes(h.tree).find(node => node.type === 'loading').props.columns, presentation === 'mobile' ? 3 : undefined);
    h.runTimers();
    h.calls[0].response.resolve({ items: [item, legacy, unnamed], nextOffset: null });
    const tree = await h.flush(); const link = links(tree)[0];
    assert.equal(link.props.to, '/p/creator-b/c/long');
    const label = `${item.label} by ${item.creator.name.trim()}`;
    assert.equal(link.props.title, label);
    assert.equal(link.props['aria-label'], label);
    assert.equal(link.props['data-ui-shape'], 'row');
    assert.equal(nodes(link).some(node => ['public-portal-mark', 'public-portal-glyph', 'public-portal-avatar'].includes(node.props.className)), false);
    const crop = nodes(link).find(node => node.props.className === 'public-portal-avatar-crop');
    const backdrop = nodes(link).find(node => node.type === 'responsive-image');
    const caption = nodes(link).find(node => node.props.className === 'public-portal-caption');
    assert.equal(crop.props['aria-hidden'], 'true');
    assert.equal(backdrop.props.src, item.creator.avatar.trim());
    assert.equal(backdrop.props.decorative, true);
    assert.deepEqual(React.Children.toArray(caption.props.children).map(node => node.props.children), [item.label, `by ${item.creator.name.trim()}`]);
    const target = { dataset: {} };
    assert.equal(target.dataset.portalAvatarReady, undefined);
    backdrop.props.onLoad({ currentTarget: target });
    assert.equal(target.dataset.portalAvatarReady, '', 'Only a successfully loaded image receives the ready marker used by the frosted treatment.');
    assert.equal(nodes(link).find(node => node.props.className === 'profile-collection-name').props.children, item.label);
    const legacyLink = links(tree)[1];
    assert.equal(legacyLink.props.to, '/p/creator-c/c/legacy');
    assert.equal(legacyLink.props.title, 'Legacy portal by creator-c');
    assert.equal(legacyLink.props['aria-label'], 'Legacy portal by creator-c');
    assert.equal(nodes(legacyLink).find(node => node.props.className === 'public-portal-creator-name').props.children, 'by creator-c');
    assert.equal(nodes(legacyLink).find(node => node.type === 'responsive-image'), undefined);
    assert.equal(nodes(legacyLink).find(node => node.props.className === 'public-portal-avatar-crop'), undefined);
    const unnamedLink = links(tree)[2];
    assert.equal(unnamedLink.props.title, 'Uncredited portal');
    assert.equal(unnamedLink.props['aria-label'], 'Uncredited portal');
    assert.equal(nodes(unnamedLink).find(node => node.props.className === 'public-portal-creator-name'), undefined);
    assert.equal(nodes(unnamedLink).find(node => node.type === 'responsive-image'), undefined);
    h.dispose();
  }
});

test('switching presentation keeps loaded portal names and canonical links without rereading data', async () => {
  const h = harness('', 'account-a', { presentation: 'mobile' }); h.tree; h.runTimers();
  h.calls[0].response.resolve({ items: [portal('a')], nextOffset: null }); await h.flush();
  for (const presentation of ['web', 'mobile']) {
    h.environment.presentation = presentation;
    const tree = h.rerender();
    assert.deepEqual(links(tree).map(node => node.props.to), ['/p/creator-a/c/a']);
    assert.equal(nodes(tree).find(node => node.props.className === 'profile-collection-name').props.children, 'Portal a');
  }
  assert.equal(h.calls.length, 1); h.dispose();
});

function activate(link, modifiers = {}) {
  let prevented = false;
  link.props.onClick?.({ button: 0, defaultPrevented: false, ...modifiers, preventDefault() { prevented = true; } });
  return prevented;
}

test('WEB plain activation opens a chooser over the retained query and only its chosen project navigates', async () => {
  const h = harness('q=paper&keep=yes'); h.tree; h.runTimers();
  const item = portal('paper'); h.calls[0].response.resolve({ items: [item], nextOffset: null }); await h.flush();
  assert.equal(nodes(h.tree).find(node => node.type === 'h1').props.className, 'sr-only');
  assert.equal(activate(links(h.tree)[0]), true);
  const popup = nodes(h.tree).find(node => node.type === 'web-portal-popup');
  assert.equal(popup.props.portal, item);
  assert.deepEqual(h.navigations, []);
  assert.equal(nodes(h.tree).find(node => node.props.type === 'search').props.value, 'paper');
  popup.props.onSelect('other-creator', 'paper', 'work');
  assert.deepEqual(h.navigations, []);
  popup.props.onSelect('creator-a', 'paper', 'work');
  assert.deepEqual(h.navigations, [{ path: '/p/creator-a/c/paper/work', options: undefined }]);
  assert.equal(nodes(h.tree).find(node => node.type === 'web-portal-popup'), undefined);
  assert.equal(h.calls.length, 1);
  h.dispose();
});

test('WEB modifiers and middle clicks retain the canonical link while MOBILE activation is unchanged', async () => {
  const h = harness(); h.tree; h.runTimers(); h.calls[0].response.resolve({ items: [portal('a')], nextOffset: null }); await h.flush();
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    assert.equal(activate(links(h.tree)[0], modifiers), false);
    assert.equal(nodes(h.tree).find(node => node.type === 'web-portal-popup'), undefined);
    assert.equal(links(h.tree)[0].props.to, '/p/creator-a/c/a');
  }
  h.environment.presentation = 'mobile';
  assert.equal(links(h.rerender())[0].props.onClick, undefined);
  assert.equal(links(h.tree)[0].props.to, '/p/creator-a/c/a');
  h.dispose();
});

test('a chooser is invalidated immediately across query, account, login, presentation and auth transitions', async () => {
  for (const change of [h => h.search('another'), h => { h.auth.user = { id: 'other' }; }, h => { h.auth.loginSession = {}; },
    h => { h.environment.presentation = 'mobile'; }, h => { h.auth.phase = 'signing-out'; }]) {
    const h = harness(); h.tree; h.runTimers(); h.calls[0].response.resolve({ items: [portal('a')], nextOffset: null }); await h.flush();
    activate(links(h.tree)[0]); const old = nodes(h.tree).find(node => node.type === 'web-portal-popup');
    change(h); const tree = h.rerender();
    assert.equal(nodes(tree).find(node => node.type === 'web-portal-popup'), undefined);
    const before = h.navigations.length; old.props.onSelect('creator-a', 'a', 'work');
    assert.equal(h.navigations.length, before, 'A callback from a dismissed scope cannot navigate');
    h.dispose();
  }
});

test('Back closes only the chosen WEB portal and preserves directory data and query', async () => {
  const h = harness('q=art'); h.tree; h.runTimers(); h.calls[0].response.resolve({ items: [portal('a'), portal('b')], nextOffset: null }); await h.flush();
  activate(links(h.tree)[0]); const first = nodes(h.tree).find(node => node.type === 'web-portal-popup');
  activate(links(h.tree)[1]); first.props.onClose();
  const second = nodes(h.tree).find(node => node.type === 'web-portal-popup');
  assert.equal(second.props.portal.id, 'b');
  second.props.onClose();
  assert.equal(nodes(h.tree).find(node => node.type === 'web-portal-popup'), undefined);
  assert.equal(nodes(h.tree).find(node => node.props.type === 'search').props.value, 'art');
  assert.equal(links(h.tree).length, 2); assert.equal(h.calls.length, 1); assert.deepEqual(h.navigations, []);
  h.dispose();
});

test('MOBILE portal density previews and commits the same columns for the grid and loading state without refetching', async () => {
  const h = harness('q=paper', 'account-a', { presentation: 'mobile' });
  assert.equal(density(h.tree).props.label, 'Portals per row');
  assert.equal(density(h.tree).props.maxColumns, 5);
  assert.equal(density(h.tree).props.columns, 3);
  assert.equal(h.tree.props.style['--portal-search-columns'], 3);
  assert.equal(nodes(h.tree).find(node => node.type === 'loading').props.columns, 3);

  h.runTimers();
  h.calls[0].response.resolve({ items: [portal('paper')], nextOffset: 48 });
  await h.flush();
  density(h.tree).props.onPreview(5);
  assert.equal(density(h.tree).props.columns, 5);
  assert.equal(h.tree.props.style['--portal-search-columns'], 5);
  density(h.tree).props.onChange(4);
  assert.equal(density(h.tree).props.columns, 4);
  assert.equal(h.tree.props.style['--portal-search-columns'], 4);
  assert.deepEqual(links(h.tree).map(node => node.props.to), ['/p/creator-a/c/paper']);
  assert.equal(h.calls.length, 1);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.navigations, []);

  button(h.tree, 'Show more').props.onClick();
  assert.equal(h.calls[1].offset, 48);
  h.calls[1].response.resolve({ items: [portal('fold')], nextOffset: null });
  await h.flush();
  assert.equal(links(h.tree).length, 2);
  assert.equal(h.tree.props.style['--portal-search-columns'], 4);

  h.search('photo');
  assert.equal(nodes(h.tree).find(node => node.type === 'loading').props.columns, 4);
  h.runTimers();
  assert.deepEqual(h.calls.map(call => [call.query, call.offset]), [['paper', 0], ['paper', 48], ['photo', 0]]);
  h.calls[2].response.resolve({ items: [portal('photo')], nextOffset: null });
  await h.flush();
  h.environment.presentation = 'web';
  assert.equal(density(h.rerender()), undefined, 'WEB has no per-row adjustment');
  assert.equal(h.tree.props.style['--portal-search-columns'], 5);
  h.environment.presentation = 'mobile';
  assert.equal(density(h.rerender()).props.columns, 4);
  h.environment.presentation = 'web';
  assert.equal(density(h.rerender()), undefined);
  assert.equal(h.tree.props.style['--portal-search-columns'], 5);
  assert.deepEqual(links(h.tree).map(node => node.props.to), ['/p/creator-a/c/photo']);
  h.dispose();
});

test('WEB uses a fixed five-column directory without density or reset controls in loading and result states', async () => {
  const h = harness();
  for (const tree of [h.tree]) {
    assert.equal(tree.props.style['--portal-search-columns'], 5);
    assert.equal(density(tree), undefined);
    assert.equal(button(tree, 'Reset layout'), undefined);
  }
  h.runTimers(); h.calls[0].response.resolve({ items: [portal('a')], nextOffset: null });
  const tree = await h.flush();
  assert.equal(tree.props.style['--portal-search-columns'], 5);
  assert.equal(density(tree), undefined);
  assert.equal(links(tree)[0].props['data-portal-backdrop-profile'], 'creator-a');
  assert.equal(h.coverCalls.at(-1).enabled, true);
  h.dispose();
});

test('WEB cover backdrops preserve captions and fall back to the creator photo on image failure while MOBILE keeps its existing photo', async () => {
  const backdrops = { 'creator-a:a': { src: '/first-project.webp', srcSet: '/first-project.webp 400w', width: 400, height: 250 } };
  const h = harness('', 'account-a', { backdrops }); h.tree; h.runTimers();
  h.calls[0].response.resolve({ items: [portal('a')], nextOffset: null }); await h.flush();
  let image = nodes(h.tree).find(node => node.type === 'responsive-image');
  assert.equal(image.props.src, '/first-project.webp');
  assert.equal(image.props.srcSet, '/first-project.webp 400w');
  assert.equal(image.props.decorative, true);
  assert.equal(links(h.tree)[0].props['aria-label'], 'Portal a by Creator creator-a');
  image.props.onError();
  image = nodes(h.tree).find(node => node.type === 'responsive-image');
  assert.equal(image.props.src, '/creator-a.jpg');
  assert.equal(image.props.onError, undefined);
  backdrops['creator-a:a'] = { src: '/first-project.webp' };
  h.environment.presentation = 'mobile'; h.rerender();
  assert.equal(nodes(h.tree).find(node => node.type === 'responsive-image').props.src, '/creator-a.jpg');
  assert.equal(links(h.tree)[0].props['data-portal-backdrop-profile'], undefined);
  assert.equal(h.coverCalls.at(-1).enabled, false);
  assert.equal(density(h.tree).props.columns, 3);
  h.dispose();
});

test('portal name search is debounced and preserved in the canonical URL without a new history entry per key', async () => {
  const h = harness('q=old&keep=yes'); h.tree;
  assert.equal([...h.timers.values()][0].delay, 220);
  h.search(' Photo '); h.search('Photography');
  assert.equal(h.timers.size, 1); assert.equal(h.calls.length, 0);
  h.runTimers(); assert.deepEqual(h.calls.map(call => [call.query, call.offset]), [['Photography', 0]]);
  assert.equal(h.navigations.at(-1).search, 'q=Photography&keep=yes');
  assert.equal(h.navigations.at(-1).options.replace, true);
  assert.equal(h.navigations.at(-1).options.state.origin, 'profile');
  h.calls[0].response.resolve({ items: [], nextOffset: null });
  assert.equal(nodes(await h.flush()).find(node => node.type === 'empty').props.title, 'No portals found');
  h.search('   '); h.runTimers(); assert.equal(h.calls[1].query, '');
  h.calls[1].response.resolve({ items: [], nextOffset: null });
  assert.equal(nodes(await h.flush()).find(node => node.type === 'empty').props.title, 'No public portals yet');
  h.dispose();
});

test('a late search response never replaces the current query or exposes old cards while a new search loads', async () => {
  const h = harness(); h.tree; h.runTimers();
  h.search('new'); assert.equal(links(h.tree).length, 0); h.runTimers();
  h.calls[1].response.resolve({ items: [portal('new')], nextOffset: null }); await h.flush();
  h.calls[0].response.resolve({ items: [portal('old')], nextOffset: 48 });
  assert.deepEqual(links(await h.flush()).map(node => node.props.to), ['/p/creator-a/c/new']);
  h.search('next'); assert.equal(links(h.tree).length, 0); assert.equal(nodes(h.tree).some(node => node.type === 'loading'), true);
  h.dispose();
});

test('pagination uses the service cursor, dedupes overlapping portals and prevents simultaneous page reads', async () => {
  const h = harness(); h.tree; h.runTimers();
  h.calls[0].response.resolve({ items: [portal('a'), portal('b')], nextOffset: 48 }); await h.flush();
  const more = button(h.tree, 'Show more'); more.props.onClick(); more.props.onClick();
  assert.equal(h.calls.length, 2); assert.equal(h.calls[1].offset, 48);
  assert.equal(button(h.tree, 'Show more').props.disabled, true);
  h.calls[1].response.resolve({ items: [portal('b'), portal('c', 'creator-c')], nextOffset: null });
  assert.deepEqual(links(await h.flush()).map(node => node.props.to), ['/p/creator-a/c/a', '/p/creator-a/c/b', '/p/creator-c/c/c']);
  assert.equal(button(h.tree, 'Show more'), undefined); h.dispose();
});

test('a failed extra page retains results and retries that page instead of discarding the loaded directory', async () => {
  const h = harness(); h.tree; h.runTimers();
  h.calls[0].response.resolve({ items: [portal('a')], nextOffset: 48 }); await h.flush();
  button(h.tree, 'Show more').props.onClick(); h.calls[1].response.reject(new Error('network detail'));
  const failed = await h.flush(); const error = nodes(failed).find(node => node.type === 'error');
  assert.equal(error.props.title, 'More portals could not be loaded'); assert.equal(links(failed).length, 1);
  assert.doesNotMatch(error.props.description, /network detail/);
  error.props.onRetry(); assert.equal(h.calls[2].offset, 48);
  h.calls[2].response.resolve({ items: [portal('b')], nextOffset: null });
  assert.equal(links(await h.flush()).length, 2); h.dispose();
});

test('an older next page cannot append cards or an error to a different search', async () => {
  for (const finish of ['resolve', 'reject']) {
    const h = harness(); h.tree; h.runTimers();
    h.calls[0].response.resolve({ items: [portal('a')], nextOffset: 48 }); await h.flush();
    button(h.tree, 'Show more').props.onClick();
    h.search('new'); h.runTimers();
    h.calls[2].response.resolve({ items: [portal('new')], nextOffset: null }); await h.flush();
    if (finish === 'resolve') h.calls[1].response.resolve({ items: [portal('old-page')], nextOffset: 96 });
    else h.calls[1].response.reject(new Error('old query failure'));
    const tree = await h.flush();
    assert.deepEqual(links(tree).map(node => node.props.to), ['/p/creator-a/c/new']);
    assert.equal(nodes(tree).some(node => node.type === 'error'), false); h.dispose();
  }
});

test('initial failure offers retry and never fabricates directory cards', async () => {
  const h = harness(); h.tree; h.runTimers(); h.calls[0].response.reject(new Error('read refused'));
  const failed = await h.flush(); const error = nodes(failed).find(node => node.type === 'error');
  assert.equal(error.props.title, 'Public portals could not be loaded'); assert.equal(links(failed).length, 0);
  error.props.onRetry(); h.tree; h.runTimers(); assert.equal(h.calls[1].offset, 0);
  h.calls[1].response.resolve({ items: [portal('recovered')], nextOffset: null });
  assert.equal(links(await h.flush()).length, 1); h.dispose();
});

test('sign-out immediately hides portal results and late account responses cannot cross a new login identity', async () => {
  const h = harness(); h.tree; h.runTimers();
  h.calls[0].response.resolve({ items: [portal('a')], nextOffset: 48 }); await h.flush();
  button(h.tree, 'Show more').props.onClick();
  h.auth.isAuthenticated = false; h.auth.user = null; h.auth.loginSession = {};
  assert.equal(links(h.rerender()).length, 0); assert.equal(nodes(h.tree).find(node => node.type === 'input').props.disabled, true);
  h.calls[1].response.resolve({ items: [portal('old-account')], nextOffset: null }); await h.flush();
  assert.equal(links(h.tree).length, 0); assert.equal(h.calls.length, 2);
  h.auth.isAuthenticated = true; h.auth.user = { id: 'account-b' }; h.auth.loginSession = {};
  h.rerender(); h.runTimers(); h.calls[2].response.resolve({ items: [portal('b', 'creator-b')], nextOffset: null });
  assert.deepEqual(links(await h.flush()).map(node => node.props.to), ['/p/creator-b/c/b']); h.dispose();
});

test('same-account relogin invalidates an older request and authentication transitions perform no reads', async () => {
  const h = harness(); h.tree; h.runTimers();
  h.auth.loginSession = {}; h.rerender(); h.runTimers();
  h.calls[0].response.resolve({ items: [portal('stale')], nextOffset: null }); await h.flush();
  assert.equal(links(h.tree).length, 0);
  h.calls[1].response.resolve({ items: [portal('current')], nextOffset: null }); await h.flush(); assert.equal(links(h.tree).length, 1);
  h.auth.phase = 'signing-out'; assert.equal(links(h.rerender()).length, 0);
  h.runTimers(); assert.equal(h.calls.length, 2); h.dispose();
  const signedOut = harness('', null); signedOut.tree; signedOut.runTimers(); assert.equal(signedOut.calls.length, 0);
  nodes(signedOut.tree).find(node => node.type === 'empty').props.action.onClick(); assert.deepEqual(signedOut.navigations, ['signIn']); signedOut.dispose();
});
