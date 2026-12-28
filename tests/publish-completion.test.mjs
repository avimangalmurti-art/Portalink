import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

// Exercise the real dialog's completion boundary without a browser, network
// calls, or publishing test projects. Service state and hook scheduling are
// controlled here; the actual component/effect code is compiled unchanged.
const source = readFileSync(new URL('../src/features/publishing/PublishProjectDialog.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
} }).outputText;

function harness(presentation = 'web') {
  let currentFlow;
  let effects = [];
  let cursor = 0;
  const refs = [];
  const calls = [];
  const hookCalls = [];
  const stubReact = { ...React,
    useEffect: (effect) => effects.push(effect),
    useRef: (value) => refs[cursor++] ?? (refs[cursor - 1] = { current: value }),
    useState: (value) => [value, () => undefined],
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'react') return stubReact;
      if (name === 'framer-motion') return { AnimatePresence: React.Fragment, motion: { div: 'div', section: 'section' }, useReducedMotion: () => true };
      if (name === './usePublishProject') return { usePublishProject: (...args) => { hookCalls.push(args); return currentFlow; } };
      if (name === './validation') return { TITLE_MAX_LENGTH: 80 };
      if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
      return new Proxy({}, { get: (_, key) => key });
    },
    document: { addEventListener() {}, removeEventListener() {}, getElementById: () => null },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  const props = { isOpen: true, profileId: 'creator', categoryId: 'category', categoryLabel: 'Typography',
    onClose: () => undefined, onPublished: (result, title) => calls.push({ result, title }),
  };
  function render(changes = {}, propChanges = {}) {
    currentFlow = {
      discard:async()=>true, step: 'metadata', state: 'editing', isDirty: true, isOwner: true, draft: {}, isSavingDraft: false,
      media: { items: [] }, firstProject: false, location: '', metadata: { title: ' Wet Paint ', summary: '' }, fieldErrors: {},
      inferredRelevance: {}, upload: {}, publish: {}, unifiedStage: changes.unifiedStage ?? changes.firstProjectStage ?? 'files', ...changes,
    };
    cursor = 0;
    effects = [];
    const tree = exports.PublishProjectDialog({ ...props, ...propChanges });
    effects.forEach((effect) => effect());
    return tree;
  }
  return { render, calls, hookCalls };
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes), ...React.Children.toArray(tree.props?.notices).flatMap(nodes)];
}
const published = { projectId: 'new-project', mediaPersisted: true, sessionOnly: false };
const assetTypes = sourceModule('src/features/publishing/assetTypes.ts');
const presentationModel = sourceModule('src/features/publishing/projectPresentation.ts', { './assetTypes': assetTypes });
const previewModel = sourceModule('src/features/publishing/unifiedUploadPreview.ts', { './assetTypes': assetTypes });
function renderUnified(tree, presentation = 'web') {
  const child = nodes(tree).find(node => node.type === 'UnifiedPublishFlow');
  assert.ok(child, 'The dialog delegates to the common authoring flow.');
  const original = child.props.flow;
  const flow = { ...original,
    presentation: original.presentation ?? null, presentationIssues: original.presentationIssues ?? [],
    isSavingDraft: Boolean(original.isSavingDraft), isDiscarding: Boolean(original.isDiscarding), hasCommittedProject: Boolean(original.hasCommittedProject),
    media: { ...original.media, items: (original.media.items ?? []).map((file, index) => ({ id: `file-${index}`, fileName: `image-${index}.png`, displayTitle: 'Image', family: 'image', capability: 'native', mimeType: 'image/png', processingState: 'ready', sizeBytes: 10, order: index, metadata: {}, ...file })) },
    upload: { isBusy: false, isCleaningUp: false, phase: 'idle', ...original.upload },
  };
  const react = { ...React, useRef: value => ({ current: value }), useEffect() {}, useMemo: fn => fn(), useState: value => [value, () => undefined] };
  const api = sourceModule('src/features/publishing/UnifiedPublishFlow.tsx', {
    react, 'lucide-react': new Proxy({}, { get: (_, key) => key }),
    '../../components/publishing/MediaPicker': { MediaPicker: 'MediaPicker' }, '../../components/publishing/CoverFilmstrip': { CoverFilmstrip: 'CoverFilmstrip' },
    '../../components/profile/ProfileField': { ProfileField: 'ProfileField' }, '../../components/publishing/CardSummaryField': { CardSummaryField: 'CardSummaryField' }, '../../components/ui/Button': { Button: 'Button' }, '../../components/ui/ModalPortal': { ModalPortal: 'ModalPortal' },
    '../../components/media/UnifiedProjectContent': { UnifiedProjectContent: 'UnifiedProjectContent' }, '../citations/ProjectCitationFields': { ProjectCitationFields: 'ProjectCitationFields' },
    '../../hooks/useDialogViewport': {}, '../../hooks/useModalFocus': {}, '../../presentation/usePresentation': { usePresentation: () => presentation },
    './projectPresentation': presentationModel, './mediaRules': { formatFileSize: value => String(value) }, './validation': { TITLE_MAX_LENGTH: 80 }, './unifiedUploadPreview': previewModel, './unified-publish-flow.css': {},
  });
  return api.UnifiedPublishFlow({ ...child.props, flow });
}
const nodeText = tree => typeof tree === 'string' ? tree : Array.isArray(tree) ? tree.map(nodeText).join('') : React.isValidElement(tree) ? nodeText(tree.props.children) : '';
const actionButton = (tree, label) => nodes(tree).find(node => (node.type === 'Button' || node.type === 'button') && nodeText(node) === label);

