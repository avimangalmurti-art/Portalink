import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const nodes=tree=>React.isValidElement(tree)?[tree,...React.Children.toArray(tree.props.children).flatMap(nodes)]:[];
const one=(tree,type)=>nodes(tree).find(node=>node.type===type);
const typefaces=sourceModule('src/data/typefaces.ts');
const {CatalogueProjectGrid}=sourceModule('src/components/profile/CatalogueProjectGrid.tsx',{
  react:{...React,useEffect(){},useRef:current=>({current}),useState:initial=>[initial,()=>{}]},'./JustifiedImageWall':{JustifiedImageWall:'fixed-wall'},
  'react-dom':{flushSync:run=>run()},
  '../../presentation/usePresentation':{usePresentation:()=>'web'},
  '../../utils/pinchGesture':sourceModule('src/utils/pinchGesture.ts'),
  './catalogueGridGesture':{createCatalogueGridGesture(){assert.fail('Composition fixtures do not activate desktop gestures.');}},
  './ProjectPageBrowsingContext':{captureCatalogueDensityAnchor:()=>null,restoreCatalogueDensityAnchor:()=>()=>{}},
});

function fixture({presentation='web',viewerProfileId=null}={}) {
  const state={presentation,viewerProfileId,view:'portfolio',active:true};
  const profile={id:'creator',name:'Saved Creator',location:'Saved City',avatar:'/saved-avatar.webp',headline:'Saved description',projectGridColumns:5,categories:[{id:'portal',label:'Work'}],links:[{action:'bio',label:'Bio'}],socialLinks:{},projects:[{id:'project',categoryId:'portal',title:'Saved project',publishedAt:'2026-09-01T00:00:00Z'}]};
  const calls=[],slots=[],effects=[],scrollCalls=[];
  let cursor=0;
  const react={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},useRef(initial){const i=cursor++;return slots[i]??={current:initial};},useMemo:create=>create(),useEffect(){},useLayoutEffect(effect){effects.push(effect);}};
  const density={columns:5,setColumns:value=>calls.push(['density',value]),previewColumns:value=>calls.push(['preview',value])};
  const {VisitorProfileGrid}=sourceModule('src/visitor/VisitorProfileGrid.tsx',{
    react,'react-router-dom':{useSearchParams:()=>[new URLSearchParams(),()=>{}]},
    '../data/typefaces':typefaces,
    '../components/ui/StateViews':{LoadingSkeleton:'loading'},'../components/ui/DensitySeparator':{DensitySeparator:'legacy-slider'},
    '../features/employer/EmployerOverview':{EmployerOverview:'employer'},'../features/journey/JourneyToggle':{JourneyToggle:'tabs'},
    '../features/journey/useJourneySelection':{useJourneySelection:()=>({view:state.view,select:value=>{state.view=value;}})},
    '../components/profile/ProfileAvatar':{ProfileAvatar:'avatar'},'../components/profile/CatalogueProfileHeader':{CatalogueProfileHeader:'catalogue-header'},
    '../components/profile/CatalogueProfileLinks':{CatalogueProfileLinks:'catalogue-links'},
    '../components/profile/CatalogueProjectGrid':{CatalogueProjectGrid:'catalogue-grid'},
    '../components/profile/PlatformGrid':{PlatformGrid:'legacy-links'},'../components/profile/JustifiedImageWall':{JustifiedImageWall:'legacy-wall'},
    '../components/profile/ProjectPreviewCard':{ProjectPreviewCard:'card'},'../utils/projectPresentation':{getProjectAspectRatio:()=>1},
    '../components/profile/useCatalogueHeaderScroll': { useCatalogueHeaderScroll: options => {scrollCalls.push(options);return { prepareViewChange:()=>calls.push(['prepare-view']), onScrollToTop:()=>calls.push(['scroll-top']) };} },
    '../features/profile/profileLinks':{resolveProfileLinks:links=>links},'../features/profile/useProjectGridDensity':{useProjectGridDensity:(received,canSave,scope)=>{assert.equal(received,profile);assert.equal(canSave,false);assert.equal(scope,'public-catalogue');return density;}},
    '../app/routes':{buildPath:(_kind,params)=>'/share/'+params.profileId},'../contexts/AuthContext':{useAuth:()=>({viewerProfileId:state.viewerProfileId,user:null,isInitializing:false})},
    '../presentation/usePresentation':{usePresentation:()=>state.presentation},'../components/profile/mobileCatalogueScroll':{repairMobileCatalogueScroll:()=>false,observeMobileCatalogueScroll:()=>()=>{}},
    '../components/profile/profile-header.css':{},'../components/profile/MobileProfileHeaderDetails':{MobileProfileHeaderDetails:'mobile-details'},
    '../features/projects/projectPortals':sourceModule('src/features/projects/projectPortals.ts'),'./MobileCatalogueAppearance':{MobileCatalogueAppearance:'mobile-appearance'},'./mobile/shared-catalogue-header.css':{},
  });
  const appearance={theme:'dark',highContrast:true,reduceTranslucency:false,onThemeChange(){},onHighContrastChange(){},onReduceTranslucencyChange(){}};
  return{state,profile,calls,appearance,scrollCalls,render(extra={}){cursor=0;effects.length=0;const tree=VisitorProfileGrid({profile,categoryId:null,active:state.active,appearanceControls:appearance,onMessage:()=>calls.push(['message']),onOpen:(...args)=>calls.push(['open',...args]),...extra});tree.ref.current={inert:false};effects.forEach(effect=>effect());return tree;}};
}

