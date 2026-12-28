import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const api = sourceModule('src/features/profile/useCatalogueZoom.ts', { react: React });
function setup(initial = 5, reduced = false) {
  let time = 0, sequence = 0, enabled = true;
  const frames = new Map(), commits = [], paints = [];
  const zoom = api.createCatalogueZoomController(initial, value => commits.push(value), {
    requestFrame: callback => { frames.set(++sequence, callback); return sequence; },
    cancelFrame: id => frames.delete(id), now: () => time, reducedMotion: () => reduced,
  }, () => enabled);
  zoom.subscribe((value, adjusting) => paints.push({ value, adjusting }));
  const tick = (elapsed = 20) => { time += elapsed; const current = [...frames.values()]; frames.clear(); current.forEach(frame => frame(time)); };
  return { zoom, frames, commits, paints, tick, disable: () => { enabled = false; } };
}

test('catalogue controller has bounded whole committed steps without any mount write', () => {
  for (const [value, expected] of [[5,5], [NaN,5], [-2,3], [30,13], [6.6,7]]) {
    const h = setup(value);
    assert.equal(h.zoom.columns, expected); assert.equal(h.zoom.value, expected);
    assert.deepEqual(h.commits, []); assert.equal(h.frames.size, 0);
  }
});

test('fractional gesture previews coalesce into one paint and never commit', () => {
  const h = setup();
  h.zoom.preview(5.2); h.zoom.preview(6.1); h.zoom.preview(6.45);
  assert.equal(h.frames.size, 1); assert.equal(h.zoom.value, 6.45); assert.equal(h.zoom.columns, 5);
  assert.deepEqual(h.commits, []); assert.equal(h.paints.length, 1);
  h.tick(); assert.equal(h.paints.length, 2); assert.deepEqual(h.paints[1], { value:6.45, adjusting:true });
});

test('release eases to the nearest whole step and commits exactly once', () => {
  const h = setup(); h.zoom.preview(6.7); h.tick(); h.zoom.settle();
  h.tick(80); assert.ok(h.zoom.value > 6.7 && h.zoom.value < 7); assert.deepEqual(h.commits, []);
  h.tick(80); assert.equal(h.zoom.value, 7); assert.equal(h.zoom.columns, 7); assert.deepEqual(h.commits, [7]);
  h.zoom.settle(); assert.deepEqual(h.commits, [7]); assert.equal(h.frames.size, 0);
});

test('gesture cancellation restores the committed view and cannot write later', () => {
  const h = setup(); h.zoom.preview(11.2); h.tick(); h.zoom.settle(); h.tick(40); h.zoom.cancel();
  assert.equal(h.frames.size, 0); h.tick(300);
  assert.equal(h.zoom.value, 5); assert.equal(h.zoom.columns, 5); assert.deepEqual(h.commits, []);
  assert.deepEqual(h.paints.at(-1), { value:5, adjusting:false });
});

test('a new gesture interrupts a pending snap and only the final choice commits', () => {
  const h = setup(); h.zoom.choose(12); h.tick(40); h.zoom.preview(4.2); h.tick(); h.zoom.settle(); h.tick(160);
  assert.deepEqual(h.commits, [4]); assert.equal(h.zoom.columns, 4);
});

test('external saved values cancel stale movement without creating a save', () => {
  const h = setup(); h.zoom.preview(9.4); h.zoom.settle(); h.zoom.sync(8); h.tick(200);
  assert.equal(h.zoom.columns, 8); assert.equal(h.zoom.value, 8); assert.deepEqual(h.commits, []);
});

test('inactive and disposed controllers cannot complete old profile gestures', () => {
  const h = setup(); h.zoom.choose(9); h.disable(); h.tick(300); assert.deepEqual(h.commits, []);
  const disposed = setup(); disposed.zoom.preview(12); disposed.zoom.dispose(); disposed.tick(300); disposed.zoom.choose(4);
  assert.equal(disposed.frames.size, 0); assert.deepEqual(disposed.commits, []);
});

test('reduced motion snaps immediately and bounded edge attempts do not duplicate commits', () => {
  const h = setup(5, true); h.zoom.preview(6.6); h.zoom.settle();
  assert.equal(h.frames.size, 0); assert.equal(h.zoom.columns, 7); assert.deepEqual(h.commits, [7]);
  h.zoom.choose(-30); h.zoom.choose(-1); h.zoom.choose(99); h.zoom.choose(30);
  assert.deepEqual(h.commits, [7,3,13]);
});

