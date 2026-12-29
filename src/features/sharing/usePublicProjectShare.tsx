import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePresentation } from '../../presentation/usePresentation';
import { copyPublicLink } from '../../utils/copyPublicLink';

type ShareScope = { projectId: string | null; title: string; url: string; enabled: boolean; presentation: string };
type ShareFeedback = { scope: ShareScope; manual: boolean };

/** Public project links use the system share sheet or the existing copy helper. */
export function usePublicProjectShare({ projectId, title, url, enabled, linkLabel = 'Public project link' }: {
  projectId: string | null; title: string; url: string; enabled: boolean; linkLabel?: string;
}) {
  const presentation = usePresentation();
  const scope = useMemo<ShareScope>(() => ({ projectId, title, url, enabled, presentation }),
    [projectId, title, url, enabled, presentation]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const lifecycle = useRef({ mounted: true, request: 0, pending: false }).current;
  const [result, setResult] = useState<ShareFeedback | null>(null);
  useEffect(() => {
    lifecycle.mounted = true;
    return () => { lifecycle.mounted = false; lifecycle.request++; lifecycle.pending = false; };
  }, [lifecycle]);
  useEffect(() => {
    lifecycle.request++; lifecycle.pending = false; setResult(null);
    return () => { lifecycle.request++; lifecycle.pending = false; };
  }, [scope, lifecycle]);

  const share = useCallback(async () => {
    if (!lifecycle.mounted || currentScope.current !== scope || !enabled || !projectId || !url || lifecycle.pending) return;
    const request = ++lifecycle.request;
    const current = () => lifecycle.mounted && currentScope.current === scope && lifecycle.request === request;
    lifecycle.pending = true; setResult(null);
    try {
      if (presentation === 'mobile' && typeof navigator.share === 'function') {
        try {
          // Invoke inside the native activation, before any asynchronous work.
          await navigator.share({ title, url });
          return;
        } catch (caught) {
          if (!current() || (caught as { name?: string } | null)?.name === 'AbortError') return;
        }
      }
      if (!current()) return;
      try { await copyPublicLink(url); if (current()) setResult({ scope, manual: false }); }
      catch { if (current()) setResult({ scope, manual: true }); }
    } finally { if (current()) lifecycle.pending = false; }
  }, [scope, lifecycle, enabled, projectId, url, presentation, title]);

  const visible = result?.scope === scope ? result : null;
  const feedback = visible ? visible.manual
    ? <div className="public-project-share-feedback" role="status">
        <p>Copy this link:</p>
        <input aria-label={linkLabel} readOnly value={url} onFocus={event => event.currentTarget.select()}
          onClick={event => event.currentTarget.select()} />
      </div>
    : <p className="public-project-share-feedback" role="status">Link copied</p>
    : null;
  return { share, feedback };
}
