import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {sourceModule} from './helpers/source-module.mjs';
import {projectPresentationPages} from './helpers/project-presentation.mjs';

const nodes=value=>Array.isArray(value)?value.flatMap(nodes):React.isValidElement(value)?[value,...nodes(value.props.children)]:[];
const one=(tree,type)=>nodes(tree).find(node=>node.type===type);
const button=(tree,label)=>nodes(tree).find(node=>node.type==='button'&&node.props['aria-label']===label);
const text=value=>React.isValidElement(value)?React.Children.toArray(value.props.children).map(text).join(''):String(value??'');
const expand=value=>!React.isValidElement(value)?value:typeof value.type==='function'?expand(value.type(value.props)):React.cloneElement(value,{},React.Children.map(value.props.children,expand));
const pageLayout=sourceModule('src/features/projects/pageLayout.ts');
function fixture(presentation='web',{enabled=true,overlay=false}={}){
 const alpha={id:'alpha',categoryId:'work',title:'Alpha project with a long complete title',summary:'Exact original summary',publishedAt:'2026-10-17',credits:[{label:'Creator',value:'Ada'}],design:{pagesPerRow:4,typefaceId:'alpha-face'},attachments:[{id:'pdf',kind:'document'}]};
 const beta={id:'beta',categoryId:'work',title:'Beta project',summary:'Second',isPinned:true,design:{pagesPerRow:2},attachments:[{id:'other-pdf',kind:'document'}]};
 const state={presentation,width:1536,project:alpha,categoryId:undefined,loading:false,pendingProjectId:undefined,
  profile:{id:'creator',name:'Ada',categories:[{id:'work',label:'Structural Design'},{id:'empty',label:'Empty'}],projects:[alpha,{id:'hidden',categoryId:'work',title:'Hidden',isPubliclyVisible:false},beta]},context:null};
 const pageBar=sourceModule('src/components/media/DesktopProjectPageBar.tsx',{
  react:React,'lucide-react':{ListIcon:'list',PanelLeftIcon:'sidebar',PanelRightIcon:'details'},
  '../../presentation/usePresentation':{usePresentation:()=>state.presentation},
  './ProjectPagesPerRowControl':{ProjectPagesPerRowControl:'density'},'../ui/InterfaceIcon':{InterfaceIcon:'icon'},'./desktop-project-workspace.css':{},
 });
 const calls=[],modals=[],processingReads=[],slots=[],frames=[];let cursor=0;
 const panels={enabled,overlay,sidebarOpen:true,indexOpen:true,detailsOpen:false,activePanel:overlay?'index':null,
  onSidebarToggle:()=>calls.push(['sidebar']),
  onIndexChange:open=>{calls.push(['index',open]);panels.indexOpen=open;if(overlay){panels.activePanel=open?'index':null;panels.detailsOpen=false;panels.sidebarOpen=false;}},
  onDetailsChange:open=>{calls.push(['details',open]);panels.detailsOpen=open;if(overlay){panels.activePanel=open?'response':null;panels.indexOpen=false;panels.sidebarOpen=false;}},
  onPanelChange:panel=>{calls.push(['panel',panel]);panels.activePanel=panel;panels.indexOpen=panel==='index';panels.detailsOpen=panel==='response';panels.sidebarOpen=panel==='sidebar';},
 };state.context=panels;
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((value,i)=>Object.is(value,b[i]));
 const react={...React,
  useRef:value=>slots[cursor++]??={current:value},
  useState(initial){const index=cursor++;slots[index]??={value:typeof initial==='function'?initial():initial};return[slots[index].value,next=>{slots[index].value=typeof next==='function'?next(slots[index].value):next;}];},
  useMemo(make,deps){const index=cursor++;if(!same(slots[index]?.deps,deps))slots[index]={deps,value:make()};return slots[index].value;},
  useCallback(make,deps){return react.useMemo(()=>make,deps);},
 };
 const {VisitorProjectPage}=sourceModule('src/visitor/VisitorProjectPage.tsx',{
  react,'lucide-react':new Proxy({},{get:(_,key)=>key}),
  '../presentation/usePresentation':{usePresentation:()=>state.presentation},
  '../components/profile/PublicProjectPanels':{usePublicProjectPanels:()=>state.context},
  '../hooks/useModalFocus':{useModalFocus:(...args)=>modals.push(args)},
  '../components/media/ProjectMediaViewer':{ProjectMediaViewer:'viewer'},'../components/media/DesktopProjectPageBar':pageBar,
  '../features/projects/projectPresentationPages':projectPresentationPages,
  '../features/projects/projectPortals':sourceModule('src/features/projects/projectPortals.ts'),
  '../components/ui/ResizablePanelHandle':{useResizablePanelWidth:()=>({width:304,preferredWidth:304})},
  '../features/media/useAssetProcessing':{useAssetProcessing:attachments=>{processingReads.push(attachments);return{statuses:{}};}},
  '../data/typefaces':{getTypefaceStack:id=>'typeface:'+id},'../utils/panelLayoutDefaults':{panelLayoutDefaults:{sharedDetails:304}},
  '../components/ui/InterfaceIcon':{InterfaceIcon:'icon'},'../components/ui/StateViews':{LoadingSkeleton:'loading'},
  '../hooks/useElementSize':{useElementSize:()=>({width:state.width,ref:null})},'../utils/projectPanelLayout':sourceModule('src/utils/projectPanelLayout.ts'),
  '../components/profile/ProjectIndexList':{ProjectIndexList:'index'},'../components/profile/PortalChildren':{PortalChildren:'children'},
  '../features/profile/portalHierarchy':sourceModule('src/features/profile/portalHierarchy.ts'),
  '../components/profile/MobilePortalProjectToolbar':{MobilePortalProjectToolbar:'portal-toolbar'},
  '../components/profile/portalProjectBrowsing':sourceModule('src/components/profile/portalProjectBrowsing.ts'),
  '../features/profile/useSavedPortalOrder':{useSavedPortalOrder:()=>state.savedOrder},
  '../features/projects/pageLayout':pageLayout,'../components/profile/web-reader-spacing.css':{},
  '../components/media/ProjectPagesPerRowControl':{ProjectPagesPerRowControl:'density'},
 },{requestAnimationFrame:run=>{frames.push(run);return frames.length;}});
 const renderRaw=()=>{cursor=0;return VisitorProjectPage({profile:state.profile,project:state.project,categoryId:state.categoryId,loading:state.loading,pendingProjectId:state.pendingProjectId,
  onBack:()=>calls.push(['back']),onBackToProfile:()=>calls.push(['profile']),onSelect:id=>calls.push(['select',id]),desktopNavigationStyle:state.palette,getBackSwipeUnderlay:state.underlay});};
 const render=()=>expand(renderRaw());
 return{state,alpha,beta,panels,calls,modals,processingReads,render,renderRaw,flushFrames:()=>frames.splice(0).forEach(run=>run())};
}

