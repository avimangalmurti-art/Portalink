import { sourceModule } from './helpers/source-module.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
const actionMap = sourceModule('src/presentation/mobile/contextActions.ts', { 'lucide-react': new Proxy({}, { get: (_, key) => key }) });
const gridDensity = sourceModule('src/utils/projectGridDensity.ts');
const exploreSearch = sourceModule('src/components/home/exploreProjectSearch.ts');

function nodes(node) {
  if (!React.isValidElement(node)) return [];
  return [node, ...React.Children.toArray(node.props.children).flatMap(nodes)];
}

function harness(presentation = 'mobile', props = {}) {
  const slots = []; let cursor = 0;
  let screenActive = true;
  let layoutEffects = []; let effects = []; let actions=null; let refreshGesture=null; let readiness=null; let refreshMotion=null;
  const feedArguments = [], feedOptions = [], navigation = [], densityWrites = [];
  let reloads = 0;
  let remoteSearchError = null, searchRetries = 0;
  let worldVisits = 0;
  let userSearchVisits = 0;
  const scrollingElement = { scrollTop: 0 };
  const scrollMemory = new Map();
  const density = { columns: 5, setColumns(value) { densityWrites.push(value); density.columns = value; }, saveError: null };
  const ownerProfile = { profile: { id: 'owner', projectGridColumns: 5 }, status: 'ready' };
  const auth = { viewerProfileId: 'owner', isAuthenticated: true, user: { id: 'account' }, loginSession: {} };
  let pageReads = 0;
  const feed = { status: 'success', featured: null, projects: [{ project: { id: 'first' }, creator:{id:'owner'} }, { project: { id: 'second' }, creator:{id:'other'} }], isEmpty: false,
    isRefreshing: false, refreshError: null, nextCursor: null, isLoadingMore: false, loadMoreError: null,
    loadMore() { pageReads++; feed.isLoadingMore=true; feed.loadMoreError=null; }, retry() { reloads++; } };
  const react = { ...React, useCallback: fn => fn, useMemo: fn => fn(), useEffect(effect) { effects.push(effect); }, useLayoutEffect(effect) { layoutEffects.push(effect); },
    useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
    useState(value) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = value;
      return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
    },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/home/HomeFeed.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { exports, URLSearchParams, window: { sessionStorage: { getItem: key => scrollMemory.get(key), setItem: (key, value) => scrollMemory.set(key, value) }, addEventListener() {}, removeEventListener() {}, scrollTo() {} }, require(name) {
    if (name === 'react') return react;
    if (name.endsWith('/contextActions')) return actionMap;
    if (name.endsWith('/useProjectReach')) return { useProjectReach() {} };
    if (name === 'react-router-dom') return { useNavigate: () => (...args) => navigation.push(args), useLocation: () => ({ pathname: props.locationId ? `/portalink/${props.locationId}` : '/', search: props.search ?? '', hash: '' }) };
    if (name.endsWith('/app/routes')) return { buildPath: (kind, ids) => kind === 'home' ? '/' : kind === 'portalSearch' ? '/portal-search' : kind === 'profile' ? '/p/' + ids.profileId : '/p/' + ids.profileId + '/c/' + ids.categoryId + '/' + ids.projectId };
    if (name.endsWith('/MobileContextActions')) return { MobileContextButton: 'context-button', useMobileScreenActions(model) { actions=model; } };
    if (name.endsWith('/useHomePullRefresh')) return {useHomePullRefresh:(_ref,enabled,_busy,refresh)=>{refreshGesture=enabled?refresh:null;return '';}};
    if (name.endsWith('/useHomeRefreshMotion')) return {useHomeRefreshMotion:options=>{refreshMotion=options;return {contentRef:{current:null},indicatorRef:{current:null},onPull(){}};}};
    if (name.endsWith('/useHomeStartupReadiness')) return {useHomeStartupReadiness:options=>{readiness=options;}};
    if (name.endsWith('/useMobileFeedRecovery')) return { useMobileFeedRecovery: () => () => {} };
    if (name.endsWith('/useMobileFeedResume')) return { useMobileFeedResume: () => ({ restoring: false, handled: false }) };
    if (name.endsWith('/usePresentation')) return { usePresentation: () => presentation };
    if (name.endsWith('/MobileBackNavigation')) return { useMobileScreenActive: () => screenActive };
    if (name.endsWith('/AuthContext')) return { useAuth: () => auth };
    if (name.endsWith('/exploreProjectSearch')) return exploreSearch;
    if (name.endsWith('/useExploreProjectSearch')) return { useExploreProjectSearch: (projects, query, enabled) => ({ projects: remoteSearchError ? [] : enabled && query ? projects.filter(view => exploreSearch.matchesExploreProject(view, query)) : projects, pending: false, error: remoteSearchError, retry() { searchRetries++; remoteSearchError = null; } }) };
    if (name.endsWith('/useProjectManagement')) return { useProjectManagement: () => ({ editor: { projectId: null, close() {} }, deletion: { projectId: null, cancel() {} } }) };
    if (name.endsWith('/useProfileGridLayout')) return { useProfileGridLayout: () => ({ ...ownerProfile, layout: ownerProfile.profile }) };
    if (name.endsWith('/useProjectGridDensity')) return { useProjectGridDensity: () => density };
    if (name.endsWith('/useFeed')) return { useFeed(locationId, options) {
      feedArguments.push(locationId);
      feedOptions.push(options);
      return feed;
    } };
    if (name.endsWith('/projectPresentation')) return { getProjectAspectRatio: () => 1, resolveFeedSpan: () => 1 };
    if (name.endsWith('/projectGridDensity')) return gridDensity;
    return new Proxy({}, { get: (_, key) => key });
  }, document:{scrollingElement},requestAnimationFrame:callback=>{callback();return 1;},cancelAnimationFrame(){} });
  const render = () => {
    cursor = 0; layoutEffects = []; effects = [];
    return exports.HomeFeed({ isSidebarCollapsed: true, showSearchPlaceholder: true, onExploreWorld() { worldVisits++; }, onSearchUsers() { userSearchVisits++; }, onOpenProject() {}, onOpenCreator() { throw new Error("Account search must not open the viewer profile"); }, ...props });
  };
  return { navigation, feedArguments, feedOptions, feed, auth, density, densityWrites, ownerProfile, scrollingElement, scrollMemory, setRemoteSearchError(value){remoteSearchError=value;}, get searchRetries(){return searchRetries;}, setActive(value){screenActive=value;}, setPresentation(value){presentation=value;}, get readiness(){return readiness;}, get refreshMotion(){return refreshMotion;}, get actions(){return actions;}, pull(){refreshGesture?.();}, get reloads() { return reloads; }, get pageReads() { return pageReads; }, flushEffects(){effects.forEach(effect=>effect());}, get worldVisits() { return worldVisits; }, get userSearchVisits() { return userSearchVisits; }, render,
    restoreScroll(){const tree=render();nodes(tree).find(node=>typeof node.props.onScroll==='function').ref.current={scrollTop:0};layoutEffects.slice(0,3).forEach(effect=>effect());},
    measureLocation(width) {
      const scroller = nodes(render()).find(node => typeof node.props.onScroll === 'function');
      scroller.ref.current = { querySelector: () => ({ clientWidth: width }) };
      layoutEffects[0]();
    },
  };
}

