import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {sourceModule} from './helpers/source-module.mjs';
import {projectPresentation} from './helpers/project-presentation.mjs';

const pageLayout=sourceModule('src/features/projects/pageLayout.ts');
const actions=sourceModule('src/presentation/mobile/contextActions.ts',{'lucide-react':new Proxy({},{get:(_,key)=>key})});
const commentPage=sourceModule('src/components/media/projectCommentPage.ts');
const history=sourceModule('src/components/media/openedProjectPageHistory.ts');
const publicPages=sourceModule('src/components/media/publicOpenedProjectPage.ts');
const nodes=value=>Array.isArray(value)?value.flatMap(nodes):React.isValidElement(value)?[value,...nodes(typeof value.props.children==='function'?value.props.children(value.props.onClose):value.props.children)]:[];
const prop=(tree,name)=>nodes(tree).find(node=>name in node.props);
const rendererProps=tree=>nodes(tree).flatMap(node=>node.type==='renderer'?[node.props]:node.props.renderer?[node.props.renderer]:[]);

function fixture({mobile=false,publicView=true,publicLayout=true,signedIn=false,search='',screenActive=true}={}){
 const slots=[],calls={grid:[],comments:[],pageComments:[],openedComments:[],engagement:[],citation:[],history:[],share:[],internalShares:[],mutations:[],memory:[],scroll:[]};
 let cursor=0,active=screenActive;
 const grid={columns:3,width:1200,requestedColumns:null,adoptOverview(){}};
 const share=()=>calls.share.push('clicked');
 const feedback={kind:'success',message:'Fictional share feedback'};
 const react={...React,useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return[slots[index],next=>{slots[index]=typeof next==='function'?next(slots[index]):next;}];},
  useRef(initial){return slots[cursor++]??={current:initial};},useMemo:make=>make(),useCallback:fn=>fn,useId:()=> 'public-grid-id',useEffect(){},useLayoutEffect(){}};
 const location={pathname:publicView?'/share/creator/c/current-portal/project':'/p/creator/c/current-portal/project',search,hash:'#page-3',origin:'https://fictional.test'};
 const dependencies={react,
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
 };
 const imports=new Proxy(dependencies,{has:()=>true,get:(target,key)=>key in target?target[key]:new Proxy({},{get:()=>()=>null})});
 const {ProjectMediaViewer}=sourceModule('src/components/media/ProjectMediaViewer.tsx',imports,{window:{location,history:{state:null},setTimeout(){return 1;},clearTimeout(){}},URL,URLSearchParams,document:{querySelector:selector=>selector==='.app-shell'?{}:null},requestAnimationFrame:()=>1,cancelAnimationFrame(){}});
 const defaults={projectId:'project',projectTitle:'Whole project title',creator:{id:'creator',name:'Fictional creator'},primaryPortalId:'primary portal',projectSummary:'Original public description',pageCount:null,
  readOnlyShare:publicView,publicViewerLayout:publicLayout,responseRailWidth:{width:304},singlePanel:null,isRailOpen:true,
  desktopWorkspaceControls:{sidebarOpen:true,projectsOpen:true,onSidebarToggle(){},onProjectsToggle(){}},
  mobileNavigation:mobile?{index:null,isIndexOpen:false,onOpenIndex(){},onCloseIndex(){},onBack(){}}:undefined,
  processing:{resolveState:()=> 'ready',resolveMessage:()=>'',canRetry:()=>false,retrying:[]},pagesPerRow:7,desktopMediaColumns:7,
  onPagesPerRowChange:value=>calls.mutations.push(['density',value]),onPagesPerRowCommit:value=>calls.mutations.push(['author',value]),onRailOpenChange(){},onClose(){}};
 return{calls,grid,feedback,defaults,setActive(value){active=value;},render(overrides={}){cursor=0;return ProjectMediaViewer({...defaults,...overrides});}};
}
const image=(id,order)=>({id,kind:'image',order,displayName:id,sourceUrl:`/${id}.png`});
const pdf=(rendered=false)=>({id:'pdf',kind:'document',order:1,displayName:'Report',sourceUrl:'/original.pdf',metadata:{pageCount:4,...rendered?{renderedPages:Array.from({length:4},(_,i)=>({withinDocumentIndex:i+1,sourceUrl:`/page-${i+1}.png`,width:600,height:900}))}:{}}});
const projects={images:[image('cover',0),image('image2',1),image('image3',2)],rendered:[pdf(true)],live:[pdf()],mixed:[image('cover',0),pdf(),image('last-image',2)]};

