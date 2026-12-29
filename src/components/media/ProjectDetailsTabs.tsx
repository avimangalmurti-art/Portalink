import React, { useLayoutEffect, useRef } from 'react';
import { InfoIcon, MessageCircleIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileQuery } from '../../contexts/ProfileDataContext';
import { interactionIntent } from '../../features/auth/interactionIntent';
import { EngagementFeedback } from '../../features/engagement/EngagementBar';
import type { ProjectEngagementLifecycle } from '../../features/engagement/useProjectEngagement';
import type { ProjectCommentsLifecycle } from '../../features/comments/useProjectComments';
import type { ProjectCredit } from '../../types/domain';
import { ProjectDetailsComposer, ProjectDetailsThread } from '../comments/ProjectDetailsComments';
import { ProjectCommentsConversation } from '../comments/ProjectCommentsConversation';
import type { useProjectPageComments } from '../../features/media-interactions/useProjectPageComments';
import type { CommentPageReference, ResolvedCommentPage } from './projectCommentPage';
import type { PdfDocument } from './PdfPage';
import { FormattedText } from '../text/FormattedText';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { projectDetailsMetadata, scrollProjectDetailsTo } from './projectDetailsLayout';
import type { ProjectDetailsTab, ProjectDetailsTabState } from './useProjectDetailsTabs';
import './project-details-content.css';
import './project-details-tabs.css';

