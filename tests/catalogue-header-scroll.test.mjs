import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceModule } from './helpers/source-module.mjs';

const geometry = sourceModule('src/components/profile/catalogueHeaderScroll.ts');
const { observeCatalogueHeaderScroll } = sourceModule('src/components/profile/useCatalogueHeaderScroll.ts', {
  react: {}, './catalogueHeaderScroll': geometry,
});
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.001, `${message ?? ''}: ${actual} ≈ ${expected}`);

for (const [scroll, progress] of [[-20,0], [0,0], [30,.25], [60,.5], [120,1], [900,1]]) {
  test(`collapse progress at ${scroll}px`, () => near(geometry.catalogueHeaderProgress(scroll), progress));
}
test('disabled and invalid progress stays expanded', () => {
  assert.equal(geometry.catalogueHeaderProgress(120, false), 0);
  assert.equal(geometry.catalogueHeaderProgress(NaN), 0);
});
test('reduced-motion paint has only the two requested states at the120px threshold', () => {
  for(const [progress,paint] of [[0,0],[.25,0],[.999,0],[1,1],[2,1]])near(geometry.catalogueHeaderPaintProgress(progress,true),paint);
  near(geometry.catalogueHeaderPaintProgress(.25,false),.25);
});
test('location fades before gap closes and icons cross while hidden', () => {
  near(geometry.catalogueHeaderPhases(.25).locationOpacity, .25);
  near(geometry.catalogueHeaderPhases(1/3).locationOpacity, 0);
  near(geometry.catalogueHeaderPhases(1/3).gapClose, 0);
  near(geometry.catalogueHeaderPhases(.5).gapClose, .25);
  near(geometry.catalogueHeaderPhases(.5).linksOpacity, 0);
  near(geometry.catalogueHeaderPhases(2/3).linksOpacity, 0);
  near(geometry.catalogueHeaderPhases(7/12).linksRightStage, .5);
  near(geometry.catalogueHeaderPhases(1).linksOpacity, 1);
});
for (const expanded of [164,200,310,390]) {
  test(`capacity does not oscillate while a ${expanded}px banner shrinks`, () => {
    for (const progress of [0,.25,.5,.75,1]) {
      const flow = geometry.catalogueHeaderFlow(expanded,progress);
      near(geometry.catalogueHeaderCapacity(flow + 1008,flow,1000),120);
      assert.equal(geometry.catalogueHeaderCanCollapse(flow + 1007,flow,1000),false);
    }
  });
}

