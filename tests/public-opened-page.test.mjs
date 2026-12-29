import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {sourceModule} from './helpers/source-module.mjs';
import {projectPresentationPages,projectPresentation,presentationAssetTypes} from './helpers/project-presentation.mjs';

const pages=sourceModule('src/components/media/publicOpenedProjectPage.ts');
const history=sourceModule('src/components/media/openedProjectPageHistory.ts',{}, {queueMicrotask});
const clone=value=>JSON.parse(JSON.stringify(value));
const images=[{id:'cover',kind:'image',order:0},{id:'second',kind:'image',order:2}];
const document={id:'report',kind:'document',order:1,metadata:{pageCount:4}};
const all=[images[0],document,images[1]];
const target=(attachmentId,page)=>({attachmentId,page});
const route='/share/fictional-creator/c/studies/fictional-project';
const nodes=value=>Array.isArray(value)?value.flatMap(nodes):React.isValidElement(value)?[value,...nodes(value.props.children)]:[];

test('public target validation rejects missing/non-page assets and malformed page numbers before opening',()=>{
 for(const page of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])assert.equal(pages.publicOpenedPageTargetStatus(target('cover',page),all),'invalid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('deleted',1),all),'invalid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('audio',1),[{id:'audio',kind:'audio'}]),'invalid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('second',2),all),'valid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('second',3),all),'invalid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',4),all),'valid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',5),all),'invalid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('cover',1),[]),'invalid');
});

test('public PDF targets wait for real metadata or resolved original/rendered-page counts',()=>{
 const unknown={id:'report',kind:'document',metadata:{}};
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',3),[unknown]),'pending');
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',3),[unknown],{report:4}),'valid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',5),[unknown],{report:4}),'invalid');
 const rendered={...unknown,metadata:{renderedPages:[{sourceUrl:'/one.png'},{sourceUrl:'/two.png'},{sourceUrl:'/three.png'}]}};
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',3),[rendered]),'valid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',4),[rendered]),'invalid');
 const partial={...unknown,metadata:{pageCount:100,renderedPages:[{sourceUrl:'/one.png'},{sourceUrl:''},{sourceUrl:'/two.png'}]}};
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',2),[partial],{report:120}),'valid');
 assert.equal(pages.publicOpenedPageTargetStatus(target('report',3),[partial],{report:120}),'invalid','Usable preview rows match the actual selected renderer, even when older counts are larger');
});

test('anonymous page URLs retain the public project route and stable attachment identity',()=>{
 const value=new URL(pages.publicOpenedPageUrl('https://portalinknetworks.com'+route,target('report/作品 +?.pdf',3)));
 assert.equal(value.pathname,route);assert.equal(value.searchParams.get('media'),'report/作品 +?.pdf');
 assert.equal(value.searchParams.get('page'),'3');assert.equal(value.searchParams.get('view'),'page');
 assert.deepEqual([...value.searchParams.keys()],['media','page','view']);
});

