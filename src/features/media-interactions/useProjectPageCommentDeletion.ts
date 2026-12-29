import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { mediaInteractionRequest } from './mediaInteractionRequest';
import { notifyProjectPageCommentsChanged } from './projectPageCommentChanges';
import type { ProjectPageComment } from './useProjectPageComments';

type Scope = { projectId: string | null; accountId: string | null; loginSession: object };
type State = { scope: Scope; deletingId: string | null; error: string | null };

/** The existing page DELETE API still decides author rights and readable access. */
export function useProjectPageCommentDeletion(projectId: string | null): {
  deleteComment: (item: ProjectPageComment) => Promise<boolean>; deletingId: string | null;
  error: string | null; clearError: () => void;
} {
  const auth = useAuth();
  const accountId = auth.user?.id ?? null;
  const scope = useMemo<Scope>(() => ({ projectId, accountId, loginSession: auth.loginSession }),
    [projectId, accountId, auth.loginSession]);
  const currentScope = useRef(scope); currentScope.current = scope;
  const lifecycle = useRef({ mounted: false, generation: 0, pending: false }).current;
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    lifecycle.mounted = true; lifecycle.pending = false; lifecycle.generation++;
    return () => { lifecycle.mounted = false; lifecycle.pending = false; lifecycle.generation++; };
  }, [scope, lifecycle]);
  const deleteComment = useCallback(async (item: ProjectPageComment): Promise<boolean> => {
    if (!lifecycle.mounted || currentScope.current !== scope || !scope.projectId || !scope.accountId
      || lifecycle.pending || item.projectId !== scope.projectId || !item.canDelete) return false;
    const generation = lifecycle.generation;
    const current = () => lifecycle.mounted && currentScope.current === scope && lifecycle.generation === generation;
    lifecycle.pending = true;
    setState({ scope, deletingId: item.id, error: null });
    try {
      await mediaInteractionRequest(`/api/media-interactions/comments/${encodeURIComponent(item.id)}`, {
        method: 'DELETE', body: JSON.stringify({ projectId: scope.projectId, attachmentId: item.attachmentId, pageIndex: item.pageIndex }),
      }, true, scope.accountId);
      if (!current()) return false;
      setState({ scope, deletingId: null, error: null });
      notifyProjectPageCommentsChanged(scope.projectId, { deletedId: item.id });
      return true;
    } catch (error) {
      if (!current()) return false;
      setState({ scope, deletingId: null, error: error instanceof Error ? error.message : 'That comment could not be removed.' });
      return false;
    } finally { if (current()) lifecycle.pending = false; }
  }, [scope, lifecycle]);
  const clearError = useCallback(() => {
    if (lifecycle.mounted && currentScope.current === scope && !lifecycle.pending) setState({ scope, deletingId: null, error: null });
  }, [scope, lifecycle]);
  const visible = state?.scope === scope ? state : null;
  return { deleteComment, deletingId: visible?.deletingId ?? null, error: visible?.error ?? null, clearError };
}