for(const presentation of ['web','mobile'])test(`${presentation} opted-in public workspace keeps the portal header/search and unchanged read-only media without a density slider`,()=>{
 const h=fixture(presentation),tree=h.render(),index=one(tree,'index'),viewer=one(tree,'viewer'),header=one(tree,'header');
 assert.equal(tree.props['data-public-project-workspace'],'');assert.equal(text(header),'Structural Design');
 const portalHeading=one(header,'h2');
 assert.equal(portalHeading.props.title,presentation==='web'?undefined:'Structural Design');
 assert.equal(text(portalHeading),'Structural Design');assert.equal(portalHeading.props['aria-label']??text(portalHeading),'Structural Design');assert.equal(portalHeading.props['aria-hidden'],undefined);
 assert.equal(nodes(header).filter(node=>node.type==='button').length,presentation==='web'?1:0);
 assert.equal(button(header,'Hide projects')!==undefined,presentation==='web','Only WEB moves the expanded project-list toggle into its own header');
 assert.equal(button(tree,'Back'),undefined);assert.equal(button(tree,'Go back'),undefined);assert.equal(one(tree,'portal-toolbar'),undefined);
 assert.equal(one(tree,'input').props.type,'search');
 assert.equal(one(tree,'density'),undefined,'The public grid owns temporary density without a header or index slider');
 assert.deepEqual(Array.from(index.props.projects,item=>item.id),['alpha','beta']);
 assert.equal(index.props.isOwner,false);assert.equal(index.props.sharedReadOnly,true);assert.equal(index.props.onEdit,undefined);assert.equal(index.props.onDelete,undefined);
 for(const field of ['projectId','projectTitle','projectSummary','publishedAt','credits','attachments']){
  const original={projectId:h.alpha.id,projectTitle:h.alpha.title,projectSummary:h.alpha.summary,publishedAt:h.alpha.publishedAt,credits:h.alpha.credits,attachments:h.alpha.attachments};
  assert.equal(viewer.props[field],original[field],field);
 }
 assert.equal(viewer.props.publicViewerLayout,true);assert.equal(viewer.props.readOnlyShare,true);assert.equal(viewer.props.isOwner,false);
 assert.equal(viewer.props.contentTypefaceStack,'typeface:alpha-face');assert.equal(viewer.props.onPagesPerRowCommit,undefined);assert.equal(viewer.props.onDeleteProject,undefined);
 assert.equal(viewer.props.pagesPerRow,4);assert.equal(typeof viewer.props.onPagesPerRowChange,'function');assert.equal(typeof viewer.props.onPageFocusModeChange,'function');
 assert.equal(viewer.props.desktopWorkspaceControls.projectsOpen,true);assert.equal(viewer.props.desktopWorkspaceControls.onSidebarToggle,h.panels.onSidebarToggle);
 assert.equal(h.processingReads.every(files=>files.length===0),true,'Public reads never query owner job tables');
 if(presentation==='mobile'){const raw=h.renderRaw();assert.equal(one(raw,'viewer').props.mobileNavigation.index,one(raw,'aside'),'The mobile index is the same element, not a second rendered list');assert.equal(nodes(raw).filter(node=>node.type==='aside').length,1);}
});

