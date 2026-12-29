import {motionFixture} from './helpers/motion-fixture.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { arrayMove, rectSortingStrategy } from '@dnd-kit/sortable';
import { TouchSensor as InstalledTouchSensor } from '@dnd-kit/core';

function compile(path, require, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, require, ...globals });
  return exports;
}
const DndContext = () => null, SortableContext = () => null;
class TouchSensor {} class MouseSensor {} class KeyboardSensor {}
const sortableKeyboardCoordinates = () => {};
const activateTouch = () => {}, activateMouse = () => {}, activateKeyboard = () => {};
function harness() {
  let dragging = false, reducedMotion = false;
  const { MobileReorderList } = compile('../src/presentation/mobile/MobileReorderList.tsx', name => {
    if(name.endsWith('/motion/motion')) return motionFixture;
    if (name === 'react') return React;
    if (name === '@dnd-kit/core') return { DndContext, TouchSensor, MouseSensor, KeyboardSensor,
      KeyboardCode: { Space: 'Space', Esc: 'Escape', Enter: 'Enter' },
      useSensor: (sensor, options) => ({ sensor, options }), useSensors: (...sensors) => sensors,
      closestCenter: args => args.droppableContainers.map(container => ({ id: container.id })) };
    if (name === '@dnd-kit/sortable') return { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates,
      verticalListSortingStrategy() {}, useSortable: ({ disabled }) => ({
        attributes: { tabIndex: 0, role: 'button' },
        listeners: disabled.draggable ? {} : { onTouchStart: activateTouch, onMouseDown: activateMouse, onKeyDown: activateKeyboard },
        setNodeRef() {}, setActivatorNodeRef() {}, transform: null, transition: 'transform 200ms', isDragging: dragging,
      }) };
    if (name === '@dnd-kit/utilities') return { CSS: { Transform: { toString: () => undefined } } };
    if (name === 'framer-motion') return { useReducedMotion: () => reducedMotion };
    throw new Error(`Unexpected import ${name}`);
  });
  const saves = [], moves = [];
  const props = { items: [{ id: 'a' }, { id: 'b' }, { id: 'hidden' }], label: 'Portals', className: 'list',
    onReorder: (items, { from, to }) => { saves.push(items.map(item => item.id)); moves.push([from, to]); },
    groupForItem: item => item.id === 'hidden' ? 'hidden' : 'visible',
    renderItem: (item, activator) => React.createElement('button', { ...activator }, item.id) };
  return { props, saves, moves, render: () => MobileReorderList(props), setDragging: value => { dragging = value; }, setReducedMotion: value => { reducedMotion = value; } };
}
const drop = (tree, from, to) => tree.props.onDragEnd({ active: { id: from }, over: to === null ? null : { id: to } });
const firstRow = tree => { const row = tree.props.children.props.children.props.children[0]; return row.type(row.props); };

test('hold sensors wait 450ms and tolerate 8px, with a keyboard alternative', () => {
  const tree = harness().render();
  assert.deepEqual(tree.props.sensors.map(item => item.sensor), [TouchSensor, MouseSensor, KeyboardSensor]);
  for (const sensor of tree.props.sensors.slice(0, 2)) {
    assert.equal(sensor.options.activationConstraint.delay, 450);
    assert.equal(sensor.options.activationConstraint.tolerance, 8);
  }
  assert.equal(tree.props.sensors[2].options.coordinateGetter, sortableKeyboardCoordinates);
  assert.deepEqual(Array.from(tree.props.sensors[2].options.keyboardCodes.start), ['Space']);
});

test('changed release saves once; unchanged, cancelled, stale, disabled and cross-group drops save nothing', () => {
  const h = harness();
  const tree = h.render();
  assert.equal(tree.props.onDragMove, undefined);
  assert.equal(tree.props.onDragOver, undefined);
  for (const [from, to] of [['a', 'a'], ['a', null], ['a', 'hidden'], ['missing', 'b']]) drop(tree, from, to);
  assert.deepEqual(h.saves, []);
  drop(tree, 'a', 'b');
  assert.deepEqual(h.saves, [['b', 'a', 'hidden']]);
  assert.deepEqual(h.moves, [[0, 1]]);
  assert.deepEqual(h.props.items.map(item => item.id), ['a', 'b', 'hidden']);
  h.props.disabled = true;
  drop(h.render(), 'a', 'b');
  assert.equal(h.saves.length, 1);
});