test('MOBILE and WEB delegate to one authoring flow while retaining separate presentation frames', () => {
  const flow = { location: 'Oakland', inferredRelevance: { contentGeography: { label: 'San Francisco' } }, media: { items: [{}] } };
  const tree = harness('mobile').render(flow);
  assert.equal(tree.props.mobileFlow, true);
  const guided = nodes(tree).find(node => node.type === 'UnifiedPublishFlow');
  assert.equal(guided.props.flow.unifiedStage, 'files');
  assert.equal(guided.props.flow.location, 'Oakland');
  assert.equal(guided.props.flow.media, flow.media);
  const web = harness().render(flow);
  assert.equal(web.type, 'ProjectFormDialog'); assert.equal(tree.type, 'ProjectFormScreen');
  assert.equal(nodes(renderUnified(web)).find(node => node.type === 'MediaPicker').props.compact, false);
  assert.equal(nodes(renderUnified(tree, 'mobile')).find(node => node.type === 'MediaPicker').props.compact, true);
});

test('ordinary and setup MOBILE file screens associate one header Next with the real guarded form', async () => {
  for (const entry of [{}, { initialMetadata: { title: 'From setup', summary: '' } }, { firstProject: {} }]) {
    const h = harness('mobile'), stages = [];
    const empty = h.render({ media: { items: [], isComplete: false, state: 'empty' } }, entry);
    assert.equal(nodeText(empty.props.headerAction), 'Next');
    assert.equal(empty.props.headerAction.props.disabled, true);
    const ready = h.render({ media: { items: [{}], isComplete: true, state: 'ready' }, setUnifiedStage: stage => stages.push(stage) }, entry);
    const next = ready.props.headerAction, form = renderUnified(ready, 'mobile');
    assert.equal(nodeText(next), 'Next');
    assert.equal(next.props.disabled, false);
    assert.equal(next.props.type, 'submit');
    assert.equal(next.props.form, form.props.id, 'The header submits the same form that owns readiness and stage transitions.');
    assert.equal(actionButton(form, 'Continue'), undefined);
    form.props.onSubmit({ preventDefault() {} });
    await Promise.resolve();
    assert.deepEqual(stages, ['type']);
    assert.equal(h.calls.length, 0, 'Choosing files never publishes a project.');
  }
});

test('header Next remains disabled during file preparation and draft or upload recovery', () => {
  for (const state of [
    { isSavingDraft: true }, { isDiscarding: true },
    { media: { items: [{}], isComplete: true, state: 'selecting' } },
    { upload: { isBusy: true, phase: 'uploading' } },
    { upload: { isCleaningUp: true } },
  ]) {
    const tree = harness('mobile').render({ media: { items: [{}], isComplete: true, state: 'ready' }, ...state });
    assert.equal(tree.props.headerAction.props.disabled, true);
  }
});

test('header Next is absent from WEB, later mobile steps, unavailable drafts and committed recovery', () => {
  for (const state of [
    { unifiedStage: 'type' }, { unifiedStage: 'roles' }, { unifiedStage: 'details' },
    { step: 'preview' }, { hasCommittedProject: true }, { isOwner: false },
    { draft: null }, { draftError: 'Draft unavailable' }, { restoringDraft: true },
  ]) {
    assert.equal(harness('mobile').render(state).props.headerAction, undefined);
  }
  for (const entry of [{}, { initialMetadata: { title: 'From setup', summary: '' } }, { firstProject: {} }]) {
    const web = harness('web').render({ media: { items: [{}], isComplete: true } }, entry);
    assert.equal(web.props.headerAction, undefined);
    const form = renderUnified(web);
    assert.ok(actionButton(form, 'Continue'));
    assert.equal(actionButton(form, 'Back').props.disabled, true);
    assert.equal(form.props.id, undefined);
  }
});