test('public closed panels use zero index space with no collapse rail and restore the same density/search/media session',()=>{
 const h=fixture(),viewer=one(h.render(),'viewer');viewer.props.onPagesPerRowChange(6);viewer.props.onDocumentPageCountResolved('pdf',12);
 one(h.render(),'input').props.onChange({target:{value:'BETA'}});one(h.render(),'viewer').props.desktopWorkspaceControls.onProjectsToggle();
 h.panels.sidebarOpen=false;h.panels.detailsOpen=false;let tree=h.render(),current=one(tree,'viewer');
 assert.equal(one(tree,'aside').props.style.width,0);assert.equal(one(tree,'aside').props.style.display,'none');assert.equal(one(tree,'nav'),undefined);
 assert.equal(nodes(tree).some(node=>/Collapse|Expand/.test(node.props['aria-label']??'')),false);
 assert.equal(current.props.singlePanel,null);assert.equal(current.props.isRailOpen,false);assert.equal(current.props.pagesPerRow,6);assert.equal(current.props.pageCount,12);
 current.props.desktopWorkspaceControls.onProjectsToggle();tree=h.render();assert.equal(one(tree,'aside').props.style.width,240);
 assert.equal(one(tree,'input').props.value,'BETA');assert.deepEqual(Array.from(one(tree,'index').props.projects,item=>item.id),['beta']);
 assert.equal(one(tree,'density'),undefined);assert.equal(one(tree,'viewer').props.pagesPerRow,6);assert.equal(h.alpha.design.pagesPerRow,4,'Public density does not write the authored layout');
});

