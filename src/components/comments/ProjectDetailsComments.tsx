import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircleIcon, XIcon } from 'lucide-react';
import type { ProjectCommentsLifecycle } from '../../features/comments/useProjectComments';
import { COMMENT_MAX_LENGTH } from '../../types/comments';
import { CreatorAvatar } from '../profile/CreatorAvatar';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { CommentThreadList } from './CommentThreadView';
import './project-details-comments.css';

/** The viewer owns scrolling; this section contributes only the conversation. */
export function ProjectDetailsThread({ comments, projectTitle, isOwner = false }: {
  comments: ProjectCommentsLifecycle; projectTitle: string; isOwner?: boolean;
}) {
  return <section className="project-details-comments" aria-label={`Comments on ${projectTitle}`}>
    <h3 className="project-details-comments-heading">Comments{comments.phase === 'ready' && <span className="project-details-comments-count">{comments.totalCount}</span>}</h3>
    <CommentThreadList comments={comments} isOwner={isOwner} details />
  </section>;
}

/** One pinned box edits either the project draft or the selected reply draft. */
export function ProjectDetailsComposer({ comments, projectTitle, viewer, onSignIn }: {
  comments: ProjectCommentsLifecycle; projectTitle: string;
  viewer?: { name: string; avatar?: string }; onSignIn: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const skipFocusOpen = useRef(false);
  const fieldId = useId();
  const postedKey = comments.lastPosted ? `${comments.lastPosted.projectId}:${comments.lastPosted.sequence}` : undefined;
  const lastPosted = useRef(postedKey);
  const replying = comments.replyingToId !== null;
  const state = replying ? comments.replyComposer : comments.composer;
  const target = replying ? comments.threads.flatMap(thread => [thread.comment, ...thread.replies])
    .find(comment => comment.id === comments.replyingToId) : undefined;
  const open = expanded || replying;
  const setBody = replying ? comments.setReplyBody : comments.setBody;

  useEffect(() => {
    if (comments.replyingToId !== null) {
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
      else comments.cancelReply();
    }
    setExpanded(false);
    // Return keyboard focus to the compact field without immediately reopening it.
    skipFocusOpen.current = true;
    field.current?.focus({ preventScroll: true });
  };
  if (!comments.canWrite) return <div className="project-details-composer project-details-composer-guest">
    <button type="button" className="project-details-comment-sign-in" onClick={onSignIn}>Sign in to comment</button>
  </div>;

  return <form className="project-details-composer" data-project-comment-expanded={open || undefined}
    aria-label={`Comment on ${projectTitle}`} onSubmit={event => {
      event.preventDefault();
      if (state.isSubmitting || !state.body.trim()) return;
      if (replying) comments.submitReply();
      else comments.submit();
    }}>
    <CreatorAvatar name={viewer?.name ?? 'You'} avatar={viewer?.avatar} className="project-details-composer-avatar" />
    <div className="project-details-composer-content">
      {replying && <div className="project-details-comment-reply-target" id={`${fieldId}-reply`}>
        <span>Replying to {target?.author.name ?? 'comment'}</span>
        <button type="button" aria-label="Cancel reply" disabled={state.isSubmitting} onClick={cancel}><InterfaceIcon icon={XIcon} size="xs" /></button>
      </div>}
      <label className="sr-only" htmlFor={fieldId}>{replying ? `Reply to ${target?.author.name ?? 'comment'}` : 'Comment on the project'}</label>
      <textarea ref={field} id={fieldId} className="project-details-comment-field" rows={1}
        value={state.body} placeholder="Comment on the project" maxLength={COMMENT_MAX_LENGTH}
        disabled={state.isSubmitting} aria-invalid={state.error ? true : undefined}
        aria-describedby={[replying ? `${fieldId}-reply` : '', state.error && open ? `${fieldId}-error` : ''].filter(Boolean).join(' ') || undefined}
        onFocus={() => { if (skipFocusOpen.current) skipFocusOpen.current = false; else setExpanded(true); }}
        onClick={() => setExpanded(true)} onKeyDown={event => {
          if (!open && (event.key.length === 1 || event.key === 'Enter' || event.key === 'Backspace')) setExpanded(true);
        }}
        onChange={event => { setExpanded(true); setBody(event.target.value); }} />
      {open && <div className="project-details-comment-compose-actions">
        <button type="button" className="project-details-comment-cancel" disabled={state.isSubmitting} onClick={cancel}>Cancel</button>
        <button type="submit" data-keep-color="" className="project-details-comment-post" disabled={state.isSubmitting || !state.body.trim()}>{state.isSubmitting ? 'Posting…' : 'Post'}</button>
      </div>}
      {state.error && open && <p role="alert" id={`${fieldId}-error`} className="project-details-comment-error">
        <InterfaceIcon icon={AlertCircleIcon} size="xs" /><span>{state.error}{state.retry && <button type="button" onClick={state.retry}>Try again</button>}</span>
      </p>}
    </div>
  </form>;
}