test('opening the active installed Home resets its saved scroll and refreshes a warm feed once', () => {
  for (const refresh of [false, true]) {
    let completions = 0;
    const props = { installedHomeOpening: { refresh, complete() { completions += 1; props.installedHomeOpening = null; } } };
    const h = harness('mobile', props);
    h.scrollingElement.scrollTop = 900;
    h.scrollMemory.set('portalink.feedScroll.home', '900');
    h.setActive(false);
    h.restoreScroll();
    assert.equal(completions, 0, 'A retained Home layer cannot consume the opening');
    assert.equal(h.feedOptions.at(-1).revalidateOnOpen, undefined);
    h.setActive(true);
    h.restoreScroll();
    assert.equal(h.feedOptions.at(-1).revalidateOnOpen, refresh);
    assert.equal(h.scrollingElement.scrollTop, 0);
    assert.equal(h.scrollMemory.get('portalink.feedScroll.home'), '0');
    h.restoreScroll();
    assert.equal(completions, 1);
    assert.equal(h.feedOptions.at(-1).revalidateOnOpen, undefined);
  }
});

test('MOBILE Explore keeps the complete Profile density range without a fit restriction',()=>{
 for(const presentation of ['mobile']){const h=harness(presentation);const grid=()=>nodes(h.render()).find(n=>n.type===('JustifiedImageWall'));assert.equal(grid().props.columns,5);
 for(const count of [...Array.from({length:13},(_,index)=>index+1),5]){grid().props.onColumnsChange(count);assert.equal(grid().props.columns,count);assert.equal(grid().props.fitColumns,undefined);}
 h.ownerProfile.status='loading';assert.equal(grid().props.columns,5);const profile=h.ownerProfile.profile;h.ownerProfile.profile=null;assert.equal(grid(),undefined);h.ownerProfile.profile=profile;assert.equal(grid().props.columns,5);
 }
});