test('collision candidates stay within visibility groups', () => {
  const tree = harness().render();
  const result = tree.props.collisionDetection({ active: { id: 'a' }, droppableContainers: [{ id: 'a' }, { id: 'b' }, { id: 'hidden' }] });
  assert.deepEqual(Array.from(result, item => item.id), ['a', 'b']);
});

test('a disabled file stays put during a grid drag and cannot receive the drop', () => {
  const h = harness();
  h.props.items = ['a', 'pdf', 'b'].map(id => ({ id }));
  h.props.groupForItem = () => 'saved';
  h.props.isItemDisabled = item => item.id === 'pdf';
  h.props.layout = 'grid';
  const tree = h.render();
  const candidates = tree.props.collisionDetection({ active: { id: 'a' },
    droppableContainers: h.props.items });
  assert.deepEqual(Array.from(candidates, item => item.id), ['a', 'b']);
  drop(tree, 'a', 'pdf');
  assert.deepEqual(h.moves, []);

  const { strategy } = tree.props.children.props;
  const rects = [0, 100, 200].map(left => ({ left, top: 0, width: 100, height: 100 }));
  const args = { activeIndex: 0, overIndex: 2, rects };
  assert.equal(strategy({ ...args, index: 1 }), null);
  assert.equal(strategy({ ...args, index: 2 }).x, -200);
});

test('only the destination gets hold listeners; disabled rows remain ordinary buttons', () => {
  const h = harness();
  let row = firstRow(h.render());
  assert.equal(row.props.onTouchStart, undefined);
  assert.equal(row.props.children.props.onTouchStart, activateTouch);
  let prevented = false;
  row.props.children.props.onContextMenu({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  h.setDragging(true); h.setReducedMotion(true);
  row = firstRow(h.render());
  assert.equal(row.props['data-dragging'], true);
  assert.equal(row.props.style.transition, 'none');
  h.props.disabled = true;
  row = firstRow(h.render());
  assert.equal(row.props.children.props.onTouchStart, undefined);
  assert.equal(row.props.children.props.onContextMenu, undefined);
});

const ReorderGroup = () => null;
const MobileReorderList = () => null;
function projectHarness() {
  const slots = []; let cursor = 0;
  const react = { ...React, lazy: () => MobileReorderList,
    useState(initial) { const i=cursor++; if(!(i in slots)) slots[i]=typeof initial==='function'?initial():initial;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}]; },
    useRef(initial) { const i=cursor++; return slots[i]??={current:initial}; },
    useCallback: fn => fn, useLayoutEffect() {},
  };
  let presentation = 'mobile';
  const { ProjectIndexList } = compile('../src/components/profile/ProjectIndexList.tsx', name => {
    if(name.endsWith('/motion/motion')) return motionFixture;
    if (name === 'react') return react;
    if (name === 'react-dom') return { createPortal: node => node };
    if (name === 'framer-motion') return { Reorder: { Group: ReorderGroup }, useDragControls: () => ({}), AnimatePresence: () => null, motion: { div: 'div' } };
    if (name === 'lucide-react') return new Proxy({}, { get: () => () => null });
    if (name.endsWith('/MobileProjectPopup')) return {MobileProjectPopup:'project-popup'};
    if (name.endsWith('/useMobileProjectContext')) return { useMobileProjectContext: () => ({}) };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/MobileReorderList')) return { MobileReorderList };
    if (name.endsWith('/InterfaceIcon')) return { InterfaceIcon: () => null };
    if (name.endsWith('/useMenuFocus')) return { useMenuFocus: () => ({}) };
    return {};
  }, { document: { querySelector: () => ({}), body: {} } });
  const saves = [];
  const props = { projects: ['a', 'b', 'p1', 'p2', 'h1', 'h2'].map(id => ({ id, title: id })),
    typefaceStacks: {}, typefaceIds: {}, hiddenIds: ['h1', 'h2'], pinnedIds: ['p1', 'p2'], isOwner: true,
    onReorder: items => saves.push(Array.from(items, item => item.id)) };
  return { props, saves, render: () => { cursor=0; return ProjectIndexList(props); }, renderRow: row => { cursor=100; return row.type(row.props); }, setPresentation: value => { presentation = value; } };
}
function all(node) {
  if (!React.isValidElement(node)) return [];
  return [node, ...React.Children.toArray(node.props.children).flatMap(all)];
}
test('mobile project groups emit complete membership without changing pinned or hidden status', () => {
  const h = projectHarness();
  const groups = all(h.render()).filter(node => node.type === MobileReorderList);
  assert.deepEqual(groups.map(node => node.props.label), ['Pinned projects', 'Projects', 'Hidden projects']);
  groups[1].props.onReorder([...groups[1].props.items].reverse());
  assert.deepEqual(h.saves, [['p1', 'p2', 'b', 'a', 'h1', 'h2']]);
  assert.deepEqual(h.props.pinnedIds, ['p1', 'p2']);
  assert.deepEqual(h.props.hiddenIds, ['h1', 'h2']);
  h.props.mobileReorderDisabled = true;
  assert.equal(all(h.render()).filter(node => node.type === MobileReorderList).length, 0);
  assert.equal(all(h.render()).filter(node => node.type === 'ul').length, 3);
});

