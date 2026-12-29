type Listener = () => void;
const listeners = new Map<string, Set<Listener>>();

/** Invalidates only a visible count; it never caches identity, counts or bodies. */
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
export function notifyProjectPageCommentsChanged(projectId: string): void {
  for (const listener of listeners.get(projectId) ?? []) {
    try { listener(); } catch { /* A badge refresh cannot change a confirmed comment. */ }
  }
}
