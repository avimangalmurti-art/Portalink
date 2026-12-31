import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
function compile(path, globals) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, ...globals });
  return exports;
}
const DEVICE_KEY = 'portalinknetworks.deviceAppearanceMode';
test('public mobile appearance previews and persists without rewriting platform choices', () => {
  const storage = new Map([['portalinknetworks.interfaceAppearance.mobile', JSON.stringify({ mode: 'light', accentColor:'#ff0000' })]]);
  const h = harness({ storage, namespace: 'public' });
  assert.equal(h.render('mobile').theme, 'light');
  h.render('mobile').chooseAppearance({ mode:'dark', accentColor:'#00ff00', highContrast:true });
  assert.equal(h.render('mobile').theme, 'dark');
  assert.equal(JSON.parse(storage.get('portalinknetworks.interfaceAppearance.mobile')).mode, 'light');
  const savedPublic = JSON.parse(storage.get('portalinknetworks.publicAppearance.mobile'));
  assert.equal(savedPublic.mode, 'dark'); assert.equal(savedPublic.highContrast, true);
  const returning = harness({ storage, namespace:'public' });
  assert.equal(returning.render('mobile').accentColor, '#00ff00');
  returning.render('mobile').chooseMode('auto'); returning.setDevice(true);
  assert.equal(returning.render('mobile').theme, 'dark');
});

test('public mobile starts with standard contrast and translucency and persists visitor choices', () => {
  const platformKey = 'portalinknetworks.interfaceAppearance.mobile';
  const publicKey = 'portalinknetworks.publicAppearance.mobile';
  const storage = new Map([[platformKey, JSON.stringify({ reduceTranslucency: true, highContrast: true })]]);
  const firstVisit = harness({ storage, namespace: 'public' });
  assert.equal(firstVisit.render('mobile').reduceTranslucency, false);
  assert.equal(firstVisit.render('mobile').highContrast, false);
  firstVisit.render('mobile').chooseAppearance({ reduceTranslucency: true, highContrast: true });
  assert.equal(firstVisit.render('mobile').reduceTranslucency, true);
  assert.equal(JSON.parse(storage.get(publicKey)).reduceTranslucency, true);
  assert.equal(JSON.parse(storage.get(platformKey)).reduceTranslucency, true);
  firstVisit.dispose();

  const returning = harness({ storage, namespace: 'public' });
  assert.equal(returning.render('mobile').reduceTranslucency, true);
  assert.equal(returning.render('mobile').highContrast, true);
  returning.dispose();
});
const scopedKey = presentation => `portalinknetworks.interfaceAppearance.${presentation}`;
const publicKey = presentation => `portalinknetworks.publicAppearance.${presentation}`;
const saved = (storage, presentation = 'web', namespace = 'platform') => JSON.parse(storage.get(namespace === 'public' ? publicKey(presentation) : scopedKey(presentation)));
function harness({ dark = false, legacy = false, storage = new Map(), blockedStorage = false, mediaAvailable = true, server = false, namespace = 'platform', options, preferences: sharedPreferences, eventHub } = {}) {
  let cursor = 0;
  const slots = [];
  const mediaListeners = new Set(), windowListeners = new Map(), documentListeners = new Map();
  const media = { matches: dark };
  if (legacy) {
    media.addListener = fn => mediaListeners.add(fn);
    media.removeListener = fn => mediaListeners.delete(fn);
  } else {
    media.addEventListener = (_, fn) => mediaListeners.add(fn);
    media.removeEventListener = (_, fn) => mediaListeners.delete(fn);
  }
  const window = {
    localStorage: {
      getItem(key) { if (blockedStorage) throw Error('Blocked'); return storage.get(key) ?? null; },
      setItem(key, value) { if (blockedStorage) throw Error('Blocked'); storage.set(key, value); },
    },
    matchMedia: mediaAvailable ? () => media : undefined,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    dispatchEvent: event => {
      for (const listener of eventHub?.get(event.type) ?? [windowListeners.get(event.type)].filter(Boolean)) listener(event);
      return true;
    },
    addEventListener(key, fn) {
      windowListeners.set(key, fn);
      if (eventHub) { if (!eventHub.has(key)) eventHub.set(key, new Set()); eventHub.get(key).add(fn); }
    },
    removeEventListener(key, fn) { windowListeners.delete(key); eventHub?.get(key)?.delete(fn); },
  };
  const document = { visibilityState: 'visible', addEventListener: (key, fn) => documentListeners.set(key, fn), removeEventListener: key => documentListeners.delete(key) };
  const globals = server ? {} : { window, document };
  const preferences = sharedPreferences ?? compile('../src/utils/appearancePreferences.ts', globals);
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { value: typeof initial === 'function' ? initial() : initial }; return [slots[i].value, next => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!(i in slots) || !deps || deps.some((value, n) => !Object.is(value, slots[i].deps[n]))) slots[i] = { deps, callback: fn };
      return slots[i].callback;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!(i in slots) || deps.some((value, n) => value !== slots[i].deps[n])) {
        slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() };
      }
    },
  };
  const { useDeviceAppearance } = compile('../src/hooks/useDeviceAppearance.ts', { ...globals, require: name => name === 'react' ? react : preferences });
  return {
    storage, mediaListeners, windowListeners, documentListeners, document, preferences,
    render(presentation = 'web', nextNamespace = namespace, nextOptions = options) { namespace = nextNamespace; options = nextOptions; cursor = 0; return useDeviceAppearance(presentation, namespace, options); },
    setDevice(next, notify = true) { media.matches = next; if (notify) mediaListeners.forEach(fn => fn()); },
    dispose() { slots.forEach(slot => slot.cleanup?.()); },
  };
}

test('new WEB defaults choose the brightest available grey for the starting System appearance', () => {
  const tokens = compile('../src/data/navButtonTokens.ts', {});
  for (const namespace of ['platform', 'public']) for (const dark of [false, true]) {
    const h = harness({ dark, namespace });
    const web = h.render('web'), expected = dark ? 'gray' : 'gray6';
    assert.equal(web.mode, 'auto');
    assert.equal(web.systemGray, expected);
    assert.equal(tokens.resolveSystemGray(web.systemGray, web.theme), dark ? '#8E8E93' : '#F2F2F7');
    assert.equal(saved(h.storage, 'web', namespace).systemGray, expected, 'The initial resolved choice is persisted through the existing preference writer');
    assert.equal(h.render('mobile').systemGray, 'gray6', 'The phone default is unchanged in either System appearance');
    h.dispose();
  }
});

test('WEB records without a valid grey use their own starting mode rather than the opposite OS appearance', () => {
  for (const [dark, mode, expected] of [
    [true, 'light', 'gray6'], [false, 'dark', 'gray'],
    [true, 'auto', 'gray'], [false, 'auto', 'gray6'],
  ]) for (const invalid of [undefined, 'gray99', '#ffffff', null]) {
    const storage = new Map([[scopedKey('web'), JSON.stringify({ mode, systemGray: invalid })]]);
    const h = harness({ dark, storage });
    assert.equal(h.render('web').mode, mode);
    assert.equal(h.render('web').systemGray, expected);
    assert.equal(saved(storage).systemGray, expected);
    h.dispose();
  }
  for (const [dark, mode, expected] of [[true, 'light', 'gray6'], [false, 'dark', 'gray']]) {
    const h = harness({ dark, storage: new Map([[DEVICE_KEY, mode], [scopedKey('web'), '{broken']]) });
    assert.equal(h.render('web').systemGray, expected, 'An invalid record retains the explicit device-mode fallback');
    h.dispose();
  }
});

test('valid scoped and legacy WEB greys remain choices, including previously stored gray6', () => {
  for (const dark of [false, true]) for (const gray of ['gray', 'gray2', 'gray3', 'gray4', 'gray5', 'gray6']) {
    const explicit = harness({ dark, storage: new Map([[scopedKey('web'), JSON.stringify({ mode: 'auto', systemGray: gray })]]) });
    assert.equal(explicit.render('web').systemGray, gray);
    explicit.setDevice(!dark);
    assert.equal(explicit.render('web').systemGray, gray);
    assert.equal(saved(explicit.storage).systemGray, gray);
    explicit.dispose();

    const storage = new Map([['portalinknetworks.navSystemGray', gray]]), legacy = harness({ dark, storage });
    assert.equal(legacy.render('web').systemGray, gray, 'A legacy palette choice takes priority over the new default');
    assert.equal(legacy.render('mobile').systemGray, gray);
    assert.equal(storage.get('portalinknetworks.navSystemGray'), gray, 'The legacy preference is read, not rewritten');
    legacy.dispose();
  }
});