test('the real dialog requests a fresh-profile completion handoff only for MOBILE', () => {
  const initialMetadata = { title: 'From setup', summary: '' };
  const resumeDraft = {id:'saved-draft',profileId:'creator',categoryId:'category'};
  for (const presentation of ['mobile', 'web']) for (const firstProject of [undefined, { madeIn: '2026-05', name: 'Mira', categories: ['Work'] }]) {
    const h = harness(presentation);
    h.render({}, { firstProject, initialMetadata, resumeDraft });
    const args = h.hookCalls[0];
    assert.deepEqual(args.slice(0, 4), ['creator', 'category', true, 'Typography']);
    assert.equal(args[4], presentation === 'mobile');
    assert.equal(args[5], false, 'Ordinary project publishing must not become the onboarding flow');
    assert.equal(args[7].persist, true);
    assert.equal(args[7].initialMetadata, initialMetadata);
    assert.equal(args[7].resume, resumeDraft);
    assert.equal(args[7].awaitProfile, presentation === 'mobile');
  }
});

test('MOBILE retains Review while a committed project awaits its profile and announces only completion', () => {
  const h = harness('mobile');
  const pending = h.render({ step: 'preview', state: 'publishing', hasCommittedProject: true });
  assert.equal(pending.props.title, 'Review project');
  assert.equal(pending.props.closeDisabled, true);
  assert.equal(h.calls.length, 0);
  const failed = h.render({ step: 'preview', state: 'failed', hasCommittedProject: true, publish: { status: 'error', error: 'Try again to open the updated catalogue.' } });
  assert.equal(failed.props.title, 'Review project');
  const notices = nodes(failed).find(node => node.type === 'UnifiedPublishFlow').props.notices;
  assert.ok(nodes(notices).some(node => node.props?.role === 'alert'));
  assert.equal(h.calls.length, 0);
  assert.equal(h.render({ step: 'done', state: 'published', result: published }), null);
  h.render({ step: 'done', state: 'published', result: published });
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].result, published);
});

test('actual MOBILE parent keeps New project through editing and Review during committed recovery',()=>{
 const h=harness('mobile');
 for(const [flow,expected,stage] of [
  [{unifiedStage:'files'},'New project','files'],
  [{unifiedStage:'type'},'New project','type'],
  [{unifiedStage:'roles'},'New project','roles'],
  [{unifiedStage:'details'},'New project','details'],
  [{step:'preview',unifiedStage:'details'},'Review project','details'],
  [{hasCommittedProject:true,unifiedStage:'files'},'Review project','files'],
  [{hasCommittedProject:true,unifiedStage:'details',state:'failed'},'Review project','details'],
 ]){
  const tree=h.render(flow,{firstProject:{madeIn:'2026-05'}});
  assert.equal(tree.type,'ProjectFormScreen');assert.equal(tree.props.title,expected);
  assert.equal(tree.props.titleId,'publish-dialog-title');
  const unified=nodes(tree).find(node=>node.type==='UnifiedPublishFlow');
  assert.equal(unified.props.flow.unifiedStage,stage);
  assert.equal(unified.props.flow.hasCommittedProject,flow.hasCommittedProject);
 }
 const setupEntry=h.render({unifiedStage:'files'},{initialMetadata:{title:'Title from setup',summary:''}});
 assert.equal(setupEntry.props.title,'New project');
 assert.equal(nodes(setupEntry).find(node=>node.type==='UnifiedPublishFlow').props.flow.unifiedStage,'files');
});

test('WEB parent keeps New project or its existing made-in year title across all stages',()=>{
 for(const flow of [{firstProjectStage:'files'},{firstProjectStage:'details'},{step:'preview'},{hasCommittedProject:true,step:'metadata'}]){
  const normal=harness('web').render(flow);
  assert.equal(normal.type,'ProjectFormDialog');assert.equal(normal.props.title,'New project');
  const dated=harness('web').render({...flow,metadata:{title:'Work',summary:'',creationDetails:{madeIn:'2024-07'}}},{firstProject:{madeIn:'2026-05'}});
  assert.equal(dated.props.title,'Add work from 2024');
  const fallback=harness('web').render(flow,{firstProject:{madeIn:'2026-05'}});
  assert.equal(fallback.props.title,'Add work from 2026');
 }
});

