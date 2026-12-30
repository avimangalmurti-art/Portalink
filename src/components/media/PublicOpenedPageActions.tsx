import React from 'react';
import { SendIcon } from 'lucide-react';
import { usePublicProjectShare } from '../../features/sharing/usePublicProjectShare';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import './public-opened-page-actions.css';

/** Public pages expose only the same system share/copy lifecycle as public projects. */
export function PublicOpenedPageActions({ projectId, title, pageNumber, url }: {
  projectId: string; title: string; pageNumber: number; url: string;
}) {
  const valid = Boolean(projectId && url && Number.isSafeInteger(pageNumber) && pageNumber > 0);
  const { share, feedback } = usePublicProjectShare({ projectId, title, url, enabled: valid, linkLabel: 'Public page link' });
  if (!valid) return null;
  return <div data-public-opened-page-actions="" className="public-opened-page-actions" role="group" aria-label="Page actions">
    {feedback}
    <button type="button" data-public-page-share="" data-keep-color="" className="public-opened-page-share"
      aria-label={`Share page ${pageNumber}`} onClick={() => void share()}>
      <InterfaceIcon icon={SendIcon} size="sm" weight="regular" keepColor />
    </button>
  </div>;
}
