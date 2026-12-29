import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircleIcon, Loader2Icon, PanelRightIcon, Trash2Icon } from 'lucide-react';
import type { OpenedPageCommentsLifecycle } from '../../features/media-interactions/useOpenedPageComments';
import { ProjectDetailsCommentRow, ProjectDetailsComposer } from '../comments/ProjectDetailsComments';
import { ConfirmationDialog } from '../ui/ConfirmationDialog';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { scrollProjectDetailsTo } from './projectDetailsLayout';
import './opened-page-comments-panel.css';

type Props = {
  pageNumber: number;
  lifecycle: OpenedPageCommentsLifecycle | null;
  viewer?: { name: string; avatar?: string };
  onSignIn: () => void;
  onClose: () => void;
  highlightCommentId?: string;
};

/** Presentation only: one viewer-owned controller keeps this page's exact read and draft. */
export function OpenedPageCommentsPanel({ pageNumber, lifecycle, viewer, onSignIn, onClose, highlightCommentId }: Props) {
  const panel = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const target = lifecycle?.target;
  const phase = lifecycle?.phase, items = lifecycle?.items, posted = lifecycle?.lastPosted;
  const hasMore = lifecycle?.hasMore, isLoadingMore = lifecycle?.isLoadingMore, loadError = lifecycle?.loadError, loadMore = lifecycle?.loadMore;
  const scope = target ? `${target.projectId}:${target.attachmentId}:${target.pageIndex}` : `loading:${pageNumber}`;
  const previousScope = useRef(scope);
  const observedPost = useRef({ scope, sequence: lifecycle?.lastPosted?.sequence ?? null });
  const handledHighlight = useRef<string | null>(null);
  const [highlight, setHighlight] = useState<{ scope: string; id: string } | null>(null);
  const [announcement, setAnnouncement] = useState<number | null>(null);
  if (observedPost.current.scope !== scope) observedPost.current = { scope, sequence: lifecycle?.lastPosted?.sequence ?? null };

  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    if (previousScope.current === scope) return;
    previousScope.current = scope;
    handledHighlight.current = null;
    setHighlight(null); setAnnouncement(null);
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [scope]);
  useLayoutEffect(() => {
    const container = scroll.current;
    if (!container || phase !== 'ready' || !posted || posted.sequence === observedPost.current.sequence) return;
    const row = Array.from(container.querySelectorAll<HTMLElement>('[data-comment-id]')).find(element => element.dataset.commentId === posted.commentId);
    if (!row) return;
    scrollProjectDetailsTo(container, row);
    observedPost.current.sequence = posted.sequence;
    setAnnouncement(posted.sequence);
  }, [phase, items, posted, scope]);
  useLayoutEffect(() => {
    const container = scroll.current;
    if (!highlightCommentId) { handledHighlight.current = null; setHighlight(null); return; }
    const request = `${scope}:${highlightCommentId}`;
    if (!container || phase !== 'ready' || handledHighlight.current === request) return;
    const row = Array.from(container.querySelectorAll<HTMLElement>('[data-comment-id]')).find(element => element.dataset.commentId === highlightCommentId);
    if (row) {
      scrollProjectDetailsTo(container, row);
      handledHighlight.current = request;
      setHighlight({ scope, id: highlightCommentId });
    } else if (hasMore && !isLoadingMore && !loadError) loadMore?.();
  }, [scope, highlightCommentId, phase, items, hasMore, isLoadingMore, loadError, loadMore]);
  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), 2200);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  const count = lifecycle?.totalCount;
  const hasCount = count !== null && count !== undefined && count > 0;
  const ready = lifecycle?.phase === 'ready';
  return <section ref={panel} id="opened-page-comments-panel" tabIndex={-1} data-opened-page-comments-panel="" className="opened-page-comments-panel" aria-labelledby={titleId}>
    <header data-opened-page-comments-header="" className="opened-page-comments-header">
      <h3 id={titleId}>Page {pageNumber}{hasCount && ' '}{hasCount &&
        <span className="opened-page-comments-count">{count} {count === 1 ? 'comment' : 'comments'}</span>}</h3>
      <button type="button" data-opened-page-comments-close="" data-ui-shape="icon" data-keep-color=""
        aria-label="Hide comments" title="Hide comments" onClick={onClose} className="opened-page-comments-close">
        <InterfaceIcon icon={PanelRightIcon} weight="medium" mirroredInRtl />
      </button>
    </header>
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement !== null && <span key={announcement}>Comment posted.</span>}</p>
    <div ref={scroll} data-opened-page-comments-scroll="" className="opened-page-comments-scroll" tabIndex={0} aria-label={`Comments on page ${pageNumber}`}>
      {(!lifecycle || lifecycle.phase === 'loading') && <p role="status" className="opened-page-comments-feedback"><InterfaceIcon icon={Loader2Icon} size="sm" />Loading comments…</p>}
      {lifecycle?.loadError && <p role="alert" className="opened-page-comments-feedback">
        <InterfaceIcon icon={AlertCircleIcon} size="sm" /><span>{ready ? 'More comments could not be loaded.' : 'Comments could not be loaded.'}{' '}
          <button type="button" onClick={ready && lifecycle.hasMore ? lifecycle.loadMore : lifecycle.reload}>Try again</button></span>
      </p>}
      {lifecycle && ready && <ul role="list" className="opened-page-comments-list">
        {lifecycle.items.length === 0 && !lifecycle.hasMore && !lifecycle.loadError &&
          <li className="project-details-comment-empty">No comments on this page yet.</li>}
        {lifecycle.items.map(comment => {
          const confirming = lifecycle.deletionRequestId === comment.id;
          const deleting = lifecycle.deletion?.commentId === comment.id ? lifecycle.deletion : null;
          return <li key={comment.id} data-opened-page-comment-highlight={highlight?.scope === scope && highlight.id === comment.id || undefined}>
            <ProjectDetailsCommentRow comment={{ id: comment.id, body: comment.body, createdAt: comment.createdAt,
              author: { name: comment.authorName, profileId: null, initials: comment.authorName.slice(0, 1), avatarUrl: comment.authorAvatarUrl ?? undefined } }}
              actions={comment.canDelete && !confirming && <button type="button" disabled={lifecycle.deletion?.isDeleting}
                onClick={() => lifecycle.requestDelete(comment.id)}><InterfaceIcon icon={Trash2Icon} size="xs" />Delete</button>}>
              {confirming && <ConfirmationDialog title="Delete this comment?" description="This page comment will be permanently removed."
                confirmLabel="Delete comment" variant="destructive" pending={deleting?.isDeleting} pendingLabel="Deleting…" error={deleting?.error}
                onCancel={lifecycle.cancelDelete} onConfirm={lifecycle.confirmDelete} />}
            </ProjectDetailsCommentRow>
          </li>;
        })}
      </ul>}
      {lifecycle?.hasMore && <button type="button" className="opened-page-comments-more" disabled={lifecycle.isLoadingMore}
        onClick={lifecycle.loadMore}>{lifecycle.isLoadingMore ? 'Loading…' : 'Load more comments'}</button>}
    </div>
    {lifecycle && <div data-opened-page-comments-composer="" className="opened-page-comments-composer">
      <ProjectDetailsComposer unified comments={lifecycle} projectTitle={`page ${pageNumber}`} placeholder={`Comment on page ${pageNumber}`}
        submitDisabled={lifecycle.isPostingAny} viewer={viewer} onSignIn={onSignIn} />
    </div>}
  </section>;
}
