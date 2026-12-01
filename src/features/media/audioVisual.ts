import type { ProjectAttachment } from '../../types/domain';
import { videoSources } from './videoPlayback';

/** Only the creator's selected video cover can accompany this project's audio. */
export function getAudioVisual(attachments: ProjectAttachment[] | undefined): ProjectAttachment | undefined {
  if (!attachments?.some(attachment => attachment.kind === 'audio')) return undefined;
  const covers = attachments.filter(attachment => attachment.kind === 'video' && attachment.isCover === true);
  const visual = covers.length === 1 ? covers[0] : undefined;
  return visual && videoSources(visual).some(source => source.trim().length > 0) ? visual : undefined;
}
