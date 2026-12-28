import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useServices } from '../../contexts/ServicesContext';
import type { Profile } from '../../types/domain';
import type { PublicPortalSummary } from '../../types/portals';
import { projectBelongsToPortal } from '../projects/projectPortals';
import { coverThumbnailSources } from '../media/coverThumbnailSources';
import { projectAudioArtwork } from '../media/projectAudioArtwork';

type Backdrop = { src: string; srcSet?: string; width?: number; height?: number };
const portalKey = (portal: PublicPortalSummary) => `${portal.profileId}:${portal.id}`;

/** A public bitmap only: never start a video, document renderer or original read. */
export function portalProjectBackdrop(profile: Profile | null, portal: PublicPortalSummary): Backdrop | null {
  if (!profile || profile.id !== portal.profileId || profile.isPrivate
      || !Array.isArray(profile.categories) || !Array.isArray(profile.projects)
      || !profile.categories.some(category => category.id === portal.id)) return null;
  const first = profile.projects.find(project => project.isPubliclyVisible !== false && projectBelongsToPortal(project, portal.id));
  if (!first) return null;
  const thumbnail = coverThumbnailSources(first.coverThumbnail);
  if (thumbnail) return thumbnail;
  if (first.coverKind) return null;
  const legacy = projectAudioArtwork(first);
  return legacy ? { src: legacy.url } : null;
}

/** Visible WEB cards share one cover-only public bundle per creator and read scope. */
export function usePortalCoverBackdrops(portals: PublicPortalSummary[], enabled: boolean, boundary: object,
  container: RefObject<HTMLUListElement | null>) {
  const { profiles } = useServices();
  const scope = useMemo(() => ({
    enabled, boundary, read: profiles.getSharedProfile?.bind(profiles), live: false,
    requests: new Map<string, Promise<Profile | null>>(), waiting: [] as string[],
    queued: new Set<string>(), failed: new Map<string, string>(),
  }), [enabled, boundary, profiles]);
  const activeReads = useRef(0);
  const resume = useRef<(() => void) | null>(null);
  const current = useRef({ scope, portals });
  current.current = { scope, portals };
  const [result, setResult] = useState<{ scope: typeof scope; backdrops: Record<string, Backdrop> } | null>(null);

  useEffect(() => {
    scope.live = true;
    return () => { scope.live = false; scope.waiting.length = 0; scope.queued.clear(); };
  }, [scope]);

  useEffect(() => {
    if (!scope.enabled || !scope.read || !container.current || !portals.length) return;
    const read = scope.read;
    const publish = (profileId: string, profile: Profile | null) => {
      if (!scope.live || current.current.scope !== scope) return;
      const additions: Record<string, Backdrop> = {};
      for (const portal of current.current.portals) {
        if (portal.profileId !== profileId) continue;
        const key = portalKey(portal), backdrop = portalProjectBackdrop(profile, portal);
        if (backdrop && scope.failed.get(key) !== backdrop.src) additions[key] = backdrop;
      }
      if (!Object.keys(additions).length) return;
      setResult(previous => {
        if (!scope.live || current.current.scope !== scope) return previous;
        const existing = previous?.scope === scope ? previous.backdrops : {};
        if (Object.entries(additions).every(([key, backdrop]) => existing[key]?.src === backdrop.src)) return previous;
        return { scope, backdrops: { ...existing, ...additions } };
      });
    };
    const drain = () => {
      while (scope.live && current.current.scope === scope && activeReads.current < 3 && scope.waiting.length) {
        const profileId = scope.waiting.shift();
        if (profileId === undefined) break;
        scope.queued.delete(profileId);
        if (!current.current.portals.some(portal => portal.profileId === profileId)) continue;
        activeReads.current++;
        const request = Promise.resolve().then(() => scope.live && current.current.scope === scope
          ? read(profileId) : null).catch(() => null);
        scope.requests.set(profileId, request);
        void request.then(profile => publish(profileId, profile)).finally(() => { activeReads.current--; resume.current?.(); });
      }
    };
    const request = (profileId: string) => {
      if (!scope.live || current.current.scope !== scope || !current.current.portals.some(portal => portal.profileId === profileId)) return;
      const cached = scope.requests.get(profileId);
      if (cached) { void cached.then(profile => publish(profileId, profile)); return; }
      if (!scope.queued.has(profileId)) { scope.queued.add(profileId); scope.waiting.push(profileId); drain(); }
    };
    resume.current = drain;
    const cards = [...container.current.querySelectorAll<HTMLElement>('[data-portal-backdrop-profile]')];
    if (typeof IntersectionObserver === 'undefined') {
      // Older browsers still keep the page-size bound and three-read limit.
      cards.forEach(card => request(card.dataset.portalBackdropProfile ?? ''));
      return () => { if (resume.current === drain) resume.current = null; };
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        request((entry.target as HTMLElement).dataset.portalBackdropProfile ?? '');
        observer.unobserve(entry.target);
      }
    }, { root: container.current.closest('.public-portal-search-scroll'), rootMargin: '160px' });
    cards.forEach(card => observer.observe(card));
    return () => { observer.disconnect(); if (resume.current === drain) resume.current = null; };
  }, [scope, portals, container]);

  const onError = (key: string, src: string) => {
    if (!scope.enabled || !scope.live || current.current.scope !== scope) return;
    scope.failed.set(key, src);
    setResult(previous => {
      if (previous?.scope !== scope || previous.backdrops[key]?.src !== src) return previous;
      const backdrops = { ...previous.backdrops };
      delete backdrops[key];
      return { scope, backdrops };
    });
  };
  return { backdrops: result?.scope === scope && enabled ? result.backdrops : {}, onError };
}