test('owners can reorder a Portal that contains only featured projects in mobile list and grid', () => {
  const h = projectHarness();
  const featured = ['f1', 'f2'].map(id => ({ id, title: id, categoryId: 'origin' }));
  Object.assign(h.props, { projects: featured, primaryPortalId: 'portal', pinnedIds: [], hiddenIds: [] });
  const sorter = () => all(h.render()).find(node => node.type === MobileReorderList);
  assert.equal(sorter(), undefined, 'Before the order capability, featured rows remain unmovable.');
  h.props.supportsFeaturedOrder = true;
  for (const layout of ['list', 'grid']) {
    h.props.mobileLayout = layout;
    const group = sorter();
    assert.equal(group.props.layout, layout);
    assert.equal(group.props.isItemDisabled, undefined);
    const activator = { onTouchStart: activateTouch };
    const row = group.props.renderItem(featured[0], activator, {});
    assert.equal(row.props.reorderActivator, activator);
    assert.equal(row.props.onTogglePinned, undefined);
    assert.equal(row.props.onToggleHidden, undefined);
    group.props.onReorder([...featured].reverse());
    assert.deepEqual(h.saves.at(-1), ['f2', 'f1']);
  }
  h.props.isOwner = false;
  assert.equal(sorter(), undefined, 'A viewer can browse the owner’s order without reordering.');
});

test('a pending mobile order save keeps the sorters mounted and disables new drags', () => {
  const h = projectHarness();
  const groups = () => all(h.render()).filter(node => node.type === MobileReorderList);
  const labels = groups().map(node => node.props.label);
  for (const layout of ['list', 'grid']) {
    Object.assign(h.props, { mobileLayout: layout, mobileReorderDisabled: true, isSavingArrangement: true });
    const pending = groups();
    assert.deepEqual(pending.map(node => node.props.label), labels);
    assert.ok(pending.every(node => node.props.disabled));
    assert.ok(all(h.render()).some(node => node.props.children === 'Hold and drag to reorder.'));
    Object.assign(h.props, { mobileReorderDisabled: false, isSavingArrangement: false });
    assert.ok(groups().every(node => !node.props.disabled));
  }
});

test('mobile mixed drops preserve the saved order of untouched groups and include new placements', () => {
  const h = projectHarness();
  const projects = [
    ...h.props.projects.filter(project => project.id !== 'b').map(project => ({ ...project, categoryId: 'portal' })),
    { id: 'featured', title: 'featured', categoryId: 'origin' },
  ];
  const savedOrder = ['p2', 'p1', 'a', 'featured', 'h2', 'h1'];
  Object.assign(h.props, { projects, primaryPortalId: 'portal', supportsFeaturedOrder: true, savedOrder });
  const regularGroup = () => all(h.render()).find(node => node.type === MobileReorderList && node.props.label === 'Projects');
  let group = regularGroup();
  assert.deepEqual(Array.from(group.props.items, project => project.id), ['a', 'featured']);
  group.props.onReorder([...group.props.items].reverse());
  assert.deepEqual(h.saves.at(-1), ['p2', 'p1', 'featured', 'a', 'h2', 'h1']);

  h.props.projects = [...projects, { id: 'new', title: 'new', categoryId: 'origin' }];
  h.props.savedOrder = [...savedOrder, 'removed', 'a'];
  group = regularGroup();
  group.props.onReorder([...group.props.items].reverse());
  assert.deepEqual(h.saves.at(-1), ['p2', 'p1', 'new', 'featured', 'h2', 'h1', 'a']);
});