test('WEB Explore fixes five projects per row without layout controls or changing saved preferences', () => {
 const h=harness('web');
 for(const saved of [3,5,8,13]) {
  h.density.columns=saved;
  const tree=h.render(), grid=nodes(tree).find(n=>n.type==='JustifiedImageWall');
  assert.equal(grid.props.columns,5);
  assert.equal(grid.props.onColumnsChange,undefined);
  assert.equal(grid.props.allowLayoutControls,false);
  assert.equal(grid.props.allowZoom,false);
  assert.equal(grid.props.fitColumns,undefined);
  assert.equal(nodes(tree).some(n=>n.type==='DensitySeparator'),false);
  assert.equal(h.density.columns,saved,'A fixed desktop presentation does not overwrite the saved Home preference');
 }
 assert.deepEqual(h.densityWrites,[]);
});

const exploreInput = h => nodes(h.render()).find(node => node.type === 'input' && node.props['aria-label'] === 'Search Explore projects');
const searchFor = (h, value) => exploreInput(h).props.onChange({target:{value}});
const visibleKeys = h => Array.from(nodes(h.render()).find(node => node.type === 'JustifiedImageWall')?.props.items ?? [], item => item.key);
const noSearchResults = h => nodes(h.render()).some(node => node.type === 'EmptyState' && node.props.title === 'No matching projects');

test('Explore matches canonical titles, descriptions, creators and tags with case-insensitive terms', () => {
 const view={project:{title:'Wet Paint',summary:'A study of city textures',tags:['Typography']},creator:{name:'Avi Mangalmurti'}};
 for(const query of [' PAINT ','CITY','Avi','typography','wet AVI']) assert.equal(exploreSearch.matchesExploreProject(view,query),true,query);
 for(const query of ['other','paint missing']) assert.equal(exploreSearch.matchesExploreProject(view,query),false,query);
 assert.equal(exploreSearch.matchesExploreProject({project:{},creator:{}},'anything'),false);
 assert.equal(exploreSearch.matchesExploreProject(view,'   '),true);
});

test('desktop Explore filters its actual cards and restores all cards on clear', () => {
 const h=harness('web'); h.feed.projects[0].project.title='Wet Paint'; h.feed.projects[1].project.title='Ocean';
 searchFor(h,'paint'); assert.deepEqual(visibleKeys(h),['first']);
 const grid=nodes(h.render()).find(node=>node.type==='JustifiedImageWall');
 assert.equal(grid.props.columns,5); assert.equal(grid.props.items[0].content.props.view,h.feed.projects[0]);
 searchFor(h,'missing'); assert.equal(noSearchResults(h),true);
 searchFor(h,''); assert.deepEqual(visibleKeys(h),['first','second']); assert.equal(noSearchResults(h),false);
 assert.deepEqual(h.densityWrites,[]);
});

test('Explore finds a later-page project and waits for cursor exhaustion before declaring no matches', () => {
 const h=harness('web'); h.feed.nextCursor={id:'page-2'}; searchFor(h,'horizon');
 h.render(); h.flushEffects(); assert.equal(h.pageReads,1); assert.equal(noSearchResults(h),false);
 h.render(); h.flushEffects(); assert.equal(h.pageReads,1,'Do not overlap an in-flight page');
 h.feed.projects.push({project:{id:'later',title:'Hidden horizon'},creator:{id:'other'}}); h.feed.isLoadingMore=false; h.feed.nextCursor=null;
 assert.deepEqual(visibleKeys(h),['later']); assert.equal(noSearchResults(h),false);
 h.render(); h.flushEffects(); assert.equal(h.pageReads,1);
 searchFor(h,'missing'); assert.equal(noSearchResults(h),true);
});