for(const mobile of [false,true])for(const [kind,attachments]of Object.entries(projects))test(`${mobile?'PHONE':'WEB'} public ${kind} pages use the shared grid without sliders or authoring writes`,()=>{
 const h=fixture({mobile}),original=JSON.stringify(attachments);let tree=h.render({attachments});
 assert.equal(h.calls.grid.at(-1).enabled,true);assert.equal(h.calls.grid.at(-1).projectId,'project');assert.equal(h.calls.grid.at(-1).active,true);
 assert.equal(prop(tree,'data-project-stage').props['data-in-app-page-grid'],'');
 assert.equal(prop(tree,'data-project-stage').props['data-desktop-page-density'],undefined);
 const renderers=rendererProps(tree);assert.ok(renderers.length>0);
 for(const renderer of renderers){assert.equal(renderer.inAppPageGrid,true);assert.equal(renderer.openedPageTitle,'Whole project title');assert.equal(renderer.showMediaInteractions,false);assert.equal(renderer.isOwner,false);assert.equal(renderer.memoryScope.startsWith('shared'),true);}
 const bar=nodes(tree).find(node=>node.type==='page-bar');assert.equal(bar.props.density,undefined);
 assert.ok(nodes(tree).filter(node=>node.type==='phone-counter').every(node=>node.props.density===undefined));
 h.grid.columns=2;tree=h.render({attachments});assert.equal(h.calls.grid.at(-1).enabled,true);
 assert.equal(JSON.stringify(attachments),original);assert.deepEqual(h.calls.mutations,[]);
});

for(const signedIn of [false,true])test(`public grid enables anonymous page history while comment/engagement/citation hooks stay disabled for ${signedIn?'signed-in visitors':'guests'}`,()=>{
 const h=fixture({signedIn}),tree=h.render({attachments:projects.mixed,isOwner:true,descriptionEditor:{open(){assert.fail('Public readers cannot author.');}}});
 for(const key of ['comments','pageComments','engagement','citation'])assert.ok(h.calls[key].length>0&&h.calls[key].every(id=>id===null),key);
 assert.ok(h.calls.openedComments.every(([id,target,enabled])=>id===null&&target===null&&enabled===false));
 assert.ok(h.calls.history.every(options=>options.enabled===true&&options.publicRoute===true));
 const controller=nodes(tree).find(node=>node.type==='opened-context').props.value;
 assert.equal(controller.audience,'public');assert.equal(controller.comments,undefined);assert.equal(controller.ownership,undefined);
 const pageAction=controller.renderActions(controller.target('last-image',1),6);
 assert.equal(pageAction.type,'public-page-actions');assert.equal(pageAction.props.pageNumber,6);
 const sharedUrl=new URL(pageAction.props.url);
 assert.equal(sharedUrl.pathname,'/share/creator/c/primary%20portal/project');
 assert.equal(sharedUrl.searchParams.get('media'),'last-image');assert.equal(sharedUrl.searchParams.get('page'),'2');assert.equal(sharedUrl.searchParams.get('view'),'page');
 assert.equal(nodes(tree).some(node=>node.type==='details-tabs'),false);
 assert.equal(nodes(tree).find(node=>node.type==='details-content').props.publicAbout,true);
 assert.deepEqual(h.calls.internalShares,[]);
});

