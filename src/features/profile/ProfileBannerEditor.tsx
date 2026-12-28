import React, { useId, useRef } from 'react';
import type { ImagePosition } from '../../types/imageCrop';
import type { Profile } from '../../types/domain';
import { CENTER_IMAGE_POSITION, imagePositionStyle } from '../../utils/imageCrop';
import { ImageRepositionDialog } from '../../components/media/ImageRepositionDialog';
import { CatalogueBannerPreview } from '../../components/profile/CatalogueProfileHeader';
import type { BannerSelection } from './useBannerSelection';
import './profileBannerEditor.css';

type ProfileBannerEditorProps = {
  selection: BannerSelection;
  currentUrl?: string | null;
  currentPosition?: ImagePosition | null;
  aspectRatio?: number;
  profile?: Pick<Profile, 'id' | 'name' | 'avatar' | 'location'>;
  disabled: boolean;
};

/** Owner editor only; the public header receives the saved URL, never this control. */
export function ProfileBannerEditor({ selection, currentUrl, currentPosition, aspectRatio = 6, profile, disabled }: ProfileBannerEditorProps) {
  const input = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const helperId = useId();
  const errorId = useId();
  const preview = selection.banner === null ? null : selection.previewUrl ?? currentUrl;
  const position = selection.position === undefined ? currentPosition : selection.position;
  const ratio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 6;
  const locked = disabled || selection.busy;
  const crop = selection.crop;
  return <section className="profile-settings-section profile-banner-editor" aria-labelledby={headingId}>
    <h2 id={headingId} className="profile-settings-section-title">Banner</h2>
    <div className="profile-settings-group">
      {preview && <div className="profile-banner-editor-preview"><div className="profile-banner-editor-viewport" style={{ aspectRatio: ratio }}>
        <img src={preview} alt="Banner preview" draggable={false} style={imagePositionStyle(position ?? CENTER_IMAGE_POSITION)} />
        {profile && <div className="profile-banner-preview-overlay"><CatalogueBannerPreview profile={profile} aspectRatio={ratio} overlayOnly /></div>}
      </div></div>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" tabIndex={-1}
        aria-label="Choose banner image" disabled={locked} onChange={event => {
          const file = event.currentTarget.files?.[0] ?? null;
          event.currentTarget.value = '';
          if (!locked && file) void selection.select(file);
        }} />
      <button type="button" className="profile-settings-row profile-settings-action" disabled={locked}
        aria-describedby={selection.error ? `${helperId} ${errorId}` : helperId} onClick={() => { if (!locked) input.current?.click(); }}>
        {preview ? 'Replace banner' : 'Upload banner'}
      </button>
      {preview && <button type="button" className="profile-settings-row profile-settings-action" disabled={locked} aria-haspopup="dialog"
        onClick={() => { if (!locked) selection.reposition(currentUrl, currentPosition); }}>Crop and reposition banner</button>}
      {preview && <button type="button" className="profile-settings-row profile-settings-danger" disabled={locked} onClick={selection.remove}>Remove banner</button>}
      {(selection.dirty || selection.error || selection.busy) && <button type="button" className="profile-settings-row profile-settings-action" disabled={disabled} onClick={selection.reset}>Undo banner changes</button>}
    </div>
    <p id={helperId} className="profile-settings-helper">Appears on your profile and Public Catalogue. PNG, JPEG, WebP or GIF, up to 4 MB. Changes are saved with your profile.</p>
    {selection.busy ? <p className="profile-settings-helper" role="status" aria-live="polite">{selection.preparing ? 'Preparing banner…' : 'Finish cropping or cancel to return to your profile changes.'}</p> :
      selection.dirty && !selection.error ? <p className="profile-settings-helper" role="status">Banner changes have not been saved yet.</p> : null}
    {selection.error && <p id={errorId} className="profile-settings-error" role="alert">{selection.error}</p>}
    {crop && <ImageRepositionDialog key={crop.id} title="Crop and reposition banner" source={crop.source} alt="Banner"
      aspectRatio={ratio} initialPosition={crop.position} saveLabel="Done" disabled={disabled}
      previewClassName="catalogue-banner-position-preview" previewOverlay={profile ? <CatalogueBannerPreview profile={profile} aspectRatio={ratio} overlayOnly /> : undefined}
      onClose={() => selection.cancelCrop(crop.id)} onSavePosition={next => {
        if (!selection.applyCrop(crop.id, next)) throw new Error('This banner is no longer being edited. Choose it again.');
      }} />}
  </section>;
}
