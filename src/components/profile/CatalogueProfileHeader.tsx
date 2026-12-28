import React, { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AudioLinesIcon, InfoIcon } from 'lucide-react';
import type { Profile } from '../../types/domain';
import type { ImagePosition } from '../../types/imageCrop';
import { imagePositionStyle } from '../../utils/imageCrop';
import { ProfileAvatar } from './ProfileAvatar';
import { DesktopProfileHeader } from './DesktopProfileHeader';
import './catalogue-profile-header.css';

type Identity = Pick<Profile, 'id' | 'name' | 'avatar' | 'location'>;
export type CatalogueProfileHeaderProps = {
  profile: Identity;
  navigation: ReactNode;
  links: ReactNode;
  /** In-app controls are supplied by the caller; shared catalogues omit them. */
  actions?: ReactNode;
  leadingActions?: ReactNode;
  /** Presentation only. Uploading and profile persistence belong to the caller. */
  bannerSrc?: string;
  bannerPosition?: ImagePosition | null;
  highContrast?: boolean;
  active?: boolean;
};

type SurfaceProps = Omit<CatalogueProfileHeaderProps, 'active'> & { preview?: boolean; overlayOnly?: boolean; aspectRatio?: number; reserveActionsSpace?: boolean };

/** The same identity and shade are used on the page and in both banner previews. */
function CatalogueProfileSurface({ profile, navigation, links, actions, leadingActions, bannerSrc, bannerPosition,
  highContrast = false, preview = false, overlayOnly = false, aspectRatio = 6, reserveActionsSpace = false }: SurfaceProps) {
  const headerRef = useRef<HTMLElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const header = headerRef.current, copy = copyRef.current;
    if (!header || !copy) return;
    const measure = () => {
      const bounds = header.getBoundingClientRect();
      if (!bounds.width) return;
      const scale = preview ? Math.min(1, bounds.width / (aspectRatio * 164)) : 1;
      header.style.setProperty('--catalogue-header-scale', String(scale));
      const text = copy.getBoundingClientRect();
      const end = Math.min(bounds.width, Math.ceil(text.right - bounds.left + 8 * scale));
      header.style.setProperty('--catalogue-shade-end', `${end}px`);
      header.toggleAttribute('data-full-shade', text.width >= bounds.width - 72 * scale);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(header); observer.observe(copy);
    return () => observer.disconnect();
  }, [profile.name, profile.location, preview, aspectRatio]);
  return <header ref={headerRef} className={`catalogue-profile-header${preview ? ' catalogue-profile-preview' : ''}`}
    data-catalogue-profile-header="" data-profile-id={profile.id} data-banner={bannerSrc || overlayOnly ? '' : undefined}
    data-high-contrast={highContrast || undefined} data-has-actions={actions || reserveActionsSpace ? '' : undefined}
    data-has-leading-actions={leadingActions ? '' : undefined} aria-hidden={preview || undefined}
    style={preview ? { aspectRatio } : undefined}>
    {(bannerSrc || overlayOnly) && <div className="catalogue-profile-banner" aria-hidden="true">
      {bannerSrc && <img src={bannerSrc} alt="" draggable={false} style={bannerPosition ? imagePositionStyle(bannerPosition) : undefined} />}
    </div>}
    {(actions || leadingActions) && <div className="catalogue-profile-controls">
      {leadingActions && <div className="catalogue-profile-leading">{leadingActions}</div>}
      {actions && <div className="catalogue-profile-actions">{actions}</div>}
    </div>}
    <div className="catalogue-profile-identity">
      <div className="catalogue-profile-avatar">
        <ProfileAvatar name={profile.name} avatar={profile.avatar} size="profile" priority="viewport" />
      </div>
      <div ref={copyRef} className="catalogue-profile-copy">
        <h1 className="catalogue-profile-name">{profile.name}</h1>
        <p className="catalogue-profile-location" aria-hidden={!profile.location || undefined}>{profile.location || '\u00a0'}</p>
        <div className="catalogue-profile-navigation">{navigation}</div>
        <div className="catalogue-profile-links-row">{links}</div>
      </div>
    </div>
  </header>;
}

/** One identity composition; actions and permissions remain with the caller. */
export function CatalogueProfileHeader({ active = true, actions, leadingActions, ...props }: CatalogueProfileHeaderProps) {
  const [compact, setCompact] = useState(false);
  const compositionRef = useRef<HTMLDivElement>(null);
  const focusLabel = useRef<string | null>(null);
  const changeCompact = useCallback((next: boolean) => {
    if (next === compact) return;
    const focused = document.activeElement;
    if (active && focused instanceof HTMLElement && compositionRef.current?.contains(focused)
      && focused.closest('.catalogue-profile-controls, .desktop-profile-header-actions, .desktop-profile-header-leading-actions')) {
      focusLabel.current = focused.getAttribute('aria-label');
    }
    setCompact(next);
  }, [active, compact]);
  useLayoutEffect(() => {
    const label = focusLabel.current;
    focusLabel.current = null;
    if (!label || !active) return;
    const target = Array.from(compositionRef.current?.querySelectorAll<HTMLElement>('button[aria-label], a[aria-label]') ?? [])
      .find(element => element.getAttribute('aria-label') === label);
    target?.focus({ preventScroll: true });
  }, [compact, active]);
  return <div ref={compositionRef} className="catalogue-profile-composition">
    <CatalogueProfileSurface {...props} reserveActionsSpace={Boolean(actions)} actions={!compact ? actions : undefined} leadingActions={!compact ? leadingActions : undefined} />
    <div className="catalogue-profile-compact">
      <DesktopProfileHeader profile={props.profile} active={active} navigation={props.navigation} navigationWhenCompact
        onCompactChange={changeCompact} actions={compact ? actions : undefined} leadingActions={compact ? leadingActions : undefined} />
    </div>
  </div>;
}

/** Static, inert overlay: crop gestures belong to the image beneath it. */
export function CatalogueBannerPreview({ profile, bannerSrc, bannerPosition, aspectRatio = 6, overlayOnly = false }: {
  profile: Identity; bannerSrc?: string; bannerPosition?: ImagePosition | null; aspectRatio?: number; overlayOnly?: boolean;
}) {
  return <div className="catalogue-banner-preview" aria-hidden="true" ref={element => { if (element) element.inert = true; }}>
    <CatalogueProfileSurface profile={profile} bannerSrc={bannerSrc} bannerPosition={bannerPosition} preview overlayOnly={overlayOnly} aspectRatio={aspectRatio}
      navigation={<div className="journey-toggle"><span data-selected>Catalogue</span><span className="journey-toggle-separator">·</span><span>Timeline</span></div>}
      links={<div className="profile-link-icons"><span><InfoIcon aria-hidden="true" /></span><span><AudioLinesIcon aria-hidden="true" /></span></div>} />
  </div>;
}
