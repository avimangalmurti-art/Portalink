import type { ProjectPageComment } from './useProjectPageComments';
export type ProjectPageCommentChange = { comment?: ProjectPageComment; deletedId?: string };
type Listener = (change?: ProjectPageCommentChange) => void;
const listeners = new Map<string, Set<Listener>>();

/** Broadcasts confirmed changes to project/page views; the bus itself caches no rows or counts. */
export function subscribeProjectPageCommentChanges(projectId: string, listener: Listener): () => void {
  const project = listeners.get(projectId) ?? new Set<Listener>();
  listeners.set(projectId, project);
  project.add(listener);
  return () => {
    project.delete(listener);
    if (project.size === 0 && listeners.get(projectId) === project) listeners.delete(projectId);
  };
}

/** Called only after an existing page-comment write has been confirmed. */
export function notifyProjectPageCommentsChanged(projectId: string, change?: ProjectPageCommentChange): void {
  for (const listener of listeners.get(projectId) ?? []) {
    try { listener(change); } catch { /* A badge refresh cannot change a confirmed comment. */ }
  }
}
