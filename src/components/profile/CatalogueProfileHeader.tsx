import React, { type ReactNode } from 'react';
import type { Profile } from '../../types/domain';
import type { ImagePosition } from '../../types/imageCrop';
import { imagePositionStyle } from '../../utils/imageCrop';
import { ProfileAvatar } from './ProfileAvatar';
import './catalogue-profile-header.css';

export type CatalogueProfileHeaderProps = {
  profile: Pick<Profile, 'id' | 'name' | 'avatar' | 'location'>;
  navigation: ReactNode;
  zoom: ReactNode;
  links: ReactNode;
  catalogue: boolean;
  /** In-app controls are supplied by the caller; shared catalogues omit them. */
  actions?: ReactNode;
  leadingActions?: ReactNode;
  /** Presentation only. Uploading and profile persistence belong to the caller. */
  bannerSrc?: string;
  bannerPosition?: ImagePosition | null;
  highContrast?: boolean;
};

/** One identity composition; actions and permissions remain with the caller. */
export function CatalogueProfileHeader({ profile, navigation, zoom, links, catalogue, actions, leadingActions, bannerSrc, bannerPosition, highContrast = false }: CatalogueProfileHeaderProps) {
  return <header className="catalogue-profile-header" data-catalogue-profile-header="" data-profile-id={profile.id}
    data-banner={bannerSrc ? '' : undefined} data-high-contrast={highContrast || undefined}
    data-has-actions={actions ? '' : undefined} data-has-leading-actions={leadingActions ? '' : undefined}>
    {bannerSrc && <div className="catalogue-profile-banner" aria-hidden="true">
      <img src={bannerSrc} alt="" draggable={false} style={bannerPosition ? imagePositionStyle(bannerPosition) : undefined} />
    </div>}
    {(actions || leadingActions) && <div className="catalogue-profile-controls">
      {leadingActions && <div className="catalogue-profile-leading">{leadingActions}</div>}
      {actions && <div className="catalogue-profile-actions">{actions}</div>}
    </div>}
    <div className="catalogue-profile-identity">
      <div className="catalogue-profile-avatar">
        <ProfileAvatar name={profile.name} avatar={profile.avatar} size="profile" priority="viewport" />
      </div>
      <div className="catalogue-profile-copy">
        <h1 className="catalogue-profile-name">{profile.name}</h1>
        <p className="catalogue-profile-location" aria-hidden={!profile.location || undefined}>{profile.location || '\u00a0'}</p>
        <div className="catalogue-profile-navigation">{navigation}</div>
        <div className="catalogue-profile-zoom-space" hidden={!catalogue} aria-hidden={!catalogue || undefined}
          ref={element => { if (element) element.inert = !catalogue; }}>
          {zoom}
        </div>
      </div>
    </div>
    <div className="catalogue-profile-links-row">{links}</div>
  </header>;
}
