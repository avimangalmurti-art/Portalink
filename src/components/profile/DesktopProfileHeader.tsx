import React, { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Profile } from '../../types/domain';
import { usePresentation } from '../../presentation/usePresentation';
import { CreatorAvatar } from './CreatorAvatar';

type Props = {
  profile: Pick<Profile, 'id' | 'name' | 'avatar'>;
  displayName?: string;
  navigation?: ReactNode;
  leadingActions?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  active?: boolean;
  navigationWhenCompact?: boolean;
  onCompactChange?: (compact: boolean) => void;
};

/** The expanded identity scrolls away; this navigation keeps its place. */
export function DesktopProfileHeader({ profile, displayName = profile.name, navigation, leadingActions, actions, children, active = true, navigationWhenCompact = false, onCompactChange }: Props) {
  const isMobile = usePresentation() === 'mobile';
  const markerRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  useLayoutEffect(() => {
    setCompact(false);
    const marker = markerRef.current;
    if (isMobile || !active || !marker) return;
    let root: HTMLElement | null = null;
    for (let parent = marker.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
      if (/(auto|scroll|overlay)/.test(getComputedStyle(parent).overflowY)) { root = parent; break; }
    }
    const update = (entry?: IntersectionObserverEntry) => {
      const top = entry?.rootBounds?.top ?? (root ? root.getBoundingClientRect().top + root.clientTop : 0);
      const next = (entry?.boundingClientRect.top ?? marker.getBoundingClientRect().top) < top;
      setCompact(current => current === next ? current : next);
    };
    update();
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(entries => {
        if (entries[0]) update(entries[0]);
      }, { root, threshold: [0, 1] });
      observer.observe(marker);
      return () => observer.disconnect();
    }
    // Keep the same boundary in browsers without intersection observation.
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
    };
    const scroller = root ?? window;
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [profile.id, isMobile, active]);

  useLayoutEffect(() => { onCompactChange?.(compact); }, [compact, onCompactChange]);

  if (isMobile) return null;
  return <>
    <div ref={markerRef} className="desktop-profile-header-marker" data-desktop-profile-header-marker="" aria-hidden="true" />
    <header className="desktop-profile-header" data-compact={compact ? '' : undefined} data-profile-id={profile.id}>
      {(compact || leadingActions || actions || (navigation && !navigationWhenCompact)) && <div className="desktop-profile-header-row">
        {leadingActions && <div className="desktop-profile-header-leading-actions">{leadingActions}</div>}
        <div className="desktop-profile-condensed-identity" aria-hidden={!compact}>
          <CreatorAvatar name={displayName} avatar={profile.avatar} shape="squircle" className="desktop-profile-condensed-avatar" />
          <span className="desktop-profile-condensed-name">{displayName}</span>
        </div>
        {navigation && (!navigationWhenCompact || compact) && <div className="desktop-profile-views">{navigation}</div>}
        {actions && <div className="desktop-profile-header-actions">{actions}</div>}
      </div>}
      {children}
    </header>
  </>;
}
