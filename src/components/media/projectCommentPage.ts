import type { ProjectAttachment } from '../../types/domain';

export type CommentPageReference = { attachmentId: string; pageIndex: number; commentId?: string };
export type ResolvedCommentPage = { number: number | null; requestPage: number; source: string | null };

/** Saved attachment identity follows image reorder; an old ordinal never chooses another file. */
export function resolveCommentPage(reference: CommentPageReference, attachments: readonly ProjectAttachment[],
  counts: Readonly<Record<string, number>> = {}, ordered = false): ResolvedCommentPage | null {
  const attachment = attachments.find(item => item.id === reference.attachmentId);
  if (!attachment || !Number.isInteger(reference.pageIndex) || reference.pageIndex < 0) return null;
  const pages = ordered ? [...attachments].sort((a, b) => a.order - b.order) : attachments;
  if (attachment.kind === 'image') {
    const images = pages.filter(item => item.kind === 'image');
    const local = ordered ? 1 : images.indexOf(attachment) + 1;
    let number: number | null = local;
    if (ordered) {
      number = 1;
      for (const item of pages.slice(0, pages.indexOf(attachment))) {
        const count = item.kind === 'image' ? 1 : counts[item.id] || item.metadata?.pageCount || item.metadata?.renderedPages?.length || 0;
        if (!count) { number = null; break; }
        number += count;
      }
    }
    return { number, requestPage: local, source: attachment.sourceUrl };
  }
  if (attachment.kind !== 'document') return null;
  const local = reference.pageIndex + 1;
  const total = counts[attachment.id] || attachment.metadata?.pageCount || attachment.metadata?.renderedPages?.length;
  if (total && local > total) return null;
  let number: number | null = local;
  if (ordered) for (const item of pages.slice(0, pages.indexOf(attachment))) {
    const count = item.kind === 'image' ? 1 : counts[item.id] || item.metadata?.pageCount || item.metadata?.renderedPages?.length || 0;
    if (!count) { number = null; break; }
    number += count;
  }
  const rendered = attachment.metadata?.renderedPages?.find(page => page.withinDocumentIndex === local);
  return { number, requestPage: local, source: rendered?.sourceUrl ?? null };
}