function dial(zoom, disabled = false) {
  const module = sourceModule('src/components/profile/CatalogueZoomDial.tsx', {
    react: { ...React, useRef: current => ({ current }), useEffect() {}, useId: () => 'dial-help' },
    '../../features/profile/useCatalogueZoom': api, './catalogue-zoom.css': {},
  });
  return React.Children.toArray(module.CatalogueZoomDial({ zoom, disabled }).props.children)[0];
}
function key(node, value) {
  let prevented = false;
  node.props.onKeyDown({ key:value, preventDefault() { prevented = true; }, stopPropagation() {} });
  return prevented;
}

test('dial exposes a named slider, descriptive density, ruler-only visuals and keyboard help', () => {
  const h = setup(), control = dial(h.zoom);
  assert.equal(control.props.role, 'slider'); assert.equal(control.props['aria-label'], 'Zoom projects');
  assert.equal(control.props.title, 'Zoom projects'); assert.equal(control.props['aria-valuetext'], '5 projects per row');
  assert.equal(control.props['aria-valuemin'], 0); assert.equal(control.props['aria-valuemax'], 10);
  assert.equal(control.props['aria-valuenow'], 8); assert.equal(control.props['aria-describedby'], 'dial-help');
});

test('right/up keys zoom in, left/down zoom out, and Home/End reach both bounds', () => {
  const h = setup(5, true), control = dial(h.zoom);
  assert.equal(key(control, 'ArrowRight'), true); assert.equal(h.zoom.columns, 4);
  key(control, 'ArrowLeft'); assert.equal(h.zoom.columns, 5);
  key(control, 'ArrowUp'); key(control, 'ArrowDown'); assert.equal(h.zoom.columns, 5);
  key(control, 'Home'); assert.equal(h.zoom.columns, 13);
  key(control, 'End'); assert.equal(h.zoom.columns, 3);
  assert.equal(key(control, 'Tab'), false);
  const disabled = dial(h.zoom, true); assert.equal(disabled.props.tabIndex, -1); assert.equal(key(disabled, 'Home'), false);
});

function event(x, time, target) { return { clientX:x, pointerId:1, button:0, isPrimary:true, timeStamp:time, currentTarget:target, preventDefault(){}, stopPropagation(){} }; }
function target() { return { focus(){}, setPointerCapture(){}, hasPointerCapture:()=>true, releasePointerCapture(){}, getBoundingClientRect:()=>({left:0,width:224}) }; }

test('clicking a right tick chooses fewer larger projects without an intermediate save', () => {
  const h = setup(8, true), control = dial(h.zoom), element = target();
  control.props.onPointerDown(event(152, 0, element)); control.props.onPointerUp(event(152, 40, element));
  assert.deepEqual(h.commits, [6]);
});

test('dragging right previews continuously and cancellation restores the starting layout', () => {
  const h = setup(8, true), control = dial(h.zoom), element = target();
  control.props.onPointerDown(event(112, 0, element)); control.props.onPointerMove(event(125, 100, element));
  assert.equal(h.zoom.value, 7.35); assert.deepEqual(h.commits, []);
  control.props.onPointerCancel(); assert.equal(h.zoom.value, 8); assert.deepEqual(h.commits, []);
});

test('grid delegates packing and card behavior to the existing wall with no duplicate controls or zoom handler', () => {
  const h = setup(9), items = [{key:'one',ratio:1,content:null}];
  const module = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
    react: { ...React, useRef: current => ({ current }), useEffect() {}, useLayoutEffect() {} },
    './JustifiedImageWall': { JustifiedImageWall:'Wall' }, './projectCardRows':{packProjectCardRows(){}}, './catalogue-zoom.css':{},
  });
  const tree = module.CatalogueProjectGrid({zoom:h.zoom,items,label:'Projects'}), wall = tree.props.children;
  assert.equal(tree.props['data-catalogue-condensed'], true); assert.equal(wall.type,'Wall'); assert.equal(wall.props.items,items);
  assert.equal(wall.props.columns,9); assert.equal(wall.props.allowLayoutControls,false); assert.equal(wall.props.showDensityControl,false); assert.equal(wall.props.allowZoom,false);
});

