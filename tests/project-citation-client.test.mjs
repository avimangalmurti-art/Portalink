import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { sourceModule } from './helpers/source-module.mjs';

const model=sourceModule('src/features/citations/model.ts');
const formats=sourceModule('src/features/citations/formats.ts',{'./model':model},{Date});
const origin='https://portalink.example';
const creator='10000000-0000-4000-8000-000000000001',project='20000000-0000-4000-8000-000000000001';
const item={id:`project:${project}`,kind:'project',number:null,attachmentId:null,storagePath:null,
  creatorId:creator,projectId:project,categoryId:'30000000-0000-4000-8000-000000000001',
  creator:'A. Creator',projectTitle:'Whole **work**',madeOn:'2026-10-01',citable:false,projectSummary:'Full description.\n\nAnother paragraph.'};
const nodes=n=>React.isValidElement(n)?[n,...React.Children.toArray(n.props.children).flatMap(nodes)]:[];
const text=n=>React.isValidElement(n)?React.Children.toArray(n.props.children).map(text).join(''):String(n??'');

test('project MLA, APA, plain and BibTeX cite the whole work through one stable canonical URL',()=>{
  for(const format of ['mla','apa','plain','bibtex']){
    const result=formats.formatCitation(item,origin,format);
    assert.match(result,/A\. Creator/);assert.match(result,/Whole work/);
    assert.ok(result.replaceAll('\\%','%').includes('/cite/project%3A'+project));
    assert.doesNotMatch(result,/Page|Image|\bnull\b|\bundefined\b|[?&](?:page|media|view)=/);
  }
  assert.match(formats.formatCitation(item,origin,'apa'),/\[Project\]/);
  assert.match(formats.formatCitation(item,origin,'mla'),/1 Oct 2026/);
  assert.doesNotMatch(model.bibCitation(item,origin),/note =/);
  assert.equal(model.citationUrl({...item,projectTitle:'Renamed',categoryId:'moved'},origin),model.citationUrl(item,origin));
  const json=model.citationJsonLd({...item,citable:true},origin);
  assert.equal(json.name,'Whole work');assert.equal(json.identifier,project);
  assert.equal(json.license,undefined);assert.equal(json.isPartOf,undefined);
  assert.equal(json.copyrightNotice,model.projectCitationRightsNotice);
  assert.equal(json.url,model.citationUrl(item,origin));
  assert.equal(model.citationItemLabel(item),'Project');
  assert.equal(model.citationItemDescription(item),'Project «Whole **work**»');
});

function service(client,sign=async()=>new Map()){
  const publicMedia={publicCoverUrl:path=>'/media/covers/'+path};
  const covers=sourceModule('src/services/supabase/coverThumbnailReads.ts',{'../../features/media/publicMediaUrl':publicMedia});
  return sourceModule('src/features/citations/service.ts',{
    '../../services/supabase/client':{requireSupabase:()=>client},
    '../../services/supabase/mediaUrlCache':{signedMediaUrls:sign},
    '../media/publicMediaUrl':publicMedia,'../../services/supabase/coverThumbnailReads':covers,
    '../../services/supabase/multipartMedia':{},
  });
}
const cover=(bucket='project-covers')=>({version:1,frameBaked:true,bucket,sourceAttachmentId:'chosen-cover',sourceKey:'a'.repeat(64),
  variants:[200,400,800].map(size=>({size,width:size,height:size,path:`${creator}/${project}/${'b'.repeat(64)}/${size}.webp`}))});
