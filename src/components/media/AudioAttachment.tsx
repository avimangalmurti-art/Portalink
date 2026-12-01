import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AudioLinesIcon } from 'lucide-react';
import { ErrorState } from '../ui/StateViews';
import type { ProjectAttachment } from '../../types/domain';
import { suspendProfileAudioForMedia } from '../../features/profile/profileAudioPlayback';

/**
 * A real audio file plays through the native element — its transport is the
 * accessible one, and the duration comes from the file rather than being
 * derived. The synthetic player is reserved for seeded work that has no file.
 */
export function AudioAttachment({
  attachment, active = true,
}: {attachment: ProjectAttachment; active?: boolean;}) {
  return <AudioFilePlayer key={`${attachment.id}:${attachment.sourceUrl ?? ''}`} attachment={attachment} active={active} />;
}

function AudioFilePlayer({ attachment, active }: { attachment: ProjectAttachment; active: boolean }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const playerRef = useRef<HTMLAudioElement>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const releasePlayback = useCallback(() => {
    const release = releaseRef.current;
    releaseRef.current = null;
    release?.();
  }, []);
  const failed = status === 'error';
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
  return <div className="flex h-full items-center justify-center p-8">
      <div className="w-full max-w-[520px] text-center">
        <span aria-hidden="true" className="mx-auto flex h-24 w-24 items-center justify-center rounded-[12px] bg-[var(--surface-inset)] ring-1 ring-[var(--hairline)]">
          <AudioLinesIcon className="h-8 w-8" style={{
          color: 'var(--studio-audio)'
        }} />
        </span>
        <p className="mt-4 text-[15px] font-semibold text-[var(--text-primary)]">{attachment.displayName}</p>
        <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{attachment.typeLabel}</p>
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
