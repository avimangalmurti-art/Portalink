import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source=ts.createSourceFile('App.tsx',readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let attributes,returnToPublishedProfile;
function visit(node){
 if(ts.isJsxSelfClosingElement(node)&&node.tagName.getText(source)==='PublishProjectDialog')attributes=node.attributes;
 if(ts.isFunctionDeclaration(node)&&node.name?.text==='returnToPublishedProfile')returnToPublishedProfile=node.getText(source);
 ts.forEachChild(node,visit);
}
visit(source);
const expression=name=>attributes.properties.find(attribute=>attribute.name?.getText(source)===name)?.initializer?.expression?.getText(source);
const evaluate=(code,context)=>vm.runInNewContext(ts.transpileModule(`(${code})`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
function harness(changes={}){
 const calls=[],state={};
 const context={mobileContentFirstSession:true,presentation:'mobile',isOwnerMode:true,publishAccountId:'account',auth:{user:{id:'account'},viewerProfileId:'profile'},viewedProfile:{id:'profile',projects:[],categories:[{id:'owned'}]},
  setProjectSetupMetadata:value=>{state.metadata=value;calls.push('metadata');},setPublishResumeDraft:value=>{state.resume=value;calls.push('resume');},setIsFirstProjectPublish:value=>state.first=value,
  setPublishTargetCategoryId:value=>state.target=value,setFirstProjectPublisher:value=>state.special=value,setMobileRecoveryDraft:value=>state.recovery=value,setMobileRecoveryError:value=>state.error=value,...changes};
 return{context,calls,state,resume:evaluate(expression('onResumeDraft'),context)};
}

test('App passes captured content-first origin and keeps its initial Portal anchor independent of child choice',()=>{
 assert.equal(expression('deferPortalSelection'),'mobileContentFirstSession');
 assert.equal(expression('categoryId'),'publishTargetCategoryId');
 assert.equal(expression('onPortalChange'),undefined);
 assert.equal(evaluate(expression('deferPortalSelection'),{mobileContentFirstSession:true,presentation:'web'}),true);
 assert.equal(evaluate(expression('deferPortalSelection'),{mobileContentFirstSession:false,presentation:'mobile'}),false);
});

test('explicit recovery switches to an owned real or pending local draft without creating a Portal',()=>{
 for(const draft of [{id:'real',profileId:'profile',categoryId:'owned'},{id:'pending',profileId:'profile',categoryId:'',localOnly:true}]){
  const h=harness();h.resume(draft);
  assert.equal(h.state.resume,draft);assert.equal(h.state.target,draft.categoryId||null);
  assert.equal(h.state.metadata,undefined);assert.equal(h.state.first,true);assert.equal(h.state.special,false);
  assert.equal(h.state.recovery,null);assert.equal(h.state.error,'');
 }
});

test('recovery refuses foreign, malformed pending, missing-Portal and stale account requests',()=>{
 const valid={id:'pending',profileId:'profile',categoryId:'',localOnly:true};
 for(const [changes,draft] of [
  [{isOwnerMode:false},valid],[{publishAccountId:'other'},valid],[{auth:{user:{id:'other'},viewerProfileId:'profile'}},valid],
  [{},{...valid,profileId:'other'}],[{},{...valid,localOnly:undefined}],[{},{...valid,categoryId:'owned'}],[{},{id:'real',profileId:'profile',categoryId:'gone'}],
 ]){
  const h=harness(changes);h.resume(draft);assert.deepEqual(h.calls,[]);assert.deepEqual(h.state,{});
 }
 assert.equal(harness({mobileContentFirstSession:false}).resume,undefined);
});

test('recovery labels distinguish unfinished publication from an editable local draft without exposing WEB notices',()=>{
 const committed={draft:{id:'saved'},committed:{projectId:'published'}};
 assert.equal(evaluate(expression('recoveryCommitted'),{mobileContentFirstSession:true,mobileRecoveryDraft:committed}),true);
 assert.equal(evaluate(expression('recoveryCommitted'),{mobileContentFirstSession:true,mobileRecoveryDraft:{draft:{id:'pending',localOnly:true}}}),false);
 assert.equal(evaluate(expression('recoveryCommitted'),{mobileContentFirstSession:false,mobileRecoveryDraft:committed}),undefined);
});

test('a mobile-origin publication resized to WEB returns to its profile and reveals the published project regardless of the initial Portal anchor',()=>{
 for(const anchor of [null,'original-portal']){
  const calls=[];
  const context={presentation:'web',mobileContentFirstSession:true,publishTargetCategoryId:anchor,
   publishAccountId:'account',auth:{user:{id:'account'},viewerProfileId:'profile',isAuthenticated:true},
   viewedProfile:{id:'profile',categories:[{id:'original-portal'},{id:'chosen-portal'}]},isOwnerMode:true,
   projectSetupMetadata:undefined,publishResumeDraft:undefined,firstProjectPublisher:false,isFirstProjectPublish:false,
   setMobileContentFirstSession:value=>calls.push(['session',value]),setIsPublishOpen:()=>undefined,setProjectSetupMetadata:()=>undefined,setPublishTargetCategoryId:()=>undefined,setJourneyMadeIn:()=>undefined,
   showPublishConfirmation:()=>undefined,window:{sessionStorage:{getItem:()=>null}},
   nav:{profile:(...args)=>calls.push(['profile',...args]),project:(...args)=>calls.push(['project',...args])},
   requestAnimationFrame:callback=>callback(),mainContentRef:{current:null},
  };
  context.returnToPublishedProfile=evaluate(returnToPublishedProfile,context);
  evaluate(expression('onPublished'),context)({projectId:'published-in-chosen-portal',mediaPersisted:true},'Work');
  assert.deepEqual(calls,[['session',false],['profile','profile','published-in-chosen-portal']]);
 }
});

test('a WEB-origin publication keeps its existing project route and profile helper behavior',()=>{
 const calls=[];
 const context={presentation:'web',mobileContentFirstSession:false,publishTargetCategoryId:'original-portal',
  publishAccountId:'account',auth:{user:{id:'account'},viewerProfileId:'profile',isAuthenticated:true},
  viewedProfile:{id:'profile',categories:[{id:'original-portal'}]},isOwnerMode:true,
  projectSetupMetadata:undefined,publishResumeDraft:undefined,firstProjectPublisher:false,isFirstProjectPublish:false,
  setMobileContentFirstSession:()=>undefined,setIsPublishOpen:()=>undefined,setProjectSetupMetadata:()=>undefined,setPublishTargetCategoryId:()=>undefined,setJourneyMadeIn:()=>undefined,
  showPublishConfirmation:()=>undefined,window:{sessionStorage:{getItem:()=>null}},
  nav:{profile:(...args)=>calls.push(['profile',...args]),project:(...args)=>calls.push(['project',...args])},
  requestAnimationFrame:callback=>callback(),mainContentRef:{current:null},
 };
 context.returnToPublishedProfile=evaluate(returnToPublishedProfile,context);
 evaluate(expression('onPublished'),context)({projectId:'new-work',mediaPersisted:true},'Work');
 assert.deepEqual(calls,[['project','profile','original-portal','new-work']]);
 context.returnToPublishedProfile({projectId:'new-work'});
 assert.deepEqual(calls.at(-1),['profile','profile']);
});
