import type { Project } from '../../types/domain';
import { coverThumbnailSources } from './coverThumbnailSources';

export type ProjectAudioCover = Pick<Project, 'cover' | 'coverAlt' | 'coverKind' | 'coverThumbnail' | 'coverPageNumber' | 'attachments'>;

function legacyImageSource(source: string): boolean {
  if (/^data:image\//i.test(source)) return true;
  try {
    return /\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(new URL(source, 'https://portalink.invalid').pathname);
  } catch {
    return false;
  }
}

/** Use the creator's existing cover bitmap without loading an original video or PDF. */
export function projectAudioArtwork(project: ProjectAudioCover | undefined): { url: string; alt: string } | undefined {
  if (!project) return undefined;
  const thumbnail = coverThumbnailSources(project.coverThumbnail);
  if (thumbnail) return { url: thumbnail.src, alt: project.coverAlt };
  if (project.coverKind === 'video') return undefined;
  const source = project.cover?.trim();
  if (!source) return undefined;
  const attachment = project.attachments?.find(item => item.sourceUrl === source);
  if (project.coverKind === 'document') {
    const pageNumber = project.coverPageNumber ?? 1;
    const page = attachment?.kind === 'document' ? attachment.metadata?.renderedPages?.find(item =>
      item.attachmentId === attachment.id && item.withinDocumentIndex === pageNumber && item.sourceUrl,
    ) : undefined;
    return page?.sourceUrl ? { url: page.sourceUrl, alt: project.coverAlt } : undefined;
  }
  if (attachment && attachment.kind !== 'image') return undefined;
  // Typed image attachments include blob/signed originals. Legacy covers without
  // an attachment must name an image, rather than guessing from an unknown URL.
  if (!attachment && !legacyImageSource(source)) return undefined;
  return { url: source, alt: project.coverAlt };
}