function mountedGrid(initial = 9) {
  const h = setup(initial, true), effects = [], timers = new Map(), listeners = new Map(); let nextTimer = 0;
  const element = { dataset:{columns:String(initial)},style:{removeProperty(){}},removeAttribute(){},
    getBoundingClientRect:()=>({left:0,top:0,width:1200,height:900}),querySelectorAll:()=>[],
    addEventListener(type, callback){listeners.set(type,callback);},removeEventListener(type){listeners.delete(type);} };
  const module = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
    react:{...React,useRef:current=>({current}),useLayoutEffect(){},useEffect:fn=>effects.push(fn)},
    './JustifiedImageWall':{JustifiedImageWall:'Wall'},
    './projectCardRows':{packProjectCardRows:()=>[]},'./catalogue-zoom.css':{},
  }, { window:{setTimeout(fn){timers.set(++nextTimer,fn);return nextTimer;},clearTimeout(id){timers.delete(id);},addEventListener(){},removeEventListener(){},cancelAnimationFrame(){}},
    document:{addEventListener(){},removeEventListener(){}} });
  const tree=module.CatalogueProjectGrid({zoom:h.zoom,items:[],label:'Projects'});tree.ref.current=element;
  const cleanup=effects.map(fn=>fn());
  return {...h,element,listeners,timers,flushTimers(){const pending=[...timers.values()];timers.clear();pending.forEach(fn=>fn());},cleanup(){cleanup.forEach(fn=>fn?.());}};
}

test('ordinary grid wheel still scrolls; modified wheel previews and settles only the local zoom',()=>{
  const h=mountedGrid(5);let prevented=0;
  const event={deltaY:80,deltaMode:0,ctrlKey:false,metaKey:false,preventDefault(){prevented++;},stopPropagation(){}};
  h.listeners.get('wheel')(event);assert.equal(prevented,0);assert.equal(h.zoom.value,5);assert.deepEqual(h.commits,[]);
  h.listeners.get('wheel')({...event,ctrlKey:true});assert.equal(prevented,1);assert.equal(h.zoom.value,6.2);assert.deepEqual(h.commits,[]);
  h.flushTimers();assert.deepEqual(h.commits,[6]);h.cleanup();assert.equal(h.listeners.size,0);
});

test('two-finger pinch changes density while one-finger movement does not cancel native scrolling',()=>{
  const h=mountedGrid(8);let prevented=0;
  const touch=distance=>({touches:[{clientX:0,clientY:0},{clientX:distance,clientY:0}],cancelable:true,preventDefault(){prevented++;}});
  h.listeners.get('touchstart')(touch(100));h.listeners.get('touchmove')(touch(150));
  assert.equal(prevented,1);assert.ok(h.zoom.value<8);assert.deepEqual(h.commits,[]);
  h.listeners.get('touchend')();assert.deepEqual(h.commits,[6]);
  h.listeners.get('touchstart')({touches:[{clientX:0,clientY:0}]});
  h.listeners.get('touchmove')({touches:[{clientX:20,clientY:80}],preventDefault(){assert.fail('one-finger scrolling must remain native');}});
  h.cleanup();
});

test('dense touch hold reveals metadata and suppresses the release click without a time limit',()=>{
  const h=mountedGrid(9),card={dataset:{},removeAttribute(){delete this.dataset.catalogueRevealed;}};
  const down={pointerType:'touch',isPrimary:true,pointerId:1,clientX:20,clientY:20,target:{closest:()=>card}};
  h.listeners.get('pointerdown')(down);h.flushTimers();assert.equal(card.dataset.catalogueRevealed,'');
  h.listeners.get('pointerup')();let blocked=0;
  h.listeners.get('click')({preventDefault(){blocked++;},stopPropagation(){}});assert.equal(blocked,1);
  h.listeners.get('pointerdown')(down);h.listeners.get('pointermove')({...down,clientY:40});h.flushTimers();
  h.listeners.get('pointerup')();h.listeners.get('click')({preventDefault(){blocked++;},stopPropagation(){}});assert.equal(blocked,1,'a subsequent ordinary tap is not suppressed');
  h.cleanup();assert.equal(card.dataset.catalogueRevealed,undefined);
});


test('in-app ordering keeps the existing reorder callbacks and removes dense metadata hiding', () => {
  const module = sourceModule('src/components/profile/CatalogueProjectGrid.tsx', {
    react: { ...React, useRef: current => ({ current }), useEffect() {}, useLayoutEffect() {} },
    './JustifiedImageWall': { JustifiedImageWall: 'Wall' }, './projectCardRows': { packProjectCardRows: () => [] }, './catalogue-zoom.css': {},
  });
  const reorderMode = { enabled: true, onMove() {}, onMoveByOffset() {} };
  const h = setup(11), tree = module.CatalogueProjectGrid({ zoom: h.zoom, items: [], label: 'Projects', reorderMode });
  assert.equal(tree.props['data-catalogue-condensed'], undefined);
  assert.equal(tree.props.children.props.reorderMode, reorderMode);
  assert.equal(tree.props.children.props.allowZoom, false);
});