test('project lookup uses its guarded RPC; project resolution never invents an attachment or page read',async()=>{
  const calls=[];
  const api=service({rpc:async(name,args)=>{calls.push([name,args]);return {data:name==='resolve_public_project_id'?item.id:{...item,coverThumbnail:cover()},error:null};},from(){assert.fail('No first-file fallback for a project citation.');}},()=>assert.fail('Public cover uses the existing cover route.'));
  assert.equal(await api.resolveProjectId(project),item.id);
  const resolved=await api.resolveCitationItem(item.id,true);
  assert.equal(resolved.kind,'project');assert.equal(resolved.number,null);assert.equal(resolved.attachmentId,null);
  assert.equal(resolved.coverSourceUrl,'/media/covers/'+cover().variants[2].path);
  assert.equal(calls[0][0],'resolve_public_project_id');assert.equal(calls[0][1].p_project_id,project);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1])),['resolve_citation_item',{p_item_id:item.id,p_require_citable:false}]);
  const missing=service({rpc:async()=>({data:null,error:null})});
  assert.equal(await missing.resolveProjectId(project),null);assert.equal(await missing.resolveCitationItem(item.id),null);
  await assert.rejects(service({rpc:async()=>({data:null,error:{code:'failed'}})}).resolveProjectId(project),/could not be resolved/);
});
test('optional project-media covers keep their existing signing permission and failures do not erase attribution',async()=>{
  const calls=[];const api=service({rpc:async()=>({data:{...item,coverThumbnail:cover('project-media')},error:null})},async(bucket,paths)=>{calls.push([bucket,paths]);return new Map([[paths[0],'https://signed.example/cover']]);});
  assert.equal((await api.resolveCitationItem(item.id)).coverSourceUrl,'https://signed.example/cover');
  assert.equal(calls[0][0],'project-media');assert.equal(calls[0][1][0],cover().variants[2].path);
  const unavailable=service({rpc:async()=>({data:{...item,coverThumbnail:cover('project-media')},error:null})},async()=>{throw Error('Denied');});
  assert.equal((await unavailable.resolveCitationItem(item.id)).projectTitle,item.projectTitle);
  const invalid=cover();invalid.variants[0].path='another/project/cover.webp';
  const invalidApi=service({rpc:async()=>({data:{...item,coverThumbnail:invalid},error:null})},()=>assert.fail('An invalid cover cannot be signed.'));
  assert.equal((await invalidApi.resolveCitationItem(item.id)).coverSourceUrl,undefined);
});
test('anonymous project reads use the same guarded identity and validated cover bucket without selecting a page',async()=>{
  const publicMedia={publicCoverUrl:path=>'/media/covers/'+path};
  const covers=sourceModule('src/services/supabase/coverThumbnailReads.ts',{'../../features/media/publicMediaUrl':publicMedia});
  const load=fetcher=>{
    const exports={};const source=readFileSync('src/citation/publicRead.ts','utf8').replaceAll('import.meta.env','environment');
    vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
      exports,URL,environment:{VITE_SUPABASE_URL:'https://database.example',VITE_SUPABASE_PUBLISHABLE_KEY:'public-test-key'},fetch:fetcher,
      require:name=>name.endsWith('/coverThumbnailReads')?covers:name.endsWith('/publicMediaUrl')?publicMedia:{normalizePublicAppearance:value=>value},
    });return exports;
  };
  for(const bucket of ['project-covers','project-media']){
    const calls=[];const api=load(async(url,options)=>{calls.push([url,options]);return Response.json(url.includes('/rpc/')?{...item,coverThumbnail:cover(bucket)}:{signedURL:'/object/sign/project-media/cover.webp?token=test'});});
    const resolved=await api.readPublicCitation(item.id);
    assert.equal(resolved.kind,'project');assert.equal(resolved.number,null);
    assert.equal(calls[0][1].credentials,'omit');
    assert.deepEqual(JSON.parse(calls[0][1].body),{p_item_id:item.id,p_require_citable:false});
    assert.equal(calls.length,bucket==='project-covers'?1:2);
    assert.ok(resolved.coverSourceUrl);
  }
  let reads=0;
  assert.equal(await load(async()=>{reads++;return Response.json(null);}).readPublicCitation(item.id),null);
  assert.equal(reads,1,'An inaccessible project cannot trigger a cover or attachment read.');
});
test('project references reuse insert, duplicate and removal behavior without substituting a media target',async()=>{
  let inserted,removed;const api=service({from(table){assert.equal(table,'citations');return {
    insert(row){inserted=row;return {select:()=>({single:async()=>({data:{id:'reference',...row},error:null})})};},
    delete:()=>({eq:async(column,id)=>{removed=[column,id];return {error:null};}}),
  };}});
  const record=await api.citeItem(item,'destination','citing-profile');
  assert.equal(inserted.cited_item_id,item.id);assert.equal(record.cited_item_id,item.id);
  await api.removeCitation('reference');assert.deepEqual(removed,['id','reference']);
  const duplicate=service({from:()=>({insert:()=>({select:()=>({single:async()=>({error:{code:'23505'}})})})})});
  await assert.rejects(duplicate.citeItem(item,'destination','citing-profile'),/Already cited in this project/);
});
test('owner and bundled public Journey events label project references without a fabricated media locator',async()=>{
  let events;const calls=[];
  const {useJourneyCitations}=sourceModule('src/features/citations/useJourneyCitations.ts',{
    react:{useEffect:fn=>fn(),useState:()=>[[],value=>{events=value;}]},'./model':model,
    './service':{listCitations:async filter=>{calls.push(filter);return[{id:filter.outgoing?'outgoing':'incoming',cited_item_id:item.id,citing_project_id:'destination',created_at:'2026-10-02'}];},
      resolveCitationItem:async()=>({...item,coverSourceUrl:'/cover.webp'}),citationProject:async()=>({title:'Destination',creator:'Other creator',profileId:'other',categoryId:'portal',id:'destination'}),citingProjectPath:()=>'/share/other/c/portal/destination'},
  });
  useJourneyCitations({id:creator},true);
  for(let i=0;i<20;i++)await Promise.resolve();
  assert.equal(events.length,2);assert.equal(events.find(row=>row.id==='outgoing').href,model.citationPath(item.id));
  assert.equal(events.find(row=>row.id==='incoming').label,'Other creator cited «Whole **work**»');
  assert.equal(events.find(row=>row.id==='outgoing').label,'Cited Whole **work** in «Destination»');
  assert.ok(events.every(row=>row.thumbnail==='/cover.webp'&&!/null|Page|Image/.test(row.label)));
  calls.length=0;
  useJourneyCitations({id:creator,publicCitationEvents:[{id:'public',direction:'outgoing',item_id:item.id,label:'project',other_project_title:'Source',citing_project_title:'Destination',created_at:'2026-10-02'}]},false);
  assert.equal(calls.length,0);assert.equal(events[0].href,model.citationPath(item.id));assert.match(events[0].label,/project/);
});