test('visitor index has no reordering and WEB keeps its original drag group', () => {
  const h = projectHarness();
  h.props.isOwner = false;
  assert.equal(all(h.render()).filter(node => node.type === MobileReorderList || node.type === ReorderGroup).length, 0);
  h.props.isOwner = true; h.setPresentation('web');
  assert.equal(all(h.render()).filter(node => node.type === MobileReorderList).length, 0);
  assert.equal(all(h.render()).filter(node => node.type === ReorderGroup).length, 1);
});

test('project writes are gated during unavailable arrangements, partial search, and read-only viewing', () => {
  const source = readFileSync(new URL('../src/components/profile/ProfileCategoryPage.tsx', import.meta.url), 'utf8');
  const writeDisabled = source.match(/const arrangementWriteDisabled = ([^;]+);/)?.[1];
  const expression = source.match(/const reorderDisabled = ([^;]+);/)?.[1];
  assert.ok(writeDisabled && expression);
  assert.match(source, /<ProjectIndexList[^\n]*mobileReorderDisabled=\{reorderDisabled\}/);
  assert.match(source, /<ProjectIndexList[^\n]*isSavingArrangement=\{arrangement\.isSaving\}/);
  const evaluate = (overrides = {}) => vm.runInNewContext(`const arrangementWriteDisabled = ${writeDisabled}; ${expression}`, {
    arrangement: { isLoading: false, loadError: null, isSaving: false }, indexQuery: '', sharedReadOnly: false, isMobile: true, ...overrides,
  });
  assert.equal(evaluate(), false);
  for (const key of ['isLoading', 'loadError', 'isSaving']) assert.equal(evaluate({ arrangement: { [key]: key === 'loadError' ? 'Unavailable' : true } }), true);
  assert.equal(evaluate({ isMobile: false, indexQuery: 'filtered' }), true);
  assert.equal(evaluate({ sharedReadOnly: true }), true);
  const indexQuery = source.match(/const indexQuery = ([^;]+);/)?.[1];
  const publicWorkspace = source.match(/const publicWorkspace = ([^;]+);/)?.[1];
  assert.ok(indexQuery && publicWorkspace);
  const filteredQuery = (overrides = {}) => vm.runInNewContext(`const publicWorkspace = ${publicWorkspace}; ${indexQuery}`, {
    isMobile: true, query: 'filtered', sharedReadOnly: false, publicPanels: null, activeProjectId: 'project', ...overrides,
  });
  assert.equal(filteredQuery(), '', 'Legacy MOBILE has no index search filter');
  assert.equal(filteredQuery({ isMobile: false }), 'filtered', 'WEB keeps its index search');
  for (const isMobile of [true, false]) {
    const indexQuery = filteredQuery({ isMobile, sharedReadOnly: true, publicPanels: { enabled: true } });
    assert.equal(indexQuery, 'filtered', 'The opt-in public workspace keeps search on both presentations');
    assert.equal(evaluate({ isMobile, sharedReadOnly: true, indexQuery }), true, 'Public search cannot enable arrangement writes');
  }
  assert.equal(filteredQuery({ sharedReadOnly: true, publicPanels: { enabled: false } }), '', 'Legacy public MOBILE keeps its existing filter behavior');
  assert.equal(filteredQuery({ sharedReadOnly: true, publicPanels: { enabled: true }, activeProjectId: null }), '', 'Public workspace search is scoped to an active project');
});

