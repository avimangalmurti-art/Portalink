import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AudioLinesIcon, Maximize2Icon, Minimize2Icon, PauseIcon, PlayIcon, RotateCcwIcon, RotateCwIcon } from 'lucide-react';
import { ErrorState } from '../ui/StateViews';
import type { ProjectAttachment } from '../../types/domain';
import { suspendProfileAudioForMedia } from '../../features/profile/profileAudioPlayback';
import { usePresentation } from '../../presentation/usePresentation';
import { videoSources } from '../../features/media/videoPlayback';
import { useAudioVisualPlayback } from './useAudioVisualPlayback';
import { useProjectAudioFullscreen } from './useProjectAudioFullscreen';
import './mobile-project-audio.css';
import './project-audio-video.css';

type AudioAttachmentProps = {
  attachment: ProjectAttachment;
  active?: boolean;
  artwork?: { url: string; alt?: string };
  title?: string;
  showTextTooltips?: boolean;
  artist?: string;
  initialPosition?: number;
  onPositionChange?: (seconds: number) => void;
  audioVisual?: ProjectAttachment;
  /** Role-based projects may play artwork once; old projects keep looping. */
  loopArtwork?: boolean;
  /** New role-based projects explicitly select still artwork on both layouts. */
  roleBasedArtwork?: boolean;
};

function formatProjectAudioTime(seconds: number) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(total / 60), remainder = String(total % 60).padStart(2, '0');
  return total >= 3600 ? `${Math.floor(total / 3600)}:${String(minutes % 60).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`;
}

function projectAudioTitle(attachment: ProjectAttachment, supplied?: string) {
  if (supplied?.trim()) return supplied.trim();
  return (attachment.displayName || attachment.fileName || '').replace(/\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm|weba|aiff?|caf)$/i, '')
    .replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || 'Audio track';
}

/**
 * A real audio file plays through the native element — its transport is the
 * accessible one, and the duration comes from the file rather than being
 * derived. The synthetic player is reserved for seeded work that has no file.
 */
export function AudioAttachment({
  attachment, active = true, ...details
}: AudioAttachmentProps) {
  return <AudioFilePlayer key={`${attachment.id}:${attachment.sourceUrl ?? ''}`} attachment={attachment} active={active} {...details} />;
}

