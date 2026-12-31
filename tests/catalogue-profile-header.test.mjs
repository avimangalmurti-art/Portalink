import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const profile = { id: 'creator', name: 'A Creator', avatar: '/avatar.png', location: 'San Francisco, USA' };
const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const withClass = (tree, className) => nodes(tree).find(node => node.props.className?.split(' ').includes(className));
const text = tree => typeof tree === 'string' ? tree : React.isValidElement(tree) && tree.props['aria-hidden'] !== 'true' && tree.props['aria-hidden'] !== true ? React.Children.toArray(tree.props.children).map(text).join('') : '';
const react = { ...React, useRef: value => ({ current:value }), useLayoutEffect() {}, useCallback: callback => callback };
const imports = {
  react, 'lucide-react': { InfoIcon:'info-icon', AudioLinesIcon:'audio-icon', MoreHorizontalIcon:'more-icon' },
  './ProfileAvatar': { ProfileAvatar:'profile-avatar' },
  './catalogue-profile-header.css': {}, '../../utils/imageCrop': sourceModule('src/utils/imageCrop.ts'),
};
const { CatalogueProfileHeader: Header, CatalogueBannerPreview } = sourceModule('src/components/profile/CatalogueProfileHeader.tsx', imports);
const expand = tree => {
  if (!React.isValidElement(tree)) return tree;
  if (typeof tree.type === 'function') { const result = expand(tree.type(tree.props)); return React.isValidElement(result) ? React.cloneElement(result, { key:tree.key }) : result; }
  return React.cloneElement(tree, {}, React.Children.toArray(tree.props.children).map(expand));
};
const CatalogueProfileHeader = props => expand(Header(props));