class Style {
  values = new Map(); priorities = new Map();
  getPropertyValue(name) { return this.values.get(name) ?? ''; }
  getPropertyPriority(name) { return this.priorities.get(name) ?? ''; }
  setProperty(name,value,priority='') { this.values.set(name,String(value)); this.priorities.set(name,priority); }
  removeProperty(name) { const old=this.getPropertyValue(name); this.values.delete(name); this.priorities.delete(name); return old; }
}
class Element {
  style = new Style(); dataset = {}; attrs = new Map(); listeners = new Map(); parentElement = null;
  disabled = false; tabIndex = 0; inert = false; clientTop = 0;
  addEventListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name,new Set()); this.listeners.get(name).add(fn); }
  removeEventListener(name, fn) { this.listeners.get(name)?.delete(fn); }
  emit(name,event={}) { for (const fn of this.listeners.get(name) ?? []) fn({type:name,target:this,...event}); }
  setAttribute(name,value) { this.attrs.set(name,value); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  removeAttribute(name) { this.attrs.delete(name); }
  closest() { return null; }
  contains(target) { return target === this || target.parentElement === this || target.parentElement?.parentElement === this; }
}
function fixture({expandedHeight=200,bodyHeight=1800,viewport=800,offset=220,nested=true,attach=true,reducedMotion=false,combined=false}={}) {
  const owner=new Element(), profile=new Element(), header=new Element(), content=new Element();
  const expanded=new Element(), bar=new Element(), links=new Element(), actors=new Element(), name=new Element(), avatar=new Element(), location=new Element();
  actors.parentElement=header;links.parentElement=actors;
  name.disabled=true; name.tabIndex=-1;
  avatar.setAttribute('aria-label','View A’s profile image'); avatar.setAttribute('aria-haspopup','dialog');
  profile.parentElement=nested?owner:null; content.parentElement=profile;
  let body=bodyHeight, full=expandedHeight, hidden=false;
  const frames=new Map(); let nextFrame=0;
  const win=new Element();
  win.HTMLElement=Element; win.innerHeight=viewport; win.scrollY=offset;
  const motion=Object.assign(new Element(),{matches:reducedMotion});win.matchMedia=()=>motion;
  win.requestAnimationFrame=fn=>{frames.set(++nextFrame,fn);return nextFrame;};
  win.cancelAnimationFrame=id=>frames.delete(id);
  win.getComputedStyle=element=>({overflowY:element===owner&&nested?'auto':'visible',paddingTop:'0px',getPropertyValue:key=>element.style.getPropertyValue(key)});
  const doc=Object.assign(new Element(),{defaultView:win,documentElement:new Element(),body:new Element(),activeElement:null}); doc.documentElement.clientHeight=viewport;
  for (const element of [owner,profile,header,content,expanded,bar,links,name,avatar,location]) element.ownerDocument=doc;
  owner.scrollTop=offset; owner.clientHeight=viewport; owner.getBoundingClientRect=()=>({top:50,bottom:50+viewport,height:viewport,width:1000});
  const native=()=>nested?owner.scrollTop:win.scrollY;
  const vtop=()=>nested?50:0;
  const p=()=>Number(header.style.getPropertyValue('--catalogue-collapse-progress'))||0;
  const logical=()=>Number(header.style.getPropertyValue('--catalogue-flow-progress'))||0;
  const flow=()=>geometry.catalogueHeaderFlow(full,logical());
  const pad=()=>parseFloat(content.style.getPropertyValue('padding-top'))||0;
  const profileHeight=()=>Math.max(flow()+body+pad(),parseFloat(profile.style.getPropertyValue('min-height'))||viewport);
  const write=({top})=>{const next=Math.max(0,Math.min(top,offset+profileHeight()-viewport));if(nested)owner.scrollTop=next;else win.scrollY=next;};
  owner.scrollTo=write; win.scrollTo=write;
  profile.getBoundingClientRect=()=>({top:vtop()+offset-native(),height:profileHeight(),width:hidden?0:1000});
  profile.closest=()=>hidden?profile:null;
  header.style.setProperty('--catalogue-expanded-height',String(full));
  header.getBoundingClientRect=()=>({top:Math.max(vtop(),profile.getBoundingClientRect().top),height:flow(),width:1000});
  header.offsetHeight=full;
  expanded.offsetHeight=full-36;
  bar.getBoundingClientRect=()=>({top:header.getBoundingClientRect().top+18-8*p(),bottom:header.getBoundingClientRect().top+18-8*p()+(full-36)*(1-p())+60*p()});
  content.getBoundingClientRect=()=>({top:profile.getBoundingClientRect().top+flow(),height:body+pad(),width:1000});
  Object.defineProperty(content,'scrollHeight',{get:()=>body+pad()});
  const queries={'[data-catalogue-header-expanded]':expanded,'[data-catalogue-header-bar]':bar,'[data-catalogue-scroll-links]':links,'[data-catalogue-avatar-top]':avatar,'[data-catalogue-header-location]':location};
  if(combined)queries['[data-catalogue-combined-actors]']=actors;
  header.querySelector=selector=>queries[selector]??null;
  header.querySelectorAll=()=>[name];
  const controller=attach?observeCatalogueHeaderScroll({profile,header,content,viewKey:'catalogue'}):null;
  const flush=()=>{for(let n=0;frames.size&&n<10;n++){const batch=[...frames.values()];frames.clear();batch.forEach(fn=>fn());}assert.equal(frames.size,0);};
  const scroll=(top,intent=true)=>{if(intent)doc.emit('wheel',{target:nested?owner:profile});write({top:offset+top});(nested?owner:win).emit('scroll');flush();};
  const project=(row=0,height=280)=>{const element=new Element();element.parentElement=content;element.closest=()=>element;element.getBoundingClientRect=()=>{const top=content.getBoundingClientRect().top+pad()+row;return{top,bottom:top+height,height,width:400};};return element;};
  return {controller,profile,header,content,owner,win,doc,links,actors,name,avatar,location,flush,scroll,p,logical,motion,
    local:()=>native()-offset,flow,pad,project,focus:element=>{content.emit('focusin',{target:element});flush();},
    setBody:value=>{body=value;},setHidden:value=>{hidden=value;},
    resize:value=>{full=value;expanded.offsetHeight=full-36;header.style.setProperty('--catalogue-expanded-height',String(full));win.emit('resize');flush();},
    firstTop:()=>content.getBoundingClientRect().top+pad()-vtop(),
  };
}

