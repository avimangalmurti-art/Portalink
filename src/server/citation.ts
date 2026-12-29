import { PUBLIC_ORIGIN } from '../features/citations/publicOrigin';
import {citationJsonLd,citationLicense,citationProjectPath,citationUrl,projectCitationRightsNotice,plainCitation,type CitationItem} from '../features/citations/model';
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
async function citationError(request: Request, assets: {fetch(request: Request): Promise<Response>}, status: number, kind: 'not-found' | 'network') {
 const response=await assets.fetch(new Request(new URL('/cite',request.url),request));
 const html=(await response.text()).replace('<!--CITATION_HEAD-->',`<script>window.__PORTALINK_CITATION_ERROR__=${JSON.stringify(kind)}</script>`).replace('<!--CITATION_BODY-->',`<main><h1>${kind==='network'?'Connection unavailable':'Page not found'}</h1><p>${kind==='network'?'This page could not be loaded.':'This page may have been moved or removed.'}</p><a href="/">Go to Home</a></main>`);
 return new Response(request.method==='HEAD'?null:html,{status,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
}
export async function handleCitation(request:Request,assets:{fetch(request:Request):Promise<Response>},config:{supabaseUrl:string;publishableKey:string},fetcher:typeof fetch=fetch):Promise<Response>{
 const url=new URL(request.url),headers={'apikey':config.publishableKey,'authorization':`Bearer ${config.publishableKey}`,'content-type':'application/json'};
 let id:string;try{id=decodeURIComponent(url.pathname.slice(6));if(!id||id.length>2048)throw Error();}catch{return citationError(request,assets,404,'not-found');}
 try{
 const result=await fetcher(`${config.supabaseUrl}/rest/v1/rpc/resolve_citation_item`,{method:'POST',headers,body:JSON.stringify({p_item_id:id,p_require_citable:false})});
 if(!result.ok)return citationError(request,assets,503,'network');
 const item=await result.json() as CitationItem|null;if(!item)return citationError(request,assets,404,'not-found');
 const response=await assets.fetch(new Request(new URL('/cite',request.url),request));
 let html=await response.text();
 const license=citationLicense(PUBLIC_ORIGIN,item.citable),json=JSON.stringify(citationJsonLd(item,PUBLIC_ORIGIN)).replace(/</g,'\\u003c');
 const projectPath=citationProjectPath(item);
 const rights=item.kind==='project'?`<p>${escape(projectCitationRightsNotice)}</p>${projectPath?`<a href="${escape(projectPath)}">Open project</a>`:''}`:item.citable?'':'<p>View only. The creator has not permitted AI retrieval or reproduction.</p>';
 html=html.replace('<!--CITATION_HEAD-->',`${item.kind==='project'?`<link rel="canonical" href="${escape(citationUrl(item,PUBLIC_ORIGIN))}">`:`<link rel="license" href="${escape(license)}">`}<script type="application/ld+json">${json}</script>`).replace('<!--CITATION_BODY-->',`<main><h1>${escape(item.projectTitle)}</h1><blockquote>${escape(plainCitation(item,PUBLIC_ORIGIN))}</blockquote>${rights}</main>`);
 return new Response(request.method==='HEAD'?null:html,{status:200,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
 }catch{return citationError(request,assets,503,'network');}
}
export function citationLicenseResponse(path:string):Response|null{
 if(!['/licenses/citable-v1','/licenses/view-only-v1'].includes(path))return null;
 const text=path.endsWith('citable-v1')?"Portalink citable permission v1. Others' AI tools may retrieve and reproduce individual pages or images with the creator's name and a link to the original Portalink item. Permission applies only while the creator marks the project citable. No ownership transfer or permission to remove attribution.":'Portalink view-only terms v1. Public viewing is permitted. AI retrieval and reproduction permission is not granted by public visibility. Human attribution and citation do not grant reproduction rights.';
 return new Response(text,{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'public, max-age=3600'}});
}