test('the actual MOBILE screen frame exposes one focusable heading as its dialog label',()=>{
 const frameSource=readFileSync(new URL('../src/components/publishing/ProjectFormDialog.tsx',import.meta.url),'utf8');
 const frameExports={};
 vm.runInNewContext(ts.transpileModule(frameSource,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{
  React,exports:frameExports,require(name){
   if(name==='react')return {...React,useRef:value=>({current:value}),useLayoutEffect(){}};
   if(name.endsWith('/useModalFocus'))return {useModalFocus(){}};
   if(name.endsWith('/useDialogViewport'))return {useDialogViewport:()=>({current:null})};
   if(name.endsWith('/usePresentation'))return {usePresentation:()=> 'mobile'};
   if(name==='./useAuthoringFocus')return {useAuthoringFocus(){}};
   return new Proxy({},{get:(_,key)=>key});
  },
 });
 for(const title of ['New project','Files & cover','Review project']){
  const frame=frameExports.ProjectFormScreen({title,titleId:'publish-dialog-title',onClose(){},children:React.createElement('form',null)}),all=nodes(frame);
  const headings=all.filter(node=>typeof node.type==='string'&&/^h[1-6]$/.test(node.type)),dialog=all.find(node=>node.props?.role==='dialog');
  assert.equal(headings.length,1);assert.equal(headings[0].type,'h1');assert.equal(headings[0].props.children,title);
  assert.equal(headings[0].props.tabIndex,-1);assert.equal(dialog.props['aria-labelledby'],headings[0].props.id);
 }
 for(const onboarding of [false,true]){
  const next=React.createElement('button',{type:'submit',form:'mobile-upload-files-form'},'Next');
  const frame=frameExports.ProjectFormScreen({title:'New project',titleId:'publish-dialog-title',onClose(){},onboarding,fullScreen:true,headerAction:next,children:React.createElement('form',{id:'mobile-upload-files-form'})});
  const all=nodes(frame),header=all.find(node=>node.type==='header');
  assert.equal(nodes(header).filter(node=>node.type==='button').length,2);
  assert.equal(actionButton(header,'Next').props.form,all.find(node=>node.type==='form').props.id);
  assert.ok(nodes(header).find(node=>node.props?.['aria-label']==='Close new project'));
 }
});

test('mobile cannot close while details are saving, files preparing or cleanup is pending', () => {
  for (const state of [{ isSavingDraft: true }, { isChangingPortal: true }, { media: { items: [], state: 'selecting' } }, { upload: { isCleaningUp: true } }]) {
    assert.equal(harness('mobile').render(state).props.closeDisabled, true);
  }
});

test('MOBILE Details returns to roles through the frame while WEB keeps its existing close action', () => {
  const calls = [], state = { unifiedStage: 'details', upload: { dismissFailure: () => calls.push('dismiss') }, publish: { reset: () => calls.push('reset') }, dismissSaveDraftError: () => calls.push('clear'), setUnifiedStage: stage => calls.push(stage) };
  const mobile = harness('mobile').render(state);
  mobile.props.onBack();
  assert.deepEqual(calls, ['dismiss', 'reset', 'clear', 'roles']);
  assert.equal(harness('web').render(state).props.onBack, undefined);
  assert.equal(harness('mobile').render({ ...state, upload: { phase: 'uploaded' } }).props.onBack, undefined);
  const busy = harness('mobile').render({ ...state, isChangingPortal: true });
  busy.props.onBack();
  assert.equal(calls.length, 4);
});

test('mobile sessions enable deferred Portal selection while ordinary WEB stays category-first', () => {
  for (const presentation of ['mobile', 'web']) {
    const h = harness(presentation);
    const tree = h.render({ categoryId: null, canChoosePortal: true }, { categoryId: null });
    assert.equal(h.hookCalls[0][7].deferPortalSelection, presentation === 'mobile');
    const unified = nodes(tree).find(node => node.type === 'UnifiedPublishFlow');
    assert.equal(Boolean(unified.props.portalField), presentation === 'mobile');
  }
  const desktop = harness('mobile');
  const tree = desktop.render({}, { deferPortalSelection: false });
  assert.equal(desktop.hookCalls[0][7].deferPortalSelection, false, 'A WEB-launched session keeps its original flow after resizing.');
  assert.equal(nodes(tree).find(node => node.type === 'UnifiedPublishFlow').props.portalField, undefined);
});

test('saved-project recovery checkpoints current files before switching and names committed recovery truthfully', async () => {
  const savedDraft = { id: 'older-draft' }, calls = [];
  const h = harness('mobile');
  const tree = h.render({ draft: { id: 'current' }, saveLocalDraft: async () => calls.push('saved') }, {
    recoveryDraft: savedDraft, recoveryCommitted: true, recoveryTitle: 'Saved work', onResumeDraft: draft => calls.push(draft),
  });
  const resume = actionButton(nodes(tree).find(node => node.type === 'UnifiedPublishFlow').props.notices, 'Finish published project');
  assert.ok(resume);
  resume.props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['saved', savedDraft]);
  const failedCalls = [];
  const failed = harness('mobile').render({ saveLocalDraft: async () => { throw new Error('quota'); } }, { recoveryDraft: savedDraft, onResumeDraft: draft => failedCalls.push(draft) });
  actionButton(nodes(failed).find(node => node.type === 'UnifiedPublishFlow').props.notices, 'Continue saved project').props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(failedCalls, []);
});