// Exercise the installed sensor's gesture lifecycle as well as our component
// wiring. This event shim is a unit test, not physical Safari verification.
test('touch tap, scroll and pinch cancel pickup; ordinary holds still drag and clean up', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  class Surface {
    listeners = new Map();
    addEventListener(type, listener) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]); }
    removeEventListener(type, listener) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter(fn => fn !== listener)); }
    fire(type, event) { for (const listener of this.listeners.get(type) ?? []) listener(event); }
  }
  class Document extends Surface { getSelection() { return null; } }
  class Element extends Surface { nodeType = 1; }
  class TouchEvent {
    constructor(target, y = 0) { this.target = target; this.touches = [{ clientX: 0, clientY: y }]; }
    cancelable = true;
    prevented = false;
    preventDefault() { this.prevented = true; }
  }
  const win = Object.assign(new Surface(), { Document, HTMLElement: Element, SVGElement: Element, TouchEvent, EventTarget: Surface });
  const doc = Object.assign(new Document(), { defaultView: win });
  const target = Object.assign(new Element(), { ownerDocument: doc });
  let starts = 0, cancels = 0, aborts = 0, ends = 0;
  const create = (Sensor = InstalledTouchSensor) => new Sensor({ active: 'a', event: new TouchEvent(target),
    options: harness().render().props.sensors[0].options,
    onPending() {}, onStart() { starts++; }, onCancel() { cancels++; }, onAbort() { aborts++; }, onEnd() { ends++; }, onMove() {},
  });
  const tap = create();
  t.mock.timers.tick(100); tap.handleEnd(); t.mock.timers.tick(500);
  assert.equal(starts, 0); assert.equal(aborts, 1);
  const scrolling = create();
  const scrollEvent = new TouchEvent(target, 20);
  scrolling.handleMove(scrollEvent); t.mock.timers.tick(500);
  assert.equal(starts, 0); assert.equal(cancels, 1); assert.equal(scrollEvent.prevented, false);
  const holding = create();
  t.mock.timers.tick(449); assert.equal(starts, 0);
  t.mock.timers.tick(1); assert.equal(starts, 1);
  const dragEvent = new TouchEvent(target, 70);
  holding.handleMove(dragEvent); assert.equal(dragEvent.prevented, true);
  holding.handleEnd();
  let stopped = false;
  doc.fire('click', { stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  t.mock.timers.tick(50); stopped = false;
  doc.fire('click', { stopPropagation() { stopped = true; } });
  assert.equal(stopped, false);

  const { SingleTouchSensor } = compile('../src/presentation/mobile/SingleTouchSensor.ts', name => {
    assert.equal(name, '@dnd-kit/core'); return { TouchSensor: InstalledTouchSensor };
  });
  starts = cancels = aborts = ends = 0;
  create(SingleTouchSensor);
  const pinch = new TouchEvent(target);
  pinch.touches.push({ clientX: 160, clientY: 0 });
  // The first finger has not moved: the ordinary sensor would still activate
  // its 450ms hold while the second finger changes the content's zoom.
  doc.fire('touchstart', pinch);
  t.mock.timers.tick(500);
  assert.equal(starts, 0);
  assert.equal(cancels, 1);
  assert.equal(aborts, 1);
  assert.equal(ends, 0, 'A pinch must not commit a reorder');
  assert.equal(pinch.prevented, false, 'The content still receives the pinch');
  assert.equal(doc.listeners.get('touchstart').length, 0);
  assert.equal(doc.listeners.get('touchcancel').length, 0);

  const singleFingerHold = create(SingleTouchSensor);
  t.mock.timers.tick(450);
  assert.equal(starts, 1, 'Ordinary holds still activate');
  singleFingerHold.handleEnd();
  assert.equal(ends, 1);
  assert.equal(doc.listeners.get('touchstart').length, 0);

  create(SingleTouchSensor);
  t.mock.timers.tick(450);
  doc.fire('touchstart', pinch);
  assert.equal(cancels, 2, 'A second touch also cancels an active drag');
  assert.equal(ends, 1);
  assert.equal(doc.listeners.get('touchstart').length, 0);

  create(SingleTouchSensor);
  doc.fire('touchcancel', new TouchEvent(target));
  t.mock.timers.tick(500);
  assert.equal(starts, 2);
  assert.equal(cancels, 3);
  assert.equal(ends, 1);
  assert.equal(doc.listeners.get('touchcancel').length, 0);
});