test('malformed legacy grey ids fall back to the brightest WEB starting grey without changing MOBILE handling', () => {
  const legacyKey = 'portalinknetworks.navSystemGray';
  for (const invalid of ['gray99', '#ffffff', ' gray', 'GRAY', 'url(evil)']) {
    for (const [dark, mode, expected] of [
      [false, undefined, 'gray6'], [true, undefined, 'gray'],
      [true, 'light', 'gray6'], [false, 'dark', 'gray'],
    ]) {
      const storage = new Map([[legacyKey, invalid]]);
      if (mode) storage.set(scopedKey('web'), JSON.stringify({ mode }));
      const h = harness({ dark, storage });
      assert.equal(h.render('web').systemGray, expected);
      assert.equal(saved(storage).systemGray, expected);
      assert.equal(h.render('mobile').systemGray, invalid, 'The desktop correction leaves the existing phone fallback behavior intact');
      assert.equal(storage.get(legacyKey), invalid, 'Validation does not rewrite the legacy key');
      h.dispose();
    }
    const chosen = harness({ dark: true, storage: new Map([[legacyKey, invalid], [scopedKey('web'), JSON.stringify({ mode: 'dark', systemGray: 'gray2' })]]) });
    assert.equal(chosen.render('web').systemGray, 'gray2', 'A valid scoped choice still takes priority');
    chosen.dispose();
  }
});

test('a starting WEB grey stays selected across System changes and later explicit choices remain editable', () => {
  const storage = new Map(), h = harness({ dark: true, storage });
  assert.equal(h.render('web').systemGray, 'gray');
  h.setDevice(false);
  assert.equal(h.render('web').theme, 'light');
  assert.equal(h.render('web').systemGray, 'gray', 'The existing palette contract stores one id rather than reselecting it on theme changes');
  h.dispose();
  const returning = harness({ dark: false, storage });
  assert.equal(returning.render('web').systemGray, 'gray');
  returning.render('web').chooseAppearance({ systemGray: 'gray4' });
  assert.equal(returning.render('web').systemGray, 'gray4');
  assert.equal(saved(storage).systemGray, 'gray4');
  returning.dispose();
});

test('the WEB grey default preserves platform and public MOBILE defaults and independent saved choices', () => {
  const platformKey = scopedKey('mobile'), publicKey = 'portalinknetworks.publicAppearance.mobile';
  for (const namespace of ['platform', 'public']) for (const dark of [false, true]) {
    const fresh = harness({ dark, namespace });
    assert.equal(fresh.render('mobile').systemGray, 'gray6');
    fresh.dispose();
    const platform = { mode: 'dark', accentColor: '#30D158', systemGray: 'gray4', highContrast: true, reduceTranslucency: true };
    const visitor = { mode: 'light', accentColor: '#FF375F', systemGray: 'gray2', highContrast: false, reduceTranslucency: false };
    const storage = new Map([[platformKey, JSON.stringify(platform)], [publicKey, JSON.stringify(visitor)]]);
    const h = harness({ dark, namespace, storage });
    h.render('web');
    assert.equal(h.render('mobile').systemGray, namespace === 'public' ? visitor.systemGray : platform.systemGray);
    assert.deepEqual(JSON.parse(storage.get(platformKey)), platform);
    assert.deepEqual(JSON.parse(storage.get(publicKey)), visitor);
    h.dispose();
  }
});

test('fresh WEB and MOBILE start Pink in both themes and preserve saved colour choices', () => {
  for (const namespace of ['platform', 'public']) for (const dark of [false, true]) {
    const h = harness({ dark, namespace });
    for (const presentation of ['web', 'mobile']) {
      assert.equal(h.render(presentation).accentColor, '#FF375F');
      assert.equal(h.render(presentation).theme, dark ? 'dark' : 'light');
    }
    h.dispose();
  }
  for (const [entries, web, mobile] of [
    [[['portalinknetworks.accentColor', '#007AFF']], '#007AFF', '#007AFF'],
    [[[scopedKey('mobile'), JSON.stringify({ accentColor: '#0A84FF' })]], '#FF375F', '#0A84FF'],
    [[[scopedKey('web'), JSON.stringify({ accentColor: '#BF5AF2' })]], '#BF5AF2', '#FF375F'],
  ]) {
    const storage = new Map(entries), h = harness({ storage });
    assert.equal(h.render('web').accentColor, web);
    assert.equal(h.render('mobile').accentColor, mobile);
    h.dispose();
    const returning = harness({ storage });
    assert.equal(returning.render('web').accentColor, web);
    assert.equal(returning.render('mobile').accentColor, mobile);
    returning.dispose();
  }
  for (const accent of ['#3a83f7', '#0A84FF', '#123456']) {
    const storage = new Map([[scopedKey('web'), JSON.stringify({ mode: 'dark', accentColor: '#FF375F', webDarkAccentColor: accent, webDarkPublicAccentColor: accent })]]);
    for (const namespace of ['platform', 'public']) {
      for (let visit = 0; visit < 2; visit++) {
        const h = harness({ storage, namespace });
        assert.equal(h.render('web').accentColor, accent);
        assert.equal(h.render('web').publicAccentColor, accent);
        h.render('web').chooseMode('light'); assert.equal(h.render('web').accentColor, '#FF375F');
        h.render('web').chooseMode('dark'); assert.equal(h.render('web').accentColor, accent);
        assert.equal(saved(storage, 'web', namespace).webDarkAccentColor, accent);
        assert.equal(saved(storage, 'web', namespace).webDarkPublicAccentColor, accent);
        h.dispose();
      }
    }
  }
});

test('WEB dark defaults resolve over raw legacy/light values without persisting a preset or changing MOBILE', () => {
  const raw = { mode: 'dark', accentColor: '#BF5AF2', publicAccentColor: '#FF9500', systemGray: 'gray3', highContrast: true, reduceTranslucency: false };
  const mobile = { mode: 'dark', accentColor: '#30D158', systemGray: 'gray5', highContrast: false, reduceTranslucency: false };
  const storage = new Map([[scopedKey('web'), JSON.stringify(raw)], [scopedKey('mobile'), JSON.stringify(mobile)]]);
  const h = harness({ storage });
  const dark = h.render('web');
  assert.equal(dark.accentColor, '#FF375F'); assert.equal(dark.publicAccentColor, '#FF375F');
  assert.equal(dark.reduceTranslucency, true); assert.equal(dark.brandingAccentColor, raw.accentColor);
  assert.equal(dark.systemGray, raw.systemGray); assert.equal(dark.highContrast, true);
  assert.deepEqual(saved(storage), raw, 'The effective dark defaults never become stored light or explicit dark choices');
  assert.deepEqual(saved(storage, 'mobile'), mobile);
  dark.chooseMode('light');
  const light = h.render('web');
  assert.equal(light.accentColor, raw.accentColor); assert.equal(light.publicAccentColor, raw.publicAccentColor);
  assert.equal(light.reduceTranslucency, false);
  light.chooseMode('dark'); assert.equal(h.render('web').accentColor, '#FF375F');
  const phone = h.render('mobile'); assert.equal(phone.accentColor, mobile.accentColor); assert.equal(phone.reduceTranslucency, false);
  assert.deepEqual(saved(storage, 'mobile'), mobile); h.dispose();
});

