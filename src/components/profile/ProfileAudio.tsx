import React, { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AudioLinesIcon, HeadphonesIcon, MoreHorizontalIcon, PauseIcon, PlayIcon, PlusIcon, RotateCcwIcon, RotateCwIcon, SkipBackIcon, SkipForwardIcon, Volume1Icon, Volume2Icon, XIcon } from 'lucide-react';
import {
  PROFILE_AUDIO_ACCEPT, PROFILE_AUDIO_COVER_ACCEPT, PROFILE_AUDIO_COVER_MAX_BYTES, PROFILE_AUDIO_MAX_BYTES, profileAudioArtwork,
  type ProfileAudioEdit, type ProfileAudioTrack,
} from '../../features/profile/profileAudio';
import { readProfileAudioTags } from '../../features/profile/profileAudioTags';
import {
  chooseProfileAudioOutput, getProfileAudioSnapshot, retryProfileAudioOnGesture, seekProfileAudio, selectProfileAudioTrack,
  setProfileAudioQueue, setProfileAudioVolume, skipProfileAudioTrack, subscribeProfileAudio,
  supportsProfileAudioOutput, supportsProfileAudioVolume, toggleProfileAudio, type ProfileAudioSource,
} from '../../features/profile/profileAudioPlayback';
import { useDialogViewport } from '../../hooks/useDialogViewport';
import { useMenuFocus } from '../../hooks/useMenuFocus';
import { useModalFocus } from '../../hooks/useModalFocus';
import { ScreenBack, useMobileScreenActive } from '../../presentation/mobile/MobileBackNavigation';
import { usePresentation } from '../../presentation/usePresentation';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { ModalPortal } from '../ui/ModalPortal';
import './profile-audio.css';
import './mobile-profile-popup.css';

type ProfileAudioProps = {
  tracks: { track: ProfileAudioTrack; sourceKey: string }[];
  profileId: string;
  profileName: string;
  profileAvatar?: string;
  editable?: boolean;
  onSave?: (trackId: string | null, input: ProfileAudioEdit) => Promise<void>;
  onRemove?: (trackId: string) => Promise<void>;
  disabled?: boolean;
  sharedCatalogue?: boolean;
};

function Waveform() {
  return <span className="profile-audio-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>;
}

function TrackCover({ url, avatar }: { url: string | null; avatar?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const image = [url, avatar].find(src => src && !failed.includes(src));
  return <div className="profile-audio-cover">
    {image ? <img src={image} alt="" onError={() => setFailed(previous => [...previous, image])} />
      : <InterfaceIcon icon={AudioLinesIcon} size="xl" />}
  </div>;
}

function CoverArtPreview({ source }: { source: string | File }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const thumbnail = image.current;
    if (!thumbnail || typeof source === 'string') return;
    const url = URL.createObjectURL(source);
    thumbnail.src = url;
    return () => URL.revokeObjectURL(url);
  }, [source]);

  return <span className="mobile-project-index-cover" data-profile-audio-cover-preview="">
    <img ref={image} src={typeof source === 'string' ? source : undefined} alt="" />
  </span>;
}

