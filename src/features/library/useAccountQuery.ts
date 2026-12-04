import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileData } from '../../contexts/ProfileDataContext';
import { readAccountQuerySnapshot, removeAccountQuerySnapshot, writeAccountQuerySnapshot, type AccountQueryCacheOptions } from './accountQueryCache';

// Keep navigation snapshots within the same service/visibility pair, including
// across hook remounts, without letting a block change reuse the old namespace.
const visibilityCacheScopes = new WeakMap<object, WeakMap<object, object>>();
function cacheScopeFor(service: object, visibility: object): object {
  let scopes = visibilityCacheScopes.get(service);
  if (!scopes) { scopes = new WeakMap(); visibilityCacheScopes.set(service, scopes); }
  let scope = scopes.get(visibility);
  if (!scope) { scope = {}; scopes.set(visibility, scope); }
  return scope;
}

/** Never display a previous account's response, including during sign-out. */
export function useAccountQuery<T>(query: () => Promise<T>, cache?: AccountQueryCacheOptions) {
  const auth = useAuth();
  const { scope: visibilityScope } = useProfileData();
  const account = auth.isAuthenticated === false ? null : auth.user?.id ?? null;
  const session = cache && auth.session?.user.id === account ? auth.session : null;
  const key = cache?.key ?? null;
  const service = cache?.scope ?? null;
  const cacheScope = useMemo(() => service ? cacheScopeFor(service, visibilityScope) : null, [service, visibilityScope]);
  const identity = useMemo(() => ({ account, session, key, service, visibilityScope }), [account, session, key, service, visibilityScope]);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ account: string; identity: typeof identity; query: typeof query; data?: T; error?: string; fetchedAt?: number } | null>(null);
  const [refresh, setRefresh] = useState<typeof identity | null>(null);
  useEffect(() => {
    let current = true;
    setResult(null);
    setRefresh(account ? identity : null);
    if (account) void query().then((data) => {
      if (!current || currentIdentity.current !== identity) return;
      const fetchedAt = Date.now();
      if (session && cacheScope && key !== null) writeAccountQuerySnapshot(session, cacheScope, key, { data, fetchedAt });
      setResult({ account, identity, query, data, fetchedAt });
      setRefresh(null);
    }).catch((error: unknown) => {
      if (!current || currentIdentity.current !== identity) return;
      // A failed permission check must not leave a private snapshot visible.
      if (session && cacheScope && key !== null) removeAccountQuerySnapshot(session, cacheScope, key);
      setResult({ account, identity, query, error: error instanceof Error ? error.message : 'Unable to load. Please try again.' });
      setRefresh(null);
    });
    return () => { current = false; };
  }, [account, identity, query, attempt, session, cacheScope, key]);
  const response = result?.account === account && result?.query === query && result?.identity === identity ? result : null;
  const snapshot = account && session && cacheScope && key !== null ? readAccountQuerySnapshot<T>(session, cacheScope, key) : undefined;
  const visible = response ?? snapshot;
  return {
    data: visible?.data,
    error: response?.error,
    fetchedAt: visible?.fetchedAt ?? null,
    loading: !!account && !visible,
    refreshing: !!account && refresh === identity,
    retry: () => setAttempt((n) => n + 1),
  };
}