function scene(initial=route+'?via=friend',attachments=all){
 const entries=[{href:'https://external.invalid/previous',state:null},{href:new URL(initial,'https://public.invalid').href,state:{idx:1,usr:{source:'fictional-public'}}}];
 const calls=[],requests=[],listeners=new Set();let index=1,currentAttachments=attachments,currentCounts={},options;
 const browser={location:{get href(){return entries[index].href;}},history:{get state(){return entries[index].state;},
  pushState(state,_unused,url){entries.splice(index+1);entries.push({state,href:new URL(url,browser.location.href).href});index++;},
  replaceState(state,_unused,url){entries[index]={state,href:new URL(url,browser.location.href).href};}},
  addEventListener(name,fn){assert.equal(name,'popstate');listeners.add(fn);},removeEventListener(_name,fn){listeners.delete(fn);}};
 const pop=delta=>{const next=Math.max(0,Math.min(entries.length-1,index+delta));if(next===index)return;index=next;for(const fn of listeners)fn({state:browser.history.state});};
 const navigator={push(url,state){calls.push(['push',url]);browser.history.pushState({idx:index+1,usr:state},'',url);},
  replace(url,state){calls.push(['replace',url]);browser.history.replaceState({idx:index,usr:state},'',url);},go(delta){calls.push(['go',delta]);queueMicrotask(()=>pop(delta));}};
 const controller=new history.OpenedProjectPageHistoryController(browser);controller.attach();
 options={enabled:true,active:true,publicRoute:true,projectId:'fictional-project',target:null,navigator,state:{source:'fictional-public'},
  validateTarget:input=>pages.publicOpenedPageTargetStatus(input,currentAttachments,currentCounts),
  onRequestOpen:input=>requests.push(['open',clone(input)]),onRequestClose:()=>requests.push(['close'])};
 return{controller,browser,calls,requests,entries,get index(){return index;},
  update(changes={}){options={...options,...changes};controller.update(options);},
  assets(next,counts={}){currentAttachments=next;currentCounts=counts;},back:()=>pop(-1),forward:()=>pop(1),dispose:()=>controller.detach()};
}

test('a direct public page seeds a project stop, replaces later files and synchronizes Back/Forward',async()=>{
 const h=scene(route+'?media=cover&page=1&view=page&via=friend');
 try{
  h.update();assert.deepEqual(h.requests.at(-1),['open',target('cover',1)]);
  assert.equal(new URL(h.entries[1].href).search,'?via=friend');
  assert.equal(h.index,2);assert.equal(h.calls.filter(([kind])=>kind==='push').length,1);
  h.update({target:target('cover',1)});h.controller.replace(target('report',4));h.update({target:target('report',4)});
  assert.equal(h.index,2);assert.equal(h.calls.filter(([kind])=>kind==='push').length,1);
  assert.equal(new URL(h.browser.location.href).searchParams.get('media'),'report');
  h.controller.close();await new Promise(setImmediate);
  assert.equal(h.index,1);assert.equal(new URL(h.browser.location.href).pathname,route);
  assert.equal(new URL(h.browser.location.href).search,'?via=friend');assert.deepEqual(h.requests.at(-1),['close']);
  h.update({target:null});h.forward();assert.deepEqual(h.requests.at(-1),['open',target('report',4)]);
 }finally{h.dispose();}
});

test('unknown public PDF direct links remain unopened until their actual count resolves',()=>{
 const unknown={id:'report',kind:'document',metadata:{}};
 const h=scene(route+'?media=report&page=3&view=page&via=friend',[unknown]);
 try{
  h.update();assert.deepEqual(h.requests,[]);assert.deepEqual(h.calls,[]);assert.equal(h.index,1);
  h.assets([unknown],{report:4});h.update();
  assert.deepEqual(h.requests.at(-1),['open',target('report',3)]);assert.equal(h.index,2);
 }finally{h.dispose();}
});

test('invalid/deleted public page links normalize in place and never expose an opened target',()=>{
 for(const query of ['media=deleted&page=1&view=page','media=report&page=999&view=page','media=cover&page=0&view=page','media=cover&page=NaN&view=page']){
  const h=scene(route+'?'+query+'&via=friend');
  try{
   h.update();assert.equal(h.index,1);assert.equal(h.calls.some(([kind])=>kind==='push'),false);
   assert.equal(h.requests.some(([kind])=>kind==='open'),false);assert.deepEqual(h.requests.at(-1),['close']);
   assert.equal(new URL(h.browser.location.href).search,'?via=friend');
  }finally{h.dispose();}
 }
});