test('public sharing stays whole-project scoped and feedback follows the public About leaf',()=>{
 const h=fixture({search:'?media=pdf&page=3&via=fictional&tracking=omit'}),tree=h.render({attachments:projects.mixed});
 const options=h.calls.share.find(value=>value&&typeof value==='object');
 assert.equal(options.enabled,true);assert.equal(options.url,'https://portalinknetworks.com/share/creator/c/primary%20portal/project');
 assert.equal(options.title,'Whole project title');
 const content=nodes(tree).find(node=>node.type==='details-content');assert.equal(content.props.shareFeedback,h.feedback);
 nodes(tree).find(node=>node.type==='header-actions').props.onShare();assert.equal(h.calls.share.at(-1),'clicked');assert.deepEqual(h.calls.internalShares,[]);
 h.setActive(false);h.render({attachments:projects.mixed});assert.equal(h.calls.share.at(-1).enabled,false);
});

test('private grids and legacy public readers preserve their explicit opt-in boundaries',()=>{
 for(const mobile of [false,true]){
  const privateView=fixture({mobile,publicView:false}),privateTree=privateView.render({attachments:projects.images});
  assert.equal(privateView.calls.grid.at(-1).enabled,true);assert.equal(rendererProps(privateTree)[0].openedPageTitle,'Whole project title');
  assert.equal(privateView.calls.share.at(-1).enabled,false);
  const legacy=fixture({mobile,publicLayout:false}),tree=legacy.render({attachments:projects.images});
  assert.equal(legacy.calls.grid.at(-1).enabled,false);assert.equal(rendererProps(tree)[0].inAppPageGrid,false);
  if(mobile)assert.ok(nodes(tree).some(node=>node.type==='phone-counter'&&node.props.density));
  else assert.ok(nodes(tree).find(node=>node.type==='page-bar').props.density);
  const linked=fixture({mobile,search:'?media=pdf&page=3&view=page'}),focused=linked.render({attachments:projects.live});
  assert.equal(linked.calls.grid.at(-1).enabled,true,'Opted-in public direct-page links retain the shared all-project grid beneath their opened frame');
  assert.equal(rendererProps(focused)[0].openedPageTitle,'Whole project title');
  assert.equal(rendererProps(focused)[0].singlePageNumber,undefined);
  assert.equal(linked.calls.history.at(-1).publicRoute,true);
  assert.equal(linked.calls.history.at(-1).validateTarget({attachmentId:'pdf',page:3}),'valid');
 }
});


for(const mobile of [false,true])test(`${mobile?'PHONE':'WEB'} public direct pages keep every ordered file and validate against current readable assets`,()=>{
 const h=fixture({mobile,search:'?media=pdf&page=3&view=page&comments=1&comment=private-only'});
 const tree=h.render({attachments:projects.mixed});
 assert.equal(h.calls.grid.at(-1).enabled,true);
 assert.equal(nodes(tree).filter(node=>node.type==='sequence-provider').length,1);
 assert.deepEqual(rendererProps(tree).map(renderer=>renderer.attachment.id),['cover','pdf','last-image']);
 const options=h.calls.history.at(-1);
 assert.equal(options.validateTarget({attachmentId:'pdf',page:5}),'invalid');
 assert.equal(options.validateTarget({attachmentId:'deleted',page:1}),'invalid');
 assert.equal(options.validateTarget({attachmentId:'cover',page:0}),'invalid');
 assert.equal(options.validateTarget({attachmentId:'pdf',page:3}),'valid');
 h.render({attachments:projects.mixed.filter(attachment=>attachment.id!=='pdf')});
 assert.equal(h.calls.history.at(-1).validateTarget({attachmentId:'pdf',page:3}),'invalid');
 assert.ok(h.calls.openedComments.every(([projectId,target,enabled])=>projectId===null&&target===null&&enabled===false));
 assert.deepEqual(h.calls.mutations,[]);
});

test('inactive public scenes disable opened-page history without enabling private lifecycle reads',()=>{
 const h=fixture(),tree=h.render({attachments:projects.images});
 assert.equal(h.calls.history.at(-1).active,true);
 h.setActive(false);h.render({attachments:projects.images});
 assert.equal(h.calls.history.at(-1).active,false);
 assert.ok(h.calls.comments.every(id=>id===null));assert.ok(h.calls.pageComments.every(id=>id===null));
 const publicController=nodes(tree).find(node=>node.type==='opened-context').props.value;
 assert.equal(publicController.comments,undefined);assert.equal(publicController.ownership,undefined);
});
