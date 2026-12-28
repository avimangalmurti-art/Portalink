import {ArrowLeftIcon,ChevronLeftIcon,SearchIcon} from 'lucide-react';
import {useNavigate} from 'react-router-dom';
import {MobileContextButton} from '../../presentation/mobile/MobileContextActions';
import {createPortal} from 'react-dom';
import {StudioEmptyState} from '../studio/StudioEmptyState';
import {LoadingSkeleton} from '../../components/ui/StateViews';
import {useMobileScreenActions} from '../../presentation/mobile/MobileContextActions';
import {contextActions} from '../../presentation/mobile/contextActions';
import React,{useEffect,useRef,useState} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {usePresentation} from '../../presentation/usePresentation';
import {ScreenBack} from '../../presentation/mobile/MobileBackNavigation';
import {InterfaceIcon} from '../../components/ui/InterfaceIcon';
import {StudioRow} from '../studio/StudioRow';
import {StudioActionSheet} from '../studio/StudioActionSheet';
import {citationProject,listCitations,removeCitation,resolveCitationItem} from '../citations/service';
import {citationPath,citationItemDescription,type CitationItem,type CitationRecord} from '../citations/model';
import {useReferences} from './useReferences';
import {referenceSource,referenceHref,type ExternalReference} from './model';
import {AddReferenceSheet} from './AddReferenceSheet';
import {ExportSheet} from './ExportSheet';
type Row={id:string;projectId:string;projectTitle:string;citation?:CitationRecord;item?:CitationItem|null;external?:ExternalReference;href?:string};
export function ReferencesTab({headerHost}:{headerHost?:HTMLElement|null}={}){
 const mobile=usePresentation()==='mobile';
 const {externalReferences,deleteExternalReference}=useReferences();
 const auth=useAuth(),profileId=auth.viewerProfileId,[rows,setRows]=useState<Row[]>([]),[phase,setPhase]=useState('loading'),[error,setError]=useState(''),[revision,setRevision]=useState(0),[editor,setEditor]=useState<ExternalReference|'new'|null>(null),[menu,setMenu]=useState<Row|null>(null),[exportProject,setExportProject]=useState<string|'all'|null>(null),[busy,setBusy]=useState('');
 const [query,setQuery]=useState(''),[selecting,setSelecting]=useState(false),[selected,setSelected]=useState<Set<string>>(new Set());
 const selectButton=useRef<HTMLButtonElement>(null),searchInput=useRef<HTMLInputElement>(null);
 const finishSelection=()=>{if(busy)return;setSelecting(false);setSelected(new Set());requestAnimationFrame(()=>{const target=selectButton.current;(target&&!target.disabled?target:searchInput.current)?.focus({preventScroll:true});});};
 useEffect(()=>{if(!profileId)return;let live=true;setRows([]);setEditor(null);setMenu(null);setExportProject(null);setPhase('loading');setError('');void (async()=>{const [citations,external]=await Promise.all([listCitations({outgoing:profileId}),externalReferences({profileId})]);const projects=new Map<string,Awaited<ReturnType<typeof citationProject>>>();await Promise.all([...new Set([...citations.map(row=>row.citing_project_id),...external.map(row=>row.project_id)])].map(async id=>projects.set(id,await citationProject(id))));const resolved=await Promise.all(citations.map(async citation=>{const item=await resolveCitationItem(citation.cited_item_id);return{id:citation.id,projectId:citation.citing_project_id,projectTitle:projects.get(citation.citing_project_id)?.title??'Project unavailable',citation,item,href:item?citationPath(item.id):undefined};}));const next=[...resolved,...external.map(row=>({id:row.id,projectId:row.project_id,projectTitle:projects.get(row.project_id)?.title??'Project unavailable',external:row,href:referenceHref(row)}))];if(live){setRows(next);setPhase('ready');}})().catch(caught=>{if(live){setError(caught.message);setPhase('error');}});return()=>{live=false;};},[profileId,revision,externalReferences]);
 async function remove(row:Row){if(busy||!profileId)return;setBusy(row.id);setError('');try{if(row.external)await deleteExternalReference(profileId,row.id);else await removeCitation(row.id);setRevision(value=>value+1);}catch(caught){setError(caught instanceof Error?caught.message:'Reference could not be removed.');}finally{setBusy('');}}
 const actions=(row:Row)=>[...(row.href?[{id:'open',label:'Open',onAction:()=>location.assign(row.href!)}]:[]),...(row.external?[{id:'edit-reference',label:'Edit reference',onAction:()=>setEditor(row.external!)}]:[]),{id:'export',label:'Export',onAction:()=>setExportProject(row.projectId)},{id:'remove',label:'Remove reference',destructive:true,disabled:Boolean(busy),onAction:()=>void remove(row)}];
 useMobileScreenActions(contextActions('studio',{signedIn:auth.isAuthenticated,owner:true},{title:'References',handlers:{select:rows.length?()=>setSelecting(true):undefined,export:profileId?()=>setExportProject('all'):undefined}}),20);
 const visible=rows.filter(row=>[row.projectTitle,row.external?.resolved.title,row.external?.resolved.authors?.join(' '),row.item?.creator,row.item?.projectTitle].filter(Boolean).join(' ').toLowerCase().includes(query.toLowerCase()));
 const grouped=[...new Set(visible.map(row=>row.projectId))].map(id=>visible.filter(row=>row.projectId===id));
 const navigate=useNavigate();
 const selectionControl=visible.length||selecting?<button data-ui-shape='action' data-control-size='md' ref={mobile?selectButton:undefined} type='button' className='studio-text-control' disabled={mobile?Boolean(busy):undefined} aria-label={selecting?'Exit selection':'Select items'} aria-pressed={selecting} onClick={()=>{if(mobile){if(busy)return;if(selecting){finishSelection();return;}}setSelecting(v=>!v);setSelected(new Set());}}>{selecting?'Done':'Select'}</button>:null;
 const search=<label data-ui-shape="field" className="studio-search"><span className="sr-only">Search references</span>{!mobile&&<InterfaceIcon icon={SearchIcon}/>}<input ref={mobile?searchInput:undefined} type="search" aria-label="Search references" placeholder="Search references" value={query} disabled={mobile?Boolean(busy):undefined} onChange={e=>setQuery(e.target.value)}/></label>;
 const controls=<div className='studio-bookmarks-navigation'><button data-ui-shape={headerHost?'icon':'action'} data-control-size={headerHost?'sm':undefined} type='button' className='studio-bookmarks-back' aria-label='Back from References' onClick={()=>navigate('/studio')}><InterfaceIcon icon={headerHost?ChevronLeftIcon:ArrowLeftIcon} mirroredInRtl/>{!headerHost&&<span>Back</span>}</button><div className='studio-bookmarks-controls'>{selectionControl}<div data-inline-screen-actions=""><MobileContextButton/></div></div></div>;
 const addReference=<div className="references-tab-heading"><button data-ui-shape="action" data-control-size="md" disabled={!profileId} onClick={()=>setEditor('new')}>Add reference</button></div>;
 return <section aria-label="References" className="references-tab mobile-studio" data-studio-selecting={mobile?String(selecting):undefined}>
  <ScreenBack action={mobile?()=>{if(selecting)finishSelection();else if(!busy)navigate('/studio');}:undefined}>{null}</ScreenBack>
  {!mobile&&<header className="studio-header">
   {headerHost?createPortal(controls,headerHost):controls}
   <div className="studio-heading"><h1 className="studio-title">References</h1></div>
   <div className="references-web-toolbar">{search}{addReference}</div>
  </header>}
  <div className="studio-content" data-studio-scroll="">
   {mobile&&<><div className="studio-inline-toolbar">{selecting&&<button data-ui-shape="icon" data-control-size="sm" type="button" className="studio-selection-back" aria-label="Back from selection" disabled={Boolean(busy)} onClick={finishSelection}><InterfaceIcon icon={ChevronLeftIcon} mirroredInRtl/></button>}{search}{selectionControl}</div>{addReference}</>}
   {phase==='loading'?<LoadingSkeleton kind='rows' label='Loading references…'/>:phase==='error'?<button data-ui-shape="action" data-control-size="md" onClick={()=>setRevision(value=>value+1)}>Try again</button>:!visible.length?(query?<p className='studio-empty-title'>No matching items</p>:<StudioEmptyState kind='references'/>):grouped.map(group=><section className="references-project-group" key={group[0].projectId}><h3>{group[0].projectTitle}</h3><ul>{group.map(row=><StudioRow key={row.id} id={row.id} title={row.external?row.external.resolved.title:row.item?.creator??'Reference unavailable'} secondary={row.external?[referenceSource(row.external.kind),row.external.resolved.authors?.join(', '),row.external.resolved.year,!row.external.resolved.verified?'Couldn’t verify':''].filter(Boolean).join(' · '):`${row.item?citationItemDescription(row.item):'Reference unavailable'} · Portalink`} date={(row.external?.created_at??row.citation?.created_at)?.slice(0,10)} selecting={selecting} selected={selected.has(row.id)} onSelect={()=>setSelected(current=>{const next=new Set(current);if(next.has(row.id))next.delete(row.id);else next.add(row.id);return next;})} onOpen={row.href?()=>location.assign(row.href!):()=>setMenu(row)} actions={actions(row)} onMenu={()=>setMenu(row)} pending={busy===row.id} leading={(row.item?.sourceUrl||(row.item?.kind==='project'?row.item.coverSourceUrl:undefined))?<img src={row.item?.sourceUrl||(row.item?.kind==='project'?row.item?.coverSourceUrl:undefined)} alt=""/>:undefined}/>)}</ul></section>)}
   {error&&<p role="alert">{error}</p>}
  </div>
  {menu&&<StudioActionSheet title="References" actions={actions(menu)} onClose={()=>setMenu(null)}/>}
  {editor&&profileId&&<AddReferenceSheet key={editor==='new'?'new':editor.id} profileId={profileId} initial={editor==='new'?undefined:editor} onClose={()=>setEditor(null)} onSaved={()=>setRevision(value=>value+1)}/>}
  {exportProject&&profileId&&<ExportSheet profileId={profileId} projectId={exportProject==='all'?undefined:exportProject} onClose={()=>setExportProject(null)}/>}
 </section>;
}