for(const presentation of ['web','mobile'])test(`${presentation} public index uses one modal contract and real outside/Escape callbacks in narrow layouts`,()=>{
 const h=fixture(presentation,{overlay:true});let tree=h.render(),aside=one(tree,'aside');
 assert.equal(aside.props.role,'dialog');assert.equal(aside.props['aria-modal'],true);assert.equal(aside.props.style.width,'min(240px, 100%)');
 assert.equal(h.modals.at(-1)[0],true);assert.equal(h.modals.at(-1)[3],true);assert.equal(nodes(tree).filter(node=>node.props['data-public-project-index']!==undefined).length,1);
 h.modals.at(-1)[2]();tree=h.render();assert.equal(h.panels.indexOpen,false);assert.equal(h.modals.at(-1)[0],false);assert.equal(one(tree,'aside').props.style.display,'none');
 assert.equal(button(tree,'Close panel'),undefined);h.flushFrames();
 one(tree,'viewer').props.desktopWorkspaceControls.onProjectsToggle();tree=h.render();button(tree,'Close panel').props.onClick();
 assert.deepEqual(h.calls.slice(-2),[['index',true],['panel',null]]);assert.equal(h.panels.activePanel,null);
 one(h.render(),'viewer').props.onRailOpenChange(true);tree=h.render();assert.equal(one(tree,'viewer').props.isRailOpen,true);assert.equal(one(tree,'aside').props.style.display,'none');
 assert.equal(h.modals.at(-1)[0],false,'A details overlay cannot also trap index focus');button(tree,'Close panel').props.onClick();
 assert.equal(h.panels.detailsOpen,false);assert.equal(one(h.render(),'viewer').props.desktopPanelsOverlay,true);
});

test('public pending header uses trusted WEB metadata and canonical header controls without mounting prior media',()=>{
 const h=fixture();h.beta.pageCount=9;h.state.project=null;h.state.categoryId='work';h.state.pendingProjectId='beta';h.state.loading=true;
 let tree=h.render();assert.equal(one(tree,'viewer'),undefined);assert.equal(one(tree,'loading').props.label,'Opening shared project…');
 const title=nodes(tree).find(node=>node.props['data-project-page-title']!==undefined);assert.equal(text(title),'Beta project');assert.equal(title.props.title,undefined);
 assert.equal(title.type,'h2');assert.equal(title.props['aria-label']??text(title),'Beta project');assert.equal(title.props['aria-hidden'],undefined);
 const pendingBar=nodes(tree).find(node=>node.props['data-project-page-bar']!==undefined);
 assert.equal(title.props.tabIndex,0);assert.equal(button(pendingBar,'Hide sidebar'),undefined);assert.equal(button(pendingBar,'Hide projects'),undefined);
 assert.equal(button(tree,'Show details').props.disabled,true);assert.equal(text(nodes(tree).find(node=>node.props['data-desktop-project-page-count']!==undefined)),'— / 9');
 assert.equal(nodes(tree).filter(node=>node.type==='density').length,0,'Pending public navigation does not recreate the removed density slider');
 button(one(tree,'aside'),'Hide projects').props.onClick();tree=h.render();assert.equal(one(tree,'aside').props.style.width,0);assert.equal(text(nodes(tree).find(node=>node.props['data-project-page-title']!==undefined)),'Beta project');
 button(nodes(tree).find(node=>node.props['data-project-page-bar']!==undefined),'Show projects').props.onClick();tree=h.render();
 assert.equal(one(tree,'aside').props.style.width,240);assert.equal(text(nodes(tree).find(node=>node.props['data-project-page-title']!==undefined)),'Beta project');
});

