import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AudioLinesIcon } from 'lucide-react';
import { ErrorState } from '../ui/StateViews';
import type { ProjectAttachment } from '../../types/domain';
import { suspendProfileAudioForMedia } from '../../features/profile/profileAudioPlayback';
import { videoSources } from '../../features/media/videoPlayback';
import { useAudioVisualPlayback } from './useAudioVisualPlayback';

/**
 * A real audio file plays through the native element — its transport is the
 * accessible one, and the duration comes from the file rather than being
 * derived. The synthetic player is reserved for seeded work that has no file.
 */
export function AudioAttachment({
  attachment, active = true, audioVisual,
}: {attachment: ProjectAttachment; active?: boolean; audioVisual?: ProjectAttachment;}) {
  return <AudioFilePlayer key={`${attachment.id}:${attachment.sourceUrl ?? ''}`} attachment={attachment} active={active} audioVisual={audioVisual} />;
}

function AudioFilePlayer({ attachment, active, audioVisual }: { attachment: ProjectAttachment; active: boolean; audioVisual?: ProjectAttachment }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const playerRef = useRef<HTMLAudioElement>(null);
  const visualRef = useRef<HTMLVideoElement>(null);
  const visualSources = audioVisual?.kind === 'video' ? videoSources(audioVisual) : [];
  const visualKey = JSON.stringify(visualSources);
  const [visualSelection, setVisualSelection] = useState({ key: visualKey, index: 0 });
  const [visualBlocked, setVisualBlocked] = useState(false);
  const visualIndex = visualSelection.key === visualKey ? visualSelection.index : 0;
  const visualSource = visualSources[visualIndex];
  const releaseRef = useRef<(() => void) | null>(null);
  const releasePlayback = useCallback(() => {
    const release = releaseRef.current;
    releaseRef.current = null;
    release?.();
  }, []);
  const failed = status === 'error';
  useAudioVisualPlayback(playerRef, visualRef, active, !failed && visualSource ? `${attempt}:${visualSource}` : undefined, setVisualBlocked);
  useLayoutEffect(() => {
    const player = playerRef.current;
    if (!active) {
      player?.pause();
      releasePlayback();
    }
    return () => {
      player?.pause();
      releasePlayback();
    };
  }, [active, attempt, failed, releasePlayback]);
  const holdPlayback = (player: HTMLAudioElement) => {
    if (player !== playerRef.current) return;
    if (!active) { player.pause(); releasePlayback(); return; }
    if (!player.paused && !player.ended && !player.error) {
      releaseRef.current ??= suspendProfileAudioForMedia();
    }
  };
  if (!attachment.sourceUrl) {
    return <div className="flex h-full items-center justify-center p-8">
        <ErrorState title="Nothing to play yet" description={`${attachment.displayName} has no playable source in this session.`} />
      </div>;
  }
  if (status === 'error') {
    return <div className="flex h-full items-center justify-center p-8">
        <ErrorState title="This track could not be played" description={attachment.fileName} onRetry={() => {
        setStatus('loading');
        setAttempt((current) => current + 1);
      }} />
      </div>;
  }
  return <div data-audio-visual-player={visualSource ? '' : undefined} className={`relative flex h-full w-full items-center justify-center p-8${visualSource ? ' flex-col' : ''}`}>
      {visualSource && <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden bg-black">
        <video key={visualSource} ref={visualRef} src={visualSource} muted loop playsInline preload="metadata" tabIndex={-1}
          className="h-full w-full object-contain" onError={event => {
            if (event.currentTarget === visualRef.current) setVisualSelection({ key: visualKey, index: visualIndex + 1 });
          }} />
      </div>}
      <div className={visualSource ? 'relative z-10 mt-auto w-full max-w-[520px] rounded-[16px] bg-black/80 p-4 text-center text-white' : 'w-full max-w-[520px] text-center'}>
        {!visualSource && <span aria-hidden="true" className="mx-auto flex h-24 w-24 items-center justify-center rounded-[12px] bg-[var(--surface-inset)] ring-1 ring-[var(--hairline)]">
          <AudioLinesIcon className="h-8 w-8" style={{
          color: 'var(--studio-audio)'
        }} />
        </span>}
        <p className={`${visualSource ? '' : 'mt-4 text-[var(--text-primary)] '}text-[15px] font-semibold`}>{attachment.displayName}</p>
        {!visualSource && <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{attachment.typeLabel}</p>}
        {!visualSource && visualSources.length > 0 && <div className="mt-2 text-[13px] text-[var(--text-secondary)]">
          <p role="status">Video unavailable. You can still play the audio.</p>
          <button type="button" className="mt-2 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" onClick={() => setVisualSelection({ key: visualKey, index: 0 })}>Retry video</button>
        </div>}
        {visualSource && visualBlocked && <button type="button" className="mt-2 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" onClick={() => {
          const video = visualRef.current;
          const player = playerRef.current;
          if (!active || !video || !player || player.paused || player.ended || player.error) return;
          video.defaultMuted = true; video.muted = true;
          void video.play().then(() => { if (visualRef.current === video) setVisualBlocked(false); }, () => { if (visualRef.current === video) setVisualBlocked(true); });
        }}>Play visual</button>}
        <audio key={attempt} ref={playerRef} src={attachment.sourceUrl} controls preload="metadata" aria-label={attachment.displayName}
          onPlay={event => holdPlayback(event.currentTarget)} onPlaying={event => holdPlayback(event.currentTarget)}
          onPause={event => { if (event.currentTarget === playerRef.current && event.currentTarget.paused) releasePlayback(); }}
          onEnded={event => { if (event.currentTarget === playerRef.current && event.currentTarget.ended) releasePlayback(); }}
          onEmptied={event => { if (event.currentTarget === playerRef.current && event.currentTarget.paused) releasePlayback(); }}
          onLoadedMetadata={event => { if (event.currentTarget === playerRef.current) setStatus('ready'); }}
          onError={event => { if (event.currentTarget === playerRef.current) { releasePlayback(); setStatus('error'); } }}
          className="mt-5 w-full" />
      </div>
    </div>;
}