test('shared WEB uses one saved-profile header and local viewer zoom starting at five with no extra controls',()=>{
  for(const viewerProfileId of [null,'creator','another']){
    const h=fixture({viewerProfileId});h.profile.projectGridColumns=13;
    const tree=h.render(),header=one(tree,'catalogue-header'),grid=one(tree,'catalogue-grid');
    assert.equal(header.props.profile,h.profile);assert.equal(header.props.actions,undefined);
    assert.equal(header.props.showTextTooltips,false);
    assert.equal(header.props.links.props.profileName,h.profile.name);
    assert.equal(header.props.links.props.profileAudio.editable,false);
    assert.equal(header.props.links.props.isSharedView,true);
    assert.equal(header.props.zoom,undefined);assert.equal(grid.props.zoom,undefined);
    const wall=one(CatalogueProjectGrid(grid.props),'fixed-wall');
    assert.equal(wall.props.columns,5);assert.equal(wall.props.fitColumns(13,1284),13);assert.equal(wall.props.allowZoom,false);
    assert.equal(grid.props.items[0].content.props.project,h.profile.projects[0]);
    assert.equal(grid.props.items[0].content.props.creator,h.profile);
    assert.equal(grid.props.items[0].content.props.metadataSecondary,'date');
    assert.equal(grid.props.items[0].content.props.cataloguePreview,true);
    assert.equal(grid.props.items[0].content.props.showSave,false);
    assert.equal(grid.props.items[0].content.props.showTextTooltips,false);
    assert.equal(grid.props.items[0].content.props.showEngagementMetrics,false);
    assert.equal(one(tree,'legacy-slider'),undefined);assert.equal(one(tree,'legacy-links'),undefined);assert.equal(one(tree,'legacy-wall'),undefined);
    assert.equal(nodes(tree).some(node=>node.props['aria-label']==='Profile options'),false);
    grid.props.items[0].content.props.onOpen();assert.deepEqual(h.calls.at(-1),['open','portal','project']);
    header.props.links.props.onOpenBio();const bio=nodes(h.render()).find(node=>node.props.profileId==='creator'&&node.props.canEdit===false);assert.ok(bio);
  }
});

test('saved profile edits are passed through without a copied public presentation record',()=>{
  const h=fixture();h.render();
  h.profile.name='Edited name';h.profile.location='Edited location';h.profile.avatar='/edited-avatar.webp';h.profile.projects[0].title='Edited project';h.profile.links.push({label:'Website',href:'https://example.com'});
  const tree=h.render(),header=one(tree,'catalogue-header'),grid=one(tree,'catalogue-grid');
  assert.equal(header.props.profile,h.profile);assert.equal(header.props.profile.name,'Edited name');assert.equal(header.props.profile.location,'Edited location');assert.equal(header.props.profile.avatar,'/edited-avatar.webp');
  assert.deepEqual(Array.from(header.props.links.props.links,link=>({...link})),h.profile.links.map(link=>link.action==='bio'?{...link,label:'About'}:link));
  assert.equal(h.profile.links[0].label,'Bio','Public wording never mutates the canonical platform label');
  assert.equal(grid.props.items[0].content.props.project.title,'Edited project');
  assert.equal(h.calls.filter(([type])=>type==='density'||type==='zoom').length,0,'Loading does not save a layout');
});