test('pending public WEB keeps one visible project-list toggle in its owning header across all sidebar states',()=>{
 for(const sidebarOpen of [false,true])for(const indexOpen of [false,true]){
  const h=fixture();h.state.project=null;h.state.categoryId='work';h.state.pendingProjectId='beta';h.state.loading=true;
  Object.assign(h.panels,{sidebarOpen,indexOpen});let tree=h.render();
  const bar=nodes(tree).find(node=>node.props['data-project-page-bar']!==undefined),index=one(tree,'aside');
  const visibleIndex=index.props.style.display==='none'?null:index;
  assert.equal(button(bar,'Show sidebar')!==undefined,!sidebarOpen);assert.equal(button(bar,'Hide sidebar'),undefined);
  assert.equal(button(bar,'Show projects')!==undefined,!indexOpen);assert.equal(button(bar,'Hide projects'),undefined);
  assert.equal(button(visibleIndex,'Hide projects')!==undefined,indexOpen);
  const projectToggle=indexOpen?button(visibleIndex,'Hide projects'):button(bar,'Show projects');
  projectToggle.props.onClick();tree=h.render();
  assert.deepEqual(h.calls.at(-1),['index',!indexOpen]);assert.equal(h.panels.indexOpen,!indexOpen);
  assert.equal(one(tree,'aside').props.style.display,indexOpen?'none':undefined);
  assert.equal(text(nodes(tree).find(node=>node.props['data-project-page-title']!==undefined)),'Beta project');
 }
});

test('pending public metadata cannot infer totals from unconfirmed files or borrow a hidden/other-portal/phone project',()=>{
 for(const pendingProjectId of ['beta','hidden','missing']){
  const h=fixture();h.beta.attachments=[{id:'unconfirmed',kind:'document',metadata:{pageCount:99}}];h.state.project=null;h.state.categoryId='work';h.state.pendingProjectId=pendingProjectId;h.state.loading=true;
  const tree=h.render();assert.equal(one(tree,'viewer'),undefined);assert.equal(nodes(tree).find(node=>node.props['data-desktop-project-page-count']!==undefined),undefined);
  assert.equal(text(nodes(tree).find(node=>node.props['data-project-page-title']!==undefined)),pendingProjectId==='beta'?'Beta project':'Project');
 }
 const phone=fixture('mobile',{overlay:true});phone.beta.pageCount=9;phone.state.project=null;phone.state.categoryId='work';phone.state.pendingProjectId='beta';phone.state.loading=true;
 const tree=phone.render();assert.equal(text(nodes(tree).find(node=>node.props['data-project-page-title']!==undefined)),'Project');assert.equal(nodes(tree).find(node=>node.props['data-desktop-project-page-count']!==undefined),undefined);
});

test('public context changes retain current reader state while selection changes reject stale PDF/density callbacks',()=>{
 const h=fixture(),old=one(h.render(),'viewer');old.props.onDocumentPageCountResolved('pdf',6);old.props.onPagesPerRowChange(5);
 h.panels.sidebarOpen=false;h.panels.indexOpen=false;h.panels.detailsOpen=true;let current=one(h.render(),'viewer');assert.equal(current.props.pageCount,6);assert.equal(current.props.pagesPerRow,5);
 h.state.project=h.beta;current=one(h.render(),'viewer');assert.equal(current.props.pageCount,null);assert.equal(current.props.pagesPerRow,2);
 old.props.onDocumentPageCountResolved('other-pdf',99);old.props.onPagesPerRowChange(9);assert.equal(one(h.render(),'viewer').props.pageCount,null);assert.equal(one(h.render(),'viewer').props.pagesPerRow,2);
 current.props.onDocumentPageCountResolved('other-pdf',4);assert.equal(one(h.render(),'viewer').props.pageCount,4);
});

test('a disabled provider preserves the legacy reader path, navigation, mobile toolbar and media props',()=>{
 for(const presentation of ['web','mobile']){
  const h=fixture(presentation,{enabled:false}),tree=h.render(),viewer=one(tree,'viewer');
  assert.equal(tree.props['data-public-project-workspace'],undefined);assert.equal(viewer.props.publicViewerLayout,false);assert.equal(viewer.props.desktopWorkspaceControls,undefined);
  assert.equal(h.modals.at(-1)[0],false);assert.equal(viewer.props.readOnlyShare,true);assert.equal(viewer.props.isOwner,false);
  if(presentation==='web')assert.ok(button(tree,'Back'));else{assert.equal(one(tree,'aside'),undefined);assert.ok(button(tree,'Go back'));}
 }
});