test('native forward/deep/reverse scroll has exact progress and enables top actions only when compact', () => {
  const f=fixture();
  for (const [scroll,p] of [[0,0],[30,.25],[60,.5],[120,1],[450,1],[60,.5],[0,0]]) {f.scroll(scroll);near(f.p(),p);assert.equal(f.name.disabled,p<1);}
  assert.equal(f.avatar.disabled,false);
  assert.equal(f.avatar.getAttribute('aria-haspopup'),'dialog');
  f.controller.destroy();
});
test('location and disappearing links are hidden from assistive technologies, avatar switches semantics', () => {
  const f=fixture();f.scroll(60);
  assert.equal(f.location.getAttribute('aria-hidden'),'true');assert.equal(f.links.inert,true);
  f.scroll(120);assert.equal(f.links.inert,false);assert.equal(f.avatar.getAttribute('aria-label'),'Back to top');assert.equal(f.avatar.getAttribute('aria-haspopup'),null);
  f.scroll(20);assert.equal(f.location.getAttribute('aria-hidden'),null);assert.equal(f.avatar.getAttribute('aria-label'),'View A’s profile image');
  f.controller.destroy();
});
test('expanded avatar changes remain canonical and compact mode restores its latest preview semantics', () => {
  const f=fixture();f.avatar.setAttribute('aria-label','View Updated’s profile image');f.avatar.setAttribute('aria-expanded','true');
  f.scroll(20);assert.equal(f.avatar.getAttribute('aria-expanded'),'true');assert.equal(f.avatar.getAttribute('aria-label'),'View Updated’s profile image');
  f.scroll(120);assert.equal(f.avatar.getAttribute('aria-expanded'),null);f.scroll(0);
  assert.equal(f.avatar.getAttribute('aria-expanded'),'true');assert.equal(f.avatar.getAttribute('aria-label'),'View Updated’s profile image');f.controller.destroy();
});
test('focused icon stays visible and interactive through the hidden middle stage', () => {
  const f=fixture();const icon=new Element();icon.parentElement=f.links;f.doc.activeElement=icon;f.doc.emit('focusin',{target:icon});f.flush();
  f.scroll(60);assert.equal(f.links.inert,false);assert.equal(f.header.style.getPropertyValue('--catalogue-links-opacity'),'1');
  f.scroll(75);assert.equal(f.links.inert,false);assert.equal(f.header.style.getPropertyValue('--catalogue-links-right-stage'),'0');
  f.scroll(120);assert.equal(f.header.style.getPropertyValue('--catalogue-links-right-stage'),'1');
  f.controller.destroy();assert.equal(f.doc.listeners.get('focusin').size,0);
});
test('audio-modal focus preserves its same trigger row until returning to a visible stage', () => {
  const f=fixture();const trigger=new Element();trigger.parentElement=f.links;f.doc.activeElement=trigger;f.doc.emit('focusin',{target:trigger});f.flush();
  const dialog=new Element();dialog.closest=()=>dialog;f.doc.activeElement=dialog;f.doc.emit('focusin',{target:dialog});f.flush();
  f.scroll(70);assert.equal(f.links.inert,false);assert.equal(f.header.style.getPropertyValue('--catalogue-links-opacity'),'1');
  f.doc.activeElement=trigger;f.doc.emit('focusin',{target:trigger});f.flush();assert.equal(f.links.contains(f.doc.activeElement),true);
  const outside=new Element();f.doc.activeElement=outside;f.doc.emit('focusin',{target:outside});f.flush();assert.equal(f.links.inert,true);
  f.controller.destroy();
});
test('combined narrow action focus protects its same link actors without making owner controls inert', () => {
  const f=fixture({combined:true});const options=new Element();options.parentElement=f.actors;f.doc.activeElement=options;f.doc.emit('focusin',{target:options});f.flush();
  f.scroll(70);assert.equal(f.links.inert,false);assert.equal(f.actors.inert,false);assert.equal(f.header.style.getPropertyValue('--catalogue-links-opacity'),'1');f.controller.destroy();
});
test('name control is absent from the accessibility tree until compact, and restores original attributes on cleanup', () => {
  const f=fixture();assert.equal(f.name.getAttribute('aria-hidden'),'true');f.scroll(120);assert.equal(f.name.getAttribute('aria-hidden'),null);f.scroll(0);assert.equal(f.name.getAttribute('aria-hidden'),'true');
  f.controller.destroy();assert.equal(f.name.getAttribute('aria-hidden'),null);
});
test('short initial pages stay expanded despite enough expanded-banner scroll range', () => {
  const f=fixture({expandedHeight:390,bodyHeight:700});f.scroll(120);
  assert.equal(f.p(),0);assert.equal(f.header.dataset.collapseEnabled,'false');assert.equal(f.flow(),390);
  f.controller.destroy();
});
test('narrow and plain header resizing preserves eligible native progress without layout feedback', () => {
  const f=fixture({bodyHeight:808});f.scroll(120);
  for(const height of [310,164,390,200]){f.resize(height);near(f.p(),1);near(f.flow(),112);near(f.local(),120);}
  f.controller.destroy();
});
test('reduced-motion paint snaps at120px while document flow remains continuous both ways', () => {
  const f=fixture({reducedMotion:true});
  for(const [scroll,paint,logical] of [[0,0,0],[30,0,.25],[60,0,.5],[119,0,119/120],[120,1,1],[60,0,.5],[0,0,0]]) {
    f.scroll(scroll);near(f.p(),paint);near(f.logical(),logical);near(f.flow(),geometry.catalogueHeaderFlow(200,logical));assert.equal(f.name.disabled,paint<1);
  }
  assert.equal(f.header.dataset.catalogueReducedMotion,'true');f.controller.destroy();assert.equal(f.motion.listeners.get('change').size,0);
});
test('motion preference change repaints without changing native scroll or logical flow', () => {
  const f=fixture();f.scroll(60);near(f.p(),.5);const originalFlow=f.flow();
  f.motion.matches=true;f.motion.emit('change');f.flush();near(f.p(),0);near(f.logical(),.5);near(f.flow(),originalFlow);near(f.local(),60);
  f.motion.matches=false;f.motion.emit('change');f.flush();near(f.p(),.5);f.controller.destroy();
});
test('reduced-motion tab carry keeps logical scroll independent of binary paint', () => {
  const f=fixture({reducedMotion:true});f.scroll(400);f.controller.prepareViewChange();f.setBody(90);f.controller.changeView('timeline');near(f.p(),1);near(f.firstTop(),112);
  f.scroll(60);near(f.p(),0);near(f.logical(),.5);near(f.pad(),60);near(f.local(),60);
  f.scroll(0);near(f.logical(),0);near(f.pad(),0);assert.equal(f.header.dataset.catalogueHeaderCarry,'false');f.controller.destroy();
});
test('collapsed tab switch starts the new content below fade and lets native up-scroll fully expand', () => {
  const f=fixture();f.scroll(600);f.controller.prepareViewChange();f.setBody(90);f.controller.changeView('timeline');
  near(f.local(),120);near(f.p(),1);near(f.firstTop(),112);near(f.pad(),120);assert.equal(f.header.dataset.catalogueHeaderCarry,'true');
  f.scroll(60);near(f.p(),.5);near(f.pad(),60);near(f.firstTop(),geometry.catalogueHeaderFlow(200,.5));
  f.scroll(0);near(f.p(),0);near(f.pad(),0);assert.equal(f.header.dataset.catalogueHeaderCarry,'false');assert.equal(f.header.dataset.collapseEnabled,'false');
  f.controller.destroy();
});
test('partially collapsed tab switch retains its exact progress, repeated same key does not reset scroll', () => {
  const f=fixture();f.scroll(30);f.controller.prepareViewChange();f.controller.changeView('timeline');near(f.local(),30);near(f.p(),.25);
  f.scroll(300);f.controller.changeView('timeline');near(f.local(),300);
  f.controller.destroy();
});
test('delayed lazy-content range clamps preserve tab carry until genuine upward scrolling', () => {
  const f=fixture();f.scroll(500);f.controller.prepareViewChange();f.setBody(90);f.controller.changeView('timeline');
  for(let frame=0;frame<4;frame++){f.scroll(0,false);near(f.local(),120);near(f.p(),1);near(f.firstTop(),112);}
  f.scroll(60);near(f.local(),60);near(f.p(),.5);f.scroll(0);near(f.local(),0);near(f.p(),0);assert.equal(f.header.dataset.catalogueHeaderCarry,'false');f.controller.destroy();
});
test('tab pointer activation captures collapse before default focus scroll precedes its click', () => {
  const f=fixture();f.scroll(120);const tab=new Element();tab.parentElement=f.header;tab.closest=selector=>selector.includes('journey-toggle')?tab:null;
  f.header.emit('pointerdown',{target:tab});f.scroll(0,false);near(f.p(),0);
  f.controller.prepareViewChange();f.setBody(90);f.controller.changeView('timeline');near(f.local(),120);near(f.p(),1);near(f.firstTop(),112);f.controller.destroy();
});
for(const [type,key] of [['keydown','ArrowUp'],['touchmove',undefined],['pointerdown',undefined]]) {
  test(`real ${type} releases carry settlement without a native-scroll trap`, () => {
    const f=fixture();f.scroll(400);f.controller.prepareViewChange();f.setBody(90);f.controller.changeView('timeline');
    f.doc.emit(type,{target:f.owner,key});f.scroll(0,false);near(f.local(),0);near(f.p(),0);assert.equal(f.header.dataset.catalogueHeaderCarry,'false');f.controller.destroy();
  });
}
test('explicit Back to top releases an unsettled tab carry immediately', () => {
  const f=fixture();f.scroll(300);f.controller.prepareViewChange();f.setBody(90);f.controller.changeView('timeline');f.controller.scrollToTop();near(f.p(),0);near(f.local(),0);assert.equal(f.header.dataset.catalogueHeaderCarry,'false');f.controller.destroy();
});
for(const type of ['pointerdown','keydown']) {
  test(`window-owner ${type} releases tab carry from native viewport controls`, () => {
    const f=fixture({nested:false});f.scroll(300);f.controller.prepareViewChange();f.setBody(90);f.controller.changeView('timeline');
    f.doc.emit(type,{target:f.doc.documentElement,key:'Home'});f.scroll(0,false);near(f.local(),0);near(f.p(),0);f.controller.destroy();
  });
}
test('Back to top targets the profile origin in its actual parent owner, not window', () => {
  const f=fixture();f.scroll(450);f.controller.scrollToTop();near(f.owner.scrollTop,220);near(f.win.scrollY,220);near(f.p(),0);f.controller.destroy();
});
test('window fallback preserves the profile offset', () => {
  const f=fixture({nested:false});f.scroll(180);near(f.p(),1);f.controller.scrollToTop();near(f.win.scrollY,220);near(f.p(),0);f.controller.destroy();
});
test('keyboard focus near first row reveals the entire project below header clearance', () => {
  const f=fixture();f.scroll(150);const card=f.project(0,280);f.focus(card);
  const rect=card.getBoundingClientRect();assert.ok(rect.top>=50);assert.ok(rect.bottom<=842);assert.equal(f.p(),0);
  f.controller.destroy();
});
test('keyboard focus deeper down reveals the whole card below compact bar and fade', () => {
  const f=fixture();f.scroll(150);const card=f.project(700,280);f.focus(card);
  const rect=card.getBoundingClientRect();assert.ok(rect.top>=162);assert.ok(rect.bottom<=842);f.controller.destroy();
});
for(const wrapper of ['[data-project-preview-cell]','.project-preview-card']) {
  test(`keyboard artwork focus reveals its footer using the enclosing ${wrapper}`, () => {
    const f=fixture();f.scroll(120);const card=f.project(650,190);const artwork=new Element();artwork.parentElement=card;
    artwork.closest=selector=>selector===wrapper?card:selector==='[data-project-continuity-id]'?artwork:null;
    artwork.getBoundingClientRect=()=>{const rect=card.getBoundingClientRect();return{...rect,height:100,bottom:rect.top+100};};
    assert.ok(artwork.getBoundingClientRect().bottom<=842,'artwork already fits before focusing');assert.ok(card.getBoundingClientRect().bottom>842,'footer initially extends beyond viewport');
    f.focus(artwork);assert.ok(f.local()>120,'scrolls even though artwork alone was visible');
    assert.ok(card.getBoundingClientRect().top>=162);assert.ok(card.getBoundingClientRect().bottom<=842,'entire footer is visible below the compact header');f.controller.destroy();
  });
}
test('hidden retained page ignores scroll, focus and top actions', () => {
  const f=fixture();f.scroll(120);f.setHidden(true);f.scroll(300);near(f.p(),1);const old=f.local();f.controller.scrollToTop();near(f.local(),old);f.focus(f.project());near(f.local(),old);
  f.controller.prepareViewChange();f.controller.changeView('timeline');near(f.local(),old);assert.equal(f.header.dataset.catalogueHeaderCarry,'false');f.controller.destroy();
});
test('cleanup restores exact inline styles, semantics and owner listeners without changing its scroll', () => {
  const f=fixture();f.scroll(200);f.controller.prepareViewChange();f.controller.changeView('timeline');const scroll=f.local();
  assert.equal(f.owner.style.getPropertyValue('overflow-anchor'),'none');f.controller.destroy();
  near(f.local(),scroll);assert.equal(f.owner.style.getPropertyValue('overflow-anchor'),'');assert.equal(f.profile.style.getPropertyValue('min-height'),'');
  assert.equal(f.content.style.getPropertyValue('padding-top'),'');assert.equal(f.header.style.getPropertyValue('--catalogue-collapse-progress'),'');
  assert.equal(f.avatar.getAttribute('aria-label'),'View A’s profile image');assert.equal(f.avatar.getAttribute('aria-haspopup'),'dialog');assert.equal(f.name.disabled,true);
  assert.equal(f.owner.listeners.get('scroll').size,0);assert.equal(f.win.listeners.get('resize').size,0);assert.equal(f.content.listeners.get('focusin').size,0);
  for(const name of ['wheel','touchmove','pointerdown','keydown'])assert.equal(f.doc.listeners.get(name).size,0);
  assert.equal(f.header.listeners.get('pointerdown').size,0);
});