test('owner mobile Portal rows keep tap and menu actions while directly supporting hold-and-drag', () => {
  const h = projectHarness();
  const selections = [];
  h.props.onSelect = id => selections.push(id);
  const actions = { moveUp() {}, moveDown() {} };
  const activator = { onTouchStart: activateTouch, onMouseDown: activateMouse, onKeyDown: activateKeyboard };
  for (const layout of ['list', 'grid']) {
    h.props.mobileLayout = layout;
    const group = all(h.render()).find(node => node.type === MobileReorderList);
    assert.equal(group.props.layout, layout);
    const row = group.props.renderItem(group.props.items[0], activator, actions);
    assert.equal(row.props.reorderActions, actions);
    const rendered = h.renderRow(row);
    const button = all(rendered).find(node => node.type === 'button' && node.props.title === row.props.project.title);
    for (const [name, listener] of Object.entries(activator)) assert.equal(button.props[name], listener);
    button.props.onClick();
    assert.equal(selections.at(-1), row.props.project.id);
  }

  const group = all(h.render()).find(node => node.type === MobileReorderList);
  const row = group.props.renderItem(group.props.items[0], activator, actions);
  let rendered = h.renderRow(row);
  all(rendered).find(node => node.props['data-row-menu'] !== undefined).props.onClick();
  rendered = h.renderRow(row);
  const popup = all(rendered).find(node => node.type === 'project-popup');
  assert.ok(popup);
  popup.props.onOptions();
  rendered = h.renderRow(row);
  const moves = all(rendered).filter(node => node.props.role === 'menuitem').map(node => node.props.children).filter(label => typeof label === 'string');
  assert.deepEqual(moves, ['Move up', 'Move down']);

  h.props.isOwner = false;
  const visitorRows = all(h.render()).filter(node => node.props.project);
  assert.ok(visitorRows.length > 0);
  for (const visitorRow of visitorRows) {
    const button = all(h.renderRow(visitorRow)).find(node => node.type === 'button');
    for (const name of Object.keys(activator)) assert.equal(button.props[name], undefined);
    button.props.onClick();
    assert.equal(selections.at(-1), visitorRow.props.project.id);
  }
});

test('the mobile Portal opens ready to reorder for owners and resets the sort between Portals', () => {
  const source = readFileSync(new URL('../src/components/profile/ProfileCategoryPage.tsx', import.meta.url), 'utf8');
  const defaultSort = source.match(/const mobileDefaultSort(?:: MobileProjectSort)? = ([^;]+);/)?.[1];
  assert.ok(defaultSort);
  assert.equal(vm.runInNewContext(defaultSort, { showsOwnerTools: true, sharedReadOnly: false, isMobile: true }), 'saved');
  assert.equal(vm.runInNewContext(defaultSort, { showsOwnerTools: false, sharedReadOnly: true, isMobile: true }), 'recent');
  assert.match(source, /useState<MobileProjectSort>\(mobileDefaultSort\)/);
  assert.match(source, /setMobileSort\(mobileDefaultSort\)/);
  assert.doesNotMatch(source, /<ProjectIndexList[^\n]*mobileReorderFromMenu/);
});


test('WEB stages drag frames locally and saves only the final drop with complete membership', () => {
  const h=projectHarness();h.setPresentation('web');
  let group=all(h.render()).find(node=>node.type===ReorderGroup);
  group.props.children[0].props.onReorderStart();
  group.props.onReorder([...group.props.values].reverse());
  group=all(h.render()).find(node=>node.type===ReorderGroup);
  assert.deepEqual(Array.from(group.props.values,p=>p.id),['b','a']);assert.deepEqual(h.saves,[]);
  group.props.children[0].props.onReorderEnd();
  assert.deepEqual(h.saves,[['p1','p2','b','a','h1','h2']]);
});