test('public project preview opens the whole project, not a single-page renderer or citation editor',()=>{
  const {CitationProjectPreview}=sourceModule('src/citation/CitationProjectPreview.tsx',{
    react:React,'../components/text/FormattedText':{FormattedText:({text})=>React.createElement('div',null,text)},'../features/citations/model':model,
  });
  const html=renderToStaticMarkup(React.createElement(CitationProjectPreview,{item:{...item,coverSourceUrl:'/cover.webp'}}));
  assert.match(html,/Open project/);assert.ok(html.includes(model.citationProjectPath(item)));
  assert.match(html,/cover.webp/);assert.match(html,/Another paragraph/);assert.match(html,/A\. Creator/);
  assert.doesNotMatch(html,/Page|Image|pageNumber|textarea|editor|\?media|&amp;page/);
  const {default:PagePreview}=sourceModule('src/features/citations/CitationPagePreview.tsx',{
    react:React,'../../components/media/PdfPage':{PdfPage(){assert.fail('Project must never become a PDF page.');}},
  });
  assert.equal(renderToStaticMarkup(React.createElement(PagePreview,{item})), '');
});

const server=sourceModule('src/server/citation.ts',{'./unused':{},'../features/citations/model':model,'../features/citations/publicOrigin':{PUBLIC_ORIGIN:origin}},{URL,Request,Response,fetch,Date});
const config={supabaseUrl:'https://database.example',publishableKey:'public-test-key'};
const assets={fetch:async()=>new Response('<head><!--CITATION_HEAD--></head><body><!--CITATION_BODY--></body>')};
test('public project SSR and HEAD expose attribution without granting a whole-work license or leaking page state',async()=>{
  for(const citable of [true,false]){
    let args;const response=await server.handleCitation(new Request(origin+'/cite/'+encodeURIComponent(item.id)+'?page=3#fragment'),assets,config,async(_url,options)=>{args=JSON.parse(options.body);return Response.json({...item,citable,projectTitle:'Whole <safe> work'});});
    assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(args,{p_item_id:item.id,p_require_citable:false});
    const html=await response.text();assert.match(html,/Whole &lt;safe&gt; work/);assert.match(html,/Open project/);
    assert.ok(html.includes(`<link rel="canonical" href="${model.citationUrl(item,origin)}">`));
    assert.doesNotMatch(html,/rel="license"|citable-v1|Page [01]|Image [01]|\?page=|#fragment|<safe>/);
    const json=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
    assert.equal(json.license,undefined);assert.equal(json.copyrightNotice,model.projectCitationRightsNotice);
  }
  const head=await server.handleCitation(new Request(origin+'/cite/'+encodeURIComponent(item.id),{method:'HEAD'}),assets,config,async()=>Response.json(item));
  assert.equal(head.status,200);assert.equal(await head.text(),'');
});
test('project missing/private/network errors retain indistinguishable absence, no-store and safe retry behavior',async()=>{
  for(const name of ['private','unknown','hidden','blocked']){
    const response=await server.handleCitation(new Request(origin+'/cite/'+encodeURIComponent('project:'+name)),assets,config,async()=>Response.json(null));
    assert.equal(response.status,404);assert.match(await response.text(),/Page not found/);assert.equal(response.headers.get('cache-control'),'no-store');
  }
  const failed=await server.handleCitation(new Request(origin+'/cite/'+encodeURIComponent(item.id)),assets,config,async()=>new Response('',{status:503}));
  assert.equal(failed.status,503);assert.match(await failed.text(),/Connection unavailable/);
  assert.equal((await server.handleCitation(new Request(origin+'/cite/'+encodeURIComponent(item.id)),assets,config,async()=>Response.json(item))).status,200);
});

function sheet(sourceItem,authPatch={}){
  const slots=[],sessions=new Map(),calls=[];let cursor=0,dirty=true,tree,effects=[];
  const auth={isAuthenticated:true,viewerProfileId:'other-creator',phase:'authenticated',isInitializing:false,...authPatch,requestAuthenticatedDestination:(...args)=>calls.push(['sign-in',...args])};
  const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
  const react={...React,useRef(value){return slots[cursor++]??=( {current:value} );},useState(value){const i=cursor++;slots[i]??={value:typeof value==='function'?value():value};return[slots[i].value,next=>{const v=typeof next==='function'?next(slots[i].value):next;if(!Object.is(v,slots[i].value)){slots[i].value=v;dirty=true;}}];},useEffect(fn,deps){const i=cursor++;if(!same(slots[i]?.deps,deps)){const old=slots[i];slots[i]={deps};effects.push(()=>{old?.cleanup?.();slots[i].cleanup=fn();});}}};
  const {CiteSheet}=sourceModule('src/features/citations/CiteSheet.tsx',{
    react,'../../presentation/motion/useSheetMotion':{useSheetMotion:()=>({closing:false,close(){calls.push(['close']);}})},
    './publicOrigin':{PUBLIC_ORIGIN:origin},'../../contexts/AuthContext':{useAuth:()=>auth},'../../components/ui/ModalPortal':{ModalPortal:'portal'},
    '../../services/supabase/client':{requireSupabase:()=>({from:()=>({select:()=>({eq:()=>({order:async()=>({data:[{id:'destination',title:'Destination'}],error:null})})})})})},
    './model':model,'./service':{citeItem:async(value,id,profile)=>{calls.push(['cite',value.id,id,profile]);return{id:'saved-reference'};},citationNote:async(id,note)=>calls.push(['note',id,note])},
    './citations.css':{},'./formats':formats,'../../hooks/useModalFocus':{useModalFocus:(enabled,_ref,_dismiss,restore)=>{assert.equal(enabled,true);assert.equal(restore,true);}},
    'lucide-react':{},'../../components/ui/InterfaceIcon':{InterfaceIcon:'icon'},'../../presentation/usePresentation':{usePresentation:()=> 'web'},
  },{sessionStorage:{setItem:(k,v)=>sessions.set(k,v)}});
  const render=()=>{for(let i=0;dirty;i++){assert.ok(i<20);cursor=0;dirty=false;effects=[];tree=CiteSheet({item:sourceItem,onClose(){},onCited:()=>calls.push(['cited'])});effects.forEach(fn=>fn());}return tree;};
  return{calls,sessions,render,button(label){return nodes(render()).find(n=>n.type==='button'&&text(n)===label);},async flush(){for(let i=0;i<20;i++){await Promise.resolve();render();}}};
}
test('CiteSheet permits public project references without AI permission while preserving own, guest and legacy gates',async()=>{
  const h=sheet(item);assert.ok(h.button('Add reference to my project'));
  assert.match(text(h.render()),/Project · 2026-10-01/);assert.doesNotMatch(text(h.render()),/Image null|Page null/);
  h.button('Add reference to my project').props.onClick();await h.flush();
  h.button('Add to «Destination»').props.onClick();await h.flush();
  assert.deepEqual(h.calls.slice(0,2),[['cite',item.id,'destination','other-creator'],['cited']]);
  assert.match(text(h.render()),/Reference added to your project: Destination/);
  nodes(h.render()).find(n=>n.type==='input').props.onChange({target:{value:'A note'}});
  await h.button('Save note').props.onClick();await h.flush();assert.ok(h.calls.some(call=>call[0]==='note'&&call[2]==='A note'));
  assert.equal(sheet(item,{viewerProfileId:creator}).button('Add reference to my project'),undefined);
  assert.equal(sheet({...item,kind:'page',number:1,attachmentId:'file'}).button('Add reference to my project'),undefined);
  const guest=sheet(item,{isAuthenticated:false,viewerProfileId:null});guest.button('Sign in to add a reference to your project').props.onClick();
  assert.equal(guest.sessions.get('portalink:cite-intent'),item.id);
  assert.equal(guest.calls[0][1].path,model.citationPath(item.id)+'?cite=1');
});
