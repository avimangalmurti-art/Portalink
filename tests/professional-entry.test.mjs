import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const words = tree => React.isValidElement(tree) ? React.Children.toArray(tree.props.children).map(words).join('') : tree == null ? '' : String(tree);
function fixture(ready = true, presentation = 'web', settings = {}, scopedAppearance) {
  const calls = [], appearanceCalls = [], presentationCalls = [], scopeCalls = [], hoverCalls = [];
  const appearance = { mode: 'auto', theme: 'light', accentColor: '#0A84FF', systemGray: 'gray6', highContrast: false, reduceTranslucency: false, ...settings,
    chooseMode(mode) { appearanceCalls.push({ mode }); appearance.mode = mode; appearance.theme = mode === 'auto' ? 'light' : mode; },
    chooseAppearance(patch) { appearanceCalls.push(patch); Object.assign(appearance, patch); } };
  const { ProfessionalEntry } = sourceModule('src/components/auth/ProfessionalEntry.tsx', {
    react: { ...React, useRef: () => ({ current: null }) },
    'lucide-react': { ArrowRight: 'arrow', BriefcaseBusiness: 'briefcase', ChevronRight: 'chevron', Compass: 'compass', DoorOpen: 'door-open', Info: 'info', LayoutGrid: 'grid', LogIn: 'login', Palette: 'palette', Route: 'route', ShieldCheck: 'shield', SunMoon: 'sun-moon', UserPlus: 'user-plus', UserRound: 'user-round', Users: 'users' },
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    '../profile/ProfileAvatar': { ProfileAvatar: 'profile-avatar' },
    '../../hooks/useDeviceAppearance': { useDeviceAppearance: (mode, scope) => { presentationCalls.push(mode); scopeCalls.push(scope); return scopedAppearance?.[scope] ?? appearance; } },
    '../../data/navButtonTokens': sourceModule('src/data/navButtonTokens.ts'),
    '../../utils/accentTokens': sourceModule('src/utils/accentTokens.ts'),
    '../../utils/radioGroupKeyboard': { handleRadioGroupKeyDown: () => undefined },
    './MobileOnboarding': { MobileOnboardingAppearance: 'appearance-controls' },
    './CityClock': { CityClock: 'city-clock' },
    './useEntryCentering': { useEntryCentering: () => undefined },
    './useEntryHover': { useEntryHover: (_ref, enabled) => hoverCalls.push(enabled) },
    './professional-entry.css': {},
  });
  return { calls, appearanceCalls, presentationCalls, scopeCalls, hoverCalls, appearance, render: (embedded = false, appearanceScope) => ProfessionalEntry({ ready, embedded, appearanceScope, onCreate: () => calls.push('create'), onSignIn: () => calls.push('signin') }) };
}

test('entry appearance forwards its public scope and defaults to platform on both presentations', () => {
  for (const presentation of ['web', 'mobile']) for (const embedded of [false, true]) for (const scope of [undefined, 'platform', 'public']) {
    const h = fixture(true, presentation);
    h.render(embedded, scope);
    assert.deepEqual(h.presentationCalls, [presentation]);
    assert.deepEqual(h.scopeCalls, [scope ?? 'platform']);
    assert.deepEqual(h.appearanceCalls, [], 'Mounting an entry does not change either appearance scope.');
  }
});

