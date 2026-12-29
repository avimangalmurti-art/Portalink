import React from 'react';
import { BookmarkIcon, PencilIcon, QuoteIcon, SendIcon } from 'lucide-react';
import type { ProjectEngagementLifecycle } from '../../features/engagement/useProjectEngagement';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import './project-details-actions.css';

/** The canonical lifecycle owns authentication, optimism, rollback and retry. */
export function ProjectDetailsActions({ engagement, onShare, onCite, citeOpen = false, owner = false,
  ownershipReady = true, onEdit, readOnly = false }: {
  engagement: ProjectEngagementLifecycle;
  onShare?: () => void;
  onCite?: (trigger: HTMLButtonElement) => void;
  citeOpen?: boolean;
  owner?: boolean;
  ownershipReady?: boolean;
  onEdit?: () => void;
  readOnly?: boolean;
}) {
  const saved = engagement.isEngaged('save');
  const busy = engagement.isPending('save') || engagement.isResolving;
  const saveLabel = saved ? 'Remove from saved' : 'Save project';

  return <div className="project-details-actions" role="group" aria-label="Project actions">
    {!readOnly && ownershipReady && (owner ? onEdit && <button type="button" className="project-details-action" data-keep-color=""
      title="Edit project" aria-label="Edit project" onClick={onEdit}>
      <InterfaceIcon icon={PencilIcon} size="sm" weight="regular" keepColor fill="none" stroke="currentColor" />
    </button> : <button type="button" className="project-details-action" data-keep-color=""
      title={saveLabel} aria-label={saveLabel} aria-pressed={saved}
      aria-busy={busy || undefined} aria-disabled={busy || undefined}
      onClick={() => {
        // Keep the focused button mounted and focusable during an optimistic write.
        if (busy) return;
        if (engagement.resolveError !== null) {
          engagement.retryResolve();
          return;
        }
        engagement.toggle('save');
      }}>
      <InterfaceIcon icon={BookmarkIcon} size="sm" weight="regular" keepColor
        fill={saved ? 'currentColor' : 'none'} stroke="currentColor" />
    </button>)}
    {onCite && <button type="button" className="project-details-action" data-keep-color=""
      title="Cite project" aria-label="Cite project" aria-haspopup="dialog" aria-expanded={citeOpen}
      onClick={event => onCite(event.currentTarget)}>
      <InterfaceIcon icon={QuoteIcon} size="sm" weight="regular" keepColor fill="none" stroke="currentColor" />
    </button>}
    {onShare && <button type="button" className="project-details-action" data-keep-color=""
      title="Share project" aria-label="Share project" onClick={onShare}>
      <InterfaceIcon icon={SendIcon} size="sm" weight="regular" keepColor fill="none" stroke="currentColor" />
    </button>}
  </div>;
}