test('explicit WEB dark Accent and Translucency choices persist independently through reload and mode switches', () => {
  const raw = { mode: 'light', accentColor: '#FF375F', publicAccentColor: '#FF9500', systemGray: 'gray6', highContrast: false, reduceTranslucency: false };
  const storage = new Map([[scopedKey('web'), JSON.stringify(raw)]]);
  const h = harness({ storage }); const initialPhone = h.render('mobile');
  h.render('web').chooseAppearance({ mode: 'dark', accentColor: '#30D158', publicAccentColor: '#BF5AF2', reduceTranslucency: false, highContrast: true, systemGray: 'gray4' });
  const chosen = h.render('web');
  assert.equal(chosen.accentColor, '#30D158'); assert.equal(chosen.publicAccentColor, '#BF5AF2'); assert.equal(chosen.reduceTranslucency, false);
  assert.deepEqual(saved(storage), { ...raw, mode: 'dark', highContrast: true, systemGray: 'gray4', webDarkAccentColor: '#30D158', webDarkPublicAccentColor: '#BF5AF2', webDarkReduceTranslucency: false });
  assert.equal(chosen.brandingAccentColor, '#30D158', 'An explicit dark choice remains available to legacy branding initialization');
  for (const key of ['mode', 'accentColor', 'systemGray', 'highContrast', 'reduceTranslucency']) assert.equal(h.render('mobile')[key], initialPhone[key]);
  h.dispose();
  const returning = harness({ storage });
  assert.equal(returning.render('web').accentColor, '#30D158'); assert.equal(returning.render('web').reduceTranslucency, false);
  returning.render('web').chooseAppearance({ mode: 'light', accentColor: '#32ADE6', publicAccentColor: '#FFCC00', reduceTranslucency: true });
  const light = returning.render('web');
  assert.equal(light.accentColor, '#32ADE6'); assert.equal(light.publicAccentColor, '#FFCC00'); assert.equal(light.reduceTranslucency, true);
  returning.render('web').chooseMode('dark');
  const dark = returning.render('web');
  assert.equal(dark.accentColor, '#30D158'); assert.equal(dark.publicAccentColor, '#BF5AF2'); assert.equal(dark.reduceTranslucency, false);
  assert.equal(saved(storage).accentColor, '#32ADE6'); assert.equal(saved(storage).webDarkAccentColor, '#30D158');
  returning.dispose();
});

test('System-mode palette patches target the current OS theme without bleeding into the other theme', () => {
  const h = harness();
  h.render('web').chooseAppearance({ mode: 'auto', accentColor: '#FF9500', reduceTranslucency: false });
  assert.equal(h.render('web').accentColor, '#FF9500');
  h.setDevice(true);
  assert.equal(h.render('web').accentColor, '#FF375F'); assert.equal(h.render('web').reduceTranslucency, true);
  h.render('web').chooseAppearance({ accentColor: '#BF5AF2', reduceTranslucency: false });
  assert.equal(h.render('web').accentColor, '#BF5AF2'); assert.equal(h.render('web').reduceTranslucency, false);
  h.setDevice(false);
  assert.equal(h.render('web').accentColor, '#FF9500'); assert.equal(h.render('web').reduceTranslucency, false);
  h.setDevice(true, false);
  h.render('web').chooseAppearance({ mode: 'auto', accentColor: '#30D158' });
  assert.equal(h.render('web').accentColor, '#30D158', 'Selecting System re-reads a missed OS change before routing the mixed patch');
  assert.equal(saved(h.storage).accentColor, '#FF9500'); assert.equal(saved(h.storage).webDarkAccentColor, '#30D158');
  h.dispose();
});

test('WEB dark flat preferences validate independently and public WEB has its own key', () => {
  const raw = { mode: 'dark', accentColor: '#FF375F', reduceTranslucency: false, webDarkAccentColor: '#00ad3a', webDarkPublicAccentColor: '#ad7bf9', webDarkReduceTranslucency: false };
  const storage = new Map([[scopedKey('web'), JSON.stringify(raw)]]);
  const h = harness({ storage });
  assert.equal(h.preferences.interfaceAppearanceKey('web', 'public'), publicKey('web'));
  assert.notEqual(h.preferences.interfaceAppearanceKey('web', 'public'), scopedKey('web'));
  assert.equal(h.preferences.readInterfaceAppearance('web').webDarkAccentColor, '#00ad3a');
  assert.equal(h.render('web').accentColor, '#00ad3a'); assert.equal(h.render('web').reduceTranslucency, false);
  h.dispose();
  storage.set(scopedKey('web'), JSON.stringify({ ...raw, webDarkAccentColor: 'red; color: white', webDarkPublicAccentColor: '#abc', webDarkReduceTranslucency: 'false' }));
  const invalid = harness({ storage });
  assert.equal(invalid.render('web').accentColor, '#FF375F'); assert.equal(invalid.render('web').publicAccentColor, '#FF375F');
  assert.equal(invalid.render('web').reduceTranslucency, true); assert.equal(saved(storage).accentColor, raw.accentColor);
  assert.equal(saved(storage).webDarkAccentColor, undefined); assert.equal(saved(storage).webDarkReduceTranslucency, undefined);
  invalid.dispose();
});

test('WEB dark choices sync only within their namespace and keep the opposite namespace and MOBILE intact', () => {
  const raw = { mode: 'dark', accentColor: '#FF375F', publicAccentColor: '#FF9500', reduceTranslucency: false };
  const storage = new Map([[scopedKey('web'), JSON.stringify(raw)]]), eventHub = new Map();
  const home = harness({ storage, eventHub }), app = harness({ storage, eventHub });
  const visitor = harness({ storage, eventHub, namespace: 'public' }), otherVisitor = harness({ storage, eventHub, namespace: 'public' });
  home.render('web'); app.render('web'); visitor.render('web'); otherVisitor.render('web');
  const publicMobile = JSON.stringify(visitor.render('mobile'));
  home.render('web').chooseAppearance({ accentColor: '#30D158', reduceTranslucency: false }); home.render('web');
  assert.equal(app.render('web').accentColor, '#30D158'); assert.equal(app.render('web').reduceTranslucency, false);
  assert.equal(visitor.render('web').accentColor, '#FF375F', 'Public WEB keeps its initial snapshot after a platform choice');
  visitor.render('web').chooseAppearance({ publicAccentColor: '#BF5AF2' }); visitor.render('web');
  assert.equal(otherVisitor.render('web').publicAccentColor, '#BF5AF2');
  assert.equal(app.render('web').publicAccentColor, '#FF375F'); assert.equal(app.render('web').accentColor, '#30D158');
  assert.equal(saved(storage).accentColor, raw.accentColor); assert.equal(saved(storage).publicAccentColor, raw.publicAccentColor);
  assert.equal(saved(storage, 'web', 'public').webDarkPublicAccentColor, '#BF5AF2');
  assert.equal(JSON.stringify(visitor.render('mobile')), publicMobile);
  storage.set(scopedKey('web'), JSON.stringify({ ...saved(storage), webDarkAccentColor: '#32ADE6', webDarkReduceTranslucency: true }));
  app.windowListeners.get('storage')({ key: scopedKey('web') });
  assert.equal(app.render('web').accentColor, '#32ADE6'); assert.equal(app.render('web').reduceTranslucency, true);
  assert.equal(visitor.render('web').accentColor, '#FF375F');
  home.dispose(); app.dispose(); visitor.dispose(); otherVisitor.dispose();
  assert.ok([...eventHub.values()].every(listeners => listeners.size === 0));
});

test('blocked storage retains editable WEB dark defaults only for the current session', () => {
  const h = harness({ dark: true, blockedStorage: true });
  assert.equal(h.render('web').accentColor, '#FF375F'); assert.equal(h.render('web').reduceTranslucency, true);
  h.render('web').chooseAppearance({ accentColor: '#BF5AF2', reduceTranslucency: false });
  assert.equal(h.render('web').accentColor, '#BF5AF2'); assert.equal(h.render('web').reduceTranslucency, false);
  h.render('web').chooseMode('light'); assert.equal(h.render('web').accentColor, '#FF375F'); assert.equal(h.render('web').reduceTranslucency, false);
  h.render('web').chooseMode('dark'); assert.equal(h.render('web').accentColor, '#BF5AF2');
  assert.equal(h.render('mobile').accentColor, '#FF375F'); assert.equal(h.storage.size, 0); h.dispose();
});

test('device defaults follow the OS rather than legacy account mode; explicit device overrides remain available', () => {
  for (const dark of [false, true]) {
    const h = harness({ dark, storage: new Map([['portalinknetworks.appearanceMode', dark ? 'light' : 'dark']]) });
    assert.equal(h.render().mode, 'auto');
    assert.equal(h.render().theme, dark ? 'dark' : 'light');
    assert.equal(h.storage.has(DEVICE_KEY), false, 'Reading the device never saves a resolved fixed mode');
    h.render().chooseMode('light');
    assert.equal(h.render().theme, 'light');
    assert.equal(saved(h.storage).mode, 'light');
    h.dispose();
  }
});

