import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { mediaInteractionRequest } from './mediaInteractionRequest';
import { subscribeProjectPageCommentChanges } from './projectPageCommentChanges';

type Scope = { projectId: string | null; accountId: string | null; loginSession: object };
type State = { scope: Scope; count: number | null; isLoading: boolean; error: string | null };

/** Exact page-comment total; project-level comments retain their own lifecycle. */
export function useProjectPageCommentCount(projectId: string | null): {
  count: number | null; isLoading: boolean; error: string | null; reload: () => void;
} {
  const auth = useAuth();
  const accountId = auth.user?.id ?? null;
  const scope = useMemo<Scope>(() => ({ projectId, accountId, loginSession: auth.loginSession }),
    [projectId, accountId, auth.loginSession]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const lifecycle = useRef({ mounted: false, request: 0 }).current;
  const [state, setState] = useState<State | null>(null);
  const reload = useCallback(() => {
    if (!scope.projectId || !lifecycle.mounted || currentScope.current !== scope) return;
    const request = ++lifecycle.request;
    const current = () => lifecycle.mounted && currentScope.current === scope && lifecycle.request === request;
    setState({ scope, count: null, isLoading: true, error: null });
    const query = new URLSearchParams({ projectId: scope.projectId });
    void mediaInteractionRequest<{ projectId: string; count: number }>(
      `/api/media-interactions/project-comment-count?${query}`, undefined, false, scope.accountId,
    ).then(result => {
      if (!current()) return;
      if (result.projectId !== scope.projectId || !Number.isSafeInteger(result.count) || result.count < 0) {
        throw new Error('The project comment count could not be loaded.');
      }
      setState({ scope, count: result.count, isLoading: false, error: null });
    }).catch(error => {
      if (!current()) return;
      setState({ scope, count: null, isLoading: false,
        error: error instanceof Error ? error.message : 'The project comment count could not be loaded.' });
    });
  }, [scope, lifecycle]);

  useEffect(() => {
    lifecycle.mounted = true;
    reload();
    const unsubscribe = scope.projectId ? subscribeProjectPageCommentChanges(scope.projectId, reload) : undefined;
    return () => {
      lifecycle.mounted = false;
      lifecycle.request++;
      unsubscribe?.();
    };
  }, [scope, reload, lifecycle]);

  const visible = state?.scope === scope ? state : null;
  return { count: projectId ? visible?.count ?? null : null,
    isLoading: Boolean(projectId) && (visible?.isLoading ?? true),
    error: projectId ? visible?.error ?? null : null, reload };
}
