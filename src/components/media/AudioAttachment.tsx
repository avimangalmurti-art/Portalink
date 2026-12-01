import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AudioLinesIcon, PauseIcon, PlayIcon, RotateCcwIcon, RotateCwIcon } from 'lucide-react';
import { ErrorState } from '../ui/StateViews';
import type { ProjectAttachment } from '../../types/domain';
import { suspendProfileAudioForMedia } from '../../features/profile/profileAudioPlayback';
import { usePresentation } from '../../presentation/usePresentation';
import './mobile-project-audio.css';

type AudioAttachmentProps = {
  attachment: ProjectAttachment;
  active?: boolean;
  artwork?: { url: string; alt?: string };
  title?: string;
  artist?: string;
  initialPosition?: number;
  onPositionChange?: (seconds: number) => void;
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

function AudioFilePlayer({ attachment, active, artwork, title, artist, initialPosition, onPositionChange }: AudioAttachmentProps & { active: boolean }) {
  const isMobile = usePresentation() === 'mobile';
  const [status, setStatus] = useState<'loading' | 'ready' | 'buffering' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failedArtwork, setFailedArtwork] = useState<string | null>(null);
  const playerRef = useRef<HTMLAudioElement>(null);
  const playRequest = useRef(0);
  const releaseRef = useRef<(() => void) | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const presentationRef = useRef(isMobile);
  presentationRef.current = isMobile;
  const positionRef = useRef(0);
  const restoreRef = useRef<number | null>(Number.isFinite(initialPosition) && (initialPosition ?? 0) > 0 ? initialPosition ?? null : null);
  const positionCallback = useRef(onPositionChange);
  positionCallback.current = onPositionChange;
  const invalidatePlayRequest = useCallback(() => { playRequest.current++; }, []);
  const reportPosition = useCallback((player: HTMLAudioElement) => {
    if (!Number.isFinite(player.currentTime) || player.currentTime < 0) return;
    if (restoreRef.current !== null && restoreRef.current > 0 && player.currentTime === 0) return;
    positionRef.current = player.currentTime;
    positionCallback.current?.(player.currentTime);
  }, []);
  const releasePlayback = useCallback(() => {
    const release = releaseRef.current;
    releaseRef.current = null;
    release?.();
  }, []);
  const failed = status === 'error';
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
      if (isMobile !== presentationRef.current && player && Number.isFinite(player.currentTime) && player.currentTime > 0) restoreRef.current = player.currentTime;
      player?.pause();
      releasePlayback();
    };
  }, [active, attempt, failed, isMobile, releasePlayback, reportPosition, invalidatePlayRequest]);
  const holdPlayback = (player: HTMLAudioElement) => {
    if (player !== playerRef.current) return;
    if (!active) { player.pause(); releasePlayback(); return; }
    if (!player.paused && !player.ended && !player.error) {
      releaseRef.current ??= suspendProfileAudioForMedia();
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
  const resolvedTitle = projectAudioTitle(attachment, title);
  if (!attachment.sourceUrl) {
    return <div className="flex h-full items-center justify-center p-8">
        <ErrorState title="Nothing to play yet" description={`${attachment.displayName} has no playable source in this session.`} />
      </div>;
  }
  if (status === 'error' && !isMobile) {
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
      if (player === playerRef.current && player.paused) { setPlaying(false); setStatus(current => current === 'buffering' ? 'ready' : current); reportPosition(player); releasePlayback(); }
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
  if (isMobile) return <section data-mobile-audio-player="" data-presentation="mobile" className="mobile-project-audio" aria-label={`${resolvedTitle} audio player`}>
    <div className="mobile-project-audio-content">
      <div className="mobile-project-audio-artwork">
        {artwork?.url && failedArtwork !== artwork.url ? <img src={artwork.url} alt={artwork.alt || `${resolvedTitle} artwork`} width={480} height={480} decoding="async"
          onError={() => setFailedArtwork(artwork.url)} /> : <AudioLinesIcon aria-hidden="true" className="mobile-project-audio-placeholder" />}
      </div>
      <div className="mobile-project-audio-copy"><h2 title={resolvedTitle}>{resolvedTitle}</h2>{artist?.trim() && <p>{artist.trim()}</p>}</div>
      {status === 'error' ? <div className="mobile-project-audio-error"><ErrorState title="This track could not be played" description="Try loading the audio again." onRetry={retry} /></div> : <>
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
      </>}
      {nativeAudio}
    </div>
  </section>;
  return <div className="flex h-full items-center justify-center p-8">
      <div className="w-full max-w-[520px] text-center">
        <span aria-hidden="true" className="mx-auto flex h-24 w-24 items-center justify-center rounded-[12px] bg-[var(--surface-inset)] ring-1 ring-[var(--hairline)]">
          <AudioLinesIcon className="h-8 w-8" style={{
          color: 'var(--studio-audio)'
        }} />
        </span>
        <p className="mt-4 text-[15px] font-semibold text-[var(--text-primary)]">{attachment.displayName}</p>
        <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{attachment.typeLabel}</p>
        {nativeAudio}
      </div>
    </div>;
}