test('a public page withdrawn after opening closes and removes its stale URL without a new entry',()=>{
 const h=scene(route+'?media=report&page=2&view=page');
 try{
  h.update();h.update({target:target('report',2)});const pushes=h.calls.filter(([kind])=>kind==='push').length;
  h.assets(images);h.update({target:target('report',2)});
  assert.deepEqual(h.requests.at(-1),['close']);assert.equal(new URL(h.browser.location.href).search,'');
  assert.equal(h.calls.filter(([kind])=>kind==='push').length,pushes);
 }finally{h.dispose();}
});

function visitorFixture(presentation){
 const slots=[];let cursor=0;
 const react={...React,useRef:value=>slots[cursor++]??={current:value},useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},useMemo:make=>make(),useCallback:fn=>fn};
 const panels={enabled:true,overlay:presentation==='mobile',sidebarOpen:false,indexOpen:true,detailsOpen:false,onSidebarToggle(){},onIndexChange(){},onDetailsChange(){},onPanelChange(){}};
 const dependencies={react,'lucide-react':new Proxy({},{get:(_,key)=>key}),
  '../presentation/usePresentation':{usePresentation:()=>presentation},'../components/profile/PublicProjectPanels':{usePublicProjectPanels:()=>panels},
  '../hooks/useModalFocus':{useModalFocus(){}},'../components/media/ProjectMediaViewer':{ProjectMediaViewer:'actual-viewer-boundary'},
  '../features/projects/projectPresentationPages':projectPresentationPages,'../features/projects/projectPortals':sourceModule('src/features/projects/projectPortals.ts'),
  '../features/projects/pageLayout':sourceModule('src/features/projects/pageLayout.ts'),'../utils/projectPanelLayout':sourceModule('src/utils/projectPanelLayout.ts'),
  '../features/profile/portalHierarchy':sourceModule('src/features/profile/portalHierarchy.ts'),
  '../components/profile/portalProjectBrowsing':sourceModule('src/components/profile/portalProjectBrowsing.ts'),
  '../components/ui/ResizablePanelHandle':{useResizablePanelWidth:()=>({width:304,preferredWidth:304})},
  '../features/media/useAssetProcessing':{useAssetProcessing:files=>{assert.equal(files.length,0);return{statuses:{}};}},
  '../data/typefaces':{getTypefaceStack:()=> 'fictional'},'../utils/panelLayoutDefaults':{panelLayoutDefaults:{sharedDetails:304}},
  '../hooks/useElementSize':{useElementSize:()=>({width:presentation==='mobile'?368:1200,ref:null})},
  '../features/profile/useSavedPortalOrder':{useSavedPortalOrder:()=>[]},'../components/profile/ProjectIndexList':{ProjectIndexList:'public-index'}};
 const imports=new Proxy(dependencies,{has:()=>true,get:(object,key)=>key in object?object[key]:new Proxy({},{get:()=>()=>null})});
 const {VisitorProjectPage}=sourceModule('src/visitor/VisitorProjectPage.tsx',imports,{requestAnimationFrame:()=>1});
 return(profile,project)=>{cursor=0;return VisitorProjectPage({profile,project,categoryId:'studies',onBack(){},onBackToProfile(){},onSelect(){}});};
}

for(const presentation of ['web','mobile'])test(`${presentation} actual public reader unmounts all media when public access removes the selected project`,()=>{
 const render=visitorFixture(presentation),project={id:'fictional-project',categoryId:'studies',title:'Original fictional project',attachments:all,isPubliclyVisible:true};
 const profile={id:'fictional-creator',name:'Fictional Creator',categories:[{id:'studies',label:'Studies'}],projects:[project]};
 let tree=render(profile,project);assert.equal(nodes(tree).filter(node=>node.type==='actual-viewer-boundary').length,1);
 tree=render({...profile,projects:[]},null);
 assert.equal(nodes(tree).filter(node=>node.type==='actual-viewer-boundary').length,0);
 assert.deepEqual(Array.from(nodes(tree).find(node=>node.type==='public-index').props.projects),[]);
 assert.equal(nodes(tree).some(node=>node.props.projectId==='fictional-project'),false);
 tree=render(profile,project);assert.equal(nodes(tree).filter(node=>node.type==='actual-viewer-boundary').length,1);
 assert.equal(project.attachments,all,'Local source records survive access withdrawal and restoration');
});