test('draft saving stays protected after resizing to WEB and cleanup locks recovery actions', () => {
  const web = harness().render({ unifiedStage:'details', isSavingDraft: true, canPublish: true });
  assert.equal(web.props.closeDisabled, true);
  assert.equal(nodes(renderUnified(web)).find(node => node.props?.type === 'submit').props.disabled, true);
  const mobile = harness('mobile').render({ upload: { isCleaningUp: true, failure: { message: 'Failed' } } });
  const notices = nodes(mobile).find(node=>node.type==='UnifiedPublishFlow').props.notices;
  assert.ok(nodes(notices).filter(node=>node.type==='button').every(node=>node.props.disabled));
});

test('confirmed publication removes the entire modal and announces once', () => {
  const h = harness();
  assert.equal(h.render({ step: 'done', state: 'published', result: published }), null);
  h.render({ step: 'done', state: 'published', result: published });
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].result, published);
  assert.equal(h.calls[0].title, 'Wet Paint');
});

test('uploaded files alone do not close the publishing form', () => {
  const h = harness();
  const tree = h.render({ state: 'publishing', upload: { phase: 'uploaded' } });
  assert.equal(tree.props.titleId, 'publish-dialog-title');
  assert.equal(h.calls.length, 0);
});

test('cover framing stays locked while uploading and after files are stored', () => {
  for (const upload of [
    { phase: 'uploading', isBusy: true },
    { phase: 'cancelling', isBusy: true },
    { phase: 'uploaded', isBusy: false },
  ]) {
    const tree = renderUnified(harness().render({ unifiedStage:'details', state: 'editing', upload }));
    assert.equal(nodes(tree).find(node => node.type === 'CoverFilmstrip').props.disabled, true);
  }
  const tree = renderUnified(harness().render({ unifiedStage:'details', upload: { phase: 'idle', isBusy: false } }));
  assert.equal(nodes(tree).find(node => node.type === 'CoverFilmstrip').props.disabled, false);
});

test('missing project choices explain blocked Continue and missing titles retain field validation', () => {
  for(const presentation of ['web','mobile']){
    const missing=renderUnified(harness(presentation).render({unifiedStage:'type',presentation:null}),presentation);
    assert.equal(actionButton(missing,'Continue').props.disabled,true);
    assert.ok(nodes(missing).some(node=>node.props?.role==='status'&&nodeText(node)==='Choose a project type to continue.'));
    const chosen=presentationModel.createPresentationPlan('images',[]);
    const ready=renderUnified(harness(presentation).render({unifiedStage:'type',presentation:chosen}),presentation);
    assert.equal(actionButton(ready,'Continue').props.disabled,false);
    assert.ok(!nodes(ready).some(node=>node.props?.role==='status'&&nodeText(node)==='Choose a project type to continue.'));
    const details=renderUnified(harness(presentation).render({unifiedStage:'details',metadata:{title:' ',summary:''},fieldErrors:{title:'Add a title to publish.'}}),presentation);
    assert.equal(nodes(details).find(node=>node.props?.id==='publish-title').props.error,'Add a title to publish.');
    const review=renderUnified(harness(presentation).render({step:'preview',canPublish:false,metadata:{title:' ',summary:''}}),presentation);
    assert.equal(actionButton(review,'Publish project').props.disabled,true);
  }
});

test('publishing accepts the complete long description without an input cap', () => {
  const summary = 'First paragraph — café 🌍\n\nSecond paragraph.\n'.repeat(2500);
  for(const presentation of ['web','mobile']){
    const fields = nodes(renderUnified(harness(presentation).render({ unifiedStage:'details', metadata: { title: 'Long-form project', summary } }),presentation));
    const description = fields.find(node => node.props?.id === 'publish-summary');
    assert.equal(description.props.maxLength, undefined);assert.equal(description.props.value, summary);
    assert.equal(fields.find(node => node.props?.id === 'publish-title').props.maxLength,80);
  }
});

test('upload and publication errors keep the dialog and recovery message', () => {
  for (const failure of [
    { upload: { failure: { message: 'Upload failed' } } },
    { publish: { status: 'error', error: 'Publication failed' } },
  ]) {
    const h = harness();
    const tree = h.render({ state: 'failed', ...failure });
    assert.equal(tree.props.titleId, 'publish-dialog-title');
    assert.ok(nodes(tree).some((node) => node.props?.role === 'alert'));
    assert.equal(h.calls.length, 0);
  }
});

test('closed or incomplete flows never emit a successful result', () => {
  const h = harness();
  h.render({ step: 'done', result: published }, { isOpen: false });
  h.render({ upload: { phase: 'cancelled' } });
  assert.equal(h.calls.length, 0);
});

test('a later publication can announce and prototype results retain their warning flags', () => {
  const h = harness();
  h.render({ step: 'done', result: published });
  h.render({}, { isOpen: false });
  const prototype = { projectId: 'session-project', mediaPersisted: false, sessionOnly: true };
  h.render({ step: 'done', result: prototype });
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].result, prototype);
});