test('public entry appearance actions use only the public hook controller on WEB and MOBILE', () => {
  for (const presentation of ['web', 'mobile']) {
    const writes = [];
    const controller = (scope, theme) => ({ mode: theme, theme, accentColor: '#007AFF', systemGray: 'gray6', highContrast: false, reduceTranslucency: false,
      chooseMode(mode) { writes.push([scope, 'mode', mode]); },
      chooseAppearance(patch) { writes.push([scope, 'appearance', patch]); },
    });
    const platform = controller('platform', 'dark'), publicAppearance = controller('public', 'light');
    const h = fixture(true, presentation, {}, { platform, public: publicAppearance });
    const tree = h.render(true, 'public');
    assert.equal(tree.props['data-entry-theme'], 'light', 'The embedded entry reads the selected public controller.');
    const modes = nodes(tree).find(node => node.props.role === 'radiogroup' && node.props['aria-label'] === 'Appearance');
    nodes(modes).find(node => node.type === 'button' && words(node) === 'Dark').props.onClick();
    const controls = nodes(tree).find(node => node.type === 'appearance-controls');
    controls.props.onAccentColorChange('#A550D8');
    controls.props.onHighContrastChange(true);
    controls.props.onReduceTranslucencyChange(true);
    controls.props.onSystemGrayChange('gray4');
    assert.deepEqual(writes.map(([scope]) => scope), ['public', 'public', 'public', 'public', 'public']);
    assert.equal(platform.theme, 'dark');
    assert.equal(platform.highContrast, false);
    assert.equal(platform.reduceTranslucency, false);
    assert.deepEqual(h.calls, [], 'Appearance controls do not request account actions.');
  }
});

test('fluid menu hover is grouped on ready WEB only and never changes device appearance', () => {
  for (const presentation of ['web', 'mobile']) for (const ready of [true, false]) {
    const h = fixture(ready, presentation), all = nodes(h.render());
    assert.deepEqual(h.hoverCalls, [presentation === 'web' && ready]);
    const groups = all.filter(n => n.props['data-entry-hover-group'] !== undefined);
    const rows = all.filter(n => n.props['data-entry-hover-row'] !== undefined);
    assert.equal(groups.length, presentation === 'web' ? 3 : 0);
    assert.equal(rows.length, presentation === 'web' ? 12 : 0);
    assert.deepEqual(h.appearanceCalls, []);
    assert.equal(h.appearance.mode, 'auto');
  }
});
test('embedded company entry keeps a single outer main landmark and page heading', () => {
  for (const presentation of ['mobile', 'web']) {
    const tree = fixture(true, presentation).render(true), all = nodes(tree);
    assert.equal(tree.type, 'section');
    assert.equal(all.some(node => node.type === 'main' || node.type === 'h1'), false);
    assert.equal(all.find(node => node.type === 'h2').props.id, tree.props['aria-labelledby']);
  }
});
test('both entry presentations expose only Create account and Sign in immediately alongside the live city clock', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = fixture(true, presentation), tree = h.render(), all = nodes(tree);
    assert.equal(tree.type, 'main');
    assert.equal(all.find(n => n.type === 'h1').props.id, tree.props['aria-labelledby']);
    assert.equal(all.filter(n => n.type === 'city-clock').length, 1);
    const accountGroup = all.find(n => n.props.className === 'professional-entry-account-actions');
    assert.equal(accountGroup.props.role, 'group');
    assert.equal(accountGroup.props['aria-label'], 'Account options');
    const buttons = nodes(accountGroup).filter(n => n.type === 'button');
    assert.deepEqual(buttons.map(words), ['Create account', 'Sign in']);
    assert.equal(/guest/i.test(words(tree)), false, 'The entry does not offer guest access anywhere in its content');
    assert.equal(all.some(n => n.props.className === 'professional-entry-guest' || 'onGuest' in n.props), false);
    for (const [index, action] of ['create', 'signin'].entries()) {
      const button = buttons[index];
      assert.equal(button.props.disabled, false);
      assert.ok(nodes(button).some(n => n.props.className === 'professional-entry-company-icon'));
      assert.ok(nodes(button).some(n => n.props.className === 'professional-entry-company-chevron'));
      button.props.onClick();
      assert.equal(h.calls.at(-1), action);
    }
    assert.deepEqual(h.presentationCalls, [presentation], 'Device appearance retains the actual presentation context');
    assert.equal(tree.props['data-presentation'],presentation);
  }
});
test('the landing page has no story action, overlay or character artwork in either presentation', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = fixture(true, presentation), tree = h.render(), all = nodes(tree);
    assert.equal(words(tree).includes('Watch our story'), false);
    assert.equal(all.some(n => n.type === 'optional-story'), false);
    assert.equal(tree.props['aria-hidden'], undefined);
    assert.equal(typeof tree.props.style, 'object');
    assert.equal(tree.props['data-entry-theme'], 'light');
    assert.equal(all.some(n => n.type === 'footer'), false);
    assert.equal(all.some(n => n.props.className === 'professional-entry-eyebrow'), false);
    assert.ok(all.filter(n => n.type === 'img').every(n => !n.props.src.includes('/onboarding/')));
    assert.deepEqual(h.calls, []);
  }
});