test('welcome and mounted app share same-document choices without affecting WEB or public preferences', () => {
  for (const blockedStorage of [false, true]) {
    const storage = new Map(), eventHub = new Map();
    const home = harness({ storage, eventHub, blockedStorage });
    const app = harness({ storage, eventHub, blockedStorage });
    const publicView = harness({ storage, eventHub, blockedStorage, namespace: 'public' });
    home.render('mobile'); app.render('mobile'); publicView.render('mobile');
    const originalWeb = JSON.stringify(app.render('web'));
    home.render('mobile').chooseAppearance({ mode: 'dark', accentColor: '#BF5AF2', highContrast: true, reduceTranslucency: true });
    home.render('mobile');
    const resumed = app.render('mobile');
    assert.equal(resumed.mode, 'dark');
    assert.equal(resumed.accentColor, '#BF5AF2');
    assert.equal(resumed.highContrast, true);
    assert.equal(resumed.reduceTranslucency, true);
    assert.equal(JSON.stringify(app.render('web')), originalWeb, 'A mobile home choice must not rewrite WEB');
    assert.equal(publicView.render('mobile').mode, 'auto', 'Public appearance has its own scope');
    app.render('mobile').chooseMode('light'); app.render('mobile');
    assert.equal(home.render('mobile').mode, 'light', 'App choices also update a mounted welcome');
    if (!blockedStorage) assert.equal(harness({ storage }).render('mobile').mode, 'light', 'A new visit retains the choice');
    home.dispose(); app.dispose(); publicView.dispose();
    assert.ok([...eventHub.values()].every(listeners => listeners.size === 0));
  }
});

test('modern and legacy media listeners follow both directions without replacing System or manual choices', () => {
  for (const legacy of [false, true]) {
    const h = harness({ legacy });
    h.render();
    for (const dark of [true, false, true]) {
      h.setDevice(dark);
      assert.equal(h.render().theme, dark ? 'dark' : 'light');
      assert.equal(h.render().mode, 'auto');
      assert.equal(h.mediaListeners.size, 1);
    }
    h.render().chooseMode('light'); h.setDevice(true);
    assert.equal(h.render().theme, 'light');
    h.render().chooseMode('auto');
    assert.equal(h.render().theme, 'dark');
    assert.equal(saved(h.storage).mode, 'auto');
    h.dispose();
    assert.equal(h.mediaListeners.size + h.windowListeners.size + h.documentListeners.size, 0);
  }
});

test('returning from a suspended app or restored page resynchronizes missed OS changes', () => {
  for (const event of ['pageshow', 'focus', 'visibilitychange']) {
    const h = harness(); h.render();
    h.setDevice(true, false);
    if (event === 'visibilitychange') h.documentListeners.get(event)();
    else h.windowListeners.get(event)();
    assert.equal(h.render().theme, 'dark', event);
    h.setDevice(false, false);
    h.render().chooseMode('auto');
    assert.equal(h.render().theme, 'light');
    h.dispose();
  }
});

test('device overrides survive reloads and sync across tabs; other profile storage cannot override them', () => {
  const storage = new Map([[DEVICE_KEY, 'dark']]);
  const h = harness({ storage });
  assert.equal(h.render().theme, 'dark');
  storage.set(scopedKey('web'), JSON.stringify({ mode: 'auto' })); h.windowListeners.get('storage')({ key: scopedKey('web') });
  assert.equal(h.render().theme, 'light');
  storage.set('portalinknetworks.appearanceMode', 'dark'); h.windowListeners.get('storage')({ key: 'portalinknetworks.appearanceMode' });
  assert.equal(h.render().mode, 'auto');
  h.render().chooseMode('dark');
  h.render();
  assert.equal(harness({ storage }).render().theme, 'dark');
  storage.clear(); h.windowListeners.get('storage')({ key: null });
  assert.equal(h.render().mode, 'auto');
});

test('unavailable storage, missing media APIs and server rendering remain usable', () => {
  const h = harness({ blockedStorage: true, dark: true });
  assert.equal(h.render().theme, 'dark');
  h.render().chooseMode('light'); h.windowListeners.get('focus')();
  assert.equal(h.render().theme, 'light', 'A session-only manual choice survives focus');
  assert.equal(harness({ mediaAvailable: false }).render().theme, 'light');
  assert.equal(harness({ server: true }).render().theme, 'light');
});

test('initial HTML uses the device setting on every route and ignores retired public theme overrides', () => {
  const bootstrap = [...read('../index.html').matchAll(/<script>\s*([\s\S]*?)<\/script>/g)].find(([, code]) => code.includes('data-portalink-theme-original'))[1];
  const entries = [
    { path: '/', launch: true }, { path: '/messages', launch: true },
    { path: '/share/creator', launch: false }, { path: '/settings', launch: false }, { path: '/appearance', launch: false },
    { path: '/', search: '?code=callback', launch: false }, { path: '/', hash: '#type=recovery', launch: false },
  ];
  for (const dark of [false, true]) for (const { path, search = '', hash = '', launch } of entries) {
    const storage = new Map([['portalinknetworks.appearanceMode', dark ? 'light' : 'dark']]);
    const attributes = new Set();
    const root = {
      dataset: {}, style: {},
      hasAttribute(name) { return attributes.has(name); },
      toggleAttribute(name, force) {
        const present = force === undefined ? !attributes.has(name) : Boolean(force);
        if (present) attributes.add(name); else attributes.delete(name);
        return present;
      },
    };
    const window = { navigator: {}, location: { pathname: path, search, hash }, localStorage: { getItem: key => storage.get(key) ?? null }, matchMedia: query => ({ matches: query.includes('color-scheme') && dark }) };
    const run = () => vm.runInNewContext(bootstrap, { URLSearchParams, window, document: { documentElement: root, querySelectorAll: () => [] } });
    run();
    assert.equal(root.dataset.appearance, dark ? 'dark' : 'light');
    assert.equal(root.style.colorScheme, root.dataset.appearance);
    assert.equal(root.hasAttribute('data-web-platform-launch'), launch, `${path}${search}${hash} keeps its entry owner`);
    assert.equal(root.hasAttribute('data-mobile-platform-launch'), false);
    assert.equal(root.hasAttribute('data-shared-view'), path.startsWith('/share/'));
    storage.set('portalink.publicTheme.creator', dark ? 'light' : 'dark');
    storage.set('portalink.publicTheme.creator.web', dark ? 'light' : 'dark');
    run();
    assert.equal(root.dataset.appearance, dark ? 'dark' : 'light');
    assert.equal(root.hasAttribute('data-web-platform-launch'), launch, 'A repeated appearance update cannot change the route opening');
    storage.set(DEVICE_KEY, 'light');
    run();
    assert.equal(root.dataset.appearance, 'light');
    assert.equal(root.hasAttribute('data-web-platform-launch'), launch, 'A device override cannot change the route opening');
  }
});

test('all personal appearance choices remain independent through resize, reload and unavailable storage', () => {
  for (const blockedStorage of [false, true]) {
    const h = harness({ blockedStorage, storage: new Map([[DEVICE_KEY, 'dark']]) });
    const originalMobile = h.render('mobile');
    h.render('web').chooseAppearance({ mode: 'light', accentColor: '#FF375F', systemGray: 'gray3', highContrast: true, reduceTranslucency: true });
    h.render('web');
    const mobile = h.render('mobile');
    for (const key of ['mode', 'accentColor', 'systemGray', 'highContrast', 'reduceTranslucency']) assert.equal(mobile[key], originalMobile[key]);
    mobile.chooseAppearance({ mode: 'dark', accentColor: '#30D158', systemGray: 'gray5' });
    h.render('mobile');
    for (let n = 0; n < 3; n++) {
      const web = h.render('web'); assert.equal(web.mode, 'light'); assert.equal(web.accentColor, '#FF375F');
      assert.equal(web.highContrast, true); assert.equal(web.reduceTranslucency, true); assert.equal(web.systemGray, 'gray3');
      assert.equal(h.render('mobile').accentColor, '#30D158');
    }
    if (!blockedStorage) {
      const reloaded = harness({ storage: h.storage });
      assert.equal(reloaded.render('mobile').accentColor, '#30D158');
      assert.equal(reloaded.render('web').accentColor, '#FF375F');
      assert.equal(h.storage.get(DEVICE_KEY), 'dark', 'Legacy settings are never written');
      reloaded.dispose();
    }
    h.dispose();
  }
});

test('cross-tab updates change only their platform slot and never overwrite its sibling', () => {
  const h = harness(); h.render('mobile').chooseMode('light'); h.render('mobile');
  h.storage.set(scopedKey('web'), JSON.stringify({ mode: 'dark', highContrast: true }));
  h.windowListeners.get('storage')({ key: scopedKey('web') });
  assert.equal(h.render('mobile').mode, 'light'); assert.equal(h.render('mobile').highContrast, false);
  assert.equal(h.render('web').mode, 'dark'); assert.equal(h.render('web').highContrast, true);
  h.storage.set(DEVICE_KEY, 'dark'); h.windowListeners.get('storage')({ key: DEVICE_KEY });
  assert.equal(h.render('mobile').mode, 'light'); h.dispose();
});

