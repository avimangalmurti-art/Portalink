import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { usePresentation } from '../../presentation/usePresentation';
import { CiteSheet } from './CiteSheet';
import { resolveCitationItem, resolveProjectId } from './service';
import type { CitationItem } from './model';

type Scope = { projectId: string | null; accountId: string | null; loginSession: object; viewerId: string | null; presentation: string };
type Opening = { scope: Scope; request: number; item: CitationItem | null; error: string };

/** Whole-project citations never derive their identity from the selected media. */
export function useCiteProject(projectId: string | null) {
  const auth = useAuth();
  const presentation = usePresentation();
  const accountId = auth.user?.id ?? null;
  const scope = useMemo<Scope>(() => ({ projectId, accountId, loginSession: auth.loginSession,
    viewerId: auth.viewerProfileId, presentation }),
  [projectId, accountId, auth.loginSession, auth.viewerProfileId, presentation]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const lifecycle = useRef({ mounted: true, request: 0 }).current;
  const [opening, setOpening] = useState<Opening | null>(null);

  useEffect(() => {
    lifecycle.mounted = true;
    return () => { lifecycle.mounted = false; lifecycle.request++; };
  }, [lifecycle]);
  useEffect(() => {
    lifecycle.request++;
    setOpening(null);
    return () => { lifecycle.request++; };
  }, [scope, lifecycle]);

  const open = useCallback(async (trigger?: HTMLElement) => {
    if (!lifecycle.mounted || currentScope.current !== scope || !projectId) return;
    const token = ++lifecycle.request;
    const current = () => lifecycle.mounted && currentScope.current === scope && lifecycle.request === token;
    // The existing sheet captures this opener and restores focus on dismissal.
    trigger?.focus({ preventScroll: true });
    setOpening({ scope, request: token, item: null, error: '' });
    try {
      const id = await resolveProjectId(projectId);
      if (!current()) return;
      if (!id || id !== `project:${projectId}`) {
        setOpening({ scope, request: token, item: null, error: 'This project is unavailable for citation.' });
        return;
      }
      const item = await resolveCitationItem(id);
      if (!current()) return;
      if (!item || item.kind !== 'project' || item.id !== id || item.projectId !== projectId) {
        setOpening({ scope, request: token, item: null, error: 'This project is unavailable for citation.' });
        return;
      }
      setOpening({ scope, request: token, item, error: '' });
    } catch {
      if (current()) setOpening({ scope, request: token, item: null,
        error: 'Project citation could not be loaded. Check your connection and try again.' });
    }
  }, [scope, projectId, lifecycle]);

  const visible = opening?.scope === scope ? opening : null;
  const close = useCallback(() => {
    if (!lifecycle.mounted || currentScope.current !== scope || !visible || lifecycle.request !== visible.request) return;
    lifecycle.request++;
    setOpening(null);
  }, [scope, visible, lifecycle]);
  const mobileVisible = presentation === 'mobile' && Boolean(visible);
  useEffect(() => {
    if (!mobileVisible) return;
    // Match the managed page-citation sheet: Back invalidates pending reads.
    window.addEventListener('popstate', close, true);
    return () => window.removeEventListener('popstate', close, true);
  }, [mobileVisible, close]);
  return {
    open,
    close,
    isOpen: Boolean(visible),
    isLoading: Boolean(visible && !visible.item && !visible.error),
    // The neighboring project-info popup is keyed by the bare project ID.
    // A distinct key keeps portal reconciliation stable while metadata loads.
    surface: visible ? <CiteSheet key={`project-citation:${projectId}`} item={visible.item}
      opening={{ error: visible.error, onRetry: () => {
        if (currentScope.current === scope && lifecycle.request === visible.request) void open();
      } }} onClose={close} /> : null,
  };
}
