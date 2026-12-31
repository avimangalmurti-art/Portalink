import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import type { CommentComposerState, CommentDeletion, ConfirmedCommentPost } from '../comments/useProjectComments';
import { validateCommentBody } from '../../types/comments';
import type { MediaInteractionRecord, MediaInteractionTarget } from './useMediaInteractions';
import { mediaDeepLink } from './useMediaInteractions';
import type { ProjectPageComment } from './useProjectPageComments';
import { mediaInteractionRequest } from './mediaInteractionRequest';
import { notifyProjectPageCommentsChanged, subscribeProjectPageCommentChanges } from './projectPageCommentChanges';
import { readPageHeading } from '../reads/pageHeadings';

export type OpenedPageCommentTarget = MediaInteractionTarget & { pageKind?: 'image' | 'document' };
export type OpenedPageCommentsLifecycle = {
  target: OpenedPageCommentTarget | null; items: ProjectPageComment[]; totalCount: number | null;
  phase: 'loading' | 'ready' | 'error'; loadError: string | null; reload: () => void;
  hasMore: boolean; loadMore: () => void; isLoadingMore: boolean;
  composer: CommentComposerState; setBody: (body: string) => void; submit: () => Promise<boolean>;
  lastPosted: ConfirmedCommentPost | null; canWrite: boolean; postingTarget: OpenedPageCommentTarget | null; isPostingAny: boolean;
  deletionRequestId: string | null; deletionTarget: OpenedPageCommentTarget | null;
  requestDelete: (commentId: string) => void; cancelDelete: () => void; confirmDelete: () => Promise<boolean>;
  deletion: CommentDeletion | null;
};
type Page = { projectId: string; items: ProjectPageComment[]; totalCount: number; nextCursor: string | null };
type Change = { comment?: ProjectPageComment; deletedId?: string };
type Entry = {
  key: string; target: OpenedPageCommentTarget; items: ProjectPageComment[]; confirmed: Map<string, ProjectPageComment>;
  totalCount: number | null; phase: 'loading' | 'ready' | 'error'; loadError: string | null; cursor: string | null;
  loading: boolean; loadingMore: boolean; loaded: boolean; invalidated: boolean; read: number; failedAppend: boolean | null;
  composer: CommentComposerState; lastPosted: ConfirmedCommentPost | null;
};
type Selection = { entry: Entry; item: ProjectPageComment };
const emptyComposer = (): CommentComposerState => ({ body: '', isSubmitting: false, error: null, errorCode: null, retry: null });
const targetKey = (target: OpenedPageCommentTarget) => JSON.stringify([target.projectId, target.attachmentId,
  target.pageKind === 'image' ? 'image' : target.pageIndex]);
const validTarget = (target: OpenedPageCommentTarget | null, projectId: string | null): target is OpenedPageCommentTarget => Boolean(target
  && projectId && target.projectId === projectId && target.attachmentId.length > 0 && target.attachmentId.length <= 1_024
  && Number.isSafeInteger(target.pageIndex) && target.pageIndex >= 0 && target.pageIndex <= 10_000);
const matches = (target: OpenedPageCommentTarget, item: ProjectPageComment) => item.projectId === target.projectId
  && item.attachmentId === target.attachmentId && (target.pageKind === 'image' || item.pageIndex === target.pageIndex);
const failure = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;
const merge = (items: ProjectPageComment[]) => [...new Map(items.map(item => [item.id, item])).values()]
  .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));