test('both presentations expose nine native company disclosures with distinct icons and the original account actions', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = fixture(true, presentation), tree = h.render(), all = nodes(tree);
    const brand = all.find(n => n.props.className === 'professional-entry-wordmark');
    assert.equal(words(all.find(n => n.props.className === 'professional-entry-company-name')), 'Portalink Networks Inc.');
    assert.equal(nodes(brand).filter(n => n.type === 'city-clock').length, 1, 'Both presentations place the same live clock beneath the company name');
    assert.equal(nodes(brand).filter(n => n.type === 'creative-thought').length, 0);
    const avatar = nodes(brand).find(n => n.type === 'profile-avatar');
    assert.deepEqual([avatar.props.avatar, avatar.props.videoSrc], presentation === 'web'
      ? ['/company/avatar-loop-web-poster-443bd716.png', '/company/avatar-loop-web-a7b43fee.mp4']
      : ['/icons/portalink-app-512-62b9d2e7.png', '/company/avatar-loop-098c2e5d5e1e.mp4']);
    assert.equal(avatar.props.name, 'Portalink Networks Inc.');
    assert.equal(avatar.props.inlinePreview, true);
    assert.equal(avatar.props.previewHost, tree.ref, 'The viewer mounts at the unfiltered welcome root');
    assert.equal(tree.props['data-profile-avatar-host'], '');
    assert.equal(words(tree).includes('Create, organize and share your work.'), false);
    assert.equal(nodes(brand).some(n => n.type === 'img'), false, 'The company uses its video avatar on both presentations');
    const sections = all.filter(n => n.type === 'details' && n.props['data-company-section']);
    assert.equal(sections.length, 9);
    const features = sections.find(n => n.props['data-company-section'] === 'features');
    assert.equal(nodes(features).some(n => ['figure', 'img', 'picture', 'video'].includes(n.type)), false, 'Features stays text-only until images are explicitly requested');
    assert.match(words(features), /Bring images, documents and video into your projects\./);
    assert.ok(sections.every(n => n.props.open === undefined), 'Company sections start collapsed without hiding their native keyboard controls');
    for (const section of sections) {
      const children = React.Children.toArray(section.props.children);
      const summary = children[0];
      assert.equal(summary.type, 'summary', 'Each disclosure retains its native keyboard/focus trigger as its first child.');
      assert.equal(children.filter(child => child.type === 'summary').length, 1);
      assert.equal(summary.props.role, undefined);
      assert.equal(summary.props.tabIndex, undefined);
      assert.equal(section.props.name, undefined, 'Opening one company section does not automatically close another.');
      assert.ok(children.some(child => child.props.role === 'region' && child.props['aria-label'] === words(summary)));
    }
    assert.deepEqual(sections.flatMap(nodes).filter(n => n.type === 'summary').map(words), ['About Portalink', 'Mission', 'Features', 'How it works', 'Portals', 'For creators', 'Team', 'Careers', 'Privacy & control']);
    const icons = sections.flatMap(nodes).filter(n => n.props.className === 'professional-entry-company-icon');
    assert.equal(icons.length, 9);
    assert.equal(new Set(icons.map(n => n.props.children.type)).size, 9);
    assert.ok(icons.every(n => n.props['aria-hidden'] === 'true'), 'Decorative icons do not repeat the section names');
    assert.equal(all.some(n => n.type === 'header'), false, 'The redundant Portalink heading and header sign-in row are removed');
    assert.equal(words(tree).includes('Create catalogue'), false);
    assert.equal(nodes(all.find(n => n.props.className === 'professional-entry-company-card')).some(n => n.props.className === 'professional-entry-create' || n.props.className === 'professional-entry-signin'), false, 'Account actions are separate from the company identity card');
    const accountActions = nodes(all.find(n => n.props.className === 'professional-entry-account-actions')).filter(n => n.type === 'button');
    assert.deepEqual(accountActions.map(button => words(button).trim()), ['Create account', 'Sign in']);
    assert.equal(all.filter(n => n.type === 'button' && /guest/i.test(words(n))).length, 0);
    for (const label of ['Create account', 'Sign in']) {
      all.find(n => n.type === 'button' && words(n).trim() === label).props.onClick();
    }
    assert.deepEqual(h.calls, ['create', 'signin']);
  }
});