test('WEB keeps featured placements fixed while reordering primary projects in a mixed Portal', () => {
  const h = projectHarness();
  h.setPresentation('web');
  Object.assign(h.props, {
    primaryPortalId: 'portal', supportsFeaturedOrder: true,
    projects: [
      { id: 'p1', title: 'p1', categoryId: 'portal' },
      { id: 'a', title: 'a', categoryId: 'portal' },
      { id: 'featured', title: 'featured', categoryId: 'origin' },
      { id: 'b', title: 'b', categoryId: 'portal' },
      { id: 'h1', title: 'h1', categoryId: 'portal' },
    ],
  });
  const getGroup = () => all(h.render()).find(node => node.type === ReorderGroup);
  let group = getGroup();
  assert.deepEqual(Array.from(group.props.values, project => project.id), ['a', 'b']);
  assert.equal(group.props.children[1].props.children.props.isDraggable, false);
  group.props.children[0].props.onReorderStart();
  group.props.onReorder([...group.props.values].reverse());
  group = getGroup();
  const visibleOrder = Array.from(group.props.children, row => (row.props.project ?? row.props.children.props.project).id);
  assert.deepEqual(visibleOrder, ['b', 'featured', 'a']);
  assert.deepEqual(h.saves, []);
  group.props.children[0].props.onReorderEnd();
  assert.deepEqual(h.saves, [['p1', 'b', 'featured', 'a', 'h1']]);
});

test('visible move actions respect the same group boundaries and disabled state as dragging',()=>{
  const h=harness();let actions;
  h.props.renderItem=(item,activator,moves)=>{if(item.id==='a')actions=moves;return React.createElement('button',activator,item.id);};
  firstRow(h.render());assert.equal(actions.moveUp,undefined);assert.equal(typeof actions.moveDown,'function');
  actions.moveDown();assert.deepEqual(h.saves,[['b','a','hidden']]);
  assert.deepEqual(h.moves, [[0, 1]]);
  h.props.disabled=true;firstRow(h.render());assert.equal(actions.moveDown,undefined);
});


test('WEB project rows share bounded Move actions with Alt-arrow keyboard reordering and busy guards', () => {
  const h = projectHarness(); h.setPresentation('web');
  const rows = () => all(h.render()).filter(node => node.props.project && 'isDraggable' in node.props);
  const rowFor = id => rows().find(node => node.props.project.id === id);
  const first = rowFor('a'); assert.equal(first.props.reorderActions.moveUp, undefined);
  const target = all(h.renderRow(first)).find(node => node.type === 'button' && node.props.title === 'a');
  assert.match(target.props['aria-keyshortcuts'], /Alt\+ArrowDown/);
  const event = { key: 'ArrowDown', altKey: true, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
  target.props.onKeyDown(event); assert.equal(event.prevented, true); assert.equal(event.stopped, true);
  assert.deepEqual(h.saves.at(-1), ['b', 'a', 'p1', 'p2', 'h1', 'h2']);
  rowFor('p2').props.reorderActions.moveUp(); assert.deepEqual(h.saves.at(-1), ['a', 'b', 'p2', 'p1', 'h1', 'h2']);
  rowFor('h1').props.reorderActions.moveDown(); assert.deepEqual(h.saves.at(-1), ['a', 'b', 'p1', 'p2', 'h2', 'h1']);
  assert.deepEqual(h.props.pinnedIds, ['p1', 'p2']); assert.deepEqual(h.props.hiddenIds, ['h1', 'h2']);
  for (const busy of ['arrangementWriteDisabled', 'mobileReorderDisabled', 'isSavingArrangement']) {
    h.props[busy] = true; assert.equal(rowFor('a').props.reorderActions, undefined); h.props[busy] = false;
  }
  Object.assign(h.props, { projects: [{ id: 'a', title: 'a', categoryId: 'portal' }, { id: 'featured', title: 'featured', categoryId: 'other' }, { id: 'b', title: 'b', categoryId: 'portal' }], primaryPortalId: 'portal', pinnedIds: [], hiddenIds: [] });
  assert.equal(rowFor('a').props.reorderActions.moveDown, undefined, 'Unwritable featured slots remain barriers');
  h.props.supportsFeaturedOrder = true; rowFor('a').props.reorderActions.moveDown();
  assert.deepEqual(h.saves.at(-1), ['featured', 'a', 'b']);
  h.props.isOwner = false; assert.equal(rows().length, 0, 'Visitor links never receive reorder handlers');
});
