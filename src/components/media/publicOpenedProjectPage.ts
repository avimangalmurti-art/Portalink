import type { ProjectAttachment } from '../../types/domain';
import type { OpenedProjectPageTarget } from './openedProjectPageHistory';

/** Only pages belonging to the currently readable public project can open. */
export function publicOpenedPageTargetStatus(target: OpenedProjectPageTarget,
  attachments: readonly ProjectAttachment[], counts: Readonly<Record<string, number>> = {}): 'valid' | 'pending' | 'invalid' {
  if (!Number.isSafeInteger(target.page) || target.page < 1) return 'invalid';
  const file = attachments.find(item => item.id === target.attachmentId);
  if (!file) return 'invalid';
  if (file.kind === 'image') return target.page <= attachments.filter(item => item.kind === 'image').length ? 'valid' : 'invalid';
  if (file.kind !== 'document') return 'invalid';
  // Match DocumentAttachment's selected renderer. A partial preview manifest
  // cannot open slots outside its usable rows, even if old metadata counts more.
  const renderedTotal = file.metadata?.renderedPages?.filter(page => Boolean(page.sourceUrl)).length ?? 0;
  const total = renderedTotal || counts[file.id] || file.metadata?.pageCount || 0;
  if (!Number.isSafeInteger(total) || total < 1) return 'pending';
  return target.page <= total ? 'valid' : 'invalid';
}

/** Page sharing keeps the same anonymous project route and stable attachment identity. */
export function publicOpenedPageUrl(projectUrl: string, target: OpenedProjectPageTarget): string {
  const url = new URL(projectUrl);
  url.searchParams.set('media', target.attachmentId);
  url.searchParams.set('page', String(target.page));
  url.searchParams.set('view', 'page');
  return url.href;
}