test('first-project dashed-tile reentry keeps the recovered unified stage, source files and earlier answers', () => {
  const tree = harness('mobile').render({unifiedStage:'details',metadata:{title:'Saved title',summary:'',creationDetails:{madeIn:'2024-05',field:'Design',answers:{what:'Saved answer',did:'',learned:''}}}, media:{items:[{id:'saved-file'}]}}, {firstProject:{}});
  const unified=nodes(tree).find(node=>node.type==='UnifiedPublishFlow');
  assert.equal(unified.props.flow.unifiedStage,'details');assert.equal(unified.props.flow.metadata.creationDetails.answers.what,'Saved answer');assert.equal(unified.props.flow.media.items[0].id,'saved-file');
});

test('first-project close waits for discard cleanup and retains the draft on failure', async () => {
  let closed=0;
  const tree=harness('mobile').render({discard:async()=>false}, {firstProject:{},onClose:()=>closed++});
  await tree.props.onClose();assert.equal(closed,0);
});


test('first-project recovery retains safe close and locked fields after switching to WEB', async () => {
  let saved=0,closed=0;
  const tree=harness('web').render({hasCommittedProject:true,saveLocalDraft:async()=>{saved++;},discard:async()=>assert.fail('A committed project must preserve its recovery checkpoint'),canPublish:true,media:{items:[{}]}},{firstProject:{},onClose:()=>closed++});
  await tree.props.onClose();assert.equal(saved,1);assert.equal(closed,1);
  const unified = nodes(tree).find(node => node.type === 'UnifiedPublishFlow');
  assert.equal(unified.props.flow.hasCommittedProject,true);
  const review=renderUnified(tree);
  assert.equal(actionButton(review,'Edit details & cover').props.disabled,true);
  assert.equal(actionButton(review,'Edit file roles').props.disabled,true);
  assert.equal(actionButton(review,'Finish saving details').props.disabled,false);
});

test('shared setup and ordinary WEB/MOBILE entrypoints use the same recovered upload stages',()=>{
 const initialMetadata={title:'Creator idea',summary:'Creator note'};
 for(const presentation of ['mobile','web']){
  const h=harness(presentation);
  for(const [flow,title,stage] of [
   [{unifiedStage:'files'},'New project','files'],
   [{unifiedStage:'type'},'New project','type'],
   [{unifiedStage:'roles'},'New project','roles'],
   [{unifiedStage:'details'},'New project','details'],
   [{step:'preview',unifiedStage:'details'},'Review project','details'],
   [{hasCommittedProject:true,unifiedStage:'details',state:'failed'},'Review project','details'],
  ]){
   const tree=h.render(flow,{initialMetadata}),unified=nodes(tree).find(node=>node.type==='UnifiedPublishFlow');
   assert.equal(tree.type,presentation==='mobile'?'ProjectFormScreen':'ProjectFormDialog');
   assert.equal(tree.props.onboarding,true);assert.equal(tree.props.mobileFlow,true);assert.equal(tree.props.title,title);
   assert.equal(unified.props.flow.unifiedStage,stage);assert.equal(unified.props.flow.metadata.title,' Wet Paint ');
  }
  const normal=h.render();assert.equal(normal.props.title,'New project');assert.equal(normal.props.onboarding,false);
  assert.ok(nodes(normal).some(node=>node.type==='UnifiedPublishFlow'));
 }
});

test('onboarding WEB preparing files locks close and preserves separate upload and publication retry actions',async()=>{
 const initialMetadata={title:'Creator idea',summary:''};let closed=0,discarded=0,uploadRetries=0,publishRetries=0;
 const h=harness('web'),preparing=h.render({media:{items:[],state:'selecting'},discard:async()=>{discarded++;return true;}},{initialMetadata,onClose:()=>closed++});
 assert.equal(preparing.props.closeDisabled,true);await preparing.props.onClose();assert.equal(closed,0);assert.equal(discarded,0);
 const upload=h.render({state:'failed',upload:{failure:{message:'Upload refused'}},retryUpload:()=>uploadRetries++},{initialMetadata});
 let notices=nodes(upload).find(node=>node.type==='UnifiedPublishFlow').props.notices;
 nodes(notices).find(node=>node.type==='button'&&node.props.children==='Retry upload').props.onClick();
 assert.equal(uploadRetries,1);assert.equal(publishRetries,0);assert.equal(h.calls.length,0);
 const publish=h.render({state:'failed',publish:{status:'error',error:'Publish refused'},retryPublish:()=>publishRetries++},{initialMetadata});
 notices=nodes(publish).find(node=>node.type==='UnifiedPublishFlow').props.notices;
 nodes(notices).find(node=>node.type==='button'&&node.props.children==='Try again').props.onClick();
 assert.equal(uploadRetries,1);assert.equal(publishRetries,1);assert.equal(h.calls.length,0);
});