test('cleanup restores pre-existing inline values and priorities rather than erasing them', () => {
  const f=fixture({attach:false});f.owner.style.setProperty('overflow-anchor','auto','important');f.content.style.setProperty('padding-top','7px','important');
  f.profile.style.setProperty('min-height','900px','important');f.header.dataset.collapsed='previous';
  const c=observeCatalogueHeaderScroll({...f,viewKey:'catalogue'});f.scroll(120);c.prepareViewChange();c.changeView('timeline');c.destroy();
  assert.equal(f.owner.style.getPropertyValue('overflow-anchor'),'auto');assert.equal(f.owner.style.getPropertyPriority('overflow-anchor'),'important');
  assert.equal(f.content.style.getPropertyValue('padding-top'),'7px');assert.equal(f.content.style.getPropertyPriority('padding-top'),'important');
  assert.equal(f.profile.style.getPropertyValue('min-height'),'900px');assert.equal(f.header.dataset.collapsed,'previous');
});

function hookHarness() {
  const refs=[],effects=[];let cursor=0,pending=[];
  const same=(a,b)=>a?.length===b?.length&&a.every((v,i)=>Object.is(v,b[i]));
  const react={useRef(initial){const index=cursor++;return refs[index]??(refs[index]={current:initial});},useCallback(fn){return fn;},
    useLayoutEffect(fn,deps){const index=cursor++;if(!same(effects[index]?.deps,deps))pending.push(()=>{effects[index]?.cleanup?.();effects[index]={deps,cleanup:fn()};});}};
  const {useCatalogueHeaderScroll}=sourceModule('src/components/profile/useCatalogueHeaderScroll.ts',{react,'./catalogueHeaderScroll':geometry});
  return {render(options){cursor=0;pending=[];const result=useCatalogueHeaderScroll(options);pending.forEach(fn=>fn());return result;},destroy(){effects.forEach(effect=>effect?.cleanup?.());}};
}
test('mobile/disabled caller never installs observers, modifies styles or scrolls', () => {
  const f=fixture({attach:false});const hook=hookHarness();
  const callbacks=hook.render({profileRef:{current:f.profile},headerRef:{current:f.header},contentRef:{current:f.content},enabled:false,scope:'a',viewKey:'catalogue'});
  callbacks.prepareViewChange();callbacks.onScrollToTop();f.scroll(120);
  assert.equal(f.owner.listeners.get('scroll')?.size??0,0);assert.equal(f.owner.style.getPropertyValue('overflow-anchor'),'');assert.equal(f.header.style.getPropertyValue('--catalogue-collapse-progress'),'');
  hook.destroy();
});
test('hook keeps one controller through tab updates and cleans up on inactive/profile/account changes', () => {
  const f=fixture({attach:false});const hook=hookHarness();
  let options={profileRef:{current:f.profile},headerRef:{current:f.header},contentRef:{current:f.content},enabled:true,scope:'profile:account',viewKey:'catalogue'};
  let callbacks=hook.render(options);f.scroll(200);callbacks.prepareViewChange();f.setBody(90);
  options={...options,viewKey:'timeline'};callbacks=hook.render(options);near(f.p(),1);near(f.firstTop(),112);assert.equal(f.owner.listeners.get('scroll').size,1);
  options={...options,enabled:false};hook.render(options);assert.equal(f.owner.listeners.get('scroll').size,0);assert.equal(f.owner.style.getPropertyValue('overflow-anchor'),'');
  options={...options,enabled:true,scope:'other:guest'};hook.render(options);assert.equal(f.owner.listeners.get('scroll').size,1);assert.equal(f.header.dataset.catalogueHeaderCarry,'false');
  hook.destroy();assert.equal(f.owner.listeners.get('scroll').size,0);
});