/** In-app presentation only; public readers retain ProjectDetailsContent. */
export function ProjectDetailsTabs({ id, projectId, projectTitle, projectSummary, pageCount, publishedAt,
  contentTypefaceStack, credits = [], comments, engagement, state, commentCount, countPending = false, countError, afterAbout, mobileComments,
  pageComments, resolvePage, onOpenPage, documentFor, onAddDescription }: {
  id: string; projectId: string; projectTitle: string; projectSummary: string; pageCount: number | null;
  publishedAt?: string; contentTypefaceStack?: string; credits?: ProjectCredit[];
  comments: ProjectCommentsLifecycle; engagement?: ProjectEngagementLifecycle; state: ProjectDetailsTabState;
  commentCount: number | null; afterAbout?: React.ReactNode; mobileComments?: React.ReactNode;
  countPending?: boolean; countError?: { message: string; retry: () => void };
  pageComments?: ReturnType<typeof useProjectPageComments>;
  resolvePage?: (reference: CommentPageReference) => ResolvedCommentPage | null;
  onOpenPage?: (reference: CommentPageReference) => void;
  documentFor?: (attachmentId: string) => PdfDocument | null;
  /** Supplied only after confirming this viewer can edit the project. */
  onAddDescription?: () => void;
}) {
  const auth = useAuth();
  const viewer = useProfileQuery(!mobileComments && auth.isAuthenticated ? auth.viewerProfileId : null, 'overview').profile;
  const about = useRef<HTMLDivElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const aboutTab = useRef<HTMLButtonElement>(null);
  const commentsTab = useRef<HTMLButtonElement>(null);
  const localPost = useRef<number | null>(null);
  const localProject = useRef(projectId);
  if (localProject.current !== projectId) {
    localProject.current = projectId;
    localPost.current = null;
  }
  const scrolledPost = state.handledPost ?? localPost;
  const metadata = projectDetailsMetadata(pageCount, publishedAt);
  const posted = comments.lastPosted;
  const positions = state.positions.current;
  const hasDescription = projectSummary.trim().length > 0;
  const tabId = (tab: ProjectDetailsTab) => `${id}-${tab}-tab`;
  const panelId = (tab: ProjectDetailsTab) => `${id}-${tab}-panel`;

  useLayoutEffect(() => {
    const container = state.tab === 'about' ? about.current : conversation.current;
    if (container) container.scrollTop = positions[state.tab];
  }, [state.tab, projectId, positions]);
  useLayoutEffect(() => {
    const container = conversation.current;
    if (state.tab !== 'comments' || !container || comments.phase !== 'ready' || !posted
      || posted.projectId !== projectId || scrolledPost.current === posted.sequence) return;
    const target = Array.from(container.querySelectorAll<HTMLElement>('[data-comment-id]'))
      .find(row => row.dataset.commentId === posted.commentId);
    if (!target) return;
    scrollProjectDetailsTo(container, target);
    state.positions.current.comments = container.scrollTop;
    scrolledPost.current = posted.sequence;
  }, [state.tab, state.positions, comments.phase, comments.threads, posted, projectId, scrolledPost]);

  const keyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const tab = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
      ? state.tab === 'about' ? 'comments' : 'about'
      : event.key === 'Home' ? 'about' : event.key === 'End' ? 'comments' : null;
    if (!tab) return;
    event.preventDefault(); event.stopPropagation();
    state.select(tab);
    (tab === 'about' ? aboutTab : commentsTab).current?.focus({ preventScroll: true });
  };
  const remember = (tab: ProjectDetailsTab, container: HTMLDivElement) => {
    if (state.tab === tab) state.positions.current[tab] = container.scrollTop;
  };
  const feedback = engagement && <div className="project-details-tab-feedback"><EngagementFeedback engagement={engagement} /></div>;

  return <div id={id} data-project-details-content="" data-project-details-tabs="" className="project-details-content">
    <div className="project-details-tab-list" role="tablist" aria-label="Project details">
      <button ref={aboutTab} id={tabId('about')} type="button" role="tab" data-keep-color="" aria-selected={state.tab === 'about'}
        aria-controls={panelId('about')} tabIndex={state.tab === 'about' ? 0 : -1}
        className="project-details-tab" onClick={() => state.select('about')} onKeyDown={keyDown}>
        <InterfaceIcon icon={InfoIcon} size="sm" weight="regular" keepColor /><span>About</span>
      </button>
      <button ref={commentsTab} id={tabId('comments')} type="button" role="tab" data-keep-color="" aria-selected={state.tab === 'comments'}
        aria-busy={countPending || undefined}
        aria-controls={panelId('comments')} tabIndex={state.tab === 'comments' ? 0 : -1}
        className="project-details-tab" onClick={() => state.select('comments')} onKeyDown={keyDown}>
        <InterfaceIcon icon={MessageCircleIcon} size="sm" weight="regular" keepColor /><span>Comments</span>
        {commentCount !== null && commentCount > 0 && <span className="project-details-tab-count">{commentCount}</span>}
      </button>
    </div>
    <section id={panelId('about')} role="tabpanel" aria-labelledby={tabId('about')} hidden={state.tab !== 'about'}
      className="project-details-tab-panel">
      <div ref={about} data-project-details-scroll="about" className="project-details-scroll project-details-about-scroll"
        tabIndex={0} aria-label="Project information" onScroll={event => remember('about', event.currentTarget)}>
        {feedback}
        {metadata && <p className="project-details-about-metadata">{metadata}</p>}
        {hasDescription && <FormattedText text={projectSummary} className="project-details-description"
          style={{ fontFamily: contentTypefaceStack, marginTop: metadata ? undefined : 0 }} />}
        {!hasDescription && onAddDescription && <div className="project-details-empty-description" data-project-description-empty="">
          <p>People see this first when they open your project.</p>
          <button type="button" className="project-details-add-description" data-keep-color=""
            onClick={onAddDescription}>Add a description</button>
        </div>}
        {credits.length > 0 && <div className="project-details-credits">
          <h4>Credits</h4>
          <dl>{credits.map((credit, index) => <div key={`${credit.label}-${credit.value}-${index}`}>
            <dt>{credit.label}</dt><dd>{credit.value}</dd>
          </div>)}</dl>
        </div>}
        {afterAbout}
      </div>
    </section>
    <section id={panelId('comments')} role="tabpanel" aria-labelledby={tabId('comments')} hidden={state.tab !== 'comments'}
      className="project-details-tab-panel">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {posted?.projectId === projectId && <span key={posted.sequence}>Comment posted.</span>}
      </p>
      <div ref={conversation} data-project-details-scroll="comments" className="project-details-scroll"
        tabIndex={0} aria-label="Project comments" onScroll={event => remember('comments', event.currentTarget)}>
        {feedback}
        {countError && <p className="project-details-count-error" role="status">{countError.message}{' '}
          <button type="button" onClick={countError.retry}>Try again</button>
        </p>}
        {pageComments && resolvePage && onOpenPage && documentFor
          ? <ProjectCommentsConversation key={`${projectId}:${auth.user?.id ?? 'guest'}`} projectId={projectId} projectTitle={projectTitle}
              comments={comments} pages={pageComments} resolvePage={resolvePage} onOpenPage={onOpenPage} documentFor={documentFor} />
          : mobileComments ?? <ProjectDetailsThread unified comments={comments} projectTitle={projectTitle} />}
      </div>
      {!mobileComments && <ProjectDetailsComposer unified comments={comments} projectTitle={projectTitle}
        viewer={{ name: viewer?.name ?? auth.user?.displayName ?? 'You', avatar: viewer?.avatar ?? undefined }}
        onSignIn={() => auth.requestAuthenticatedDestination(interactionIntent('comment on this project'))} />}
    </section>
  </div>;
}