function formatAudioTime(seconds: number): string {
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const paddedSeconds = String(totalSeconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}` : `${minutes}:${paddedSeconds}`;
}

function ProfileAudioPlayer({ profileId, source, previous, next }: { profileId: string; source: ProfileAudioSource; previous: boolean; next: boolean }) {
  const playback = useSyncExternalStore(subscribeProfileAudio, getProfileAudioSnapshot, getProfileAudioSnapshot);
  const [hasVolumeControl, setHasVolumeControl] = useState(false);
  const [hasOutputPicker, setHasOutputPicker] = useState(false);
  const [outputError, setOutputError] = useState('');
  useEffect(() => {
    setHasVolumeControl(supportsProfileAudioVolume());
    setHasOutputPicker(supportsProfileAudioOutput());
  }, []);
  const current = playback.key === source.key;
  const wantsPlayback = current && playback.wantsPlayback;
  const duration = current ? playback.duration : 0;
  const position = current ? Math.min(playback.position, duration) : 0;
  const positionLabel = formatAudioTime(position);
  const durationLabel = formatAudioTime(duration);
  const remainingLabel = formatAudioTime(duration - position);
  const interrupted = wantsPlayback && playback.videoOpen;

  return <div className="profile-audio-transport">
    <div className="profile-audio-progress">
      <input type="range" min={0} max={duration || 1} step="any" value={position} disabled={!duration}
        aria-label="Audio position" aria-valuetext={`${positionLabel} of ${durationLabel}`}
        onChange={event => seekProfileAudio(source.key, event.currentTarget.valueAsNumber)} />
      <div className="profile-audio-timestamps" aria-hidden="true"><span>{positionLabel}</span><span>−{remainingLabel}</span></div>
    </div>
    <div className="profile-audio-player-controls">
      <button type="button" className="profile-audio-skip" data-ui-control="icon" data-control-variant="ghost"
        aria-label="Previous track" disabled={!previous} onClick={() => skipProfileAudioTrack(profileId, -1)}>
        <InterfaceIcon icon={SkipBackIcon} size="md" />
      </button>
      <button type="button" className="profile-audio-skip" data-ui-control="icon" data-control-variant="ghost"
        aria-label="Back 10 seconds" disabled={!duration || position <= 0} onClick={() => seekProfileAudio(source.key, position - 10)}>
        <span className="profile-audio-skip-icon" aria-hidden="true"><InterfaceIcon icon={RotateCcwIcon} size="lg" /><span>10</span></span>
      </button>
      <button type="button" className="profile-audio-toggle" data-ui-control="icon" data-control-variant="secondary"
        aria-label={wantsPlayback ? 'Pause audio' : 'Play audio'} onClick={() => toggleProfileAudio(source)}>
        <InterfaceIcon icon={wantsPlayback ? PauseIcon : PlayIcon} size="lg" />
      </button>
      <button type="button" className="profile-audio-skip" data-ui-control="icon" data-control-variant="ghost"
        aria-label="Forward 10 seconds" disabled={!duration || position >= duration} onClick={() => seekProfileAudio(source.key, position + 10)}>
        <span className="profile-audio-skip-icon" aria-hidden="true"><InterfaceIcon icon={RotateCwIcon} size="lg" /><span>10</span></span>
      </button>
      <button type="button" className="profile-audio-skip" data-ui-control="icon" data-control-variant="ghost"
        aria-label="Next track" disabled={!next} onClick={() => skipProfileAudioTrack(profileId, 1)}>
        <InterfaceIcon icon={SkipForwardIcon} size="md" />
      </button>
    </div>
    {hasVolumeControl && <div className="profile-audio-volume">
      <InterfaceIcon icon={Volume1Icon} size="sm" />
      <input type="range" min={0} max={1} step={0.01} value={playback.volume} aria-label="Audio volume"
        aria-valuetext={`${Math.round(playback.volume * 100)}%`}
        onChange={event => setProfileAudioVolume(event.currentTarget.valueAsNumber)} />
      <InterfaceIcon icon={Volume2Icon} size="sm" />
    </div>}
    {hasOutputPicker && <button type="button" className="profile-audio-output" data-ui-control="button" data-ui-shape="action" data-control-variant="secondary"
      onClick={() => {
        setOutputError('');
        void chooseProfileAudioOutput().catch(() => setOutputError('The audio output couldn’t be changed.'));
      }}><InterfaceIcon icon={HeadphonesIcon} size="sm" /> Audio output</button>}
    {interrupted && <p role="status" className="profile-audio-muted">Paused while video is open.</p>}
    {current && playback.error && <p role="status" className="profile-audio-muted">{playback.error}</p>}
    {outputError && <p role="status" className="profile-audio-muted">{outputError}</p>}
  </div>;
}

export function ProfileAudio({ tracks, profileId, profileName, profileAvatar, editable, onSave, onRemove, disabled, sharedCatalogue }: ProfileAudioProps) {
  const presentation = usePresentation();
  const autoplay = presentation === 'mobile' || sharedCatalogue === true;
  const screenActive = useMobileScreenActive();
  const id = useId();
  const coverInput = useRef<HTMLInputElement>(null);
  const shortcut = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const optionsTrigger = useRef<HTMLButtonElement>(null);
  const optionsMenu = useRef<HTMLDivElement>(null);
  const isOpen = useRef(false);
  const tagAttempt = useRef(0);
  const editedDetails = useRef({ title: false, artist: false });
  const saving = useRef(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ProfileAudioEdit | null>(null);
  const [editedTrackId, setEditedTrackId] = useState<string | null>(null);
  const [removeTrackId, setRemoveTrackId] = useState<string | null>(null);
  const [inspectedTrackId, setInspectedTrackId] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readingTags, setReadingTags] = useState(false);
  const [error, setError] = useState('');
  const isActive = screenActive && !disabled;
  const visible = open && isActive;
  const viewport = useDialogViewport(visible);
  const canEdit = Boolean(editable && onSave);
  const artwork = profileAudioArtwork(profileId, profileAvatar);
  const sources = useMemo<ProfileAudioSource[]>(() => tracks.filter(({ track }) => track.enabled && track.audioUrl)
    .map(({ track, sourceKey }) => ({ key: sourceKey, url: track.audioUrl, artwork: { avatar: artwork, title: profileName, artist: 'Portalink soundtrack' } })), [tracks, artwork, profileName]);
  const getPlaybackKey = () => getProfileAudioSnapshot().key;
  const playbackKey = useSyncExternalStore(subscribeProfileAudio, getPlaybackKey, getPlaybackKey);
  const currentSource = sources.find(item => item.key === playbackKey) ?? sources[0];
  const selectedEntry = tracks.find(({ track }) => track.id === inspectedTrackId)
    ?? tracks.find(item => item.sourceKey === currentSource?.key) ?? tracks[0];
  const track = selectedEntry?.track;
  const sourceIndex = sources.findIndex(item => item.key === selectedEntry?.sourceKey);
  const source = sources[sourceIndex];
  const showShortcut = canEdit || sources.length > 0;
  const editing = draft !== null;
  const editedTrack = tracks.find(item => item.track.id === editedTrackId)?.track;
  const removingTrack = tracks.find(item => item.track.id === removeTrackId)?.track;
  const confirmingRemove = Boolean(removeTrackId);
  const mobileEditor = presentation === 'mobile';
  const coverPreview = draft?.coverFile === undefined ? editedTrack?.coverUrl : draft.coverFile;
  const player = Boolean(track && !editing && !confirmingRemove);
  const showOwnerOptions = player && canEdit;
  const menuOpen = visible && showOwnerOptions && optionsOpen;
  const menuFocus = useMenuFocus({
    open: menuOpen, menuRef: optionsMenu, triggerRef: optionsTrigger,
    onOpen: () => setOptionsOpen(true), onClose: () => setOptionsOpen(false),
  });
  const getPlaying = useCallback(() => {
    const playback = getProfileAudioSnapshot();
    return sources.some(item => item.key === playback.key) && playback.playing;
  }, [sources]);
  const playing = useSyncExternalStore(subscribeProfileAudio, getPlaying, getPlaying);
  const getNeedsGesture = useCallback(() => {
    const playback = getProfileAudioSnapshot();
    return Boolean(currentSource && playback.key === currentSource.key && playback.needsGesture && !playback.videoOpen);
  }, [currentSource]);

  const dismiss = useCallback(() => {
    isOpen.current = false;
    tagAttempt.current++;
    setReadingTags(false);
    setOpen(false);
    setDraft(null);
    setEditedTrackId(null);
    setRemoveTrackId(null);
    setInspectedTrackId(null);
    setOptionsOpen(false);
    setError('');
  }, []);

  function close() {
    if (!saving.current) dismiss();
  }

  function back() {
    if (saving.current) return;
    if (menuOpen) {
      setOptionsOpen(false);
      optionsTrigger.current?.focus({ preventScroll: true });
    } else if (confirmingRemove) {
      setRemoveTrackId(null);
      setError('');
    } else if (draft) {
      tagAttempt.current++;
      setReadingTags(false);
      setDraft(null);
      setEditedTrackId(null);
      setError('');
    } else close();
  }

  useModalFocus(visible, dialog, back, true);
  useEffect(() => {
    if (!isActive && isOpen.current) dismiss();
  }, [isActive, dismiss]);
  useEffect(() => {
    if (!isActive) return;
    setProfileAudioQueue(profileId, sources, autoplay);
  }, [isActive, autoplay, profileId, sources]);

  useEffect(() => {
    if (!isActive || !currentSource || !autoplay) return;
    const activeSource = currentSource;

    function retryOnGesture(event: Event) {
      // The browser needs play() inside the gesture. The open player handles its own controls.
      if (sharedCatalogue && event.target instanceof Node && shortcut.current?.contains(event.target)) return;
      if (event.isTrusted && !isOpen.current) retryProfileAudioOnGesture(activeSource);
    }
    function retryOnPointerUp(event: PointerEvent) {
      // A touch release can grant activation through pointerup even if there is no click.
      if (event.pointerType === 'touch' || event.pointerType === 'pen') retryOnGesture(event);
    }
    document.addEventListener('click', retryOnGesture, true);
    document.addEventListener('touchend', retryOnGesture, { capture: true, passive: true });
    if (sharedCatalogue) document.addEventListener('pointerup', retryOnPointerUp, { capture: true, passive: true });
    return () => {
      document.removeEventListener('click', retryOnGesture, true);
      document.removeEventListener('touchend', retryOnGesture, true);
      if (sharedCatalogue) document.removeEventListener('pointerup', retryOnPointerUp, true);
    };
  }, [autoplay, isActive, currentSource, sharedCatalogue]);
  useEffect(() => {
    if (visible) dialog.current?.focus({ preventScroll: true });
  }, [visible, editing, confirmingRemove]);

  function edit(target?: ProfileAudioTrack) {
    setOptionsOpen(false);
    setError('');
    tagAttempt.current++;
    setReadingTags(false);
    setEditedTrackId(target?.id ?? null);
    editedDetails.current = { title: Boolean(target?.title), artist: Boolean(target?.artist) };
    setDraft({
      title: target?.title ?? '',
      artist: target?.artist ?? '',
      description: target?.description ?? '',
      enabled: target?.enabled ?? true,
    });
  }

  function confirmRemoval() {
    setOptionsOpen(false);
    setError('');
    if (track) setRemoveTrackId(track.id);
  }

  function show(event: React.MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({ preventScroll: true });
    if (currentSource && getNeedsGesture()) retryProfileAudioOnGesture(currentSource);
    isOpen.current = true;
    setOpen(true);
    if (!track && canEdit) edit();
  }

  function selectAudio(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    const request = ++tagAttempt.current;
    const fallbackTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 120);
    setDraft(current => current ? {
      ...current, audioFile: file,
      title: editedDetails.current.title ? current.title : fallbackTitle,
      artist: editedDetails.current.artist ? current.artist : '',
    } : current);
    if (file.size > PROFILE_AUDIO_MAX_BYTES) {
      setReadingTags(false);
      setError('Choose an audio file under 50 MB. For a large WAV, export an MP3 or M4A first.');
      return;
    }
    setError('');
    setReadingTags(true);
    void readProfileAudioTags(file).then(tags => {
      if (request !== tagAttempt.current) return;
      setDraft(current => current?.audioFile === file ? {
        ...current,
        title: editedDetails.current.title ? current.title : tags.title?.trim().slice(0, 120) || fallbackTitle,
        artist: editedDetails.current.artist ? current.artist : tags.artist?.trim().slice(0, 120) || '',
      } : current);
    }).catch(() => {
      // Metadata is optional. The chosen file and filename fallback stay available.
    }).finally(() => {
      if (request === tagAttempt.current) setReadingTags(false);
    });
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !onSave || readingTags || saving.current) return;
    if (!draft.title.trim()) { setError('Enter a title.'); return; }
    if (!editedTrackId && !draft.audioFile) { setError('Choose an audio file.'); return; }
    if (draft.audioFile && draft.audioFile.size > PROFILE_AUDIO_MAX_BYTES) {
      setError('Choose an audio file that is 50 MB or smaller.');
      return;
    }
    if (draft.coverFile && draft.coverFile.size > PROFILE_AUDIO_COVER_MAX_BYTES) {
      setError('Choose a cover image that is 5 MB or smaller.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave(editedTrackId, draft);
      setDraft(null);
      setEditedTrackId(null);
    } catch (failure) {
      if (isOpen.current) setError(failure instanceof Error ? failure.message : 'Audio couldn’t be saved. Try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function remove() {
    if (!onRemove || !removeTrackId || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onRemove(removeTrackId);
      setRemoveTrackId(null);
      setInspectedTrackId(null);
    } catch (failure) {
      if (isOpen.current) setError(failure instanceof Error ? failure.message : 'Audio couldn’t be removed. Try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (!showShortcut) return null;
  const shortcutLabel = !track && canEdit ? 'Add profile audio' : 'Open profile audio';
  const heading = draft ? (editedTrackId ? 'Edit profile audio' : 'Add profile audio') : removingTrack?.title || track?.title || 'Profile audio';
  return <>
    <button ref={shortcut} type="button" className="profile-audio-shortcut" disabled={!isActive || busy}
      aria-label={shortcutLabel} title={shortcutLabel} aria-haspopup="dialog" aria-expanded={visible}
      aria-controls={visible ? id : undefined} data-playing={playing || undefined} onClick={show}>
      <Waveform />
    </button>
    <ModalPortal>
      {visible && presentation === 'web' && <div data-profile-audio-backdrop="" aria-hidden="true" />}
      <div ref={viewport} hidden={!visible} data-presentation={presentation} className={`profile-audio-overlay${presentation === 'mobile' ? ' modal-scrim' : ''}`}
        onPointerDown={event => {
          event.stopPropagation();
          if (event.target === event.currentTarget) close();
          else if (menuOpen && !optionsMenu.current?.contains(event.target as Node) && !optionsTrigger.current?.contains(event.target as Node)) setOptionsOpen(false);
        }}
        onClick={event => event.stopPropagation()}>
        {visible && <ScreenBack action={back}>{null}</ScreenBack>}
        <section id={id} ref={dialog} role="dialog" aria-modal={visible || undefined} aria-labelledby={`${id}-title`}
          aria-busy={busy || undefined} tabIndex={-1} data-ui-surface="popup" data-player={player || undefined}
          data-mobile-profile-popup={presentation === 'mobile' ? '' : undefined} className="profile-audio-dialog">
          {visible && presentation === 'mobile' && <button type="button" className="mobile-profile-popup-close"
            data-ui-control="icon" data-control-size="md" data-control-variant="secondary"
            disabled={busy} aria-label="Close profile audio" onClick={close}><InterfaceIcon icon={XIcon} /></button>}
          <div className="profile-audio-content">
          {visible && !player && <header className="profile-audio-header">
            <div>
              <h2 id={`${id}-title`}>{heading}</h2>
              <p>{draft ? profileName : track?.artist || profileName}</p>
            </div>
            {presentation === 'web' && <button type="button" data-ui-control="icon" data-control-size="md" data-control-variant="ghost"
              disabled={busy} aria-label="Close profile audio" onClick={close}><InterfaceIcon icon={XIcon} /></button>}
          </header>}
          {visible && player && track && <>
            <div className="profile-audio-now-playing">
            <TrackCover key={JSON.stringify([track.coverUrl, profileAvatar])} url={track.coverUrl} avatar={profileAvatar} />
            {presentation === 'web' && <button type="button" className="profile-audio-player-close" data-ui-control="icon" data-control-size="md" data-control-variant="secondary"
              disabled={busy} aria-label="Close profile audio" onClick={close}><InterfaceIcon icon={XIcon} /></button>}
            <div className="profile-audio-player-panel">
              <div className="profile-audio-details">
                <header className="profile-audio-header">
                  <div>
                    <h2 id={`${id}-title`}>{heading}</h2>
                    <p>{track.artist || profileName}</p>
                  </div>
                  {showOwnerOptions && <div className="profile-audio-options">
                    <button ref={optionsTrigger} type="button" data-ui-control="icon" data-ui-shape="icon" data-control-size="md"
                      data-control-variant="ghost" aria-label="Audio options" aria-haspopup="menu" aria-expanded={menuOpen}
                      aria-controls={menuOpen ? `${id}-options` : undefined} onKeyDown={menuFocus.onTriggerKeyDown}
                      onClick={() => setOptionsOpen(open => !open)}><InterfaceIcon icon={MoreHorizontalIcon} /></button>
                    {menuOpen && <div ref={optionsMenu} id={`${id}-options`} role="menu" aria-label="Audio options" tabIndex={-1}
                      data-ui-shape="popup" className="profile-audio-options-menu">
                      <button type="button" role="menuitem" tabIndex={-1} onClick={() => edit(track)}>Edit audio</button>
                      {onRemove && <button type="button" role="menuitem" tabIndex={-1} className="profile-audio-remove-action" onClick={confirmRemoval}>Remove audio</button>}
                    </div>}
                  </div>}
                </header>
                {!track.enabled && <p className="profile-audio-muted">Playback is off.</p>}
                {track.enabled && !track.audioUrl && <p role="status" className="profile-audio-muted">Audio is unavailable.</p>}
              </div>
              {source && <ProfileAudioPlayer profileId={profileId} source={source} previous={sourceIndex > 0} next={sourceIndex < sources.length - 1} />}
              {!source && currentSource && <button type="button" data-ui-control="button" data-control-variant="secondary"
                onClick={() => setInspectedTrackId(null)}>Return to playback</button>}
            </div>
            </div>
            {track.description && <p className="profile-audio-description">{track.description}</p>}
            {(canEdit || tracks.length > 1) && <section className="profile-audio-queue" aria-labelledby={`${id}-tracks`}>
              <div className="profile-audio-queue-heading">
                <h3 id={`${id}-tracks`}>Tracks</h3>
                {canEdit && <button type="button" data-ui-control="button" data-ui-shape="action" data-control-variant="secondary" onClick={() => edit()}>
                  <InterfaceIcon icon={PlusIcon} size="sm" /> Add audio
                </button>}
              </div>
              <ol className="profile-audio-track-list">
                {tracks.map(({ track: item, sourceKey }, index) => <li key={item.id} className="profile-audio-track-row">
                  <button type="button" className="profile-audio-track-select" aria-current={item.id === track.id ? true : undefined}
                    onClick={() => {
                      if (item.enabled && item.audioUrl) {
                        setInspectedTrackId(null);
                        selectProfileAudioTrack(profileId, sourceKey);
                      } else setInspectedTrackId(item.id);
                    }}>
                    <span className="profile-audio-track-index" aria-hidden="true">{index + 1}</span>
                    <span className="profile-audio-track-copy"><strong>{item.title}</strong>{item.artist && <small>{item.artist}</small>}</span>
                    {!item.enabled && <small className="profile-audio-queue-status">Off</small>}
                    {item.enabled && !item.audioUrl && <small className="profile-audio-queue-status">Unavailable</small>}
                  </button>
                </li>)}
              </ol>
            </section>}
          </>}
          {visible && !draft && !track && <p className="profile-audio-muted">No profile audio has been added.</p>}
          {visible && draft && <form className="profile-audio-form" onSubmit={event => { void save(event); }}>
            <fieldset disabled={busy}>
              <label>Title<input value={draft.title} maxLength={120} required onChange={event => {
                editedDetails.current.title = true;
                setDraft({ ...draft, title: event.target.value });
              }} /></label>
              <label>Artist<input value={draft.artist} maxLength={120} onChange={event => {
                editedDetails.current.artist = true;
                setDraft({ ...draft, artist: event.target.value });
              }} /></label>
              {!mobileEditor && <label>Description<textarea rows={3} value={draft.description} maxLength={600} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>}
              <label>{editedTrackId ? 'Replace audio file' : 'Audio file'}<input type="file" accept={PROFILE_AUDIO_ACCEPT} onChange={selectAudio} /></label>
              <label>Cover art
                <span className="profile-audio-cover-field">
                  {mobileEditor && coverPreview && <CoverArtPreview source={coverPreview} />}
                  <input ref={coverInput} type="file" accept={PROFILE_AUDIO_COVER_ACCEPT}
                    onChange={event => { const file = event.target.files?.[0]; if (file) setDraft({ ...draft, coverFile: file }); }} />
                </span>
              </label>
              {draft.coverFile !== null && (draft.coverFile || editedTrack?.coverUrl) && <button type="button" className="profile-audio-remove-cover"
                onClick={() => {
                  if (coverInput.current) {
                    coverInput.current.value = '';
                    coverInput.current.focus({ preventScroll: true });
                  }
                  setDraft({ ...draft, coverFile: null });
                }}>Remove cover art</button>}
              <label className="profile-audio-check"><input type="checkbox" checked={draft.enabled}
                onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />Allow profile playback</label>
            </fieldset>
            {readingTags && <p role="status" className="profile-audio-muted">Reading audio details…</p>}
            <div className="profile-audio-actions">
              <button type="button" data-ui-control="button" data-control-size="md" data-control-variant="secondary" disabled={busy} onClick={back}>Cancel</button>
              <button type="submit" data-ui-control="button" data-control-size="md" data-control-variant="primary" disabled={busy || readingTags}>{busy ? 'Saving…' : 'Save audio'}</button>
            </div>
          </form>}
          {visible && !draft && canEdit && (confirmingRemove
            ? <div className="profile-audio-remove">
              <p>Remove this track from the soundtrack?</p>
              <div className="profile-audio-actions">
                <button type="button" data-ui-control="button" data-control-size="md" data-control-variant="secondary" disabled={busy} onClick={back}>Cancel</button>
                <button type="button" data-ui-control="button" data-control-size="md" data-control-variant="danger" disabled={busy}
                  onClick={() => { void remove(); }}>{busy ? 'Removing…' : 'Remove audio'}</button>
              </div>
            </div> : !track && <div className="profile-audio-actions">
              <button type="button" data-ui-control="button" data-control-size="md" data-control-variant="secondary" onClick={() => edit()}>Add audio</button>
            </div>)}
          {visible && error && <p role="alert" className="profile-audio-error">{error}</p>}
          </div>
        </section>
      </div>
    </ModalPortal>
  </>;
}