// Full actual parent source; only environmental hooks and leaf rendering are controlled.
const pageLayout=sourceModule('src/features/projects/pageLayout.ts');
const actions=sourceModule('src/presentation/mobile/contextActions.ts',{'lucide-react':new Proxy({},{get:(_,key)=>key})});
const commentPage=sourceModule('src/components/media/projectCommentPage.ts');
const publicPages=pages;
function parentViewerFixture({mobile=false,publicView=true,publicLayout=true,signedIn=false,search='',screenActive=true,historyState=null,shellReady=true}={}){
 const slots=[],frames=[],layouts=[],calls={grid:[],comments:[],pageComments:[],openedComments:[],engagement:[],citation:[],history:[],share:[],internalShares:[],mutations:[],memory:[],scroll:[],adopt:[],jump:[],observed:[]};
 let cursor=0,active=screenActive;
 const grid={columns:3,width:1200,requestedColumns:null,adoptOverview(page){calls.adopt.push(page);}};
 const share=()=>calls.share.push('clicked');
 const feedback={kind:'success',message:'Fictional share feedback'};
 const react={...React,useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return[slots[index],next=>{slots[index]=typeof next==='function'?next(slots[index]):next;}];},
  useRef(initial){return slots[cursor++]??={current:initial};},useMemo:make=>make(),useCallback:fn=>fn,useId:()=> 'public-grid-id',useEffect(){},useLayoutEffect(run){layouts.push(run);}};
 const location={pathname:publicView?'/share/creator/c/current-portal/project':'/p/creator/c/current-portal/project',search,hash:'#page-3',origin:'https://fictional.test'};
 const dependencies={react,
  '../ui/StateViews':{ProjectOpeningLoader:'opening-loader'},
  './UnifiedProjectContent':{UnifiedProjectContent:'unified-content',UnifiedProjectFiles:'unified-files'},
  '../../features/citations/publicOrigin':{PUBLIC_ORIGIN:'https://portalinknetworks.com'},
  '../../features/sharing/usePublicProjectShare':{usePublicProjectShare:options=>{calls.share.push(options);return{share,feedback};}},
  '../../features/sharing/InternalContentShare':{useInternalContentShare:()=>value=>calls.internalShares.push(value)},
  '../../features/publishing/projectPresentation':projectPresentation,'../../features/projects/pageLayout':pageLayout,
  '../../presentation/mobile/contextActions':actions,
  '../../contexts/AuthContext':{useAuth:()=>({phase:signedIn?'authenticated':'unauthenticated',isInitializing:false,isAuthenticated:signedIn,viewerProfileId:signedIn?'visitor':null,user:signedIn?{id:'fictional-account'}:null})},
  '../../contexts/ProfileDataContext':{useProfileQuery:()=>({profile:undefined})},
  '../../presentation/mobile/MobileBackNavigation':{useMobileScreenActive:()=>active},
  'react-router-dom':{useNavigate:()=>()=>{}},
  '../../app/routes':{buildPath:(kind,{profileId,categoryId,projectId})=>kind==='sharedProject'?`/share/${encodeURIComponent(profileId)}/c/${encodeURIComponent(categoryId)}/${encodeURIComponent(projectId)}`:`/${kind}/${profileId}`},
  './useInAppPageGrid':{useInAppPageGrid:options=>{calls.grid.push(options);return grid;}},
  '../../features/comments/useProjectComments':{useProjectComments:id=>{calls.comments.push(id);return{phase:'ready',totalCount:0};}},
  '../../features/media-interactions/useProjectPageComments':{useProjectPageComments:id=>{calls.pageComments.push(id);return{phase:'ready',totalCount:null,items:[]};}},
  '../../features/media-interactions/useOpenedPageComments':{useOpenedPageComments:(...args)=>{calls.openedComments.push(args);return{target:null,totalCount:null};}},
  '../../features/engagement/useProjectEngagement':{useProjectEngagement:id=>{calls.engagement.push(id);return{isPending:()=>false,isEngaged:()=>false,resolveError:null,isResolving:false};}},
  '../../features/citations/useCiteProject':{useCiteProject:id=>{calls.citation.push(id);return{isOpen:false,surface:null,open(){}};}},
  '../../features/media-interactions/ProjectSharePathContext':{ProjectSharePathContext:{Provider:'share-context'}},
  '../../features/media-interactions/MobilePageContext':{MobilePageContext:{Provider:'page-context'}},
  './InAppOpenedPageContext':{InAppOpenedPageContext:{Provider:'opened-context'}},
  './useOpenedProjectPageHistory':{useOpenedProjectPageHistory:options=>{calls.history.push(options);return{open(){},replace(){},close(){}};}},
  './openedProjectPageHistory':history,'./projectCommentPage':commentPage,'./publicOpenedProjectPage':publicPages,
  './PublicOpenedPageActions':{PublicOpenedPageActions:'public-page-actions'},
  './MobileFocusedPageSequence':{MobileFocusedPageSequenceProvider:'sequence-provider',MobileFocusedSequenceExitFallback:'sequence-exit'},
  './useProjectDetailsTabs':{useProjectDetailsTabs:()=>({tab:'about',positions:{current:{about:0,comments:0}},select(){}})},
  './AttachmentRenderer':{AttachmentRenderer:'renderer'},'./DesktopProjectPageBar':{DesktopProjectPageBar:'page-bar',ProjectPanelButton:'panel-button'},
  './MobileProjectPageCounter':{MobileProjectPageCounter:'phone-counter',DesktopProjectPageCounter:'web-counter'},
  './ProjectDetailsContent':{ProjectDetailsContent:'details-content'},'./ProjectDetailsActions':{ProjectDetailsActions:'header-actions'},'./ProjectDetailsTabs':{ProjectDetailsTabs:'details-tabs'},
  './viewerMemory':{readViewerMemory:()=>({}),updateViewerMemory:(...args)=>calls.memory.push(args)},
  './useDocumentReadingScroll':{useDocumentReadingScroll:(...args)=>calls.scroll.push(args)},
  './projectPageScroll':{projectPageSelector:'[data-project-page-number]',jumpToProjectPage:(surface,page)=>{calls.jump.push(page);surface.scrollTop=page*100;}},
 };
 const imports=new Proxy(dependencies,{has:()=>true,get:(target,key)=>key in target?target[key]:new Proxy({},{get:()=>()=>null})});
 const {ProjectMediaViewer}=sourceModule('src/components/media/ProjectMediaViewer.tsx',imports,{window:{location,history:{get state(){return historyState;}},addEventListener(){},removeEventListener(){},setTimeout(){return 1;},clearTimeout(){}},URL,URLSearchParams,MutationObserver:class{observe(...args){calls.observed.push(args);}disconnect(){}},document:{querySelector:selector=>selector==='.app-shell'&&shellReady?{}:null},requestAnimationFrame:run=>{frames.push(run);return frames.length;},cancelAnimationFrame(){}});
 const defaults={projectId:'project',projectTitle:'Whole project title',creator:{id:'creator',name:'Fictional creator'},primaryPortalId:'primary portal',projectSummary:'Original public description',pageCount:null,
  readOnlyShare:publicView,publicViewerLayout:publicLayout,responseRailWidth:{width:304},singlePanel:null,isRailOpen:true,
  desktopWorkspaceControls:{sidebarOpen:true,projectsOpen:true,onSidebarToggle(){},onProjectsToggle(){}},
  mobileNavigation:mobile?{index:null,isIndexOpen:false,onOpenIndex(){},onCloseIndex(){},onBack(){}}:undefined,
  processing:{resolveState:()=> 'ready',resolveMessage:()=>'',canRetry:()=>false,retrying:[]},pagesPerRow:7,desktopMediaColumns:7,
  onPagesPerRowChange:value=>calls.mutations.push(['density',value]),onPagesPerRowCommit:value=>calls.mutations.push(['author',value]),onRailOpenChange(){},onClose(){}};
 return{calls,grid,feedback,defaults,location,setShellReady(value){shellReady=value;},commitLayout(){for(const run of layouts.splice(0))run();},flushFrame(){const run=frames.shift();if(run)run();return Boolean(run);},setHistoryState(value){historyState=value;},setActive(value){active=value;},render(overrides={}){cursor=0;return ProjectMediaViewer({...defaults,...overrides});}};
}
const rendererProps=tree=>nodes(tree).flatMap(node=>node.type==='renderer'?[node.props]:node.props.renderer?[node.props.renderer]:[]);
function customFiles(type){
 const raw=[...(type==='audio'?[{id:'track',kind:'audio',fileName:'track.wav',mimeType:'audio/wav'}]:type==='video'?[{id:'film',kind:'video',fileName:'film.mp4',mimeType:'video/mp4'}]:[]),
  {id:'artwork',kind:'image',fileName:'artwork.png',mimeType:'image/png'},
  {id:'report',kind:'document',fileName:'report.pdf',mimeType:'application/pdf',metadata:{pageCount:4}}]
  .map((file,index)=>({...presentationAssetTypes.detectAsset({name:file.fileName,type:file.mimeType}),...file,order:index,sourceUrl:'/fictional/'+file.fileName}));
 const plan={...projectPresentation.createPresentationPlan(type,raw),artworkConfirmed:true,soundtrackConfirmed:true,modelResourcesConfirmed:true};
 const roles=projectPresentation.suggestPresentationRoles(plan,raw);
 const attachments=projectPresentation.applyProjectPresentation(plan,raw.map(file=>({...file,metadata:{...file.metadata,projectRole:roles[file.id]}})));
 assert.equal(projectPresentation.readProjectPresentation(attachments)?.type,type,'The parent must receive a valid declared custom presentation');
 return attachments;
}
for(const mobile of [false,true])for(const type of ['audio','video','package'])for(const [attachmentId,page] of [['artwork',1],['report',3]])test(`${mobile?'PHONE':'WEB'} declared ${type} opens a public ${attachmentId} page and restores its authored presentation on close`,()=>{
 const attachments=customFiles(type),before=JSON.stringify(attachments),h=parentViewerFixture({mobile,search:`?media=${attachmentId}&page=${page}&view=page`});
 let tree=h.render({attachments});
 assert.equal(nodes(tree).some(node=>node.type==='unified-content'),false,'The explicit readable file owns the public layer');
 assert.equal(h.calls.history.at(-1).enabled,true);assert.equal(h.calls.history.at(-1).publicRoute,true);
 assert.equal(h.calls.history.at(-1).validateTarget({attachmentId,page}),'valid');
 assert.ok(rendererProps(tree).some(renderer=>renderer.attachment.id===attachmentId&&renderer.openedPageTitle==='Whole project title'));
 const controller=nodes(tree).find(node=>node.type==='opened-context').props.value;
 assert.equal(controller.audience,'public');assert.equal(controller.comments,undefined);assert.equal(controller.ownership,undefined);
 const action=controller.renderActions(controller.target(attachmentId,page),page);
 assert.equal(action.type,'public-page-actions');assert.equal(new URL(action.props.url).searchParams.get('media'),attachmentId);
 for(const key of ['comments','pageComments','engagement','citation'])assert.ok(h.calls[key].every(id=>id===null),key);
 assert.ok(h.calls.openedComments.every(([id,target,enabled])=>id===null&&target===null&&enabled===false));
 h.location.search='';tree=h.render({attachments});
 const unified=nodes(tree).find(node=>node.type==='unified-content');assert.ok(unified);assert.equal(unified.props.plan.type,type);
 assert.equal(h.calls.history.at(-1).enabled,true,'Public history remains available to normalize stale page links while the declared presentation is restored');
 assert.equal(JSON.stringify(attachments),before);assert.deepEqual(h.calls.mutations,[]);
});