/** One project owns page drafts; existing filtered read/POST/DELETE APIs retain authority. */
export function useOpenedPageComments(projectId: string | null, target: OpenedPageCommentTarget | null, enabled: boolean): OpenedPageCommentsLifecycle {
  const auth = useAuth(), accountId = auth.user?.id ?? null;
  const store = useMemo(() => ({ projectId, accountId, loginSession: auth.loginSession, mounted: false,
    entries: new Map<string, Entry>(), posting: null as { entry: Entry; target: OpenedPageCommentTarget } | null,
    selected: null as Selection | null, deleting: null as Selection | null, deletion: null as CommentDeletion | null,
    sequence: 0, ignoreChange: false }), [projectId, accountId, auth.loginSession]);
  const current = useRef(store); current.current = store;
  const mounted = useRef(false);
  const [, setRevision] = useState(0);
  const emit = useCallback(() => { if (store.mounted && current.current === store) setRevision(value => value + 1); }, [store]);
  const scoped = useCallback(() => store.mounted && current.current === store, [store]);
  let entry: Entry | null = null;
  if (validTarget(target, projectId)) {
    const key = targetKey(target);
    entry = store.entries.get(key) ?? null;
    if (!entry) {
      entry = { key, target: { ...target }, items: [], confirmed: new Map(), totalCount: null, phase: 'loading', loadError: null,
        cursor: null, loading: false, loadingMore: false, loaded: false, invalidated: false, read: 0, failedAppend: null, composer: emptyComposer(), lastPosted: null };
      store.entries.set(key, entry);
    } else entry.target = { ...target };
  }
  const visible = useRef({ store, entry, enabled }); visible.current = { store, entry, enabled };
  const usable = useCallback((candidate: Entry) => scoped() && visible.current.enabled && visible.current.entry === candidate, [scoped]);

  const read = useCallback(async (candidate: Entry, append = false): Promise<void> => {
    if (!scoped() || !store.projectId || append && (candidate.loading || !candidate.cursor)) return;
    const token = ++candidate.read, cursor = append ? candidate.cursor : null;
    candidate.loading = true; candidate.loadingMore = append; candidate.loadError = null; candidate.failedAppend = null;
    // A refresh does not turn an already readable thread back into a skeleton.
    // Keep its rows/count while the exact canonical read is in flight.
    if (!append && !candidate.loaded) { candidate.phase = 'loading'; candidate.items = [...candidate.confirmed.values()]; candidate.totalCount = null; candidate.cursor = null; }
    emit();
    const query = new URLSearchParams({ projectId: store.projectId, attachmentId: candidate.target.attachmentId, pageIndex: String(candidate.target.pageIndex) });
    if (cursor) query.set('cursor', cursor);
    try {
      const page = await mediaInteractionRequest<Page>(`/api/media-interactions/project-comments?${query}`, undefined, false, store.accountId);
      if (!scoped() || candidate.read !== token) return;
      if (!page || page.projectId !== store.projectId || !Number.isSafeInteger(page.totalCount) || page.totalCount < 0
        || !Array.isArray(page.items) || page.items.length > 100 || !(page.nextCursor === null || typeof page.nextCursor === 'string' && page.nextCursor.length > 0)
        || cursor && page.nextCursor === cursor || page.items.some(item => !item || !matches(candidate.target, item)
          || !Number.isSafeInteger(item.pageIndex) || item.pageIndex < 0 || item.pageIndex > 10_000 || typeof item.id !== 'string'
          || typeof item.body !== 'string' || typeof item.authorName !== 'string' || typeof item.createdAt !== 'string' || typeof item.canDelete !== 'boolean')) {
        throw new Error('This page’s comments could not be loaded.');
      }
      if (!append && page.nextCursor === null) {
        const present = new Set(page.items.map(item => item.id));
        for (const id of candidate.confirmed.keys()) if (!present.has(id)) candidate.confirmed.delete(id);
      }
      candidate.items = merge([...(append || candidate.loaded && page.nextCursor !== null ? candidate.items : []), ...page.items, ...candidate.confirmed.values()]);
      candidate.totalCount = page.totalCount; candidate.cursor = page.nextCursor; candidate.phase = 'ready';
      candidate.loaded = true; candidate.invalidated = false;
    } catch (error) {
      if (!scoped() || candidate.read !== token) return;
      candidate.loadError = failure(error, 'This page’s comments could not be loaded.');
      candidate.failedAppend = append;
      if (!candidate.loaded) { candidate.phase = 'error'; candidate.items = []; candidate.totalCount = null; }
    } finally {
      if (scoped() && candidate.read === token) { candidate.loading = false; candidate.loadingMore = false; emit(); }
    }
  }, [emit, scoped, store]);

  const broadcast = useCallback((change: Change) => {
    if (!store.projectId || !mounted.current || current.current.projectId !== store.projectId) return;
    store.ignoreChange = true;
    // A confirmed old-account write still invalidates this project, but its
    // viewer-specific row/permissions must never enter the new account's cache.
    const safeChange = current.current === store ? change : change.deletedId ? { deletedId: change.deletedId } : {};
    try { notifyProjectPageCommentsChanged(store.projectId, safeChange); } finally { store.ignoreChange = false; }
  }, [store]);
  const sendRef = useRef<(candidate: Entry) => Promise<boolean>>(async () => false);
  const send = useCallback(async (candidate: Entry): Promise<boolean> => {
    if (!usable(candidate) || store.posting || store.deleting) return false;
    if (!auth.isAuthenticated) {
      const url = mediaDeepLink(candidate.target); url.searchParams.set('view', 'page');
      auth.requestAuthenticatedDestination({ kind: 'route', path: `${url.pathname}${url.search}${url.hash}`, label: 'comment on this page' });
      return false;
    }
    const body = candidate.composer.body, problem = validateCommentBody(body);
    if (problem) { candidate.composer = { ...candidate.composer, error: problem, errorCode: 'validation', retry: null }; emit(); return false; }
    const destination = { ...candidate.target };
    store.posting = { entry: candidate, target: destination };
    candidate.composer = { ...candidate.composer, isSubmitting: true, error: null, errorCode: null, retry: null }; emit();
    try {
      const result = await mediaInteractionRequest<MediaInteractionRecord & { postedComment?: ProjectPageComment }>('/api/media-interactions/comments', {
        method: 'POST', body: JSON.stringify({ projectId: destination.projectId, attachmentId: destination.attachmentId,
          pageIndex: destination.pageIndex, label: destination.label, body: body.trim(), pageHeading: readPageHeading(destination.attachmentId, destination.pageIndex) }),
      }, true, store.accountId);
      const posted = result.postedComment && matches(destination, result.postedComment) ? result.postedComment : undefined;
      broadcast(posted ? { comment: posted } : {});
      if (!scoped()) return false;
      if (posted && matches(destination, posted)) {
        const known = candidate.confirmed.has(posted.id) || candidate.items.some(item => item.id === posted.id);
        if (!known && candidate.totalCount !== null) candidate.totalCount++;
        candidate.confirmed.set(posted.id, posted); candidate.items = merge([...candidate.items, posted]);
        candidate.loaded = true; candidate.phase = 'ready';
        candidate.lastPosted = { projectId: destination.projectId, commentId: posted.id, sequence: ++store.sequence };
      }
      candidate.composer = candidate.composer.body === body ? emptyComposer()
        : { ...candidate.composer, isSubmitting: false, error: null, errorCode: null, retry: null };
      candidate.invalidated = true; void read(candidate);
      return true;
    } catch (error) {
      if (!scoped()) return false;
      const retry = () => { if (scoped() && candidate.composer.retry === retry) void sendRef.current(candidate); };
      candidate.composer = { ...candidate.composer, isSubmitting: false, error: failure(error, 'Your comment could not be posted.'), errorCode: 'unknown', retry };
      return false;
    } finally { if (scoped()) {
      store.posting = null;
      const active = visible.current;
      if (active.enabled && active.entry?.invalidated && !active.entry.loading) void read(active.entry);
      emit();
    } }
  }, [auth, broadcast, emit, read, scoped, store, usable]);
  sendRef.current = send;

  const confirmRef = useRef<() => Promise<boolean>>(async () => false);
  const confirmDelete = useCallback(async (): Promise<boolean> => {
    const selected = store.selected;
    if (!scoped() || !selected || store.deleting || store.posting || !auth.isAuthenticated) return false;
    store.deleting = selected;
    store.deletion = { commentId: selected.item.id, isDeleting: true, error: null, retry: null }; emit();
    try {
      await mediaInteractionRequest(`/api/media-interactions/comments/${encodeURIComponent(selected.item.id)}`, {
        method: 'DELETE', body: JSON.stringify({ projectId: selected.item.projectId, attachmentId: selected.item.attachmentId, pageIndex: selected.item.pageIndex }),
      }, true, store.accountId);
      broadcast({ deletedId: selected.item.id });
      if (!scoped()) return false;
      for (const candidate of store.entries.values()) {
        const known = candidate.confirmed.has(selected.item.id) || candidate.items.some(item => item.id === selected.item.id);
        if (known && candidate.totalCount !== null) candidate.totalCount = Math.max(0, candidate.totalCount - 1);
        candidate.confirmed.delete(selected.item.id); candidate.items = candidate.items.filter(item => item.id !== selected.item.id);
      }
      store.selected = null; store.deletion = null; selected.entry.invalidated = true; void read(selected.entry);
      return true;
    } catch (error) {
      if (!scoped()) return false;
      const retry = () => { if (scoped() && store.selected === selected) void confirmRef.current(); };
      store.deletion = { commentId: selected.item.id, isDeleting: false, error: failure(error, 'That comment could not be removed.'), retry };
      return false;
    } finally { if (scoped()) {
      store.deleting = null;
      const active = visible.current;
      if (active.enabled && active.entry?.invalidated && !active.entry.loading) void read(active.entry);
      emit();
    } }
  }, [auth.isAuthenticated, broadcast, emit, read, scoped, store]);
  confirmRef.current = confirmDelete;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { store.mounted = true; return () => { store.mounted = false; for (const candidate of store.entries.values()) candidate.read++; }; }, [store]);
  useEffect(() => {
    if (!store.projectId) return;
    return subscribeProjectPageCommentChanges(store.projectId, (change?: Change) => {
      if (!scoped() || store.ignoreChange) return;
      for (const candidate of store.entries.values()) {
        candidate.read++; candidate.loading = false; candidate.loadingMore = false;
        candidate.invalidated = true;
        if (change?.comment && matches(candidate.target, change.comment)) {
          const known = candidate.confirmed.has(change.comment.id) || candidate.items.some(item => item.id === change.comment?.id);
          if (!known && candidate.totalCount !== null) candidate.totalCount++;
          candidate.confirmed.set(change.comment.id, change.comment); candidate.items = merge([...candidate.items, change.comment]);
          candidate.loaded = true; candidate.phase = 'ready';
        }
        if (change?.deletedId) {
          const known = candidate.confirmed.has(change.deletedId) || candidate.items.some(item => item.id === change.deletedId);
          if (known && candidate.totalCount !== null) candidate.totalCount = Math.max(0, candidate.totalCount - 1);
          candidate.confirmed.delete(change.deletedId); candidate.items = candidate.items.filter(item => item.id !== change.deletedId);
        }
      }
      const active = visible.current;
      if (active.enabled && active.entry && !store.posting && !store.deleting) void read(active.entry);
      else emit();
    });
  }, [emit, read, scoped, store]);
  useEffect(() => { if (enabled && entry && (!entry.loaded || entry.invalidated)) void read(entry); }, [enabled, entry, read]);

  return { target: entry?.target ?? null, items: entry?.items ?? [], totalCount: entry?.totalCount ?? null,
    phase: entry?.phase ?? 'ready', loadError: entry?.loadError ?? null,
    reload: () => { if (entry && usable(entry)) void read(entry); }, hasMore: Boolean(entry?.cursor),
    loadMore: () => { if (entry && usable(entry)) void read(entry, entry.failedAppend !== false); }, isLoadingMore: entry?.loadingMore ?? false,
    composer: entry?.composer ?? emptyComposer(), setBody: body => { if (entry && usable(entry)) {
      entry.composer = { ...entry.composer, body, error: null, errorCode: null, retry: null }; emit();
    } }, submit: () => entry ? send(entry) : Promise.resolve(false), lastPosted: entry?.lastPosted ?? null,
    canWrite: auth.isAuthenticated, postingTarget: store.posting?.target ?? null, isPostingAny: store.posting !== null,
    deletionRequestId: store.selected?.item.id ?? null, deletionTarget: store.selected ? { ...store.selected.entry.target } : null,
    requestDelete: commentId => { if (!entry || !usable(entry) || store.deleting || store.posting) return;
      const item = entry.items.find(comment => comment.id === commentId && comment.canDelete);
      if (item) { store.selected = { entry, item }; store.deletion = null; emit(); }
    }, cancelDelete: () => { if (scoped() && !store.deleting) { store.selected = null; store.deletion = null; emit(); } },
    confirmDelete, deletion: store.deletion };
}