test('both entry presentations apply appearance tokens through the same persisted settings callbacks', () => {
 for (const presentation of ['mobile', 'web']) {
  const h = fixture(true, presentation), first = h.render();
  const scrollRequests = [];
  const previewIn = tree => {
    const preview = nodes(tree).find(n => n.props.className?.split(' ').includes('professional-entry-translucency-preview'));
    assert.ok(preview, 'Both presentations expose the inline translucency sample');
    assert.equal(preview.type, 'figure');
    assert.equal(preview.props['aria-label'], 'Translucency preview');
    assert.ok(nodes(preview).some(n => n.props['aria-hidden'] === 'true'), 'The decorative pattern is hidden from assistive technology');
    assert.equal(nodes(preview).some(n => ['button', 'input', 'select', 'textarea'].includes(n.type)
      || n.type === 'a' && n.props.href || n.props.tabIndex >= 0
      || ['button', 'switch', 'radio'].includes(n.props.role) || n.props.onClick || n.props.onKeyDown), false,
    'The sample adds no controls or keyboard stops');
    const ref = Object.getOwnPropertyDescriptor(preview.props, 'ref')?.value ?? preview.ref;
    assert.ok(ref && typeof ref === 'object', 'The sample owns a visibility target without depending on hook order');
    ref.current = { scrollIntoView(options) { scrollRequests.push({ ...options }); }, focus() { assert.fail('Preview visibility must not move focus'); } };
    return preview;
  };
  previewIn(first);
  assert.equal(first.props['data-entry-theme'], 'light');
  const modes = nodes(first).find(n => n.props.role === 'radiogroup' && n.props['aria-label'] === 'Appearance');
  assert.ok(modes);
  nodes(modes).find(n => words(n) === 'Dark' && n.type === 'button').props.onClick();
  assert.deepEqual(scrollRequests, [], 'Changing mode does not scroll to the sample');
  let tree = h.render();
  previewIn(tree);
  assert.equal(tree.props['data-entry-theme'], 'dark');
  const controls = nodes(tree).find(n => n.type === 'appearance-controls');
  assert.equal(controls.props.idPrefix, 'entry', 'Home controls cannot share signup field IDs');
  assert.equal(controls.props.showPreview, false, 'The entry owns its sample without enabling the shared signup preview');
  controls.props.onAccentColorChange('#A550D8');
  controls.props.onHighContrastChange(true);
  assert.deepEqual(scrollRequests, [], 'Accent and contrast changes do not scroll to the sample');
  controls.props.onReduceTranslucencyChange(true);
  const expectedScroll = presentation === 'mobile' ? [{ block: 'nearest' }] : [];
  assert.deepEqual(scrollRequests, expectedScroll, 'WEB retains the toggle position while MOBILE keeps its nearest preview reveal');
  controls.props.onSystemGrayChange('gray4');
  assert.deepEqual(scrollRequests, expectedScroll, 'Changing system grey does not request another scroll');
  tree = h.render();
  previewIn(tree);
  assert.equal(tree.props['data-entry-contrast'], true);
  assert.equal(tree.props['data-entry-solid'], true);
  assert.equal(tree.props.style['--accent-primary'], presentation==='web'?'#A550D8':'#BF5AF2', 'WEB dark keeps the effective accent while MOBILE retains its theme mapping');
  assert.equal(tree.props.style['--navigation-blur'], 'none');
  assert.equal(tree.props.style['--navigation-surface'], '#3A3A3C');
  assert.equal(nodes(tree).some(n => n.props.role === 'status' && words(n) === 'High contrast strengthens text and borders.'), true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.appearanceCalls)), [{ mode: 'dark' }, { accentColor: '#A550D8' }, { highContrast: true }, { reduceTranslucency: true }, { systemGray: 'gray4' }]);
  nodes(tree).find(n => n.type === 'appearance-controls').props.onReduceTranslucencyChange(false);
  assert.deepEqual(scrollRequests, presentation === 'mobile' ? [...expectedScroll, ...expectedScroll] : [], 'Both translucency transitions retain their platform scroll behavior');
  assert.deepEqual(JSON.parse(JSON.stringify(h.appearanceCalls.at(-1))), { reduceTranslucency: false });
  const restored = h.render();
  previewIn(restored);
  assert.equal(restored.props['data-entry-solid'], false);
  assert.deepEqual(h.calls, []);
  assert.ok(h.presentationCalls.every(mode => mode === presentation));
 }
});

