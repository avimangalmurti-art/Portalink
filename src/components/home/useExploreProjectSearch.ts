import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileData } from '../../contexts/ProfileDataContext';
import { useServices } from '../../contexts/ServicesContext';
import type { Id, ProjectView } from '../../types/domain';
import { matchesExploreProject } from './exploreProjectSearch';

type SearchResult = { identity: object; ids: Set<Id>; error: string | null };

/** Search the complete note on the server while cards receive bounded excerpts. */
export function useExploreProjectSearch(projects: ProjectView[], query: string, enabled = true) {
  const { discovery } = useServices();
  const { user, loginSession } = useAuth();
  const { scope } = useProfileData();
  const accountId = user?.id ?? null;
  const searchQuery = enabled ? query.trim() : '';
  const remote = typeof discovery.matchExploreProjects === 'function';
  const [attempt, setAttempt] = useState(0);
  const identity = useMemo(() => ({ discovery, accountId, loginSession, scope, projects, searchQuery, attempt }),
    [discovery, accountId, loginSession, scope, projects, searchQuery, attempt]);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [result, setResult] = useState<SearchResult | null>(null);
  const retry = useCallback(() => setAttempt(value => value + 1), []);

  useEffect(() => {
    const matchProjects = discovery.matchExploreProjects;
    if (!searchQuery || !matchProjects || projects.length === 0) return;
    let cancelled = false;
    const isCurrent = () => !cancelled && currentIdentity.current === identity;
    const timer = setTimeout(() => {
      void (async () => {
        const ids = new Set<Id>();
        // Bound request payloads, and do not fan out as pagination grows.
        for (let index = 0; index < projects.length; index += 200) {
          if (!isCurrent()) return;
          const batch = projects.slice(index, index + 200).map(view => view.project.id);
          const matched = await matchProjects.call(discovery, batch, searchQuery);
          if (!isCurrent()) return;
          matched.forEach(id => ids.add(id));
        }
        if (isCurrent()) setResult({ identity, ids, error: null });
      })().catch(() => {
        if (isCurrent()) setResult({ identity, ids: new Set(), error: 'Explore search is unavailable. Try again.' });
      });
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [identity, searchQuery, projects, discovery]);

  if (!searchQuery) return { projects, pending: false, error: null, retry };
  // Local services intentionally hold complete prototype records. A configured
  // service supplies the remote method and must report its own unavailable RPC.
  if (!remote) return { projects: projects.filter(view => matchesExploreProject(view, searchQuery)), pending: false, error: null, retry };
  const current = result?.identity === identity ? result : null;
  return {
    projects: current ? projects.filter(view => current.ids.has(view.project.id)) : [],
    pending: projects.length > 0 && !current,
    error: current?.error ?? null,
    retry,
  };
}