test('preboot chooses the same platform record and preserves legacy fallback for invalid records', () => {
  const bootstrap = [...read('../index.html').matchAll(/<script>\s*([\s\S]*?)<\/script>/g)].find(([, code]) => code.includes('data-portalink-theme-original'))[1];
  for (const width of [390, 430, 639, 640, 1280]) {
    const scope = width <= 639 ? 'mobile' : 'web';
    const storage = new Map([[DEVICE_KEY, 'dark'], [scopedKey('web'), '{"mode":"light"}'], [scopedKey('mobile'), '{"mode":"dark"}']]);
    const attributes = new Set();
    const root = {
      dataset: {}, style: {},
      hasAttribute: name => attributes.has(name),
      toggleAttribute: (name, force) => force ? attributes.add(name) : attributes.delete(name),
    };
    const window = { navigator: {}, location: { pathname: '/' }, localStorage: { getItem: key => storage.get(key) ?? null }, matchMedia: query => ({ matches: query.includes('639') && width <= 639 }) };
    const run = () => vm.runInNewContext(bootstrap, { URLSearchParams, window, document: { documentElement: root, querySelectorAll: () => [] } });
    run(); assert.equal(root.dataset.appearance, scope === 'web' ? 'light' : 'dark');
    for (const corrupt of ['{broken', '{"mode":"invalid"}']) {
      storage.set(scopedKey(scope), corrupt); run(); assert.equal(root.dataset.appearance, 'dark');
      assert.equal(harness({ storage }).render(scope).mode, 'dark');
    }
    window.location.pathname = '/share/creator';
    storage.set(scopedKey(scope), JSON.stringify({ mode: scope === 'web' ? 'light' : 'dark' }));
    storage.set('portalink.publicTheme.creator.web', 'dark'); storage.set('portalink.publicTheme.creator.mobile', 'light');
    run(); assert.equal(root.dataset.appearance, scope === 'web' ? 'light' : 'dark');
    const platformBefore = storage.get(scopedKey(scope)), publicMode = scope === 'web' ? 'dark' : 'light';
    storage.set(publicKey(scope), JSON.stringify({ mode: publicMode }));
    run(); assert.equal(root.dataset.appearance, publicMode, 'A legacy shared entry reads its public mode before React');
    window.location.pathname = '/';
    run(); assert.equal(root.dataset.appearance, scope === 'web' ? 'light' : 'dark', 'Normal startup ignores an opposite public override');
    assert.equal(storage.get(scopedKey(scope)), platformBefore, 'First paint never modifies platform records');
  }
});

test('shared catalogue preboot uses its own public mode with first-visit platform fallback on both presentations', () => {
  const bootstrap = [...read('../share.html').matchAll(/<script>\s*([\s\S]*?)<\/script>/g)]
    .find(([, code]) => code.includes('data-portalink-theme-original'))[1];
  for (const [width, presentation] of [[639, 'mobile'], [640, 'web']]) for (const dark of [false, true]) {
    for (const mode of ['light', 'dark', 'auto', undefined]) {
      const platformMode = mode === 'light' ? 'dark' : 'light';
      const storage = new Map([[DEVICE_KEY, 'dark'], [scopedKey(presentation), JSON.stringify({ mode: platformMode })]]);
      if (mode) storage.set(publicKey(presentation), JSON.stringify({ mode }));
      const platformBefore = storage.get(scopedKey(presentation));
      const flags = new Set(), root = { dataset: {}, style: {}, setAttribute: name => flags.add(name) };
      const meta = new Map([['content', '#123456']]);
      const window = { location: { pathname: '/portalite' }, localStorage: { getItem: key => storage.get(key) ?? null },
        matchMedia: query => ({ matches: query.includes('639') ? width <= 639 : dark }) };
      const document = { documentElement: root, querySelectorAll: () => [{ getAttribute: key => meta.get(key), setAttribute: (key, value) => meta.set(key, value) }] };
      vm.runInNewContext(bootstrap, { window, document, URLSearchParams });
      const expectedMode = mode ?? platformMode, expected = expectedMode === 'auto' ? dark ? 'dark' : 'light' : expectedMode;
      const visitor = harness({ dark, storage, namespace: 'public' });
      assert.equal(root.dataset.appearance, expected);
      assert.equal(root.style.colorScheme, visitor.render(presentation).theme);
      assert.equal(flags.has('data-mobile-catalogue-launch'), presentation === 'mobile');
      assert.equal(flags.has('data-web-catalogue-launch'), presentation === 'web');
      assert.equal(meta.get('content'), expected === 'light' ? '#ffffff' : '#000000');
      assert.equal(storage.get(scopedKey(presentation)), platformBefore, 'Shared first paint and hook initialization never rewrite platform bytes');
      visitor.dispose();
    }
  }
});

