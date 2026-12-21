import { mediaKindFor } from './assetTypes';
import type { ProjectAttachment } from '../../types/domain';
import type { PreparedMedia } from '../../types/publishing';
import type { ProjectPresentationPlan } from '../../types/projectPresentation';

/** Local previews use the same attachment shape and roles as publication. */
export function preparedPreviewAttachments(items: PreparedMedia[], plan: ProjectPresentationPlan | null, originals: Readonly<Record<string, string>> = {}): ProjectAttachment[] {
  return items.map(item => ({
    id: item.id, kind: mediaKindFor(item.family, item.capability),
    fileName: item.fileName, displayName: item.displayTitle, extension: item.fileName.split('.').pop()?.toLowerCase() ?? '',
    mimeType: item.mimeType, sizeBytes: item.sizeBytes, typeLabel: item.typeLabel,
    sourceUrl: item.previewUrl ?? originals[item.id] ?? null, storagePath: null,
    status: item.processingState, isCover: item.isCover, order: item.order,
    metadata: { ...item.metadata, ...(plan ? { projectPresentation: plan } : {}) },
  }));
}
