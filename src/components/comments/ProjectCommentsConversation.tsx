import React, { useEffect, useState } from 'react';
import type { ProjectCommentsLifecycle } from '../../features/comments/useProjectComments';
import { useProjectPageComments, type ProjectPageComment } from '../../features/media-interactions/useProjectPageComments';
import { useProjectPageCommentDeletion } from '../../features/media-interactions/useProjectPageCommentDeletion';
import { ProjectDetailsCommentRow, ProjectDetailsThread } from './ProjectDetailsComments';
import { PageThumbnail } from '../media/MobilePageThumbnails';
import type { PdfDocument } from '../media/PdfPage';
import type { CommentPageReference, ResolvedCommentPage } from '../media/projectCommentPage';
import { ConfirmationDialog } from '../ui/ConfirmationDialog';
import './project-comments-conversation.css';

export function ProjectCommentsConversation({ projectId, projectTitle, comments, pages, resolvePage, onOpenPage, documentFor }: {
  projectId: string; projectTitle: string; comments: ProjectCommentsLifecycle;
  pages: ReturnType<typeof useProjectPageComments>;
  resolvePage: (reference: CommentPageReference) => ResolvedCommentPage | null;
  onOpenPage: (reference: CommentPageReference) => void;
  documentFor: (attachmentId: string) => PdfDocument | null;
}) {
  const deletion = useProjectPageCommentDeletion(projectId);
  const [confirming, setConfirming] = useState<ProjectPageComment | null>(null);
  useEffect(() => { setConfirming(null); }, [projectId]);
  const confirmation = confirming?.projectId === projectId ? confirming : null;
  const entries = pages.items.map(comment => {
    const page = resolvePage(comment);
    const label = page ? page.number === null ? 'On this page' : `On page ${page.number}` : 'Page unavailable';
    const tag = page ? <button type="button" className="project-comment-page-tag" aria-label={page.number === null ? 'Open commented page' : `Open page ${page.number}`}
      onClick={() => onOpenPage({ ...comment, commentId: comment.id })}>
      <PageThumbnail number={page.number ?? page.requestPage} documentPage={comment.pageIndex + 1} source={page.source}
        pdfDocument={documentFor(comment.attachmentId)} maxPreviewWidth={20} maxPreviewHeight={25} />
      <span>{label}</span>
    </button> : <span className="project-comment-page-unavailable">{label}</span>;
    return { key: `page:${comment.id}`, createdAt: comment.createdAt,
      content: <ProjectDetailsCommentRow comment={{ id: `page:${comment.id}`, body: comment.body, createdAt: comment.createdAt,
        author: { profileId: null, name: comment.authorName, initials: comment.authorName.slice(0, 1), avatarUrl: comment.authorAvatarUrl ?? undefined } }}
        pageTag={tag} actions={comment.canDelete && <button type="button" disabled={deletion.deletingId !== null}
          onClick={() => { deletion.clearError(); setConfirming(comment); }}>Delete</button>} /> };
  });
  return <>
    {pages.phase === 'loading' && <p role="status" className="project-comments-load-state">Loading page comments…</p>}
    {pages.error && <p role="alert" className="project-comments-load-state">Page comments could not be loaded.{' '}
      <button type="button" onClick={pages.hasMore ? pages.loadMore : pages.reload}>Try again</button></p>}
    <ProjectDetailsThread unified comments={comments} projectTitle={projectTitle} entries={entries}
      suppressEmpty={pages.phase !== 'ready' || pages.hasMore || pages.error !== null} />
    {pages.hasMore && <button type="button" className="project-comments-load-more" disabled={pages.isLoadingMore}
      onClick={pages.loadMore}>{pages.isLoadingMore ? 'Loading…' : 'Load more comments'}</button>}
    {confirmation && <ConfirmationDialog title="Delete this comment?" description="This page comment will be permanently removed."
      confirmLabel="Delete comment" variant="destructive" pending={deletion.deletingId !== null} pendingLabel="Deleting…"
      error={deletion.error} onCancel={() => { setConfirming(null); deletion.clearError(); }}
      onConfirm={async () => { if (await deletion.deleteComment(confirmation)) setConfirming(null); }} />}
  </>;
}
