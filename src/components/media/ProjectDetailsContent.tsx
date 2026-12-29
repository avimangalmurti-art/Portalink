import React, { useId, useLayoutEffect, useRef } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileQuery } from '../../contexts/ProfileDataContext';
import { interactionIntent } from '../../features/auth/interactionIntent';
import { EngagementFeedback } from '../../features/engagement/EngagementBar';
import type { ProjectEngagementLifecycle } from '../../features/engagement/useProjectEngagement';
import type { ProjectCommentsLifecycle } from '../../features/comments/useProjectComments';
import type { ProjectCredit } from '../../types/domain';
import { ProjectDetailsComposer, ProjectDetailsThread } from '../comments/ProjectDetailsComments';
import { FormattedText } from '../text/FormattedText';
import { ProjectAboutContent } from './ProjectAboutContent';
import { projectDetailsMetadata, scrollProjectDetailsTo } from './projectDetailsLayout';
import './project-details-content.css';

export function ProjectDetailsContent({ id, projectId, projectTitle, projectSummary, pageCount, publishedAt,
  contentTypefaceStack, credits = [], comments, engagement, showComments, beforeContent, publicAbout = false, shareFeedback }: {
  id: string; projectId: string; projectTitle: string; projectSummary: string; pageCount: number | null;
  publishedAt?: string; contentTypefaceStack?: string; credits?: ProjectCredit[];
  comments: ProjectCommentsLifecycle; engagement?: ProjectEngagementLifecycle; showComments: boolean;
  beforeContent?: React.ReactNode;
  publicAbout?: boolean;
  shareFeedback?: React.ReactNode;
}) {
  const auth = useAuth();
  const viewer = useProfileQuery(!publicAbout && showComments && auth.isAuthenticated ? auth.viewerProfileId : null, 'overview').profile;
  const titleId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const commentsRef = useRef<HTMLDivElement>(null);
  const scrolledPost = useRef<number | null>(null);
  const posted = comments.lastPosted;
  const metadata = projectDetailsMetadata(pageCount, publishedAt);

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    scrolledPost.current = null;
  }, [projectId]);

  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (publicAbout || !container || comments.phase !== 'ready' || !posted || posted.projectId !== projectId
      || scrolledPost.current === posted.sequence) return;
    const target = Array.from(container.querySelectorAll<HTMLElement>('[data-comment-id]'))
      .find(row => row.dataset.commentId === posted.commentId);
    if (!target) return;
    scrollProjectDetailsTo(container, target);
    scrolledPost.current = posted.sequence;
  }, [comments.phase, comments.threads, posted, projectId, publicAbout]);

  return <div id={id} data-project-details-content="" data-public-project-about={publicAbout ? '' : undefined} className="project-details-content">
    {!publicAbout && showComments && <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {posted?.projectId === projectId && <span key={posted.sequence}>Comment posted.</span>}
    </p>}
    <div ref={scrollRef} data-project-details-scroll="" className="project-details-scroll overflow-y-auto" tabIndex={0}
      aria-label={!publicAbout && showComments ? 'Project information and comments' : 'Project information'}>
      {publicAbout ? <>
        {shareFeedback}
        <section id="shared-project-detail-panel" className="project-details-info" aria-label="Project information">
          <ProjectAboutContent pageCount={pageCount} publishedAt={publishedAt} projectSummary={projectSummary}
            contentTypefaceStack={contentTypefaceStack} />
        </section>
      </> : <>
      {beforeContent}
      <section id="shared-project-detail-panel" className="project-details-info" aria-labelledby={titleId}>
        <h3 id={titleId} data-font-preview="" className="project-details-title" style={{ fontFamily: contentTypefaceStack }}>{projectTitle}</h3>
        {(metadata || showComments && comments.totalCount > 0) && <div className="project-details-metadata">
          {metadata && <p>{metadata}</p>}
          {showComments && comments.totalCount > 0 && <a href={`#${id}-comments`} onClick={event => {
            event.preventDefault();
            if (scrollRef.current && commentsRef.current) {
              scrollProjectDetailsTo(scrollRef.current, commentsRef.current);
              commentsRef.current.focus({ preventScroll: true });
            }
          }}>{comments.totalCount} {comments.totalCount === 1 ? 'comment' : 'comments'}</a>}
        </div>}
        {projectSummary ? <FormattedText text={projectSummary} className="project-details-description" style={{ fontFamily: contentTypefaceStack }} />
          : <p className="project-details-no-description">No project description has been added.</p>}
        {credits.length > 0 && <div className="project-details-credits">
          <h4>Credits</h4>
          <dl>{credits.map((credit, index) => <div key={`${credit.label}-${credit.value}-${index}`}>
            <dt>{credit.label}</dt><dd>{credit.value}</dd>
          </div>)}</dl>
        </div>}
      </section>
      {engagement && <div className="project-details-feedback"><EngagementFeedback engagement={engagement} /></div>}
      {showComments && <div ref={commentsRef} id={`${id}-comments`} tabIndex={-1} className="project-details-thread-target">
        <ProjectDetailsThread comments={comments} projectTitle={projectTitle} />
      </div>}
      </>}
    </div>
    {!publicAbout && showComments && <ProjectDetailsComposer comments={comments} projectTitle={projectTitle}
      viewer={{ name: viewer?.name ?? auth.user?.displayName ?? 'You', avatar: viewer?.avatar ?? undefined }}
      onSignIn={() => auth.requestAuthenticatedDestination(interactionIntent('comment on this project'))} />}
  </div>;
}
