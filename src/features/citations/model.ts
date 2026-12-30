import { plainFormattedText } from '../../components/text/textFormatting';
type CitationItemFields = { id: string; projectId: string; creatorId: string; creator: string; projectTitle: string; madeOn: string; citable: boolean; storagePath: string | null; sourceUrl?: string; documentStoragePath?: string; documentSourceUrl?: string; coverSourceUrl?: string };
export type CitationItem = CitationItemFields & ({ kind: 'image' | 'page'; attachmentId: string; number: number } | { kind: 'project'; attachmentId: null; number: null; categoryId: string; projectSummary?: string; coverThumbnail?: unknown });
export type CitationRecord = { id: string; citing_project_id: string; cited_item_id: string; citing_creator_id: string; cited_creator_id: string; created_at: string; note: string | null; source: 'app' | 'external' };
export const citationPath = (id: string) => `/cite/${encodeURIComponent(id)}`;
export const citationUrl = (item: CitationItem, origin: string) => new URL(citationPath(item.id), origin).href;
export const citationItemLabel = (item: CitationItem) => item.kind === 'project' ? 'Project' : `${item.kind === 'page' ? 'Page' : 'Image'} ${item.number}`;
export const citationItemDescription = (item: CitationItem) => item.kind === 'project' ? `Project «${item.projectTitle}»` : `${citationItemLabel(item)} of ${item.projectTitle}`;
export const citationProjectPath = (item: CitationItem) => item.kind === 'project' && item.categoryId
  ? `/share/${encodeURIComponent(item.creatorId)}/c/${encodeURIComponent(item.categoryId)}/${encodeURIComponent(item.projectId)}` : null;
export const projectCitationRightsNotice = 'Citation provides attribution; it does not grant reproduction rights.';
export function plainCitation(item: CitationItem, origin: string) { return `${item.creator}. ${plainFormattedText(item.projectTitle)}. ${item.kind === 'project' ? '' : `${citationItemLabel(item)}. `}${item.madeOn}. Portalink. ${citationUrl(item, origin)}`; }
const bibEscape = (s: string) => s.replace(/\\/g, '\\textbackslash{}').replace(/[{}%&#_$]/g, c => `\\${c}`).replace(/[\r\n]/g, ' ');
export function bibCitation(item: CitationItem, origin: string) { return `@misc{portalink_${item.id.replace(/[^a-zA-Z0-9]/g, '_')},\n  author = {${bibEscape(item.creator)}},\n  title = {${bibEscape(plainFormattedText(item.projectTitle))}},\n  year = {${item.madeOn.slice(0,4)}},\n${item.kind === 'project' ? '' : `  note = {${citationItemLabel(item)}},\n`}  url = {${bibEscape(citationUrl(item,origin))}},\n  date = {${item.madeOn}}\n}`; }
export function citationLicense(origin: string, citable: boolean) { return new URL(citable ? '/licenses/citable-v1' : '/licenses/view-only-v1',origin).href; }
export function citationJsonLd(item: CitationItem, origin: string) {
 if(item.kind==='project')return { '@context':'https://schema.org', '@type':'CreativeWork', name:plainFormattedText(item.projectTitle), author:{'@type':'Person',name:item.creator}, dateCreated:item.madeOn, identifier:item.projectId, url:citationUrl(item,origin), copyrightNotice:projectCitationRightsNotice };
 return { '@context':'https://schema.org', '@type':'CreativeWork', name:`${item.projectTitle} — ${item.kind} ${item.number}`, author:{'@type':'Person',name:item.creator}, dateCreated:item.madeOn, license:citationLicense(origin,item.citable), url:citationUrl(item,origin), isPartOf:{'@type':'CreativeWork',name:plainFormattedText(item.projectTitle),identifier:item.projectId} };
}