test('opt-in frames expose a focusable dialog heading and retain locked Escape dismissal on both platforms',()=>{
 const frameSource=readFileSync(new URL('../src/components/publishing/ProjectFormDialog.tsx',import.meta.url),'utf8');
 let trap,framePresentation='web';const frameExports={};
 vm.runInNewContext(ts.transpileModule(frameSource,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{
  React,exports:frameExports,require(name){
   if(name==='react')return {...React,useRef:value=>({current:value}),useLayoutEffect(){}};
   if(name==='framer-motion')return {motion:{div:'div',section:'section'},useReducedMotion:()=>true};
   if(name.endsWith('/motion/motion'))return {motionSeconds:()=>0,motionCurve:()=>[0,0,1,1]};
   if(name.endsWith('/useModalFocus'))return {useModalFocus:(_open,_ref,onClose)=>{trap=onClose;}};
   if(name.endsWith('/useDialogViewport'))return {useDialogViewport:()=>({current:null})};
   if(name.endsWith('/usePresentation'))return {usePresentation:()=>framePresentation};
   if(name.endsWith('/useTouchTap'))return {useTouchTap:()=>({})};
   if(name==='./useAuthoringFocus')return {useAuthoringFocus(){}};
   return new Proxy({},{get:(_,key)=>key});
  },
 });
 for(const name of ['ProjectFormDialog','ProjectFormScreen'])for(const closeDisabled of [false,true]){
  framePresentation=name==='ProjectFormScreen'?'mobile':'web';
  let closed=0;const tree=frameExports[name]({title:'Files & cover',titleId:'guided-title',onboarding:true,closeDisabled,onClose:()=>closed++,children:React.createElement('form',null)});
  const all=nodes(tree),dialog=all.find(node=>node.props?.role==='dialog');
  const headings=all.filter(node=>typeof node.type==='string'&&/^h[1-6]$/.test(node.type));
  assert.equal(headings.length,1);assert.equal(headings[0].props.id,dialog.props['aria-labelledby']);
  assert.equal(headings[0].props.tabIndex,-1);assert.equal(all.find(node=>node.type==='button').props.disabled,closeDisabled);
  trap();assert.equal(closed,closeDisabled?0:1);
 }
});

function postPublishDialogHarness(presentation){
 const calls=[],effects=[],slots=[],listeners=new Map(),windowListeners=new Map();let cursor=0;
 const doc={activeElement:null,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);}};
 const browser={location:{href:'https://portalink.example.test/p/owner'},addEventListener:(name,fn)=>windowListeners.set(name,fn),removeEventListener:(name,fn)=>{if(windowListeners.get(name)===fn)windowListeners.delete(name);}};
 class Element{
  constructor(name){this.name=name;this.isConnected=true;this.tabIndex=0;this.controls=[];this.parent=null;}
  focus(){doc.activeElement=this;}
  matches(selector){return selector===':disabled'&&Boolean(this.disabled);}
  closest(selector){return selector.includes('[role="dialog"]')?(this===panel||this.parent===panel?panel:null):null;}
  getClientRects(){return [{}];}
  contains(element){return element===this||this.controls.includes(element);}
  querySelectorAll(){return this.controls;}
 }
 const opener=new Element('opener'),panel=new Element('dialog');doc.activeElement=opener;
 const react={...React,useRef:value=>slots[cursor++]??={current:value},useEffect:(fn,deps)=>{const index=cursor++,previous=slots[index];if(!previous||!deps||deps.some((value,item)=>!Object.is(value,previous.deps?.[item])))effects.push(()=>{previous?.cleanup?.();slots[index]={deps,cleanup:fn()};});}};
 const globals={document:doc,window:browser,HTMLElement:Element,getComputedStyle:()=>({visibility:'visible'})};
 const focus=sourceModule('src/hooks/useModalFocus.ts',{react},globals);
 const api=sourceModule('src/features/publishing/PostPublishIdeaDialog.tsx',{
  react,'lucide-react':{ArrowRightIcon:'arrow-icon',XIcon:'close-icon'},'../../components/ui/ModalPortal':{ModalPortal:'portal'},
  '../../hooks/useDialogViewport':{useDialogViewport:()=>({current:null})},'../../hooks/useModalFocus':focus,
  '../../presentation/usePresentation':{usePresentation:()=>presentation},'./post-publish-idea.css':{},
 },globals);
 const props={onClose:()=>calls.push('close'),onViewIdea:()=>calls.push('idea'),onOpenCatalogue:()=>calls.push('catalogue')};
 const render=changes=>{
  Object.assign(props,changes);cursor=0;effects.length=0;
  const tree=api.PostPublishIdeaDialog(props),all=nodes(tree),dialog=all.find(node=>node.props?.role==='dialog');dialog.ref.current=panel;
  const buttons=all.filter(node=>node.type==='button');panel.controls=buttons.map((_,index)=>{if(panel.controls[index])return panel.controls[index];const control=new Element(`button-${index}`);control.parent=panel;return control;});
  for(const effect of effects)effect();return {tree,all,dialog,buttons};
 };
 const rendered=render();
 const key=(value,options={})=>{let prevented=false,stopped=false;listeners.get('keydown')?.({key:value,target:doc.activeElement,preventDefault(){prevented=true;},stopPropagation(){stopped=true;},...options});return {prevented,stopped};};
 return {...rendered,calls,panel,opener,doc,listeners,windowListeners,key,rerender:render,
  pop:(href=browser.location.href)=>{browser.location.href=href;windowListeners.get('popstate')?.();},
  cleanup:()=>slots.forEach(slot=>slot?.cleanup?.()),
 };
}
const dialogText=tree=>typeof tree==='string'?tree:Array.isArray(tree)?tree.map(dialogText).join(''):React.isValidElement(tree)?dialogText(tree.props.children):'';