test('one shared identity keeps the name and tabs in one column and renders each link actor once', () => {
  const navigation = React.createElement('nav', { 'aria-label':'Profile view' });
  const links = React.createElement('ul', { 'aria-label':'Profile links' });
  const tree = CatalogueProfileHeader({ profile, navigation, links });
  const header = withClass(tree, 'catalogue-profile-header');
  assert.equal(header.type, 'header'); assert.equal(header.props['data-profile-id'], profile.id);
  assert.equal(withClass(tree, 'catalogue-profile-name').props['aria-label'], profile.name);
  assert.equal(text(withClass(tree, 'catalogue-profile-location')), profile.location);
  const avatar = nodes(tree).find(node => node.type === 'profile-avatar');
  assert.equal(avatar.props.name, profile.name); assert.equal(avatar.props.avatar, profile.avatar); assert.equal(avatar.props.size, 'profile');
  assert.ok(nodes(withClass(tree, 'catalogue-profile-copy')).some(node => node.props['aria-label'] === 'Profile view'));
  assert.equal(nodes(tree).filter(node => node.props['aria-label'] === 'Profile links').length, 1);
  assert.equal(nodes(tree).filter(node => node.type === 'profile-avatar').length, 1);
  assert.equal(nodes(tree).filter(node => node.type === 'h1').length, 1);
  assert.equal(nodes(tree).some(node => node.props.role === 'slider' || node.props.className?.includes('zoom')), false);
  const source = readFileSync(new URL('../src/components/profile/CatalogueProfileHeader.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /DesktopProfileHeader|onCompactChange/);
});

test('optional banner remains decorative and uses the saved original focal point without rasterizing', () => {
  const plain = CatalogueProfileHeader({ profile });
  assert.equal(withClass(plain, 'catalogue-profile-header').props['data-banner'], undefined);
  assert.equal(withClass(plain, 'catalogue-profile-banner'), undefined);
  const position = { x:.2, y:.8, zoom:1.8 };
  const tree = CatalogueProfileHeader({ profile, bannerSrc:'/original.gif', bannerPosition:position, highContrast:true });
  assert.equal(withClass(tree, 'catalogue-profile-header').props['data-banner'], '');
  assert.equal(withClass(tree, 'catalogue-profile-header').props['data-high-contrast'], true);
  const image = nodes(withClass(tree, 'catalogue-profile-banner')).find(node => node.type === 'img');
  assert.equal(image.props.src, '/original.gif'); assert.equal(image.props.alt, '');
  assert.deepEqual(JSON.parse(JSON.stringify(image.props.style)), { objectPosition:'20% 80%', transform:'scale(1.8)', transformOrigin:'20% 80%' });
  assert.equal(nodes(tree).some(node => node.type === 'input'), false);
});

test('live composition provides one measured bar and a decorative click-through project fade', () => {
  const scrollRef = { current:null };
  const tree = CatalogueProfileHeader({ profile, scrollRef, active:false });
  assert.equal(tree.ref, scrollRef);
  assert.equal(tree.props['data-catalogue-scroll-header'], '');
  assert.equal(tree.props['data-header-active'], undefined);
  assert.equal(nodes(tree).filter(node => node.props['data-catalogue-header-bar'] === '').length, 1);
  assert.equal(nodes(tree).filter(node => node.props['data-catalogue-header-expanded'] === '').length, 1);
  const fade = nodes(tree).find(node => node.props['data-catalogue-header-fade'] === '');
  assert.equal(fade.props['aria-hidden'], 'true');
  assert.equal(nodes(fade).some(node => ['button','a','summary'].includes(node.type)), false);
});

test('compact name and avatar reuse existing actors for scroll-to-top without a nested avatar button', () => {
  let scrolls = 0, prevented = 0, stopped = 0;
  const tree = CatalogueProfileHeader({ profile, onScrollToTop:() => scrolls++ });
  const name = nodes(tree).find(node => node.props['data-catalogue-scroll-top'] === '');
  assert.equal(name.type, 'button'); assert.equal(name.props.disabled, true); assert.equal(name.props.tabIndex, -1); assert.equal(name.props['aria-hidden'], 'true');
  assert.match(name.props['aria-label'], /top.*A Creator/);
  name.props.onClick(); assert.equal(scrolls, 1);
  const avatar = withClass(tree, 'catalogue-profile-avatar');
  assert.equal(avatar.type, 'div'); assert.equal(nodes(avatar).filter(node => node.type === 'button').length, 0);
  let progress = 0;
  const root = { style:{getPropertyValue:() => String(progress)} };
  // The capture handler leaves the expanded ProfileAvatar preview untouched.
  // Full DOM click routing and live accessibility mutations belong to the controller/browser checks.
  const reactWithHeader = { ...react, useRef:() => ({ current:{ closest:() => root } }) };
  const { CatalogueProfileHeader: CaptureHeader } = sourceModule('src/components/profile/CatalogueProfileHeader.tsx', { ...imports, react:reactWithHeader });
  const live = expand(CaptureHeader({ profile, onScrollToTop:() => scrolls++ }));
  const capture = withClass(live, 'catalogue-profile-avatar').props.onClickCapture;
  const event = { target:{}, currentTarget:{contains:() => true}, preventDefault:() => prevented++, stopPropagation:() => stopped++ };
  capture(event); assert.deepEqual([scrolls, prevented, stopped], [1,0,0]);
  progress = 1; capture(event); assert.deepEqual([scrolls, prevented, stopped], [2,1,1]);
});

test('shared text-tooltip opt-out keeps the full compact name and icon-only disclosure tooltips', () => {
  let scrolls = 0;
  const tree = CatalogueProfileHeader({ profile, showTextTooltips: false, onScrollToTop: () => scrolls++, leadingActions: React.createElement('button', {}, 'Follow') });
  const name = nodes(tree).find(node => node.props['data-catalogue-scroll-top'] === '');
  assert.equal(name.props.title, undefined);
  assert.equal(React.Children.toArray(name.props.children).join(''), profile.name);
  assert.equal(name.props['aria-label'], `Back to the top of ${profile.name}'s profile`);
  name.props.onClick(); assert.equal(scrolls, 1);
  const disclosures = nodes(tree).filter(node => node.type === 'summary');
  assert.ok(disclosures.length >= 2);
  for (const control of disclosures) assert.equal(control.props.title, control.props['aria-label']);
  const ordinary = nodes(CatalogueProfileHeader({ profile })).find(node => node.props['data-catalogue-scroll-top'] === '');
  assert.equal(ordinary.props.title, profile.name, 'Existing main-platform callers keep their title tooltip');
});

test('missing location reserves its expanded line without inventing accessible text', () => {
  const location = withClass(CatalogueProfileHeader({ profile:{ ...profile, location:'' } }), 'catalogue-profile-location');
  assert.equal(location.props['aria-hidden'], true); assert.equal(text(location).trim(), '');
});

test('banner editor/crop preview stays static and inert without the scroll-header controls', () => {
  const preview = expand(CatalogueBannerPreview({ profile, bannerSrc:'/banner.png', aspectRatio:7 }));
  const root = withClass(preview, 'catalogue-banner-preview');
  assert.equal(root.props['aria-hidden'], 'true');
  const element = { inert:false }; root.ref(element); assert.equal(element.inert, true);
  const surface = withClass(preview, 'catalogue-profile-preview');
  assert.equal(surface.props.style.aspectRatio, 7); assert.equal(surface.props['data-banner'], '');
  assert.equal(nodes(preview).filter(node => node.props['data-catalogue-scroll-header'] === '').length, 0);
  assert.equal(nodes(preview).filter(node => node.props['data-catalogue-scroll-top'] === '').length, 0);
  assert.equal(nodes(preview).filter(node => node.type === 'button').length, 0);
  const overlay = expand(CatalogueBannerPreview({ profile, overlayOnly:true }));
  assert.equal(withClass(overlay, 'catalogue-profile-header').props['data-banner'], '');
  assert.equal(nodes(overlay).some(node => node.type === 'img'), false, 'The cropper owns the moving image');
});

function linksHarness() {
  const listeners = new Map();
  const refs = [];
  class Node { closest() { return null; } }
  class Element extends Node {}
  const react = { ...React, useRef(value) { const ref = { current: value }; refs.push(ref); return ref; }, useLayoutEffect() {}, useEffect(effect) { effect(); } };
  const { CatalogueProfileLinks } = sourceModule('src/components/profile/CatalogueProfileLinks.tsx', {
    react, 'lucide-react': { ChevronDownIcon:'chevron-down', MoreHorizontalIcon:'more-icon' }, './PlatformGrid': { PlatformGrid: 'platform-grid' },
    '../../features/profile/profileLinks': { isProfileLinkAction: action => ['bio', 'collaboration', 'message'].includes(action) },
  }, { document: { addEventListener(name, callback) { listeners.set(name, callback); }, removeEventListener() {} }, Node, Element });
  return { CatalogueProfileLinks, listeners, refs, Node, Element };
}

test('link row keeps core callbacks/audio and moves only excess destinations into More', () => {
  const h = linksHarness();
  const onOpenBio = () => {};
  const profileAudio = { profileId: 'creator', accountId: null, editable: false, active: true };
  const core = [{ action: 'bio', label: 'Bio' }, { action: 'collaboration', label: 'Audio' }, { action: 'message', label: 'Message' }];
  const external = Array.from({ length: 5 }, (_, index) => ({ label: `Destination ${index}`, href: `https://example.com/${index}` }));
  const tree = h.CatalogueProfileLinks({ links: [...core, ...external], profileName: profile.name, isSharedView: true, onOpenBio, profileAudio });
  const grids = nodes(tree).filter(node => node.type === 'platform-grid');
  assert.deepEqual(JSON.parse(JSON.stringify(grids[0].props.links)), [...core.slice(0, 2), ...external.slice(0, 2)]);
  assert.deepEqual(JSON.parse(JSON.stringify(grids[1].props.links)), external.slice(2));
  assert.equal(grids[0].props.onOpenBio, onOpenBio);
  assert.equal(grids[0].props.profileAudio, profileAudio);
  assert.equal(nodes(tree).find(node => node.type === 'summary').props['aria-label'], 'More profile links');
  assert.ok(!nodes(tree).some(node => node.props['aria-label']?.includes('Edit')));
});

test('hidden links and unavailable audio do not create empty slots or duplicate menus', () => {
  const { CatalogueProfileLinks } = linksHarness();
  const links = [{ action: 'bio', label: 'Bio', hidden: true }, { action: 'collaboration', label: 'Audio' }, { label: 'Website', href: 'https://example.com' }];
  const tree = CatalogueProfileLinks({ links, profileName: profile.name, isSharedView: true });
  assert.deepEqual(JSON.parse(JSON.stringify(nodes(tree).find(node => node.type === 'platform-grid').props.links)), links.slice(2));
  assert.equal(withClass(tree, 'catalogue-profile-links-more'), undefined);
  assert.equal(nodes(tree).filter(node => node.type === 'platform-grid').length, 1);
});

test('Escape closes the overflow disclosure and returns focus to its trigger', () => {
  const h = linksHarness();
  const tree = h.CatalogueProfileLinks({ links: Array.from({ length: 6 }, (_, index) => ({ label: `Link ${index}`, href: '/' })), profileName: profile.name });
  const more = withClass(tree, 'catalogue-profile-links-more');
  let focused = 0, prevented = 0, stopped = 0;
  more.ref.current = { open: true, querySelector: () => ({ focus() { focused++; } }) };
  more.props.onKeyDown({ key: 'Escape', preventDefault() { prevented++; }, stopPropagation() { stopped++; } });
  assert.equal(more.ref.current.open, false);
  assert.deepEqual([focused, prevented, stopped], [1, 1, 1]);
});


test('in-app actions remain caller-owned single slots and the public composition omits them', () => {
  let opened = 0;
  const action = React.createElement('button', { 'aria-label':'Profile options', onClick:() => opened++ });
  const back = React.createElement('button', { 'aria-label':'Back to previous screen' });
  const app = CatalogueProfileHeader({ profile, actions:action, leadingActions:back });
  assert.equal(withClass(app, 'catalogue-profile-actions').props.children[0].props.onClick, action.props.onClick);
  assert.equal(withClass(app, 'catalogue-profile-leading').props.children[0].props['aria-label'], back.props['aria-label']);
  const options = nodes(app).filter(node => node.props['aria-label'] === 'Profile options');
  assert.equal(options.length, 1); options[0].props.onClick(); assert.equal(opened, 1);
  assert.equal(nodes(app).filter(node => node.props['aria-label'] === 'Back to previous screen').length, 1);
  const shared = CatalogueProfileHeader({ profile });
  assert.equal(withClass(shared, 'catalogue-profile-controls'), undefined);
  assert.equal(nodes(shared).filter(node => node.props['aria-label'] === 'Profile options').length, 0);
});

test('narrow More closes and reopens without hiding overflow destinations or duplicating audio actors', () => {
  const h=linksHarness(), tree=h.CatalogueProfileLinks({links:[{action:'collaboration',label:'Audio'},...Array.from({length:7},(_,i)=>({label:`Link ${i}`,href:`/${i}`}))],profileName:profile.name,profileAudio:{profileId:profile.id,accountId:null,editable:false,active:true}});
  const host=withClass(tree,'catalogue-profile-links'),compact=withClass(tree,'catalogue-profile-compact-more'),overflow=withClass(tree,'catalogue-profile-links-more');
  let focused=0,prevented=0,stopped=0;
  host.ref.current={hasAttribute:()=>true};
  compact.ref.current={open:true,contains:()=>false,querySelector:()=>({focus:()=>focused++})};
  overflow.ref.current={open:true,contains:()=>false};
  h.listeners.get('pointerdown')({target:new h.Element()});
  assert.equal(compact.ref.current.open,false);assert.equal(overflow.ref.current.open,true);
  compact.ref.current.open=true;
  compact.props.onKeyDown({key:'Escape',preventDefault:()=>prevented++,stopPropagation:()=>stopped++});
  assert.equal(compact.ref.current.open,false);assert.equal(overflow.ref.current.open,true);
  assert.deepEqual([focused,prevented,stopped],[1,1,1]);
  const actors=nodes(tree).filter(node=>node.type==='platform-grid').flatMap(node=>node.props.links);
  assert.equal(actors.filter(link=>link.action==='collaboration').length,1);
  assert.equal(actors.filter(link=>link.href).length,7);
  assert.equal(new Set(actors.map(link=>link.action??link.href)).size,8);
});

test('compact source metrics retain the requested proportions and a nonblocking theme fade', () => {
  const css=readFileSync(new URL('../src/components/profile/catalogue-profile-header.css',import.meta.url),'utf8');
  const rule=selector=>{const escaped=selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return css.match(new RegExp(escaped+'\\s*\\{([^}]+)\\}'))?.[1]??'';};
  const compact=rule('.catalogue-profile-scroll-composition');
  assert.match(compact,/--catalogue-painted-height:[^;]+\+ 60px \*/);
  const top=compact.match(/--catalogue-bar-top:calc\((\d+)px - (\d+)px/);
  assert.equal(Number(top[1])-Number(top[2]),10);
  const scale=selector=>Number(rule(selector).match(/scale\(calc\(1 - ([.\d]+)/)?.[1]);
  assert.equal(128*(1-scale('.catalogue-profile-scrolling-bar .catalogue-profile-avatar')),42);
  assert.ok(Math.abs(28*(1-scale('.catalogue-profile-scrolling-bar .catalogue-profile-name'))-16)<1e-7);
  assert.equal(16*(1-scale('.catalogue-profile-scrolling-bar .catalogue-profile-navigation')),13);
  assert.match(rule('.catalogue-profile-scrolling-bar .catalogue-profile-scroll-links .profile-link-icons svg'),/24px - 2px/);
  assert.match(css,/profile-header-options \{ width:calc\(35px - 3px/);
  assert.match(rule('.catalogue-profile-scrolling-bar .catalogue-profile-name > button'),/max-width:none/,'Compact title uses its measured action budget instead of the intrinsic full-title width');
  assert.match(rule('.catalogue-profile-short-name'),/text-overflow:ellipsis/);
  assert.match(rule('.catalogue-profile-short-name'),/white-space:nowrap/);
  const inactiveTitle=rule('.catalogue-profile-scrolling-bar .catalogue-profile-name > button:disabled');
  assert.match(inactiveTitle,/opacity:var\(--catalogue-collapse-progress\)\s*!important/,'Expanded identity must paint only its full-title span');
  assert.match(inactiveTitle,/pointer-events:none/);
  const fade=rule('.catalogue-profile-project-fade');
  assert.match(fade,/\+ 42px/);assert.match(fade,/78%/);assert.match(fade,/pointer-events:none/);assert.match(fade,/opacity:var\(--catalogue-collapse-progress\)/);
  assert.match(compact,/pointer-events:none/);assert.match(compact,/overflow:visible/);
  assert.match(css,/not\(\[data-banner\]\)::before[^}]+background:var\(--surface-canvas\)/);
  assert.match(css,/\[data-catalogue-reduced-motion='true'\]/);
  const controller=readFileSync(new URL('../src/components/profile/useCatalogueHeaderScroll.ts',import.meta.url),'utf8');
  assert.match(controller,/prefers-reduced-motion: ?reduce/);
  assert.match(css,/transition:opacity 80ms linear\s*!important/,'The short app-level crossfade must override the global reduced-motion transition reset');
});

test('full-width compact photo shade protects white text and icon contrast even over a solid-white photo', () => {
  const css=readFileSync(new URL('../src/components/profile/catalogue-profile-header.css',import.meta.url),'utf8');
  const shade=css.match(/catalogue-profile-banner::before[^}]+linear-gradient\(to right, rgb\(0 0 0 \/ (\d+)%\), rgb\(0 0 0 \/ (\d+)%\)\)/);
  assert.ok(shade);assert.equal(Number(shade[1]),85);assert.ok(Number(shade[2])>=60);
  for(const opacity of shade.slice(1).map(Number)){
    const channel=1-opacity/100,linear=channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;
    const contrast=1.05/(linear+.05);assert.ok(contrast>=4.5);assert.ok(contrast>=3);
  }
});

function combinedHarness(actions, links) {
  const effects=[],refs=[],listeners=new Map();
  class Node { closest(){return null;} }
  class Element extends Node {}
  const document={activeElement:null,querySelector:()=>null,addEventListener:(name,callback)=>listeners.set(name,callback),removeEventListener:name=>listeners.delete(name)};
  const react={...React,useRef:current=>{const ref={current};refs.push(ref);return ref;},useLayoutEffect:effect=>effects.push(effect)};
  const Observer=class{observe(){}disconnect(){}};
  const module=sourceModule('src/components/profile/CatalogueProfileHeader.tsx',{...imports,react},{document,Node,Element,ResizeObserver:Observer,MutationObserver:Observer});
  const outer=module.CatalogueProfileHeader({profile,actions,links}),surface=nodes(outer).find(node=>typeof node.type==='function');
  const tree=surface.type(surface.props),combined=withClass(tree,'catalogue-profile-combined-more'),attrs=new Set();
  let focused=0;
  const summary={focus:options=>{focused++;assert.equal(options?.preventScroll,true);}};
  const header={clientWidth:237,closest:()=>({style:{getPropertyValue:()=> '1'}}),hasAttribute:name=>attrs.has(name),toggleAttribute:(name,on)=>{if(on)attrs.add(name);else attrs.delete(name);},removeAttribute:name=>attrs.delete(name)};
  const more={open:true,inert:false,style:{removeProperty(){}},contains:()=>false,querySelector:()=>summary};
  refs[1].current=header;combined.ref.current=more;
  const cleanup=effects[1]();
  return{tree,combined,more,attrs,Element,listeners,cleanup,focused:()=>focused};
}

test('the narrowest header keeps all live actors in one closeable and reopenable disclosure', () => {
  for(const labels of [['Profile options'],['Back to previous screen','Follow creator','Save creator']]){
    let calls=0;
    const actions=React.createElement('div',{},labels.map(label=>React.createElement('button',{key:label,'aria-label':label,onClick:()=>calls++})));
    const links=linksHarness().CatalogueProfileLinks({links:[{action:'collaboration',label:'Audio'},...Array.from({length:7},(_,i)=>({label:`Link ${i}`,href:`/${i}`}))],profileName:profile.name,profileAudio:{profileId:profile.id,accountId:null,editable:false,active:true}});
    const h=combinedHarness(actions,links);
    assert.equal(h.attrs.has('data-combined-actions'),true);assert.equal(h.more.open,false);
    assert.equal(h.combined.props['data-catalogue-combined-actors'],'');
    assert.equal(nodes(h.combined).find(node=>node.type==='summary').props['aria-label'],'More profile actions and links');
    const grids=nodes(h.tree).filter(node=>node.type==='platform-grid'),actors=grids.flatMap(node=>node.props.links);
    assert.equal(actors.filter(link=>link.action==='collaboration').length,1);assert.equal(actors.filter(link=>link.href).length,7);
    for(const label of labels){const targets=nodes(h.tree).filter(node=>node.props['aria-label']===label);assert.equal(targets.length,1);targets[0].props.onClick();}
    assert.equal(calls,labels.length);
    h.more.open=true;h.listeners.get('pointerdown')({target:new h.Element()});assert.equal(h.more.open,false);
    h.more.open=true;let prevented=0,stopped=0;
    h.combined.props.onKeyDown({key:'Escape',preventDefault:()=>prevented++,stopPropagation:()=>stopped++});
    assert.equal(h.more.open,false);assert.deepEqual([prevented,stopped,h.focused()],[1,1,1]);
    h.more.open=true;h.combined.props.onClick({target:{closest:()=>({})}});assert.equal(h.more.open,false);assert.equal(h.focused(),2);
    assert.equal(nodes(h.tree).filter(node=>node.type==='platform-grid').length,grids.length);
    h.cleanup();assert.equal(h.attrs.has('data-combined-actions'),false);assert.equal(h.more.open,true);assert.equal(h.more.inert,false);
  }
});

test('inner link disclosure stays open while the combined header owns dismissal',()=>{
  const h=linksHarness(),tree=h.CatalogueProfileLinks({links:Array.from({length:7},(_,i)=>({label:`Link ${i}`,href:`/${i}`})),profileName:profile.name});
  const host=withClass(tree,'catalogue-profile-links'),overflow=withClass(tree,'catalogue-profile-links-more'),popup=withClass(tree,'catalogue-profile-links-popup');
  host.ref.current={hasAttribute:()=>false,closest:()=>({})};overflow.ref.current={open:true,contains:()=>false};
  h.listeners.get('pointerdown')({target:new h.Element()});assert.equal(overflow.ref.current.open,true);
  overflow.props.onKeyDown({key:'Escape',preventDefault(){assert.fail('Outer disclosure owns Escape');}});assert.equal(overflow.ref.current.open,true);
  popup.props.onClick({target:{closest:()=>({})}});assert.equal(overflow.ref.current.open,true);
});
