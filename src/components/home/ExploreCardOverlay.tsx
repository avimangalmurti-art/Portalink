import React, { useLayoutEffect, useRef, useState } from 'react';
import { BookmarkIcon } from 'lucide-react';
import type { Project } from '../../types/domain';
import { useProjectEngagement } from '../../features/engagement/useProjectEngagement';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { exploreCardPreviewSource, fitExploreCardPreview } from './exploreCardPreview';
import './explore-card-overlay.css';

const countFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/** Explore keeps the artwork as its only project-opening target. */
export function ExploreCardOverlay({ project, active = true, showCount = true, minimumTextWidth = 120, measureText = true }: { project: Project; active?: boolean; showCount?: boolean; minimumTextWidth?: number; measureText?: boolean }) {
  const engagement = useProjectEngagement(active ? project.id : null);
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState('');
  const [attemptedProject, setAttemptedProject] = useState<string | null>(null);
  const saved = engagement.isEngaged('save');
  const count = engagement.count('save');
  const guest = engagement.canEngage === false;
  const failed = attemptedProject === project.id && engagement.failure?.kind === 'save';
  const resolveFailed = !guest && Boolean(engagement.resolveError);
  const busy = !guest && (engagement.isPending('save') || engagement.isResolving);
  const previewSource = exploreCardPreviewSource(project);

  useLayoutEffect(() => {
    // Home and catalogue cards keep their canonical Save control mounted while their
    // hidden description waits for the first mouse or keyboard interaction.
    if (!measureText) { setText(current => current === '' ? current : ''); return; }
    const row = rowRef.current;
    const measure = measureRef.current;
    const button = buttonRef.current;
    if (!row || !measure || !button) return;
    let disposed = false;
    const update = () => {
      if (disposed) return;
      const width = row.getBoundingClientRect().width - button.getBoundingClientRect().width - 12;
      measure.style.width = `${Math.max(0, width)}px`;
      const next = width < minimumTextWidth ? '' : fitExploreCardPreview(previewSource, project.title, candidate => {
        measure.textContent = candidate;
        return measure.scrollHeight <= 36 && measure.scrollWidth <= width + .5;
      });
      measure.textContent = '';
      setText(current => current === next ? current : next);
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(row);
    observer?.observe(button);
    void document.fonts?.ready.then(update);
    document.fonts?.addEventListener('loadingdone', update);
    return () => {
      disposed = true;
      observer?.disconnect();
      document.fonts?.removeEventListener('loadingdone', update);
    };
  }, [project.id, previewSource, project.title, count, minimumTextWidth, measureText]);

  return <div className="explore-card-overlay" data-keep-color="" data-explore-save-failed={failed || undefined}>
    <div ref={rowRef} className="explore-card-overlay-row" data-explore-countless={!showCount || undefined}>
      <span className="explore-card-preview" aria-hidden="true">{text}</span>
      <button ref={buttonRef} type="button" data-keep-color="" data-explore-save="" className="explore-card-save"
        aria-label={saved ? 'Remove from saved' : 'Save project'} aria-pressed={saved} aria-busy={busy || undefined} aria-disabled={busy || undefined}
        onClick={event => {
          event.preventDefault();
          event.stopPropagation();
          // The canonical store opens sign-in without a write or queued Save.
          // Guest entry must not wait for an engagement read to resolve.
          if (guest) {
            engagement.toggle('save');
            return;
          }
          if (busy) return;
          if (resolveFailed) {
            engagement.retryResolve();
            return;
          }
          setAttemptedProject(project.id);
          engagement.toggle('save');
        }}>
        <InterfaceIcon icon={BookmarkIcon} size="sm" weight="medium" keepColor fill={saved ? 'currentColor' : 'none'} />
        {showCount && count !== null && count > 0 && <span className="explore-card-save-count">{countFormat.format(count)}</span>}
      </button>
    </div>
    <span ref={measureRef} className="explore-card-preview explore-card-preview-measure" aria-hidden="true" />
    {(failed || resolveFailed) && <p role="status" className="explore-card-save-status">{resolveFailed ? 'Save unavailable. Try again.' : 'Couldn’t update saved project. Try again.'}</p>}
  </div>;
}