test('clearing during pagination stops subsequent automatic reads and restores the loaded feed', () => {
 const h=harness('web'); h.feed.nextCursor={id:'page-2'}; searchFor(h,'horizon'); h.render(); h.flushEffects();
 searchFor(h,''); h.feed.isLoadingMore=false; h.feed.nextCursor={id:'page-3'}; h.render(); h.flushEffects();
 assert.equal(h.pageReads,1); assert.deepEqual(visibleKeys(h),['first','second']);
 assert.ok(nodes(h.render()).some(node=>node.type==='button'&&node.props.children==='Load more'));
});

test('search pagination failures pause automatic reads, offer retry and never claim complete no-results', () => {
 const h=harness('web'); h.feed.nextCursor={id:'page-2'}; searchFor(h,'horizon');
 h.feed.loadMoreError='Page unavailable'; h.render(); h.flushEffects(); assert.equal(h.pageReads,0); assert.equal(noSearchResults(h),false);
 nodes(h.render()).find(node=>node.type==='button'&&node.props.children==='Retry loading more').props.onClick();
 assert.equal(h.pageReads,1); assert.equal(h.feed.loadMoreError,null);
 h.feed.isLoadingMore=false; h.feed.refreshError='Refresh unavailable'; h.render(); h.flushEffects(); assert.equal(h.pageReads,1); assert.equal(noSearchResults(h),false);
 h.feed.refreshError=null; h.feed.isRefreshing=true; h.render(); h.flushEffects(); assert.equal(h.pageReads,1);
});

test('server matching failure has its own retry and cannot declare no-results or resume pagination', () => {
 const h=harness('web'); h.feed.nextCursor={id:'page-2'}; searchFor(h,'horizon'); h.setRemoteSearchError('Search unavailable');
 h.render(); h.flushEffects(); assert.equal(h.pageReads,0); assert.equal(noSearchResults(h),false);
 const retry=nodes(h.render()).find(node=>node.type==='button'&&node.props.children==='Try again');
 assert.ok(retry); retry.props.onClick(); assert.equal(h.searchRetries,1); assert.equal(h.pageReads,0);
 h.render(); h.flushEffects(); assert.equal(h.pageReads,1);
});

test('Explore query cannot carry across account or login-session changes', () => {
 const h=harness('web'); searchFor(h,'private query'); assert.equal(exploreInput(h).props.value,'private query');
 h.auth.loginSession={}; assert.equal(exploreInput(h).props.value,''); assert.deepEqual(visibleKeys(h),['first','second']);
 searchFor(h,'another query'); h.auth.user={id:'another-account'}; assert.equal(exploreInput(h).props.value,'');
 h.feed.nextCursor={id:'page-2'}; h.render(); h.flushEffects(); assert.equal(h.pageReads,0);
});

test('mobile and City retain their original controls and never start Explore search pagination', () => {
 for(const [presentation,props] of [['mobile',{}],['mobile',{locationId:'city'}],['web',{locationId:'city'}]]) {
  const h=harness(presentation,props); h.feed.nextCursor={id:'page-2'}; h.render(); h.flushEffects();
  assert.equal(exploreInput(h),undefined); assert.equal(h.pageReads,0);
 }
 const h=harness('web'); searchFor(h,'query'); h.setPresentation('mobile'); h.render(); h.flushEffects();
 assert.equal(exploreInput(h),undefined); assert.deepEqual(visibleKeys(h),['first','second']);
 h.setPresentation('web'); assert.equal(exploreInput(h).props.value,'');
});

