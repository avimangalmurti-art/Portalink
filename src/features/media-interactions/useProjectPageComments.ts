import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { mediaInteractionRequest } from './mediaInteractionRequest';
import { subscribeProjectPageCommentChanges } from './projectPageCommentChanges';
import type { MediaComment } from './useMediaInteractions';

export type ProjectPageComment = MediaComment & { projectId: string; attachmentId: string; pageIndex: number };
export type ProjectPageCommentsLifecycle = {
  phase: 'loading' | 'ready' | 'error'; items: ProjectPageComment[]; totalCount: number | null;
  error: string | null; reload: () => void; hasMore: boolean; loadMore: () => void; isLoadingMore: boolean;
};
type Scope = { projectId: string | null; accountId: string | null; loginSession: object };
type Page = { projectId: string; items: ProjectPageComment[]; totalCount: number; nextCursor: string | null };
type State = Omit<ProjectPageCommentsLifecycle, 'reload' | 'loadMore'> & { scope: Scope; cursor: string | null };

function validPage(page: Page, projectId: string): boolean {
  return Boolean(page && page.projectId === projectId && Number.isSafeInteger(page.totalCount) && page.totalCount >= 0
    && (page.nextCursor === null || typeof page.nextCursor === 'string' && page.nextCursor.length > 0 && page.nextCursor.length <= 2_048)
    && Array.isArray(page.items) && page.items.length <= 100 && page.items.every(item => item
      && item.projectId === projectId && typeof item.id === 'string' && item.id.length > 0
      && typeof item.attachmentId === 'string' && item.attachmentId.length > 0 && item.attachmentId.length <= 1_024
      && Number.isSafeInteger(item.pageIndex) && item.pageIndex >= 0 && item.pageIndex <= 10_000
      && typeof item.body === 'string' && typeof item.authorName === 'string'
      && (item.authorAvatarUrl === null || typeof item.authorAvatarUrl === 'string')
      && typeof item.createdAt === 'string' && typeof item.canDelete === 'boolean'));
}

/** One bounded project read, with further pages loaded only on request. */
export function useProjectPageComments(projectId: string | null): ProjectPageCommentsLifecycle {
  const auth = useAuth();
  const accountId = auth.user?.id ?? null;
  const scope = useMemo<Scope>(() => ({ projectId, accountId, loginSession: auth.loginSession }),
    [projectId, accountId, auth.loginSession]);
  const currentScope = useRef(scope); currentScope.current = scope;
  const confirmed = useMemo(() => ({ scope, added: new Map<string, ProjectPageComment>(), deleted: new Set<string>() }), [scope]);
  const mergeConfirmed = useCallback((items: ProjectPageComment[]) => {
    const merged = new Map([...items, ...confirmed.added.values()].map(item => [item.id, item]));
    return [...merged.values()].filter(item => !confirmed.deleted.has(item.id));
  }, [confirmed]);
  const lifecycle = useRef({ mounted: false, request: 0, loading: false }).current;
  const [state, setState] = useState<State | null>(null);
  const currentState = useRef(state); currentState.current = state;
  const read = useCallback((append: boolean) => {
    const id = scope.projectId;
    if (!id || !lifecycle.mounted || currentScope.current !== scope) return;
    const previous = currentState.current?.scope === scope ? currentState.current : null;
    if (append && (lifecycle.loading || previous?.phase !== 'ready' || !previous.cursor)) return;
    const cursor = append ? previous?.cursor : null;
    const request = ++lifecycle.request;
    lifecycle.loading = true;
    const current = () => lifecycle.mounted && currentScope.current === scope && lifecycle.request === request;
    const retaining = confirmed.added.size > 0 || confirmed.deleted.size > 0;
    const pending: State = append && previous ? { ...previous, isLoadingMore: true, error: null }
      : retaining && previous ? { ...previous, items: mergeConfirmed(previous.items), error: null }
      : { scope, phase: 'loading', items: [], totalCount: null, cursor: null, hasMore: false, isLoadingMore: false, error: null };
    currentState.current = pending; setState(pending);
    const query = new URLSearchParams({ projectId: id });
    if (cursor) query.set('cursor', cursor);
    void mediaInteractionRequest<Page>(`/api/media-interactions/project-comments?${query}`, undefined, false, scope.accountId)
      .then(page => {
        if (!current()) return;
        if (!validPage(page, id) || cursor && page.nextCursor === cursor) throw new Error('The project page comments could not be loaded.');
        for (const item of page.items) confirmed.added.delete(item.id);
        if (!append && page.nextCursor === null) confirmed.added.clear();
        const items = mergeConfirmed([...(append ? previous?.items ?? [] : []), ...page.items]);
        const unique = new Map(items.map(item => [item.id, item]));
        const next: State = { scope, phase: 'ready', items: [...unique.values()], totalCount: page.totalCount,
          cursor: page.nextCursor, hasMore: page.nextCursor !== null, isLoadingMore: false, error: null };
        currentState.current = next; setState(next);
      }).catch(error => {
        if (!current()) return;
        const message = error instanceof Error ? error.message : 'The project page comments could not be loaded.';
        const next: State = (append || retaining) && previous ? { ...previous, items: mergeConfirmed(previous.items), isLoadingMore: false, error: message }
          : { scope, phase: 'error', items: [], totalCount: null, cursor: null, hasMore: false, isLoadingMore: false, error: message };
        currentState.current = next; setState(next);
      }).finally(() => { if (current()) lifecycle.loading = false; });
  }, [scope, lifecycle, confirmed, mergeConfirmed]);
  const reload = useCallback(() => read(false), [read]);
  const loadMore = useCallback(() => read(true), [read]);
  useEffect(() => {
    lifecycle.mounted = true; lifecycle.loading = false;
    reload();
    const id = scope.projectId;
    const unsubscribe = id ? subscribeProjectPageCommentChanges(id, change => {
      if (currentScope.current !== scope) return;
      const comment = change?.comment;
      if (comment && validPage({ projectId: id, items: [comment], totalCount: 1, nextCursor: null }, id)) {
        confirmed.added.set(comment.id, comment); confirmed.deleted.delete(comment.id);
      }
      if (change?.deletedId) { confirmed.added.delete(change.deletedId); confirmed.deleted.add(change.deletedId); }
      reload();
    }) : undefined;
    return () => { lifecycle.mounted = false; lifecycle.loading = false; lifecycle.request++; unsubscribe?.(); };
  }, [scope, reload, lifecycle, confirmed]);
  const visible = state?.scope === scope ? state : null;
  return { phase: projectId ? visible?.phase ?? 'loading' : 'ready', items: projectId ? visible?.items ?? [] : [],
    totalCount: projectId ? visible?.totalCount ?? null : null, error: projectId ? visible?.error ?? null : null,
    hasMore: Boolean(projectId && visible?.hasMore), isLoadingMore: Boolean(projectId && visible?.isLoadingMore), reload, loadMore };
}
