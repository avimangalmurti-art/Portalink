import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {sourceModule} from './helpers/source-module.mjs';
const model=sourceModule('src/features/studio/workbenchModel.ts');
const draft={id:'draft',metadata:{title:'Draft'},stage:'review',createdAt:'2026-10-01'};
const nodes=n=>React.isValidElement(n)?[n,...React.Children.toArray(n.props.children).flatMap(nodes)]:[];
function harness(status='ready',drafts=[draft],options={}){
 const calls=[],workbenchEnabled=[],workbenchUnassigned=[],state=[];let registered,stateIndex=0;
 const fake={...React,useEffect(){},useRef:initial=>({current:initial}),useCallback:callback=>callback,useState(initial){
  const index=stateIndex++;
  if(!(index in state))state[index]=typeof initial==='function'?initial():initial;
  return[state[index],value=>{state[index]=typeof value==='function'?value(state[index]):value;calls.push(['state',state[index]]);}];
 }};
 const dependencies={'../../presentation/mobile/MobilePillHeader':{MobilePillHeader:'pill-header'},
  react:fake,'react-router-dom':{useLocation:()=>({state:null}),useNavigate:()=>path=>calls.push(['navigate',path]),useSearchParams:()=>[new URLSearchParams(options.search),value=>calls.push(['collection',value.collection])]},
  'lucide-react':{ChevronLeftIcon:'chevron'},'../../components/ui/InterfaceIcon':{InterfaceIcon:'icon'},
  '../../presentation/usePresentation':{usePresentation:()=> options.presentation??'mobile'},
  '../citations/StudioCitations':{StudioCitations:'citations'},
  '../../contexts/AuthContext':{useAuth:()=>({viewerProfileId:'owner',user:{id:'account'},isAuthenticated:true})},
  '../../contexts/ServicesContext':{useServices:()=>({})},
  '../../presentation/mobile/MobileBackNavigation':{ScreenBack:'back'},
  '../../presentation/mobile/MobileContextActions':{MobileContextButton:'context-button',useMobileScreenActions:value=>{registered=value;}},
  '../../presentation/mobile/contextActions':{contextActions:(_kind,_viewer,target)=>target},
  '../../components/ui/StateViews':{LoadingState:'loading',ErrorState:'error'},
  '../publishing/PublishProjectDialog':{PublishProjectDialog:'publish-dialog'},
  './discardStudioDraft':{},'./StudioBookmarksList':{StudioPage:'bookmarks'},'./StudioDraftsList':{StudioDraftsList:'drafts'},
  '../library/PersonalPages':{InsightsPage:'insights'},
  './StudioOverview':{StudioOverview:'overview'},'./StudioWorkbenchView':{StudioWorkbenchHeader:'hub-header'},
  './workbenchModel':model,'./useWorkbench':{useWorkbench:(enabled,includeUnassigned)=>{workbenchEnabled.push(enabled);workbenchUnassigned.push(includeUnassigned);return{loading:status==='loading',error:status==='error'?'Offline':undefined,data:{profile:{id:'owner',projects:[],categories:[]},drafts,material:[],draftsUnavailable:options.draftsUnavailable===true},retry(){calls.push(['retry']);}};}},
  './studio-workbench.css':{},
 };
 const Page=sourceModule('src/features/studio/StudioPage.tsx',dependencies,{window:{history:{state:{idx:0}}}}).StudioPage;
 const render=()=>{
  stateIndex=0;
  return Page({onBack(){},onOpenProject(){},onNewProject:()=>calls.push(['create']),
   onPublishedProject:(result,title)=>calls.push(['published',result,title]),savedRoute:options.savedRoute});
 };
 const tree=render();
 return{calls,registered,render,tree,workbenchEnabled,workbenchUnassigned};
}
test('Overview resumes the exact saved draft and Add work uses the existing creation flow',()=>{
 const withDraft=harness('ready',[draft],{presentation:'web'}),overview=nodes(withDraft.tree).find(n=>n.type==='overview');
 assert.equal(overview.props.draft,draft);
 overview.props.onContinue(overview.props.draft);
 assert.deepEqual(withDraft.calls,[['state',false],['state',draft]]);
 assert.equal(nodes(withDraft.render()).find(n=>n.type==='publish-dialog').props.deferPortalSelection,false);
 assert.equal(overview.props.onAttention,undefined);
 const withoutDraft=harness('ready',[],{presentation:'web'}),empty=nodes(withoutDraft.tree).find(n=>n.type==='overview');
 assert.equal(empty.props.draft,null);empty.props.onNew();
 assert.deepEqual(withoutDraft.calls,[['create']]);
});
test('a resumed publication closes and refreshes Studio before notifying the mobile profile return',()=>{
 const result={projectId:'published-project',mediaPersisted:true,sessionOnly:false};
 for(const presentation of ['mobile','web']){
  const h=harness('ready',[draft],{presentation,search:'collection=drafts'});
  const drafts=nodes(h.tree).find(node=>node.type==='drafts');
  drafts.props.onResume(draft);
  const publisher=nodes(h.render()).find(node=>node.type==='publish-dialog');
  assert.equal(publisher.props.resumeDraft,draft);
  h.calls.length=0;
  publisher.props.onPublished(result,'Published work');
  const expected=[['state',null],['state',false],['retry']];
  if(presentation==='mobile')expected.push(['published',result,'Published work']);
  assert.deepEqual(h.calls,expected);
  assert.equal(nodes(h.render()).some(node=>node.type==='publish-dialog'),false);
  drafts.props.onResume(draft);
  h.calls.length=0;
  nodes(h.render()).find(node=>node.type==='publish-dialog').props.onClose();
  assert.deepEqual(h.calls,[['state',null],['state',false],['retry']]);
 }
});
test('existing Studio action shortcuts reach Bookmarks and Insights in ready, loading and error states',()=>{
 for(const status of ['ready','loading','error']){
  const mobile=harness(status);assert.equal(mobile.registered,null);
  const h=harness(status,[draft],{presentation:'web'});h.registered.handlers.bookmarks();h.registered.handlers.reads();
  assert.deepEqual(h.calls,[['collection','bookmarks'],['navigate','/insights?period=7d']]);
  assert.ok(nodes(mobile.tree).some(n=>n.type==='insights'));assert.deepEqual(mobile.workbenchEnabled,[false]);
 }
});