test('managed public custom-file page ownership survives query normalization until the layer closes',()=>{
 const attachments=customFiles('audio'),marker={portalinkOpenedProjectPage:{version:1,projectId:'project',token:'fixture',baseHref:'/share/creator/c/current-portal/project',baseIndex:1}};
 const h=parentViewerFixture({search:'?media=report&page=2',historyState:marker});
 let tree=h.render({attachments});assert.equal(h.calls.history.at(-1).enabled,true);
 assert.equal(nodes(tree).some(node=>node.type==='unified-content'),false);
 assert.ok(rendererProps(tree).some(renderer=>renderer.attachment.id==='report'));
 h.location.search='';h.setHistoryState(null);tree=h.render({attachments});
 assert.equal(nodes(tree).find(node=>node.type==='unified-content').props.plan.type,'audio');
});


test('public close restores its last page again after stale overview effects run and adopts that exact tile',()=>{
 const attachments=Array.from({length:6},(_,index)=>({id:'image-'+index,kind:'image',order:index,sourceUrl:'/local-'+index+'.png'}));
 const h=parentViewerFixture(),tree=h.render({attachments}),cell={dataset:{reachAttachment:'image-4',projectPageNumber:'5'},focusCalls:[],focus(options){this.focusCalls.push(options);}};
 const surface={scrollTop:0,querySelectorAll:()=>[cell]};
 nodes(tree).find(node=>'data-project-stage' in node.props).ref.current=surface;
 const controller=nodes(tree).find(node=>node.type==='opened-context').props.value;
 let exits=0;controller.report({}, {attachmentId:'image-4',page:5,onExit(){exits++;}});
 h.render({attachments});h.calls.history.at(-1).onRequestClose();
 assert.equal(exits,1);assert.equal(h.flushFrame(),true);assert.equal(surface.scrollTop,500);
 surface.scrollTop=0; // The pre-focus overview's late memory effect commits after the first restore.
 for(let attempts=0;attempts<12&&h.flushFrame();attempts++){}
 assert.equal(surface.scrollTop,500,'The explicit last-opened page must supersede the older overview position');
 assert.ok(h.calls.jump.length>=2);assert.ok(h.calls.jump.every(page=>page===5));
 assert.equal(h.calls.adopt.at(-1),cell,'Density anchoring/counter preference adopts the returned tile, never the old first tile');
 assert.equal(cell.focusCalls.length,1);assert.equal(cell.focusCalls[0].preventScroll,true);
});