test('the saved profile banner and High Contrast remain view-only even for its owner',()=>{
  const h=fixture({viewerProfileId:'creator'});h.profile.bannerUrl='/existing-banner.webp';
  const header=one(h.render(),'catalogue-header');
  assert.equal(header.props.bannerSrc,'/existing-banner.webp');assert.equal(header.props.highContrast,true);
  assert.equal(header.props.onUpload,undefined);assert.equal(header.props.onEdit,undefined);assert.equal(header.props.actions,undefined);
  h.profile.bannerUrl='/replacement-banner.webp';
  h.profile.bannerPosition={x:0.25,y:0.7,zoom:1.8};
  assert.equal(one(h.render(),'catalogue-header').props.bannerSrc,'/replacement-banner.webp');
  assert.equal(one(h.render(),'catalogue-header').props.bannerPosition,h.profile.bannerPosition);
  h.profile.bannerUrl=null;
  assert.equal(one(h.render(),'catalogue-header').props.bannerSrc,undefined);
});

test('WEB-only shared redesign preserves MOBILE identity, links, density slider and wall',()=>{
  const h=fixture({presentation:'mobile'}),tree=h.render();
  assert.equal(one(tree,'catalogue-header'),undefined);assert.equal(one(tree,'catalogue-grid'),undefined);
  assert.ok(one(tree,'avatar'));assert.ok(one(tree,'legacy-slider'));assert.ok(one(tree,'legacy-wall'));assert.ok(one(tree,'legacy-links'));
  assert.equal(one(tree,'legacy-links').props.profileAudio.editable,false);
  assert.equal(tree.props['data-mobile-shared-header'],'');assert.equal(tree.props['data-catalogue-profile'],undefined);
  assert.equal(one(tree,'legacy-wall').props.items[0].content.props.cataloguePreview,false);
  assert.equal(one(tree,'legacy-wall').props.items[0].content.props.showSave,true);
  assert.equal(one(tree,'legacy-wall').props.items[0].content.props.showTextTooltips,true);
});

test('the WEB catalogue canvas uses the canonical app font while MOBILE and retained visibility stay unchanged',()=>{
  const h=fixture();
  const expected=typefaces.getTypefaceStack('default');
  let tree=h.render();
  assert.equal(tree.props.style['--app-font'],expected);
  assert.equal(tree.props.style.display,undefined);
  h.state.active=false;tree=h.render();
  assert.equal(tree.props.style['--app-font'],expected);
  assert.equal(tree.props.style.display,'none');assert.equal(tree.props.hidden,true);assert.equal(tree.ref.current.inert,true);
  h.state.presentation='mobile';tree=h.render();
  assert.equal(tree.props.style['--app-font'],undefined);
  assert.equal(tree.props.style.display,'none');assert.equal(tree.props.hidden,true);assert.equal(tree.ref.current.inert,true);
  h.state.active=true;tree=h.render();
  assert.equal(tree.props.style,undefined);assert.equal(tree.props.hidden,false);assert.equal(tree.ref.current.inert,false);
  h.state.presentation='web';tree=h.render();
  assert.equal(tree.props.style['--app-font'],expected);
});

test('public scroll header shares only the live WEB controller and preserves MOBILE/inactive readers',()=>{
  for(const presentation of ['web','mobile']) for(const active of [true,false]){
    const h=fixture({presentation});h.state.active=active;
    const tree=h.render(),controller=h.scrollCalls.at(-1);
    assert.equal(controller.enabled,presentation==='web'&&active);
    if(presentation==='web'){
      const header=one(tree,'catalogue-header');
      assert.equal(header.props.scrollRef,controller.headerRef);
      header.props.onScrollToTop();assert.deepEqual(h.calls.at(-1),['scroll-top']);
      header.props.navigation.props.onChange('journey');assert.ok(h.calls.some(call=>call[0]==='prepare-view'));
    }
  }
});