test('startup Home prioritizes visible artwork progressively and preserves essential readiness and terminal retry',()=>{
  for(const presentation of ['mobile','web']){
    const h=harness(presentation,{startupPending:true,startupAttempt:3,onStartupReady(){}});
    let tree=h.render();assert.equal(h.readiness.enabled,true);assert.equal(h.readiness.attempt,3);assert.equal(h.readiness.settled,false);
    assert.equal(h.readiness.waitForArtwork,false,'Optional artwork loads progressively on both presentations.');
    assert.equal(h.feedOptions.at(-1).preserveSnapshotAcrossRevision,true);
    let grid=nodes(tree).find(node=>node.type===('JustifiedImageWall'));
    assert.equal(grid.props.items[0].content.props.priority,false,'Visibility priority waits for the saved scroll position.');
    h.restoreScroll();tree=h.render();grid=nodes(tree).find(node=>node.type===('JustifiedImageWall'));
    assert.equal(grid.props.items[0].content.props.priority,'viewport');
    assert.equal(h.readiness.settled,true,'Both presentations release usable core content independently of weekly Reads.');
    const note=nodes(tree).find(node=>node.type==='WeeklyReadNote');
    assert.equal(note.props.startupPending,true);assert.equal(note.props.startupAttempt,3,'Reads retains the current startup retry context.');
    h.render();assert.equal(h.readiness.settled,true,'The optional note cannot hold usable core content.');
    h.ownerProfile.profile=null;h.ownerProfile.status='error';h.feed.status='loading';h.feed.projects=[];
    tree=h.render();assert.equal(h.readiness.terminalError,true);
    assert.equal(nodes(tree).some(node=>node.type==='ErrorState'),true);
    assert.equal(nodes(tree).some(node=>node.type==='LoadingState'),false);
  }
  const city=harness('mobile',{startupPending:true,locationId:'city'});city.render();assert.equal(city.readiness.enabled,false);
  const desktopCity=harness('web',{locationId:'city'});desktopCity.render();
  assert.equal(desktopCity.feedOptions.at(-1).preserveSnapshotAcrossRevision,false);
  const later=harness('mobile');later.render();assert.equal(later.readiness.enabled,false);
});