test('published idea dialog exposes meaningful context and explicit actions on both platforms',()=>{
 for(const presentation of ['mobile','web']){
  const h=postPublishDialogHarness(presentation);
  try{
   assert.equal(h.dialog.props['aria-modal'],'true');assert.equal(h.dialog.props.tabIndex,-1);
   const heading=h.all.find(node=>node.type==='h1'),description=h.all.find(node=>node.props?.id===h.dialog.props['aria-describedby']);
   assert.equal(heading.props.id,h.dialog.props['aria-labelledby']);assert.equal(dialogText(heading),'Your project is published');assert.equal(dialogText(description),'Your catalogue is growing.');
   assert.ok(h.all.some(node=>node.props?.['data-presentation']===presentation));
   const art=h.all.find(node=>node.props?.['aria-hidden']==='true'&&nodes(node).some(child=>child.type==='img'));
   assert.equal(nodes(art).find(node=>node.type==='img').props.alt,'');
   h.buttons.find(node=>dialogText(node)==='View project').props.onClick();h.buttons.find(node=>dialogText(node)==='My catalogue').props.onClick();
   h.buttons.find(node=>node.props['aria-label']==='Close published project confirmation').props.onClick();
   assert.deepEqual(h.calls,['idea','catalogue','close']);
  }finally{h.cleanup();}
 }
});

test('published idea dialog uses the real shared Escape and Tab trap and restores opener focus',()=>{
 for(const presentation of ['mobile','web']){
  const h=postPublishDialogHarness(presentation);
  try{
   assert.equal(h.doc.activeElement,h.panel,'The mounted modal receives focus.');
   assert.equal(h.key('Tab').prevented,true);assert.equal(h.doc.activeElement,h.panel.controls[0]);
   assert.equal(h.key('Tab',{shiftKey:true}).prevented,true);assert.equal(h.doc.activeElement,h.panel.controls.at(-1));
   assert.equal(h.key('Tab').prevented,true);assert.equal(h.doc.activeElement,h.panel.controls[0]);
   const escape=h.key('Escape');assert.deepEqual(escape,{prevented:true,stopped:true});assert.deepEqual(h.calls,['close']);
  }finally{h.cleanup();}
  assert.equal(h.doc.activeElement,h.opener);assert.equal(h.listeners.has('keydown'),false);assert.equal(h.listeners.has('focusin'),false);
 }
});

test('published idea backdrop dismisses only a direct backdrop press',()=>{
 for(const presentation of ['mobile','web']){
  const h=postPublishDialogHarness(presentation);
  try{
   const backdrop=h.all.find(node=>node.props?.onPointerDown),backdropElement={};
   backdrop.props.onPointerDown({target:h.panel,currentTarget:backdropElement});assert.deepEqual(h.calls,[]);
   backdrop.props.onPointerDown({target:backdropElement,currentTarget:backdropElement});assert.deepEqual(h.calls,['close']);
  }finally{h.cleanup();}
 }
});

test('published idea history dismissal respects presentation, uses the latest close callback and removes its listener',()=>{
 for(const presentation of ['mobile','web']){
  const h=postPublishDialogHarness(presentation),registered=h.windowListeners.get('popstate');
  try{
   assert.equal(typeof registered,'function');
   h.rerender({onClose:()=>h.calls.push('latest-close')});
   assert.equal(h.windowListeners.get('popstate'),registered,'A callback change retains one stable history listener.');
   h.pop();assert.deepEqual(h.calls,presentation==='mobile'?[]:['latest-close']);
   h.pop('https://portalink.example.test/p/earlier');
   assert.deepEqual(h.calls,presentation==='mobile'?['latest-close']:['latest-close','latest-close']);
  }finally{h.cleanup();}
  assert.equal(h.windowListeners.has('popstate'),false);
 }
});