test('both platforms load only overview/drafts workbench data and let independent collections own their reads',()=>{
 for(const presentation of ['mobile','web']){
  for(const collection of [null,'overview','drafts']){
   const h=harness('ready',[draft],{presentation,search:collection?`collection=${collection}`:''});
   const overview= presentation==='mobile' && collection!=='drafts';
   assert.deepEqual(h.workbenchEnabled,[!overview]);
   assert.ok(nodes(h.tree).some(node=>node.type===(overview?'insights':collection==='drafts'?'drafts':'overview')));
  }
  for(const collection of ['published','activity','bookmarks','references','cited']){
   const h=harness('loading',[draft],{presentation,search:`collection=${collection}`});
   assert.deepEqual(h.workbenchEnabled,[false]);
   assert.ok(nodes(h.tree).some(node=>node.type===(presentation==='mobile'&&collection==='published'?'insights':['references','cited'].includes(collection)?'citations':'bookmarks')));
   assert.equal(nodes(h.tree).some(node=>node.type==='loading'),false);
  }
  const legacy=harness('loading',[draft],{presentation,search:'collection=all'});
  assert.deepEqual(legacy.workbenchEnabled,[presentation==='web']);
  assert.ok(nodes(legacy.tree).some(node=>node.type===(presentation==='mobile'?'insights':'loading')),'Legacy All follows the existing normalized Studio overview.');
  const saved=harness('loading',[draft],{presentation,savedRoute:true});
  assert.deepEqual(saved.workbenchEnabled,[false]);
  assert.ok(nodes(saved.tree).some(node=>node.type==='bookmarks'&&node.props.savedRoute));
 }
});

test('mobile pending resumes keep their content-first destination workflow across viewport changes',()=>{
 const pending={...draft,id:'pending',profileId:'owner',categoryId:'',localOnly:true};
 const options={presentation:'mobile',search:'collection=drafts'},h=harness('ready',[pending],options);
 assert.deepEqual(h.workbenchUnassigned,[true]);
 nodes(h.tree).find(node=>node.type==='drafts').props.onResume(pending);
 options.presentation='web';
 const publisher=nodes(h.render()).find(node=>node.type==='publish-dialog');
 assert.equal(publisher.props.resumeDraft,pending);assert.equal(publisher.props.deferPortalSelection,true);
 assert.equal(publisher.props.categoryId,null);assert.equal(publisher.props.categoryLabel,'Choose a Portal');
 const web=harness('ready',[draft],{presentation:'web',search:'collection=drafts'});
 assert.deepEqual(web.workbenchUnassigned,[false]);
 nodes(web.tree).find(node=>node.type==='drafts').props.onResume(draft);
 assert.equal(nodes(web.render()).find(node=>node.type==='publish-dialog').props.deferPortalSelection,false);
});

test('mobile can open its pending device drafts while honestly reporting an unavailable server draft list',()=>{
 const pending={...draft,id:'pending',profileId:'owner',categoryId:'',localOnly:true};
 const mobile=harness('ready',[pending],{presentation:'mobile',search:'collection=drafts',draftsUnavailable:true});
 assert.ok(nodes(mobile.tree).some(node=>node.type==='drafts'));
 assert.ok(nodes(mobile.tree).some(node=>node.props.role==='status'&&String(node.props.children).includes('Cloud drafts could not load')));
 for(const [presentation,drafts] of [['web',[pending]],['mobile',[]]]){
  const h=harness('ready',drafts,{presentation,search:'collection=drafts',draftsUnavailable:true});
  assert.ok(nodes(h.tree).some(node=>node.type==='error'&&node.props.title==='Drafts could not load'));
  assert.equal(nodes(h.tree).some(node=>node.type==='drafts'),false);
 }
});