test('both presentations group Appearance with account actions and retain the same six-plus-three company sections', () => {
  for (const presentation of ['mobile', 'web']) {
    const all = nodes(fixture(true, presentation).render());
    assert.deepEqual(all.filter(n => n.type === 'summary').map(words), ['Appearance', 'About Portalink', 'Mission', 'Features', 'How it works', 'Portals', 'For creators', 'Team', 'Careers', 'Privacy & control']);
    const settings = all.find(n => n.props.className === 'professional-entry-account-settings');
    assert.equal(settings.props['aria-label'], 'Account and appearance options');
    assert.equal(nodes(settings).filter(n => n.props['data-entry-appearance'] !== undefined).length, 1);
    assert.equal(nodes(settings).filter(n => n.props.className === 'professional-entry-account-actions').length, 1);
    const groups = all.filter(n => n.props.className?.split(' ').includes('professional-entry-company-group'));
    assert.deepEqual(groups.map(group => nodes(group).filter(n => n.type === 'details').map(n => n.props['data-company-section'])), [
      ['about', 'mission', 'features', 'how-it-works', 'portals', 'creators'], ['team', 'careers', 'privacy'],
    ]);
  }
});
test('company privacy guidance describes public accounts and Timelines while retaining citation choices on both presentations', () => {
  for (const presentation of ['web', 'mobile']) for (const embedded of [false, true]) {
    const h = fixture(true, presentation);
    const privacy = nodes(h.render(embedded)).find(node => node.props['data-company-section'] === 'privacy');
    assert.ok(privacy);
    const points = nodes(privacy).filter(node => node.type === 'li').map(words);
    assert.deepEqual(points, [
      'Visibility: Accounts are public.',
      'Timeline: Your Timeline is visible to everyone who can view your profile.',
      'Citations: Choose whether to show what you cite and who cites you.',
    ]);
    assert.doesNotMatch(words(privacy), /Manage account visibility|Choose whether.*Timeline.*public/i);
    assert.equal(nodes(privacy).some(node => ['input', 'select', 'button'].includes(node.type)), false);
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.appearanceCalls, []);
  }
});
test('entry controls follow readiness without enabling account actions before restoration completes', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = fixture(false, presentation), all = nodes(h.render());
    const accountGroup = all.find(n => n.props.className === 'professional-entry-account-actions');
    const accountButtons = nodes(accountGroup).filter(n => n.type === 'button');
    assert.deepEqual(accountButtons.map(words), ['Create account', 'Sign in']);
    assert.ok(accountButtons.every(n => n.props.disabled === true));
    assert.equal(all.filter(n => n.type === 'summary').length, 10, 'Appearance and company information remain available while account restoration is pending');
    const modes = all.find(n => n.props.role === 'radiogroup' && n.props['aria-label'] === 'Appearance');
    assert.ok(nodes(modes).filter(n => n.type === 'button').every(n => !n.props.disabled));
    assert.deepEqual(h.calls, []);
  }
});