function AudioFilePlayer({ attachment, active, artwork, title, artist, initialPosition, onPositionChange, audioVisual, loopArtwork = true, roleBasedArtwork = false, showTextTooltips = true }: AudioAttachmentProps & { active: boolean }) {
  const isMobile = usePresentation() === 'mobile';
  const [status, setStatus] = useState<'loading' | 'ready' | 'buffering' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failedArtwork, setFailedArtwork] = useState<string | null>(null);
  const resolvedTitle = projectAudioTitle(attachment, title);
  const nowPlayingArtwork = artwork?.url === failedArtwork ? undefined : artwork?.url;
  const nowPlaying = useRef({ title: resolvedTitle, artist: artist?.trim() ?? '', artwork: nowPlayingArtwork });
  nowPlaying.current = { title: resolvedTitle, artist: artist?.trim() ?? '', artwork: nowPlayingArtwork };
  const publishedMetadata = useRef<MediaMetadata | null>(null);
  const playerRef = useRef<HTMLAudioElement>(null);
  const playRequest = useRef(0);
  const visualRef = useRef<HTMLVideoElement>(null);
  const visualSources = audioVisual?.kind === 'video' ? videoSources(audioVisual) : [];
  const visualKey = JSON.stringify(visualSources);
  const [visualSelection, setVisualSelection] = useState({ key: visualKey, index: 0 });
  const [visualBlocked, setVisualBlocked] = useState(false);
  const visualIndex = visualSelection.key === visualKey ? visualSelection.index : 0;
  const visualSource = visualSources[visualIndex];
  const paired = visualSources.length > 0;
  const transportPresentation = paired ? 'paired' : isMobile ? 'mobile' : 'web';
  const fullscreen = useProjectAudioFullscreen(paired && active && Boolean(attachment.sourceUrl));
  const [visualAspect, setVisualAspect] = useState(16 / 9);
  const [readyVisualSource, setReadyVisualSource] = useState<string | null>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const presentationRef = useRef(transportPresentation);
  presentationRef.current = transportPresentation;
  const positionRef = useRef(0);
  const restoreRef = useRef<number | null>(Number.isFinite(initialPosition) && (initialPosition ?? 0) > 0 ? initialPosition ?? null : null);
  const positionCallback = useRef(onPositionChange);
  positionCallback.current = onPositionChange;
  const invalidatePlayRequest = useCallback(() => { playRequest.current++; }, []);
  const clearNowPlaying = useCallback(() => {
    const metadata = publishedMetadata.current;
    publishedMetadata.current = null;
    try {
      if (metadata && typeof navigator !== 'undefined' && navigator.mediaSession?.metadata === metadata) navigator.mediaSession.metadata = null;
    } catch {
      // Media Session support must not affect native playback or cleanup.
    }
  }, []);
  const publishNowPlaying = useCallback((player: HTMLAudioElement, allowPaused = false) => {
    if (player !== playerRef.current || !activeRef.current || (player.paused && !allowPaused) || player.ended || player.error) return;
    if (typeof navigator === 'undefined' || !navigator.mediaSession || typeof MediaMetadata === 'undefined') return;
    const { title: trackTitle, artist: trackArtist, artwork: trackArtwork } = nowPlaying.current;
    try {
      let metadata: MediaMetadata;
      try {
        metadata = new MediaMetadata({ title: trackTitle, artist: trackArtist, artwork: trackArtwork ? [{ src: trackArtwork }] : [] });
      } catch {
        // A malformed cover must not keep the previous track's artwork or stop audio.
        metadata = new MediaMetadata({ title: trackTitle, artist: trackArtist, artwork: [] });
      }
      navigator.mediaSession.metadata = metadata;
      publishedMetadata.current = metadata;
    } catch {
      // Some embedded browsers expose the API but cannot publish metadata.
      clearNowPlaying();
    }
  }, [clearNowPlaying]);
  const reportPosition = useCallback((player: HTMLAudioElement) => {
    if (!Number.isFinite(player.currentTime) || player.currentTime < 0) return;
    if (restoreRef.current !== null && restoreRef.current > 0 && player.currentTime === 0) return;
    positionRef.current = player.currentTime;
    positionCallback.current?.(player.currentTime);
  }, []);
  const releasePlayback = useCallback((keepNowPlaying = false) => {
    if (!keepNowPlaying) clearNowPlaying();
    const release = releaseRef.current;
    releaseRef.current = null;
    release?.();
  }, [clearNowPlaying]);
  const failed = status === 'error';
  useAudioVisualPlayback(playerRef, visualRef, active, !failed && visualSource ? `${transportPresentation}:${attempt}:${visualSource}` : undefined, setVisualBlocked, loopArtwork);
  useLayoutEffect(() => {
    const player = playerRef.current;
    if (player?.paused) setPlaying(false);
    if (!active) {
      if (player) reportPosition(player);
      player?.pause();
      setPlaying(false);
      releasePlayback();
    }
    return () => {
      invalidatePlayRequest();
      if (player) reportPosition(player);
      // Changing presentation replaces the transport's DOM, even though this
      // component stays mounted. Carry native time into the replacement only.
      if (transportPresentation !== presentationRef.current && player && Number.isFinite(player.currentTime) && player.currentTime > 0) restoreRef.current = player.currentTime;
      player?.pause();
      releasePlayback();
    };
  }, [active, attempt, failed, transportPresentation, releasePlayback, reportPosition, invalidatePlayRequest]);
  useLayoutEffect(() => {
    const player = playerRef.current;
    // Refresh the selected track's cover/details without restarting it or taking
    // ownership back from a newer player.
    try {
      if (player && publishedMetadata.current && typeof navigator !== 'undefined'
        && navigator.mediaSession?.metadata === publishedMetadata.current) publishNowPlaying(player, true);
    } catch {
      clearNowPlaying();
    }
  }, [resolvedTitle, artist, nowPlayingArtwork, publishNowPlaying, clearNowPlaying]);
  const holdPlayback = (player: HTMLAudioElement) => {
    if (player !== playerRef.current) return;
    if (!active) { player.pause(); releasePlayback(); return; }
    if (!player.paused && !player.ended && !player.error) {
      releaseRef.current ??= suspendProfileAudioForMedia();
      publishNowPlaying(player);
    }
  };
  const syncTime = (player: HTMLAudioElement, restore = false) => {
    if (player !== playerRef.current) return;
    const total = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0;
    if (restore && restoreRef.current !== null && total) {
      try { player.currentTime = Math.min(total, restoreRef.current); restoreRef.current = null; }
      catch { /* A later canplay/durationchange can restore when seeking is ready. */ }
    }
    setDuration(total);
    setPosition(Number.isFinite(player.currentTime) ? Math.max(0, player.currentTime) : 0);
    reportPosition(player);
  };
  const retry = () => {
    restoreRef.current = positionRef.current > 0 ? positionRef.current : null;
    setPlaying(false);
    setStatus('loading');
    setAttempt(current => current + 1);
  };
  const seek = (seconds: number) => {
    const player = playerRef.current;
    if (!active || !player || !Number.isFinite(seconds) || !Number.isFinite(player.duration) || player.duration <= 0) return;
    try { player.currentTime = Math.max(0, Math.min(player.duration, seconds)); restoreRef.current = null; syncTime(player); }
    catch { /* Native media may not yet have a seekable range. */ }
  };
  const toggle = () => {
    const player = playerRef.current;
    if (!active || !player) return;
    const request = ++playRequest.current;
    if (!player.paused && !player.ended) { player.pause(); return; }
    const failedPlay = (error: unknown) => {
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return;
      if (request === playRequest.current && player === playerRef.current && activeRef.current) { releasePlayback(); setPlaying(false); setStatus('error'); }
    };
    try {
      void player.play().then(() => {
        if (player === playerRef.current && !activeRef.current) { player.pause(); releasePlayback(); }
      }).catch(failedPlay);
    } catch (error) { failedPlay(error); }
  };
  if (!attachment.sourceUrl) {
    return <div className="flex h-full items-center justify-center p-8">
        <ErrorState title="Nothing to play yet" description={`${attachment.displayName} has no playable source in this session.`} />
      </div>;
  }
  if (status === 'error' && !isMobile && !paired) {
    return <div className="flex h-full items-center justify-center p-8">
        <ErrorState title="This track could not be played" description={attachment.fileName} onRetry={retry} />
      </div>;
  }
  const nativeAudio = status !== 'error' && <audio key={attempt} ref={playerRef} src={attachment.sourceUrl} controls={!isMobile} preload="metadata" aria-label={isMobile ? resolvedTitle : attachment.displayName}
    onPlay={event => {
      const player = event.currentTarget;
      holdPlayback(player);
      if (player === playerRef.current) setPlaying(active && !player.paused && !player.ended && !player.error);
    }} onPlaying={event => {
      const player = event.currentTarget;
      holdPlayback(player);
      if (player === playerRef.current && active && !player.paused && !player.ended && !player.error) { setPlaying(true); setStatus('ready'); }
    }}
    onPause={event => {
      const player = event.currentTarget;
      // Keep the paused item's cover until another player takes over or this one closes.
      if (player === playerRef.current && player.paused) { setPlaying(false); setStatus(current => current === 'buffering' ? 'ready' : current); reportPosition(player); releasePlayback(true); }
    }}
    onEnded={event => {
      const player = event.currentTarget;
      if (player === playerRef.current && player.ended) { setPlaying(false); syncTime(player); releasePlayback(); }
    }}
    onEmptied={event => { if (event.currentTarget === playerRef.current && event.currentTarget.paused) { setPlaying(false); releasePlayback(); } }}
    onLoadedMetadata={event => { if (event.currentTarget === playerRef.current) { syncTime(event.currentTarget, true); setStatus('ready'); } }}
    onCanPlay={event => { if (event.currentTarget === playerRef.current) { syncTime(event.currentTarget, true); setStatus('ready'); } }}
    onDurationChange={event => syncTime(event.currentTarget, true)} onTimeUpdate={event => syncTime(event.currentTarget)}
    onWaiting={event => { if (event.currentTarget === playerRef.current && !event.currentTarget.paused) setStatus('buffering'); }}
    onSeeked={event => { if (event.currentTarget === playerRef.current) { syncTime(event.currentTarget); setStatus('ready'); } }}
    onError={event => { if (event.currentTarget === playerRef.current) { reportPosition(event.currentTarget); releasePlayback(); setPlaying(false); setStatus('error'); } }}
    className={isMobile ? 'mobile-project-audio-native' : 'mt-5 w-full'} />;
  const visualVideo = visualSource && <video key={visualSource} ref={visualRef} src={visualSource} muted loop={loopArtwork} playsInline preload="metadata" tabIndex={-1}
    poster={paired ? artwork?.url : undefined} className="h-full w-full object-contain" onLoadedMetadata={event => {
      const video = event.currentTarget;
      if (video === visualRef.current && video.videoWidth > 0 && video.videoHeight > 0) setVisualAspect(video.videoWidth / video.videoHeight);
    }} onLoadedData={event => { if (event.currentTarget === visualRef.current) setReadyVisualSource(visualSource); }} onError={event => {
      if (event.currentTarget === visualRef.current) { setReadyVisualSource(null); setVisualSelection({ key: visualKey, index: visualIndex + 1 }); }
    }} />;
  const retryVisual = () => { setReadyVisualSource(null); setVisualSelection({ key: visualKey, index: 0 }); };
  const playVisual = () => {
    const video = visualRef.current, player = playerRef.current;
    if (!active || !video || !player || player.paused || player.ended || player.error) return;
    video.defaultMuted = true; video.muted = true;
    void video.play().then(() => { if (visualRef.current === video) setVisualBlocked(false); }, () => { if (visualRef.current === video) setVisualBlocked(true); });
  };
  const cover = artwork?.url && failedArtwork !== artwork.url ? artwork : undefined;
  const showCover = !visualSource || readyVisualSource !== visualSource || visualBlocked || (!playing && position === 0);
  const pendingLabel = status === 'buffering' ? 'Buffering…' : status === 'loading' && playing ? 'Loading audio…' : '';
  const mobileArtworkControls = isMobile && <div className="project-audio-video-overlay">
    {status === 'error' ? <div className="project-audio-video-error" role="alert">
      <p>This track could not be played.</p><button type="button" onClick={retry}>Try again</button>
    </div> : <>
      <button type="button" data-ui-shape="icon" className="project-audio-video-toggle" aria-label={playing ? 'Pause' : 'Play'} disabled={!active} onClick={toggle}>
        {playing ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
      </button>
      <div className="project-audio-video-timeline">
        <input type="range" min={0} max={duration || 1} step={0.1} value={Math.min(position, duration || 0)} disabled={!active || !duration}
          aria-label="Seek within track" aria-valuetext={`${formatProjectAudioTime(position)} of ${duration ? formatProjectAudioTime(duration) : 'unknown duration'}`}
          onChange={event => seek(Number(event.currentTarget.value))} />
        <div aria-hidden="true"><span>{formatProjectAudioTime(position)}</span><span>{duration ? formatProjectAudioTime(duration) : '—:—'}</span></div>
      </div>
    </>}
    {(pendingLabel || !visualSource || visualBlocked) && <div className="project-audio-video-notice">
      <span role="status" aria-live="polite">{[pendingLabel, !visualSource ? 'Video unavailable.' : ''].filter(Boolean).join(' ')}</span>
      {!visualSource && <button type="button" onClick={retryVisual}>Retry video</button>}
      {visualSource && visualBlocked && <button type="button" onClick={playVisual}>Play visual</button>}
    </div>}
  </div>;
  const mobileTransport = status === 'error' ? <div className="mobile-project-audio-error"><ErrorState title="This track could not be played" description="Try loading the audio again." onRetry={retry} /></div> : <>
    <div className="mobile-project-audio-progress">
      <input type="range" min={0} max={duration || 1} step={0.1} value={Math.min(position, duration || 0)} disabled={!active || !duration}
        aria-label="Seek within track" aria-valuetext={`${formatProjectAudioTime(position)} of ${duration ? formatProjectAudioTime(duration) : 'unknown duration'}`}
        onChange={event => seek(Number(event.currentTarget.value))} />
      <div className="mobile-project-audio-times" aria-hidden="true"><span>{formatProjectAudioTime(position)}</span><span>{duration ? formatProjectAudioTime(duration) : '—:—'}</span></div>
    </div>
    <div className="mobile-project-audio-controls">
      <button type="button" data-ui-shape="icon" aria-label="Back 15 seconds" disabled={!active || !duration} onClick={() => seek((playerRef.current?.currentTime ?? 0) - 15)}><RotateCcwIcon aria-hidden="true" /><span>15</span></button>
      <button type="button" data-ui-shape="icon" className="mobile-project-audio-toggle" aria-label={playing ? 'Pause' : 'Play'} disabled={!active} onClick={toggle}>{playing ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}</button>
      <button type="button" data-ui-shape="icon" aria-label="Forward 15 seconds" disabled={!active || !duration} onClick={() => seek((playerRef.current?.currentTime ?? 0) + 15)}><RotateCwIcon aria-hidden="true" /><span>15</span></button>
    </div>
    <p className="mobile-project-audio-status" role="status" aria-live="polite">{status === 'loading' ? 'Loading audio…' : status === 'buffering' ? 'Buffering…' : ''}</p>
  </>;
  if (paired) return <section ref={fullscreen.stageRef} data-project-audio-video-player="" data-audio-visual-player={visualSource ? '' : undefined}
    data-mobile-audio-player={isMobile ? '' : undefined} data-project-audio-expanded={fullscreen.expanded ? 'true' : undefined}
    data-presentation={isMobile ? 'mobile' : 'web'} className="project-audio-video" style={{ '--project-audio-video-aspect': visualAspect } as React.CSSProperties}
    role={fullscreen.expanded ? 'dialog' : undefined} aria-modal={fullscreen.expanded ? true : undefined} tabIndex={-1} aria-label={`${resolvedTitle} audio and video player`}>
    <div className="project-audio-video-content">
      <div className="project-audio-video-artwork">
        <button type="button" data-ui-shape="icon" className="project-audio-video-expand" aria-label={fullscreen.expanded ? 'Exit fullscreen audio and video' : 'Expand audio and video'}
          aria-pressed={fullscreen.expanded} disabled={!active} onClick={fullscreen.toggle}>{fullscreen.expanded ? <Minimize2Icon aria-hidden="true" /> : <Maximize2Icon aria-hidden="true" />}</button>
        <div className="project-audio-video-visual" aria-hidden="true">
          {isMobile && cover && <div className="project-audio-video-backdrop" style={{ backgroundImage: `url(${JSON.stringify(cover.url)})` }} />}
          {visualVideo || (!isMobile && cover ? <img src={cover.url} alt="" onError={() => setFailedArtwork(cover.url)} /> : !isMobile ? <AudioLinesIcon className="mobile-project-audio-placeholder" /> : null)}
          {isMobile && cover && <img className="project-audio-video-cover" src={cover.url} alt="" data-cover-visible={showCover ? 'true' : undefined}
            decoding="async" onError={() => setFailedArtwork(cover.url)} />}
          {!isMobile && visualSource && readyVisualSource !== visualSource && !artwork?.url && <AudioLinesIcon className="project-audio-video-placeholder" />}
        </div>
        {mobileArtworkControls}
      </div>
      <div className="mobile-project-audio-copy project-audio-video-copy"><h2 title={showTextTooltips ? resolvedTitle : undefined}>{resolvedTitle}</h2>{artist?.trim() && <p>{artist.trim()}</p>}
        {!isMobile && visualSource && readyVisualSource !== visualSource && !artwork?.url && <p role="status">Video preview loads when playback starts.</p>}
        {!isMobile && !visualSource && <div className="mobile-project-audio-visual-status"><p role="status">Video unavailable. You can still play the audio.</p><button type="button" onClick={retryVisual}>Retry video</button></div>}
        {!isMobile && visualSource && visualBlocked && <button type="button" className="mobile-project-audio-visual-action" onClick={playVisual}>Play visual</button>}
      </div>
      <div className="project-audio-video-transport">
        {!isMobile && status === 'error' ? <ErrorState title="This track could not be played" description={attachment.fileName} onRetry={retry} /> : null}
        {nativeAudio}
      </div>
    </div>
  </section>;
  if (isMobile) return <section data-mobile-audio-player="" data-audio-visual-player={visualSource ? '' : undefined} data-presentation="mobile" className="mobile-project-audio" aria-label={`${resolvedTitle} audio player`}>
    <div className="mobile-project-audio-content">
      <div className="mobile-project-audio-artwork">
        {visualVideo ? <div aria-hidden="true" className="mobile-project-audio-visual">{visualVideo}</div> : artwork?.url && failedArtwork !== artwork.url ? <img src={artwork.url} alt={artwork.alt || `${resolvedTitle} artwork`} width={480} height={480} decoding="async"
          onError={() => setFailedArtwork(artwork.url)} /> : <AudioLinesIcon aria-hidden="true" className="mobile-project-audio-placeholder" />}
      </div>
      <div className="mobile-project-audio-copy"><h2 title={showTextTooltips ? resolvedTitle : undefined}>{resolvedTitle}</h2>{artist?.trim() && <p>{artist.trim()}</p>}
        {!visualSource && visualSources.length > 0 && <div className="mobile-project-audio-visual-status"><p role="status">Video unavailable. You can still play the audio.</p><button type="button" onClick={retryVisual}>Retry video</button></div>}
        {visualSource && visualBlocked && <button type="button" className="mobile-project-audio-visual-action" onClick={playVisual}>Play visual</button>}
      </div>
      {mobileTransport}
      {nativeAudio}
    </div>
  </section>;
  return <div data-audio-visual-player={visualSource ? '' : undefined} className={`relative flex h-full w-full items-center justify-center p-8${visualSource ? ' flex-col' : ''}`}>
      {visualSource && <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden bg-black">
        {visualVideo}
      </div>}
      <div className={visualSource ? 'relative z-10 mt-auto w-full max-w-[520px] rounded-[16px] bg-black/80 p-4 text-center text-white' : 'w-full max-w-[520px] text-center'}>
        {!visualSource && roleBasedArtwork && cover ? <img src={cover.url} alt={cover.alt || `${resolvedTitle} artwork`} className="mx-auto max-h-[40vh] max-w-full rounded-[12px] object-contain"
          onError={() => setFailedArtwork(cover.url)} /> : !visualSource && <span aria-hidden="true" className="mx-auto flex h-24 w-24 items-center justify-center rounded-[12px] bg-[var(--surface-inset)] ring-1 ring-[var(--hairline)]">
          <AudioLinesIcon className="h-8 w-8" style={{
          color: 'var(--studio-audio)'
        }} />
        </span>}
        <p className={`${visualSource ? '' : 'mt-4 text-[var(--text-primary)] '}text-[15px] font-semibold`}>{attachment.displayName}</p>
        {!visualSource && <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{attachment.typeLabel}</p>}
        {!visualSource && visualSources.length > 0 && <div className="mt-2 text-[13px] text-[var(--text-secondary)]">
          <p role="status">Video unavailable. You can still play the audio.</p>
          <button type="button" className="mt-2 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" onClick={retryVisual}>Retry video</button>
        </div>}
        {visualSource && visualBlocked && <button type="button" className="mt-2 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" onClick={playVisual}>Play visual</button>}
        {nativeAudio}
      </div>
    </div>;
}
