import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircleIcon, Loader2Icon, Trash2Icon, XIcon } from 'lucide-react';
import type { ProjectCommentsLifecycle } from '../../features/comments/useProjectComments';
import { COMMENT_MAX_LENGTH } from '../../types/comments';
import type { Comment } from '../../types/comments';
import { CreatorAvatar } from '../profile/CreatorAvatar';
import { ConfirmationDialog } from '../ui/ConfirmationDialog';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { CommentThreadList } from './CommentThreadView';
import './project-details-comments.css';
import './project-details-comments-unified.css';

/** Page entries keep their existing lifecycle and actions in the caller. */
export type ProjectDetailsCommentEntry = { key: string; createdAt: string; content: React.ReactNode };
type DetailsComment = Pick<Comment, 'id' | 'author' | 'body' | 'createdAt'>;

function CommentAvatar({ name, avatar, className = '' }: { name: string; avatar?: string; className?: string }) {
  const letter = Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?';
  const color = Array.from(name).reduce((value, character) => (value * 31 + (character.codePointAt(0) ?? 0)) >>> 0, 0) % 6;
  return <CreatorAvatar name={letter} avatar={avatar} className={`project-details-unified-avatar ${className}`}
    fallbackClassName={`project-details-unified-avatar-fallback project-details-unified-avatar-color-${color}`} />;
}

/** The shared in-app row also presents existing page comments without re-owning them. */
export function ProjectDetailsCommentRow({ comment, pageTag, actions, children }: {
  comment: DetailsComment; pageTag?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode;
}) {
  const when = new Date(comment.createdAt);
  const date = Number.isNaN(when.getTime()) ? '' : when.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return <article data-comment-id={comment.id} className="project-details-unified-comment-row">
    <CommentAvatar name={comment.author.name} avatar={comment.author.avatarUrl} />
    <div className="project-details-unified-comment-content">
      <p className="project-details-unified-comment-meta">
        <span className="project-details-unified-comment-name">{comment.author.name}</span>
        <time dateTime={comment.createdAt}>{date}</time>
      </p>
      {pageTag && <div className="project-details-unified-comment-page">{pageTag}</div>}
      <p className="project-details-unified-comment-body">{comment.body}</p>
      {actions && <div className="project-details-unified-comment-actions">{actions}</div>}
      {children}
    </div>
  </article>;
}

function ProjectCommentRow({ comment, comments, isReply = false }: {
  comment: Comment; comments: ProjectCommentsLifecycle; isReply?: boolean;
}) {
  const confirming = comments.deletionRequestId === comment.id;
  const deletion = comments.deletion?.commentId === comment.id ? comments.deletion : null;
  return <ProjectDetailsCommentRow comment={comment} actions={<>
    <button type="button" disabled={comments.composer.isSubmitting || comments.replyComposer.isSubmitting} onClick={() => {
      if (comments.resumeReply) comments.resumeReply(comment.id);
      else comments.startReply(comment.id);
    }}>Reply</button>
    {comment.canDelete && !confirming && <button type="button" onClick={() => comments.requestDelete(comment.id)}>
      <InterfaceIcon icon={Trash2Icon} size="xs" />Delete
    </button>}
  </>}>
    {confirming && <ConfirmationDialog title={`Delete this ${isReply ? 'reply' : 'comment'}?`}
      description={isReply ? 'This reply will be permanently removed.' : 'This comment and its replies will be permanently removed.'}
      confirmLabel={isReply ? 'Delete reply' : 'Delete comment'} variant="destructive" pending={deletion?.isDeleting}
      pendingLabel="Deleting…" error={deletion?.error} onCancel={comments.cancelDelete} onConfirm={comments.confirmDelete} />}
  </ProjectDetailsCommentRow>;
}

function PendingRow({ body }: { body: string }) {
  return <article aria-busy="true" className="project-details-unified-comment-row project-details-unified-comment-pending">
    <span className="project-details-unified-pending-avatar" aria-hidden="true"><InterfaceIcon icon={Loader2Icon} size="sm" /></span>
    <div className="project-details-unified-comment-content">
      <p role="status" className="project-details-unified-comment-pending-label">Posting…</p>
      <p className="project-details-unified-comment-body">{body}</p>
    </div>
  </article>;
}