for(const mobile of [false,true])for(const attachment of ['artwork','report'])test(`${mobile?'PHONE':'WEB'} public ${attachment} direct entry waits for the shell commit before mounting its reader`,()=>{
 const attachments=[{id:'artwork',kind:'image',sourceUrl:'/fictional-art.png'},{id:'report',kind:'document',sourceUrl:'/fictional.pdf',metadata:{pageCount:4}}];
 const h=parentViewerFixture({mobile,shellReady:false,search:`?media=${attachment}&page=${attachment==='report'?3:1}&view=page`});
 let tree=h.render({attachments});
 const stage=nodes(tree).find(node=>'data-project-stage' in node.props);
 assert.ok(stage,'The parent stage must commit so its opening observer can receive its DOM ref');
 assert.ok(nodes(tree).some(node=>node.type==='page-bar'),'Project controls mount with their shell');
 assert.equal(rendererProps(tree).length,0,'Only media mounting waits; its portal focus/zoom effects cannot run early');
 assert.equal(nodes(tree).find(node=>node.type==='opened-context').props.value.audience,'public');
 const committedStage={querySelectorAll:()=>[],querySelector:()=>null};stage.ref.current=committedStage;
 assert.equal(h.calls.history.at(-1).enabled,true,'The parent still prepares the same public direct-page controller');
 h.setShellReady(true);h.commitLayout();tree=h.render({attachments});
 assert.equal(nodes(tree).find(node=>'data-project-stage' in node.props).ref.current,committedStage,'The same committed stage survives media activation');
 assert.ok(rendererProps(tree).some(renderer=>renderer.attachment.id===attachment));
 if(mobile){
  assert.equal(h.calls.observed.at(-1)[0],committedStage,'The phone opening observer binds the committed stage, never a missing ref');
  h.flushFrame();tree=h.render({attachments});
  assert.equal(nodes(tree).some(node=>node.type==='opening-loader'),false,'The phone opening state can complete after its observer checks the stage');
 }
 assert.equal(nodes(tree).find(node=>node.type==='opened-context').props.value.audience,'public');
 assert.ok(h.calls.openedComments.every(([projectId,target,enabled])=>projectId===null&&target===null&&enabled===false));
});

