import type { ProjectAttachment } from '../../types/domain';
import { readProjectPresentation } from '../publishing/projectPresentation';

export function presentationSupportsPages(attachments: readonly ProjectAttachment[]): boolean {
  const plan = readProjectPresentation(attachments);
  return !plan || plan.type === 'reader' || plan.type === 'images';
}

/** Undefined deliberately leaves legacy page-count behavior untouched. */
export function projectPresentationPageCount(attachments: readonly ProjectAttachment[], resolvedCount: (id: string) => number = () => 0): number | null | undefined {
  const plan = readProjectPresentation(attachments);
  if (!plan) return undefined;
  if (plan.type !== 'reader' && plan.type !== 'images') return null;
  const role = plan.type === 'reader' ? 'page' : 'image';
  const pages = attachments.filter(file => file.metadata?.projectRole === role);
  if (!pages.length) return null;
  const counts = pages.map(file => file.kind === 'image' ? 1 : Math.max(file.metadata?.pageCount ?? 0, file.metadata?.renderedPages?.length ?? 0, resolvedCount(file.id)));
  return counts.every(count => Number.isFinite(count) && count > 0) ? counts.reduce((sum, count) => sum + count, 0) : null;
}