function UnifiedThread({ comments, entries, suppressEmpty }: {
  comments: ProjectCommentsLifecycle; entries: ProjectDetailsCommentEntry[]; suppressEmpty: boolean;
}) {
  const projectEntries: ProjectDetailsCommentEntry[] = comments.phase === 'ready' ? comments.threads.map(thread => ({
    key: `project:${thread.comment.id}`, createdAt: thread.comment.createdAt,
    content: <><ProjectCommentRow comment={thread.comment} comments={comments} />
      {(thread.replies.length > 0 || comments.pending.some(item => item.parentId !== null &&
        (item.parentId === thread.comment.id || thread.replies.some(reply => reply.id === item.parentId)))) &&
        <ul role="list" className="project-details-unified-comment-replies">
          {thread.replies.map(reply => <li key={reply.id}><ProjectCommentRow comment={reply} comments={comments} isReply /></li>)}
          {comments.pending.filter(item => item.parentId !== null && (item.parentId === thread.comment.id ||
            thread.replies.some(reply => reply.id === item.parentId))).map(item => <li key={item.localId}><PendingRow body={item.body} /></li>)}
        </ul>}
    </>,
  })) : [];
  const merged = [...projectEntries, ...entries].sort((a, b) => {
    const first = Date.parse(a.createdAt), second = Date.parse(b.createdAt);
    return Number.isFinite(first) && Number.isFinite(second) ? first - second : 0;
  });
  return <>
    {comments.phase === 'loading' && <p role="status" className="project-details-unified-comment-status">
      <InterfaceIcon icon={Loader2Icon} size="sm" />Loading comments…
    </p>}
    {comments.phase === 'error' && <p role="alert" className="project-details-unified-comment-status">
      <InterfaceIcon icon={AlertCircleIcon} size="sm" /><span>{comments.loadError}{' '}
        <button type="button" onClick={comments.reload}>Try again</button></span>
    </p>}
    <ul role="list" className="project-details-unified-comment-list">
      {comments.phase === 'ready' && merged.length === 0 && comments.pending.length === 0 && !suppressEmpty &&
        <li className="project-details-comment-empty">No comments yet. Be the first to share a thought.</li>}
      {merged.map(entry => <li key={entry.key} className="project-details-unified-comment-thread">{entry.content}</li>)}
      {comments.pending.filter(item => item.parentId === null).map(item => <li key={item.localId}><PendingRow body={item.body} /></li>)}
    </ul>
  </>;
}

/** The viewer owns scrolling; this section contributes only the conversation. */
export function ProjectDetailsThread({ comments, projectTitle, isOwner = false, unified = false, entries = [], suppressEmpty = false }: {
  comments: ProjectCommentsLifecycle; projectTitle: string; isOwner?: boolean;
  unified?: boolean; entries?: ProjectDetailsCommentEntry[]; suppressEmpty?: boolean;
}) {
  return <section className="project-details-comments" data-project-comments-unified={unified || undefined} aria-label={`Comments on ${projectTitle}`}>
    {unified ? <UnifiedThread comments={comments} entries={entries} suppressEmpty={suppressEmpty} /> : <>
      <h3 className="project-details-comments-heading">Comments{comments.phase === 'ready' && <span className="project-details-comments-count">{comments.totalCount}</span>}</h3>
      <CommentThreadList comments={comments} isOwner={isOwner} details />
    </>}
  </section>;
}

/** One pinned box edits either the project draft or the selected reply draft. */
export type ProjectDetailsComposerLifecycle = Pick<ProjectCommentsLifecycle, 'canWrite' | 'lastPosted' | 'composer' | 'setBody' | 'submit'>
  & Partial<Pick<ProjectCommentsLifecycle, 'replyingToId' | 'replyComposer' | 'threads' | 'setReplyBody' | 'submitReply' | 'suspendReply' | 'cancelReply'>>;