for(const mobile of [false,true])test(`${mobile?'PHONE':'WEB'} private readers mount immediately even while their shell is uncommitted`,()=>{
 const h=parentViewerFixture({mobile,publicView:false,shellReady:false});
 const tree=h.render({attachments:[{id:'image',kind:'image',sourceUrl:'/fictional.png'}]});
 assert.notEqual(tree.type,'opening-loader');assert.equal(rendererProps(tree).length,1);
 assert.equal(rendererProps(tree)[0].openedPageTitle,'Whole project title');
});


for(const mobile of [false,true])for(const type of ['audio','video','package'])test(`${mobile?'PHONE':'WEB'} public declared ${type} retains invalid-page cleanup without replacing its project presentation`,()=>{
 const attachments=customFiles(type);
 for(const [search,invalid] of [
  ['?media=deleted-file&page=1&view=page',{attachmentId:'deleted-file',page:1}],
  ['?page=2&view=page',{attachmentId:'',page:2}],
  ['?media=report&page=0&view=page',{attachmentId:'report',page:0}],
  ['?media=report&page=NaN&view=page',{attachmentId:'report',page:NaN}],
 ]){
  const h=parentViewerFixture({mobile,search}),tree=h.render({attachments});
  const options=h.calls.history.at(-1);
  assert.equal(options.enabled,true,'Invalid target cleanup must run even while a non-page presentation owns the project');
  assert.equal(options.publicRoute,true);assert.equal(options.target,null);assert.equal(options.validateTarget(invalid),'invalid');
  assert.equal(nodes(tree).find(node=>node.type==='unified-content')?.props.plan.type,type);
  assert.ok(h.calls.openedComments.every(([id,target,enabled])=>id===null&&target===null&&enabled===false));
  assert.deepEqual(h.calls.mutations,[]);
 }
});

for(const mobile of [false,true])test(`${mobile?'PHONE':'WEB'} public media-only audio selection remains the declared project with no page target`,()=>{
 const attachments=customFiles('audio'),h=parentViewerFixture({mobile,search:'?media=track&via=friend'});
 const tree=h.render({attachments});
 assert.equal(nodes(tree).find(node=>node.type==='unified-content')?.props.plan.type,'audio');
 assert.equal(h.calls.history.at(-1).enabled,true);assert.equal(h.calls.history.at(-1).target,null);
 assert.equal(h.location.search,'?media=track&via=friend');
 assert.equal(rendererProps(tree).length,0);assert.deepEqual(h.calls.mutations,[]);
});