test('desktop Home keeps showing projects and lets the viewer retry a failed refresh', () => {
  const h=harness('web');h.feed.refreshError='Could not refresh Home.';
  const tree=nodes(h.render());
  assert.deepEqual(Array.from(tree.find(node=>node.type==='JustifiedImageWall').props.items,item=>item.key),['first','second']);
  tree.find(node=>node.type==='button' && node.props.children==='Retry Home refresh').props.onClick();
  assert.equal(h.reloads,1);
});
test('Explore retains three discovery buttons without an Actions trigger or sheet registration',()=>{const h=harness();const tree=h.render();assert.equal(nodes(tree).some(n=>n.type==='header'),true);assert.equal(nodes(tree).some(n=>n.props['data-inline-screen-actions']===''||n.type==='context-button'),false);for(const label of ['Open globe search','Search accounts','Home'])assert.ok(nodes(tree).some(n=>n.props['aria-label']===label));nodes(tree).find(n=>n.props['aria-label']==='Search accounts').props.onClick();nodes(tree).find(n=>n.props['aria-label']==='Open globe search').props.onClick();assert.equal(h.userSearchVisits,1);assert.equal(h.worldVisits,1);assert.equal(h.actions,null);assert.ok(nodes(tree).find(n=>n.props['data-home-grid']===''));});
test('the shell suppresses Home action fallback while preserving other screens and WEB',()=>{
 const source=ts.createSourceFile('App.tsx',readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let gate;
 function visit(node){if(ts.isConditionalExpression(node)&&node.whenTrue.kind===ts.SyntaxKind.NullKeyword&&ts.isJsxSelfClosingElement(node.whenFalse)&&node.whenFalse.tagName.getText(source)==='MobileScreenActions')gate=node.condition;ts.forEachChild(node,visit);}visit(source);assert.ok(gate);
 const home={presentation:'mobile',route:{kind:'home'},isOwnerMode:true,isSearchOpen:false,isMessagesOpen:false,isMobileStudioOpen:false,activeProjectId:null};
 const suppressed=changes=>vm.runInNewContext(gate.getText(source),{...home,...changes});
 assert.equal(suppressed({}),true);
 for(const overlay of [{isSearchOpen:true},{isMessagesOpen:true},{isMobileStudioOpen:true},{activeProjectId:'project'},{route:{kind:'profile'}},{route:{kind:'settings'}},{presentation:'web'}])assert.equal(suppressed(overlay),false);
 assert.equal(suppressed({route:{kind:'profile'},isOwnerMode:false}),true,'Another creator profile must not receive shell fallback actions');
});
test('city keeps measured responsive density and deliberate local choices without receiving the Home fit', () => {
  for (const [presentation, samples] of [
    ['mobile', [[240, 2], [390, 2], [430, 2], [458, 3], [600, 3]]],
    ['web', [[390, 3], [700, 4], [850, 5], [1000, 6], [1300, 7], [1600, 8]]],
  ]) {
    const h = harness(presentation, { locationId: 'city' });
    const grid = () => nodes(h.render()).find(node => node.type === 'JustifiedImageWall');
    for (const [width, expected] of samples) {
      h.measureLocation(width);
      assert.equal(grid().props.columns, expected, `${presentation}: city adapts to its measured content width`);
      assert.equal(grid().props.fitColumns, undefined);
    }
    grid().props.onColumnsChange(13); h.measureLocation(390);
    assert.equal(grid().props.columns, 13, 'Resize cannot replace a deliberate city density');
    assert.deepEqual(h.densityWrites, []); assert.equal(h.density.columns, 5, 'A city choice cannot write the Home preference');
    const fresh = harness(presentation, { locationId: 'different-city' });
    fresh.measureLocation(390);
    assert.equal(nodes(fresh.render()).find(node => node.type === 'JustifiedImageWall').props.columns, presentation === 'mobile' ? 2 : 3, 'Fresh city views keep their independent responsive baseline');
  }
});

test('MOBILE and WEB city choices remain separate across presentation changes without persisting Home density', () => {
  const h = harness('mobile', { locationId: 'city' });
  const grid = () => nodes(h.render()).find(node => node.type === 'JustifiedImageWall');
  h.measureLocation(390); grid().props.onColumnsChange(4.4);
  assert.equal(grid().props.columns, 4);
  h.setPresentation('web'); h.measureLocation(1600);
  assert.equal(grid().props.columns, 8, 'WEB uses its adaptive baseline, not the MOBILE local selection');
  grid().props.onColumnsChange(6.6); assert.equal(grid().props.columns, 7);
  h.setPresentation('mobile'); h.measureLocation(390);
  assert.equal(grid().props.columns, 4, 'Returning to MOBILE restores only its own local selection');
  h.setPresentation('web'); h.measureLocation(390);
  assert.equal(grid().props.columns, 7, 'WEB preserves its local choice through narrower widths');
  assert.deepEqual(h.densityWrites, []); assert.equal(h.density.columns, 5);
});

test('MOBILE city slider precedes the projects and shares normalized local density with pinch without Home writes',()=>{
 const h=harness('mobile',{locationId:'city-a'}),all=()=>nodes(h.render());
 const control=()=>all().find(node=>node.type==='DensitySeparator'&&node.props.label==='City projects per row');
 const wall=()=>all().find(node=>node.type==='JustifiedImageWall');
 let tree=h.render(),content=nodes(tree).find(node=>'data-feed-scroll-content' in node.props),children=React.Children.toArray(content.props.children);
 assert.equal(children[0].props['data-city-project-density'],'');assert.equal(children[1].type,'section');
 assert.equal(control().props.columns,3,'Before measurement the existing city default is three.');
 assert.equal(wall().props.showDensityControl,false,'The city wall cannot add a second slider.');
 const initialControl=control();assert.equal(initialControl.props.onChange,initialControl.props.onPreview,'A preview and commit update only city-local state.');
 h.measureLocation(390);assert.equal(control().props.columns,2);assert.equal(wall().props.columns,2);
 control().props.onPreview(5.6);assert.equal(control().props.columns,6);assert.equal(wall().props.columns,6);
 control().props.onChange(14);assert.equal(wall().props.columns,13);
 control().props.onChange(0);assert.equal(wall().props.columns,1);
 wall().props.onColumnsChange(4.4);assert.equal(control().props.columns,4);
 h.measureLocation(600);assert.equal(wall().props.columns,4,'Measurement cannot replace a deliberate city choice.');
 assert.deepEqual(h.densityWrites,[]);assert.equal(h.density.columns,5);
 const fresh=harness('mobile',{locationId:'city-b'});assert.equal(nodes(fresh.render()).find(node=>node.props.label==='City projects per row').props.columns,3,'A fresh city view retains its own responsive baseline.');
 fresh.measureLocation(390);assert.equal(nodes(fresh.render()).find(node=>node.props.label==='City projects per row').props.columns,2);
});

test('city loading follows its MOBILE slider while WEB keeps its adaptive grid and no additional city control',()=>{
 const h=harness('mobile',{locationId:'city'});h.feed.status='loading';h.feed.projects=[];
 const all=()=>nodes(h.render()),control=()=>all().find(node=>node.props.label==='City projects per row');
 assert.equal(all().find(node=>node.type==='LoadingState').props.columns,3);
 h.measureLocation(390);assert.equal(all().find(node=>node.type==='LoadingState').props.columns,2);
 control().props.onPreview(7.8);assert.equal(all().find(node=>node.type==='LoadingState').props.columns,8);
 h.feed.status='success';h.feed.projects=[{project:{id:'loaded'},creator:{id:'other'}}];
 assert.equal(all().find(node=>node.type==='JustifiedImageWall').props.columns,8);assert.deepEqual(h.densityWrites,[]);
 const web=harness('web',{locationId:'city'}),webNodes=nodes(web.render());
 assert.equal(webNodes.some(node=>'data-city-project-density' in node.props||node.props.label==='City projects per row'),false);
 const grid=webNodes.find(node=>node.type==='JustifiedImageWall');assert.equal(grid.props.columns,3);assert.equal(typeof grid.props.onColumnsChange,'function');grid.props.onColumnsChange(6);assert.deepEqual(web.densityWrites,[]);assert.equal(web.density.columns,5);
 const home=nodes(harness('mobile').render());assert.equal(home.some(node=>'data-city-project-density' in node.props),false);
 assert.equal(home.find(node=>node.type==='JustifiedImageWall').props.showDensityControl,undefined,'Home wall behavior is unchanged.');
});
test('empty Explore feed retains its three top buttons without an Actions sheet',()=>{const h=harness();h.feed.isEmpty=true;h.feed.projects=[];const tree=h.render();assert.equal(nodes(tree).some(n=>n.type==='header'),true);assert.equal(nodes(tree).filter(n=>n.props.className==='mobile-home-header-button').length,3);assert.equal(h.actions,null);});
test('refresh gesture retains cards and its fixed spinner while announcing only real refresh state',()=>{
  const h=harness();let tree=h.render();
  const indicator=nodes(tree).find(n=>'data-home-pull-feedback' in n.props);
  assert.ok(indicator);assert.equal(indicator.type,'span');assert.equal(indicator.props['aria-hidden'],'true');
  assert.equal(indicator.props.role,undefined);assert.equal(indicator.props['data-active'],undefined);
  h.pull();assert.equal(h.reloads,1,'A qualifying pull requests content immediately');
  h.feed.isRefreshing=true;tree=h.render();
  const refreshingIndicator=nodes(tree).find(n=>'data-home-pull-feedback' in n.props);
  assert.equal(refreshingIndicator.type,indicator.type);assert.equal(refreshingIndicator.key,indicator.key);assert.equal(refreshingIndicator.props.className,indicator.props.className);
  assert.equal(refreshingIndicator.props['data-active'],'true');
  assert.ok(nodes(tree).some(n=>n.props.className==='premium-media-loading-mark' && n.props['aria-hidden']==='true'));
  h.pull();assert.equal(h.reloads,1);
  assert.deepEqual(Array.from(nodes(tree).find(n=>n.type==='JustifiedImageWall').props.items,i=>i.key),['first','second']);
  const status=nodes(tree).find(n=>n.props.role==='status');
  assert.equal(status.props.children,'Refreshing Home content.');assert.equal(status.props.className,'sr-only','Refresh feedback cannot add a visible text row');
  assert.equal(h.refreshMotion.enabled,true);assert.equal(h.refreshMotion.refreshing,true);
  h.feed.isRefreshing=false;tree=h.render();
  const complete=nodes(tree).find(n=>n.props.role==='status');
  assert.equal(complete.props.children,'Home content refreshed.');assert.equal(complete.props.className,'sr-only');
  assert.equal(h.refreshMotion.refreshing,false,'Completion reaches motion immediately, without waiting for a spring');
  for(const other of [harness('web'),harness('mobile',{locationId:'city'})]){
    other.render();other.pull();assert.equal(other.reloads,0);assert.equal(other.refreshMotion.enabled,false);
  }
});

test('a failed Home refresh exposes its real error immediately, preserves cards and permits a fresh explicit retry',()=>{
  const h=harness();h.render();h.pull();h.feed.isRefreshing=true;h.render();
  h.feed.isRefreshing=false;h.feed.refreshError='Could not refresh Home. Please try again.';
  const tree=h.render(),status=nodes(tree).find(n=>n.props.role==='status');
  assert.equal(status.props.children,h.feed.refreshError);assert.notEqual(status.props.className,'sr-only');
  assert.equal(h.refreshMotion.refreshing,false,'A failure releases the held spinner independently of return animation');
  assert.deepEqual(Array.from(nodes(tree).find(n=>n.type==='JustifiedImageWall').props.items,i=>i.key),['first','second']);
  h.pull();assert.equal(h.reloads,2,'A failed request leaves the existing pull retry available');
});

test('obsolete guest view parameters cannot select a preview or bypass signed-in Home readiness',()=>{
 for(const mode of ['mobile','web'])for(const search of ['?guest=home','?guest=profile','?guest=world','?guest=search&q=Portal']){
  const h=harness(mode,{search,startupPending:true}),tree=h.render(),all=nodes(tree);
  assert.equal(tree.type,'div');assert.equal(all.some(node=>node.type==='GuestHomePreview'||'data-guest-home' in node.props),false);
  const grid=all.find(node=>node.type===('JustifiedImageWall'));
  assert.deepEqual(Array.from(grid.props.items,item=>item.key),['first','second']);
  assert.equal(h.readiness.projectCount,2);assert.equal(h.readiness.settled,false);
  assert.equal(tree.props.onViewChange,undefined);assert.equal(tree.props.onQueryChange,undefined);
  assert.deepEqual(h.navigation,[],'Rendering the account feed cannot generate a guest destination.');
 }
});
test('Explore omits the duplicate portal-search shortcut while preserving its three destinations and WEB layout',()=>{
 const h=harness();const button=label=>nodes(h.render()).find(n=>n.type==='button'&&n.props['aria-label']===label);
 assert.equal(button('Reload Home content'),undefined);
 button('Open globe search').props.onClick();button('Search accounts').props.onClick();
 assert.equal(button('Search public portals'),undefined);
 button('Home').props.onClick();assert.deepEqual(h.navigation,[['/']]);
 assert.equal(h.reloads,0);assert.equal(h.actions,null);
 assert.equal(nodes(h.render()).filter(node=>node.props.className==='mobile-home-header-button').length,3);
 assert.equal(nodes(h.render()).some(node=>node.type==='ExploreCategories'),false,'The entry cannot open the unavailable category preview');
 h.setActive(false);h.render();h.pull();assert.equal(h.reloads,0,'Outgoing Home cannot refresh behind the portal directory');
 h.setActive(true);h.render();h.pull();assert.equal(h.reloads,1,'Returning to Explore retains its pull-refresh behavior');
 assert.equal(h.worldVisits,1);assert.equal(h.userSearchVisits,1);
 const web=harness('web');assert.equal(nodes(web.render()).some(node=>node.props['aria-label']==='Search public portals'),false);assert.deepEqual(web.navigation,[]);
});

test('mobile Home separator controls existing grid density without adding a WEB control',()=>{
 const h=harness();const slider=()=>nodes(h.render()).find(n=>n.props.label==='Home content per row');assert.ok(slider());
 slider().props.onChange(7);assert.equal(slider().props.columns,7);assert.equal(nodes(h.render()).find(n=>n.type==='JustifiedImageWall').props.columns,7);
 assert.equal(nodes(harness('web').render()).some(n=>n.props.label==='Home content per row'),false);
});