// Evaluate the shell's actual appearance expressions with the real preference
// hook and token resolvers, without mocking the rest of the routed application.
const appSource = read('../src/App.tsx');
const appAst = ts.createSourceFile('App.tsx', appSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function appNode(predicate) {
  let result;
  const visit = node => { if (result) return; if (predicate(node)) result = node; else ts.forEachChild(node, visit); };
  visit(appAst);
  assert.ok(result, 'Expected application appearance expression');
  return result;
}
const appInitializer = name => appNode(node => ts.isVariableDeclaration(node) && node.name.getText(appAst) === name).initializer.getText(appAst);
const interfaceNames = ['interfaceTheme', 'interfaceHighContrast', 'interfaceReduceTranslucency', 'interfaceNavSystemGray', 'interfaceAccentColor'];
const shellClass = appNode(node => ts.isJsxOpeningElement(node) && node.tagName.getText(appAst) === 'AppPresentation')
  .attributes.properties.find(node => node.name?.getText(appAst) === 'className').initializer.expression.getText(appAst);
const shellAppearanceCode = ts.transpileModule(`
  ${interfaceNames.map(name => `const ${name} = ${appInitializer(name)};`).join('\n')}
  result = { style: ${appInitializer('rootTokenStyle')}, className: ${shellClass}, theme: interfaceTheme };
`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const tokenResolvers = {
  ...compile('../src/data/navButtonTokens.ts', {}),
  ...compile('../src/utils/accentTokens.ts', {}),
  ...compile('../src/utils/macTokens.ts', {}),
};

test('App seeds legacy account branding from the raw accent while explicit WEB-dark choices still update branding', () => {
  const h = harness({ dark: true, storage: new Map([[scopedKey('web'), JSON.stringify({ mode: 'dark', accentColor: '#BF5AF2', systemGray: 'gray4' })]]) });
  const appearance = h.render('web');
  assert.equal(appearance.accentColor, '#FF375F'); assert.equal(appearance.brandingAccentColor, '#BF5AF2');
  for (const isSharedAppearance of [false, true]) {
    const context = { auth: { viewerProfileId: 'creator' }, isSharedRoute: isSharedAppearance, isSharedAppearance, accentColor: appearance.accentColor,
      brandingAccentColor: appearance.brandingAccentColor, navSystemGray: appearance.systemGray,
      useCreatorAppearance: (...args) => args, result: null };
    vm.runInNewContext(`result = ${appInitializer('creatorAppearance')};`, context);
    assert.equal(context.result[0], 'creator'); assert.equal(context.result[1], !isSharedAppearance);
    assert.equal(context.result[2].accentColor, '#BF5AF2', 'A render-only dark default cannot initialize a legacy profile with new branding');
    assert.equal(context.result[2].systemGray, 'gray4');
  }
  const branding = [], context = { isSharedAppearance: false, chooseAppearance: patch => h.render('web').chooseAppearance(patch),
    creatorAppearance: { choose: patch => branding.push({ ...patch }) }, result: null };
  vm.runInNewContext(ts.transpileModule(`result = ${appInitializer('setAccentColor')};`, {}).outputText, context);
  context.result('#30D158');
  assert.equal(h.render('web').accentColor, '#30D158');
  assert.deepEqual(branding, [{ accentColor: '#30D158' }], 'Explicit account branding choices retain their existing write path');
  assert.equal(saved(h.storage).accentColor, '#BF5AF2'); assert.equal(saved(h.storage).webDarkAccentColor, '#30D158');
  const welcome = harness({ storage: h.storage }), manualWelcome = welcome.render('web');
  const returning = { auth: { viewerProfileId: 'legacy-creator' }, isSharedRoute: false, isSharedAppearance: false,
    brandingAccentColor: manualWelcome.brandingAccentColor, navSystemGray: manualWelcome.systemGray,
    useCreatorAppearance: (...args) => args, result: null };
  vm.runInNewContext(`result = ${appInitializer('creatorAppearance')};`, returning);
  assert.equal(returning.result[2].accentColor, '#30D158', 'A manually selected welcome color survives the initial App mount');
  welcome.dispose(); h.dispose();
});

function shellAppearance(appearance, kind) {
  const context = { ...tokenResolvers, ...appearance, navSystemGray: appearance.systemGray,
    isSharedRoute: kind.startsWith('shared'), route: { kind, profileId: 'creator' },
    // Deliberately disagree with every viewer preference to catch route leaks.
    publicAppearance: { accentColor: '#0A84FF', systemGray: 'gray6', mode: 'light' },
    visitorTheme: appearance.theme === 'dark' ? 'light' : 'dark',
    resolvePublicTheme: visitorTheme => visitorTheme,
    useMemo: fn => fn(), getTypefaceStack: () => 'interface font', result: null,
  };
  vm.runInNewContext(shellAppearanceCode, context);
  return JSON.parse(JSON.stringify(context.result));
}

test('Home, profile, project and shared shell appearance follows active Settings in Light, Dark and System', () => {
  const h = harness();
  for (const scope of ['mobile', 'web']) for (const mode of ['light', 'dark', 'auto']) {
    h.render(scope).chooseAppearance({ mode, accentColor: '#FF375F', systemGray: 'gray3', highContrast: true, reduceTranslucency: true });
    for (const dark of [false, true]) {
      h.setDevice(dark);
      const appearance = h.render(scope);
      const baseline = shellAppearance(appearance, 'home');
      assert.equal(baseline.theme, mode === 'auto' ? (dark ? 'dark' : 'light') : mode);
      assert.equal(baseline.style['--accent-color'], '#FF375F');
      assert.equal(baseline.style['--control-rest-surface'], tokenResolvers.systemGrays.find(gray => gray.id === 'gray3')[baseline.theme]);
      for (const route of ['profile', 'project', 'sharedProfile', 'sharedCategory', 'sharedProject']) {
        const actual = shellAppearance(appearance, route);
        assert.deepEqual(actual.style, baseline.style, `${scope}/${mode}/${route}`);
        assert.equal(actual.theme, baseline.theme);
        assert.ok(actual.className.includes(`theme-${baseline.theme}`));
        assert.ok(actual.className.includes('high-contrast'));
        assert.ok(actual.className.includes('reduce-translucency'));
      }
    }
  }
  h.dispose();
});

test('shared navigation theme action updates only public Settings, leaving platform and creator preferences intact', () => {
  const storage = new Map([['portalink.publicTheme.creator.mobile', 'dark'], ['portalink.publicTheme.creator', 'dark']]);
  storage.set(scopedKey('web'), '{"mode":"light","accentColor":"#123456"}');
  storage.set(scopedKey('mobile'), '{"mode":"dark","accentColor":"#654321"}');
  const platformBefore = [storage.get(scopedKey('web')), storage.get(scopedKey('mobile'))];
  const h = harness({ storage, namespace: 'public' });
  h.render('web').chooseMode('dark'); h.render('web');
  const creator = Object.freeze({ accentColor: '#FF375F', systemGray: 'gray4', mode: 'dark' });
  const sharedSidebar = appNode(node => ts.isJsxSelfClosingElement(node) && node.tagName.getText(appAst) === 'SharedProfileSidebar');
  const callback = sharedSidebar.attributes.properties.find(node => node.name?.getText(appAst) === 'onThemeChange').initializer.expression.getText(appAst);
  const chooseTheme = appNode(node => ts.isFunctionDeclaration(node) && node.name?.text === 'chooseTheme').getText(appAst);
  const context = { setAppearanceMode: h.render('mobile').chooseMode, publicAppearance: creator, result: null };
  vm.runInNewContext(ts.transpileModule(`${chooseTheme}\nresult = ${callback};`, {}).outputText, context);
  context.result('light');
  assert.equal(h.render('mobile').mode, 'light');
  assert.equal(h.render('web').mode, 'dark');
  assert.equal(saved(storage, 'mobile', 'public').mode, 'light');
  assert.equal(saved(storage, 'web', 'public').mode, 'dark');
  assert.deepEqual([storage.get(scopedKey('web')), storage.get(scopedKey('mobile'))], platformBefore);
  assert.equal(storage.get('portalink.publicTheme.creator.mobile'), 'dark');
  assert.equal(storage.get('portalink.publicTheme.creator'), 'dark');
  assert.deepEqual(creator, { accentColor: '#FF375F', systemGray: 'gray4', mode: 'dark' });
  h.dispose();
});


const appearanceFields = ['mode', 'theme', 'accentColor', 'publicAccentColor', 'systemGray', 'highContrast', 'reduceTranslucency',
  'webDarkAccentColor', 'webDarkPublicAccentColor', 'webDarkReduceTranslucency'];
const snapshotAppearance = value => JSON.parse(JSON.stringify(Object.fromEntries(appearanceFields.map(key => [key, value[key]]))));
const appearanceRecords = () => new Map([
  [scopedKey('web'), JSON.stringify({ mode: 'light', accentColor: '#007AFF', publicAccentColor: '#FFCC00', systemGray: 'gray3', highContrast: false, reduceTranslucency: false })],
  [scopedKey('mobile'), JSON.stringify({ mode: 'light', accentColor: '#30D158', publicAccentColor: '#FF9500', systemGray: 'gray2', highContrast: false, reduceTranslucency: false })],
  [publicKey('web'), JSON.stringify({ mode: 'light', accentColor: '#BF5AF2', publicAccentColor: '#64D2FF', systemGray: 'gray4', highContrast: true, reduceTranslucency: true })],
  [publicKey('mobile'), JSON.stringify({ mode: 'light', accentColor: '#FF375F', publicAccentColor: '#FFD60A', systemGray: 'gray5', highContrast: true, reduceTranslucency: true })],
]);

const perVisitTranslucency = { publicWebTranslucencyPerVisit: true };
const protectedAppearanceBytes = storage => [scopedKey('web'), scopedKey('mobile'), publicKey('mobile')].map(key => [key, storage.get(key)]);

test('opted public WEB starts translucent on every document visit and preserves other preferences and protected records', () => {
  for (const mode of ['light', 'dark', 'auto']) for (const dark of [false, true]) {
    const storage = appearanceRecords();
    const raw = { ...saved(storage, 'web', 'public'), mode, webDarkAccentColor: '#32ADE6', webDarkReduceTranslucency: true };
    storage.set(publicKey('web'), JSON.stringify(raw));
    const protectedBefore = protectedAppearanceBytes(storage);
    const h = harness({ storage, dark, namespace: 'public', options: perVisitTranslucency });
    let selected = h.render();
    const theme = mode === 'auto' ? dark ? 'dark' : 'light' : mode;
    assert.equal(selected.theme, theme); assert.equal(selected.reduceTranslucency, false);
    assert.equal(selected.accentColor, theme === 'dark' ? raw.webDarkAccentColor : raw.accentColor);
    assert.equal(selected.systemGray, raw.systemGray); assert.equal(selected.highContrast, raw.highContrast);
    assert.deepEqual(saved(storage, 'web', 'public'), { ...raw, reduceTranslucency: false, webDarkReduceTranslucency: false }, 'Only the two public WEB reduction slots reset');
    selected.chooseAppearance({ reduceTranslucency: true, systemGray: 'gray2', highContrast: false });
    selected = h.render();
    assert.equal(selected.reduceTranslucency, true, 'The current visit can still turn translucency off');
    assert.equal(selected.systemGray, 'gray2'); assert.equal(selected.highContrast, false);
    assert.equal(saved(storage, 'web', 'public').reduceTranslucency, theme === 'light');
    assert.equal(saved(storage, 'web', 'public').webDarkReduceTranslucency, theme === 'dark');
    assert.deepEqual(protectedAppearanceBytes(storage), protectedBefore);
    h.dispose();
    const reloaded = harness({ storage, dark, namespace: 'public', options: perVisitTranslucency });
    selected = reloaded.render();
    assert.equal(selected.reduceTranslucency, false, 'Reload starts with translucency on again');
    assert.equal(selected.mode, mode); assert.equal(selected.systemGray, 'gray2'); assert.equal(selected.highContrast, false);
    assert.deepEqual(protectedAppearanceBytes(storage), protectedBefore); reloaded.dispose();
  }
});

test('public WEB visit choices keep light and dark independent across atomic and queued mode patches', () => {
  for (const blockedStorage of [false, true]) {
    const storage = appearanceRecords(), h = harness({ storage, blockedStorage, namespace: 'public', options: perVisitTranslucency });
    const choose = h.render().chooseAppearance;
    choose({ mode: 'dark', reduceTranslucency: true, accentColor: '#30D158' });
    choose({ mode: 'light', reduceTranslucency: false });
    choose({ reduceTranslucency: true });
    assert.equal(h.render().theme, 'light'); assert.equal(h.render().reduceTranslucency, true);
    choose({ mode: 'dark', reduceTranslucency: false });
    assert.equal(h.render().theme, 'dark'); assert.equal(h.render().reduceTranslucency, false);
    assert.equal(h.render().accentColor, '#30D158', 'An atomic appearance patch still updates the existing dark accent');
    choose({ mode: 'light' }); assert.equal(h.render().reduceTranslucency, true);
    h.setDevice(true); choose({ mode: 'auto', reduceTranslucency: true });
    assert.equal(h.render().theme, 'dark'); assert.equal(h.render().reduceTranslucency, true);
    h.setDevice(false); assert.equal(h.render().theme, 'light'); assert.equal(h.render().reduceTranslucency, true);
    choose({ reduceTranslucency: false });
    h.setDevice(true); assert.equal(h.render().reduceTranslucency, true, 'The previous callback resolves its target from current state and OS');
    h.setDevice(false); assert.equal(h.render().reduceTranslucency, false);
    h.dispose();
  }
});

test('public WEB visit translucency survives presentation and namespace changes and stale callbacks retain their original target', () => {
  for (const blockedStorage of [false, true]) {
    const storage = appearanceRecords(), h = harness({ storage, blockedStorage, options: perVisitTranslucency });
    const platformBefore = snapshotAppearance(h.render('web', 'platform'));
    const choosePublic = h.render('web', 'public').chooseAppearance;
    choosePublic({ mode: 'light', reduceTranslucency: true });
    assert.equal(h.render('web', 'public').reduceTranslucency, true);
    const mobileBefore = snapshotAppearance(h.render('mobile', 'public'));
    const chooseMobile = h.render('mobile', 'public').chooseAppearance;
    h.render('web', 'platform');
    choosePublic({ reduceTranslucency: false, systemGray: 'gray2' });
    assert.deepEqual(snapshotAppearance(h.render('web', 'platform')), platformBefore, 'A stale WEB public chooser cannot alter the active platform');
    assert.deepEqual(snapshotAppearance(h.render('mobile', 'public')), mobileBefore, 'A stale WEB public chooser cannot alter MOBILE');
    assert.equal(h.render('web', 'public').reduceTranslucency, false); assert.equal(h.render('web', 'public').systemGray, 'gray2');
    choosePublic({ reduceTranslucency: true });
    chooseMobile({ reduceTranslucency: !mobileBefore.reduceTranslucency });
    assert.equal(h.render('web', 'public').reduceTranslucency, true, 'A stale MOBILE chooser uses its regular persisted slot');
    assert.equal(h.render('mobile', 'public').reduceTranslucency, !mobileBefore.reduceTranslucency);
    for (let n = 0; n < 3; n++) {
      h.render('web', 'platform'); h.render('mobile', 'platform'); h.render('mobile', 'public');
      assert.equal(h.render('web', 'public').reduceTranslucency, true, 'Resize and route changes do not restart the visit');
    }
    h.dispose();
  }
});

test('later public children share visit settings and explicit changes across mounts, storage events and blocked storage', () => {
  for (const blockedStorage of [false, true]) {
    const storage = appearanceRecords(), eventHub = new Map();
    const root = harness({ storage, eventHub, blockedStorage, namespace: 'public', options: perVisitTranslucency });
    root.render().chooseAppearance({ mode: 'dark', reduceTranslucency: true });
    assert.equal(root.render().reduceTranslucency, true);
    const child = harness({ storage, eventHub, blockedStorage, namespace: 'public', preferences: root.preferences });
    assert.equal(child.render().theme, 'dark'); assert.equal(child.render().reduceTranslucency, true, 'A later auth/settings child starts with the live document choice');
    child.render().chooseAppearance({ mode: 'dark', reduceTranslucency: false, highContrast: true, systemGray: 'gray2' }); child.render();
    assert.equal(root.render().theme, 'dark'); assert.equal(root.render().reduceTranslucency, false, 'An explicit auth/settings child switch stays synchronized');
    assert.equal(root.render().highContrast, true); assert.equal(root.render().systemGray, 'gray2', 'Other child preferences still synchronize');
    child.render().chooseMode('light'); child.render();
    assert.equal(root.render().theme, 'light'); assert.equal(root.render().reduceTranslucency, false, 'An untouched light visit slot starts translucent');
    root.render().chooseAppearance({ reduceTranslucency: true }); root.render();
    child.render().chooseAppearance({ reduceTranslucency: false }); child.render();
    assert.equal(root.render().reduceTranslucency, false);
    if (!blockedStorage) {
      storage.set(publicKey('web'), JSON.stringify({ ...saved(storage, 'web', 'public'), reduceTranslucency: true, webDarkReduceTranslucency: true, highContrast: false }));
      root.windowListeners.get('storage')({ key: publicKey('web') });
      assert.equal(root.render().reduceTranslucency, true, 'A native storage update remains an explicit live preference');
      assert.equal(root.render().highContrast, false);
    }
    root.render().chooseAppearance({ reduceTranslucency: true }); root.render();
    root.dispose(); child.dispose();
    assert.ok([...eventHub.values()].every(listeners => listeners.size === 0));
    const remounted = harness({ storage, eventHub, blockedStorage, namespace: 'public', options: perVisitTranslucency, preferences: root.preferences });
    assert.equal(remounted.render().reduceTranslucency, true, 'Re-mounting a root in the same document does not reset a live choice');
    remounted.dispose();
    const reloaded = harness({ storage, blockedStorage, namespace: 'public', options: perVisitTranslucency });
    assert.equal(reloaded.render().reduceTranslucency, false); reloaded.dispose();
  }
});

test('the opt-in leaves platform and public MOBILE persistence and ordinary public consumers unchanged', () => {
  for (const [namespace, presentation] of [['platform', 'web'], ['platform', 'mobile'], ['public', 'mobile']]) {
    const storage = appearanceRecords(), h = harness({ storage, namespace, options: perVisitTranslucency });
    const ordinary = harness({ storage: new Map(storage), namespace });
    assert.deepEqual(snapshotAppearance(h.render(presentation)), snapshotAppearance(ordinary.render(presentation)));
    h.render(presentation).chooseAppearance({ reduceTranslucency: true }); h.render(presentation); h.dispose(); ordinary.dispose();
    const reloaded = harness({ storage, namespace, options: perVisitTranslucency });
    assert.equal(reloaded.render(presentation).reduceTranslucency, true); reloaded.dispose();
  }
  const storage = appearanceRecords(), ordinary = harness({ storage, namespace: 'public' });
  assert.equal(ordinary.render().reduceTranslucency, true, 'Non-root public consumers retain their stored reduction behavior');
  ordinary.render().chooseAppearance({ reduceTranslucency: false }); ordinary.render(); ordinary.dispose();
  const reloaded = harness({ storage, namespace: 'public' });
  assert.equal(reloaded.render().reduceTranslucency, false); reloaded.dispose();
});

test('all fields synchronize only within their namespace and presentation, with blocked-storage events and native cross-tab updates', () => {
  for (const blockedStorage of [false, true]) for (const namespace of ['platform', 'public']) for (const presentation of ['web', 'mobile']) {
    const storage = appearanceRecords(), eventHub = new Map(), opposite = namespace === 'public' ? 'platform' : 'public';
    const source = harness({ storage, eventHub, namespace, blockedStorage }), peer = harness({ storage, eventHub, namespace, blockedStorage });
    const other = harness({ storage, eventHub, namespace: opposite, blockedStorage });
    for (const target of ['web', 'mobile']) { source.render(target); peer.render(target); other.render(target); }
    const sibling = presentation === 'web' ? 'mobile' : 'web';
    const siblingBefore = snapshotAppearance(source.render(sibling));
    const otherBefore = Object.fromEntries(['web', 'mobile'].map(target => [target, snapshotAppearance(other.render(target))]));
    const otherBytes = Object.fromEntries(['web', 'mobile'].map(target => [target, storage.get(opposite === 'public' ? publicKey(target) : scopedKey(target))]));
    const patch = { mode: 'dark', accentColor: '#32ADE6', publicAccentColor: '#FF9F0A', systemGray: 'gray6', highContrast: false, reduceTranslucency: false };
    source.render(presentation).chooseAppearance(patch); source.render(presentation);
    for (const [key, value] of Object.entries(patch)) assert.equal(peer.render(presentation)[key], value, `${namespace}/${presentation}/${key}`);
    assert.deepEqual(snapshotAppearance(source.render(sibling)), siblingBefore);
    for (const target of ['web', 'mobile']) {
      assert.deepEqual(snapshotAppearance(other.render(target)), otherBefore[target]);
      assert.equal(storage.get(opposite === 'public' ? publicKey(target) : scopedKey(target)), otherBytes[target]);
    }
    if (!blockedStorage) {
      const key = namespace === 'public' ? publicKey(presentation) : scopedKey(presentation);
      const native = { ...saved(storage, presentation, namespace), mode: 'light', accentColor: '#FF453A', publicAccentColor: '#0A84FF', systemGray: 'gray', highContrast: true, reduceTranslucency: true };
      storage.set(key, JSON.stringify(native));
      peer.windowListeners.get('storage')({ key }); other.windowListeners.get('storage')({ key });
      for (const field of ['mode', 'accentColor', 'publicAccentColor', 'systemGray', 'highContrast', 'reduceTranslucency']) assert.equal(peer.render(presentation)[field], native[field]);
      assert.deepEqual(snapshotAppearance(other.render(presentation)), otherBefore[presentation]);
    }
    source.dispose(); peer.dispose(); other.dispose();
    assert.ok([...eventHub.values()].every(listeners => listeners.size === 0));
  }
});

test('new public WEB snapshots existing platform light and dark choices once without rewriting any platform record', () => {
  const platform = { mode: 'dark', accentColor: '#BF5AF2', publicAccentColor: '#FF9500', systemGray: 'gray3', highContrast: true,
    reduceTranslucency: false, webDarkAccentColor: '#32ADE6', webDarkPublicAccentColor: '#FF9F0A', webDarkReduceTranslucency: false };
  const encoded = JSON.stringify(platform, null, 2), mobile = '{"mode":"light","accentColor":"#30D158","highContrast":true,"reduceTranslucency":true}';
  const storage = new Map([[scopedKey('web'), encoded], [scopedKey('mobile'), mobile]]);
  const visitor = harness({ storage, namespace: 'public' });
  const initial = visitor.render('web');
  assert.equal(initial.theme, 'dark'); assert.equal(initial.accentColor, platform.webDarkAccentColor);
  assert.equal(initial.publicAccentColor, platform.webDarkPublicAccentColor); assert.equal(initial.reduceTranslucency, false);
  assert.deepEqual(saved(storage, 'web', 'public'), platform);
  assert.equal(storage.get(scopedKey('web')), encoded); assert.equal(storage.get(scopedKey('mobile')), mobile);
  assert.equal(visitor.render('mobile').highContrast, false); assert.equal(visitor.render('mobile').reduceTranslucency, false, 'Existing public MOBILE defaults remain unchanged');
  const publicBefore = storage.get(publicKey('web'));
  const laterPlatform = JSON.stringify({ ...platform, mode: 'light', accentColor: '#FF453A' }, null, 1);
  storage.set(scopedKey('web'), laterPlatform); visitor.windowListeners.get('storage')({ key: scopedKey('web') });
  assert.equal(visitor.render('web').theme, 'dark'); assert.equal(visitor.render('web').accentColor, platform.webDarkAccentColor);
  assert.equal(storage.get(publicKey('web')), publicBefore); assert.equal(storage.get(scopedKey('web')), laterPlatform);
  visitor.dispose();
  const returning = harness({ storage, namespace: 'public' });
  assert.equal(returning.render('web').theme, 'dark'); assert.equal(storage.get(scopedKey('web')), laterPlatform);
  returning.dispose();
});

test('scope changes retain independent session choices and stale callbacks stay bound to their original namespace and presentation', () => {
  for (const blockedStorage of [false, true]) {
    const storage = appearanceRecords(), h = harness({ storage, blockedStorage });
    const platform = h.render('web', 'platform'), chooseOldPlatform = platform.chooseAppearance;
    h.render('web', 'public').chooseAppearance({ mode: 'light', accentColor: '#AF52DE' });
    const initialPublic = snapshotAppearance(h.render('web', 'public'));
    assert.equal(initialPublic.accentColor, '#AF52DE', 'A new chooser after the same-presentation scope switch targets its new namespace');
    const publicBytes = storage.get(publicKey('web')), platformBytes = storage.get(scopedKey('web'));
    chooseOldPlatform({ mode: 'light', accentColor: '#32ADE6', highContrast: true });
    assert.deepEqual(snapshotAppearance(h.render('web', 'public')), initialPublic, 'A stale platform callback cannot alter active public Settings');
    assert.equal(storage.get(publicKey('web')), publicBytes);
    assert.equal(storage.get(scopedKey('web')), platformBytes, 'Inactive namespace changes are not persisted by the public effect');
    assert.equal(h.render('web', 'platform').accentColor, '#32ADE6');
    const activePlatform = snapshotAppearance(h.render('web'));
    const publicView = h.render('mobile', 'public'), chooseOldPublicMobile = publicView.chooseAppearance;
    h.render('web', 'platform');
    chooseOldPublicMobile({ mode: 'light', accentColor: '#FF9F0A', publicAccentColor: '#BF5AF2', systemGray: 'gray4', highContrast: true, reduceTranslucency: true });
    assert.deepEqual(snapshotAppearance(h.render('web', 'platform')), activePlatform);
    const chosenPublic = h.render('mobile', 'public');
    assert.equal(chosenPublic.accentColor, '#FF9F0A'); assert.equal(chosenPublic.publicAccentColor, '#BF5AF2');
    assert.equal(chosenPublic.systemGray, 'gray4'); assert.equal(chosenPublic.highContrast, true); assert.equal(chosenPublic.reduceTranslucency, true);
    h.render('web', 'public'); h.render('mobile', 'platform');
    assert.equal(h.render('web', 'platform').accentColor, '#32ADE6');
    assert.equal(h.render('mobile', 'public').accentColor, '#FF9F0A');
    h.dispose();
    const reloaded = harness({ storage, blockedStorage, namespace: 'public' });
    assert.equal(reloaded.render('mobile').accentColor, blockedStorage ? '#FF375F' : '#FF9F0A');
    reloaded.dispose();
  }
});


test('App shared routes and validated public Settings select public appearance without enabling or queuing creator-branding writes', () => {
  const hookCall = appNode(node => ts.isCallExpression(node) && node.expression.getText(appAst) === 'useDeviceAppearance');
  for (const presentation of ['web', 'mobile']) for (const [isSharedRoute, settingsReturnPath, expected] of [
    [true, undefined, true], [false, '/share/creator', true], [false, '/messages', false], [false, undefined, false],
  ]) {
    const calls = [], storage = appearanceRecords();
    const h = harness({ storage, namespace: expected ? 'public' : 'platform' });
    const context = { isSharedRoute, settingsReturnPath, presentation,
      sharedSettingsPath: value => value === '/share/creator' ? '/share/creator?settings=1' : undefined,
      useDeviceAppearance: (...args) => { calls.push(args); return h.render(...args); }, result: null };
    vm.runInNewContext(`const isSharedAppearance = ${appInitializer('isSharedAppearance')}; result = ${hookCall.getText(appAst)};`, context);
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[presentation, expected ? 'public' : 'platform', perVisitTranslucency]]);
    const branding = [], actions = { isSharedAppearance: expected,
      chooseAppearance: patch => h.render(presentation).chooseAppearance(patch),
      creatorAppearance: { choose: patch => branding.push({ ...patch }) }, result: null };
    for (const [name, value, field] of [['setAccentColor', '#32ADE6', 'accentColor'], ['setNavSystemGray', 'gray2', 'systemGray']]) {
      vm.runInNewContext(ts.transpileModule(`result = ${appInitializer(name)};`, {}).outputText, actions);
      actions.result(value); assert.equal(h.render(presentation)[field], value);
    }
    assert.equal(branding.length, expected ? 0 : 2, 'Public Settings cannot queue writes to an account profile');
    h.dispose();
  }
});