export function ProjectDetailsComposer({ comments, projectTitle, viewer, onSignIn, unified = false, replyTargetName, placeholder = 'Comment on the project', submitDisabled = false }: {
  comments: ProjectDetailsComposerLifecycle; projectTitle: string;
  viewer?: { name: string; avatar?: string }; onSignIn: () => void;
  unified?: boolean; replyTargetName?: string; placeholder?: string; submitDisabled?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const skipFocusOpen = useRef(false);
  const fieldId = useId();
  const postedKey = comments.lastPosted ? `${comments.lastPosted.projectId}:${comments.lastPosted.sequence}` : undefined;
  const lastPosted = useRef(postedKey);
  const replying = comments.replyingToId != null;
  const state = replying ? comments.replyComposer ?? comments.composer : comments.composer;
  const target = replying ? (comments.threads ?? []).flatMap(thread => [thread.comment, ...thread.replies])
    .find(comment => comment.id === comments.replyingToId) : undefined;
  const targetName = replyTargetName ?? target?.author.name ?? 'comment';
  const open = expanded || replying;
  const setBody = replying ? comments.setReplyBody ?? comments.setBody : comments.setBody;

  useEffect(() => {
    if (comments.replyingToId != null) {
      setExpanded(true);
      field.current?.focus({ preventScroll: true });
    }
  }, [comments.replyingToId]);
  useEffect(() => {
    if (state.error) setExpanded(true);
  }, [state.error]);
  useEffect(() => {
    if (postedKey !== undefined && postedKey !== lastPosted.current) {
      lastPosted.current = postedKey;
      setExpanded(false);
    }
  }, [postedKey]);
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    if (!open) {
      if (input.style.height !== '40px') input.style.height = '40px';
      if (input.style.overflowY !== 'hidden') input.style.overflowY = 'hidden';
      return;
    }
    let disposed = false;
    let frame: number | null = null;
    let measuredWidth: number | undefined;
    const visible = () => input.isConnected && input.clientWidth > 0 && input.getClientRects().length > 0;
    const resize = () => {
      if (disposed || !visible()) return false;
      input.style.height = '0px';
      const contentHeight = input.scrollHeight;
      input.style.height = `${Math.max(40, Math.min(140, contentHeight))}px`;
      const overflow = contentHeight > 140 ? 'auto' : 'hidden';
      if (input.style.overflowY !== overflow) input.style.overflowY = overflow;
      measuredWidth = input.clientWidth;
      return true;
    };
    let measured = resize();
    // Width changes can wrap the draft. Keep their writes outside observer
    // delivery, coalesce them, and preserve the last size while its tab is hidden.
    let width: number | undefined;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([entry]) => {
      if (disposed) return;
      const next = entry?.contentRect.width;
      if (next === undefined || !Number.isFinite(next) || next <= 0 || !visible()) {
        width = undefined; measured = false;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        return;
      }
      if (next === width && measured) return;
      const initial = width === undefined;
      width = next;
      if (initial && measured && measuredWidth === input.clientWidth) return;
      if (frame === null) frame = requestAnimationFrame(() => { frame = null; measured = resize(); });
    });
    observer?.observe(input);
    return () => {
      disposed = true;
      observer?.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
  }, [open, state.body, comments.replyingToId]);

  const cancel = () => {
    if (state.isSubmitting) return;
    if (replying) {
      if (comments.suspendReply) comments.suspendReply();
      else comments.cancelReply?.();
    }
    setExpanded(false);
    // Return keyboard focus to the compact field without immediately reopening it.
    skipFocusOpen.current = true;
    field.current?.focus({ preventScroll: true });
  };
  if (!comments.canWrite) return <div className="project-details-composer project-details-composer-guest" data-project-comments-unified={unified || undefined}>
    <button type="button" className="project-details-comment-sign-in" onClick={onSignIn}>Sign in to comment</button>
  </div>;

  return <form className="project-details-composer" data-project-comments-unified={unified || undefined} data-project-comment-expanded={open || undefined}
    aria-label={`Comment on ${projectTitle}`} onSubmit={event => {
      event.preventDefault();
      if (submitDisabled || state.isSubmitting || !state.body.trim()) return;
      if (replying) comments.submitReply?.();
      else comments.submit();
    }}>
    {unified ? <CommentAvatar name={viewer?.name ?? 'You'} avatar={viewer?.avatar} className="project-details-composer-avatar" />
      : <CreatorAvatar name={viewer?.name ?? 'You'} avatar={viewer?.avatar} className="project-details-composer-avatar" />}
    <div className="project-details-composer-content">
      {replying && <div className="project-details-comment-reply-target" id={`${fieldId}-reply`}>
        <span>Replying to {targetName}</span>
        <button type="button" aria-label="Cancel reply" disabled={state.isSubmitting} onClick={cancel}><InterfaceIcon icon={XIcon} size="xs" /></button>
      </div>}
      <label className="sr-only" htmlFor={fieldId}>{replying ? `Reply to ${targetName}` : placeholder}</label>
      <textarea ref={field} id={fieldId} className="project-details-comment-field" rows={1}
        value={state.body} placeholder={placeholder} maxLength={COMMENT_MAX_LENGTH}
        disabled={state.isSubmitting} aria-invalid={state.error ? true : undefined}
        aria-describedby={[replying ? `${fieldId}-reply` : '', state.error && open ? `${fieldId}-error` : ''].filter(Boolean).join(' ') || undefined}
        onFocus={() => { if (skipFocusOpen.current) skipFocusOpen.current = false; else setExpanded(true); }}
        onClick={() => setExpanded(true)} onKeyDown={event => {
          if (!open && (event.key.length === 1 || event.key === 'Enter' || event.key === 'Backspace')) setExpanded(true);
        }}
        onChange={event => { setExpanded(true); setBody(event.target.value); }} />
      {open && <div className="project-details-comment-compose-actions">
        <button type="button" className="project-details-comment-cancel" disabled={state.isSubmitting} onClick={cancel}>Cancel</button>
        <button type="submit" data-keep-color="" className="project-details-comment-post" disabled={submitDisabled || state.isSubmitting || !state.body.trim()}>{state.isSubmitting ? 'Posting…' : 'Post'}</button>
      </div>}
      {state.error && open && <p role="alert" id={`${fieldId}-error`} className="project-details-comment-error">
        <InterfaceIcon icon={AlertCircleIcon} size="xs" />{unified && state.errorCode !== 'validation'
          ? <span>Your comment was not posted. {state.retry ? <button type="button" disabled={state.isSubmitting} onClick={state.retry}>Try again.</button> : 'Try again.'}</span>
          : <span>{state.error}{state.retry && <button type="button" disabled={state.isSubmitting} onClick={state.retry}>Try again</button>}</span>}
      </p>}
    </div>
  </form>;
}