test('Team shows aviwashere, VennCo, Barely Passed and iNet with their photographs on both presentations', () => {
  const expected = [
    ['aviwashere', '/team/aviwashere-299d5a86e64f.jpg', 905, 1280],
    ['VennCo', '/team/vennco-b0888d06a92c.jpg', 1024, 1280],
    ['Barely Passed', '/team/barely-passed-cef9f8c82e48.jpg', 1024, 1280],
    ['iNet', '/team/inet-a4db4690f0eb.jpg', 1024, 1280],
  ];
  for (const presentation of ['mobile', 'web']) {
    const team = nodes(fixture(true, presentation).render()).find(n => n.props['data-company-section'] === 'team');
    const figures = nodes(team).filter(n => n.type === 'figure');
    assert.deepEqual(figures.map(figure => {
      const photo = nodes(figure).find(n => n.type === 'img');
      assert.equal(photo.props.alt, '');
      assert.equal(photo.props.loading, 'lazy');
      assert.equal(photo.props.decoding, 'async');
      return [words(nodes(figure).find(n => n.type === 'figcaption')), photo.props.src, photo.props.width, photo.props.height];
    }), expected);
  }
});

test('WEB and MOBILE retain identical entry content and controls apart from verified video formats and desktop hover markers', () => {
  const shape = tree => !React.isValidElement(tree) ? tree : {
    type: tree.type,
    props: Object.fromEntries(Object.entries(tree.props).filter(([name, value]) => !(tree.type === 'profile-avatar' && ['avatar', 'videoSrc'].includes(name)) && !['children', 'ref', 'previewHost', 'data-presentation', 'data-entry-hover-group', 'data-entry-hover-row'].includes(name) && typeof value !== 'function')),
    children: React.Children.toArray(tree.props.children).map(shape),
  };
  const mobile = fixture(true, 'mobile', { theme: 'dark', highContrast: true, reduceTranslucency: true }).render();
  const web = fixture(true, 'web', { theme: 'dark', highContrast: true, reduceTranslucency: true }).render();
  assert.deepEqual(JSON.parse(JSON.stringify(shape(web))), JSON.parse(JSON.stringify(shape(mobile))));
});

test('WEB dark entry keeps effective accents and readable selection ink without changing other mode mappings',()=>{
 const palette=sourceModule('src/data/navButtonTokens.ts');
 for(const presentation of ['web','mobile'])for(const theme of ['light','dark'])for(const accentColor of ['#3a83f7','#123456','#0A84FF']){
  const h=fixture(true,presentation,{theme,accentColor}),tree=h.render();
  const expected=presentation==='web'&&theme==='dark'?accentColor:palette.findNavAccent(accentColor)[theme];
  assert.equal(tree.props.style['--accent-primary'],expected);
  assert.deepEqual(h.appearanceCalls,[]);
 }
 const luminance = color => {
  const values = /^#[\da-f]{6}$/i.test(color)
   ? [1,3,5].map(index=>parseInt(color.slice(index,index+2),16))
   : color.match(/^rgb\(([\d.,\s]+)\)$/)?.[1].split(',').map(Number);
  assert.equal(values?.length,3,'Selection ink must resolve to an actual color');
  const linear=values.map(value=>{const channel=value/255;return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;});
  return linear.reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
 };
 const surface=luminance('#111111');
 const accents=[...new Set([...palette.navAccents.map(option=>option.dark),'#000000','#123456','#2A173D','#3a83f7'])];
 for(const gray of palette.systemGrays){
  const h=fixture(true,'web',{theme:'dark',systemGray:gray.id});
  for(const accentColor of accents){
   h.appearance.accentColor=accentColor;
   const tree=h.render(),ink=luminance(tree.props.style['--accent-text']);
   const ratio=(Math.max(ink,surface)+.05)/(Math.min(ink,surface)+.05);
   assert.ok(ratio>=4.5,`${gray.id}/${accentColor}: selection ink needs 4.5:1 against the actual #111111 About card, got ${ratio.toFixed(2)}`);
   assert.equal(tree.props.style['--accent-primary'],accentColor,'Readable selection ink must not rewrite the chosen accent');
  }
  assert.deepEqual(h.appearanceCalls,[],'Rendering readable selection tokens never saves a new preference');
 }
});
