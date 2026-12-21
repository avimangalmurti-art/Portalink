import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ProjectAttachment } from '../../types/domain';
import { videoSources } from '../../features/media/videoPlayback';
import { suspendProfileAudioForMedia } from '../../features/profile/profileAudioPlayback';
import { linkVideoSoundtrack } from './videoSoundtrackPlayback';

export function UnifiedVideoPlayer({ video, soundtrack, start = 0, poster, active = true }: {
  video: ProjectAttachment; soundtrack?: ProjectAttachment; start?: number; poster?: string; active?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null), audioRef = useRef<HTMLAudioElement>(null);
  const [sourceIndex, setSourceIndex] = useState(0), [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false), [position, setPosition] = useState(0), [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1), [muted, setMuted] = useState(false);
  const sources = videoSources(video), sourceKey = JSON.stringify(sources), source = sources[sourceIndex];
  const paired = Boolean(soundtrack), audioSource = soundtrack?.sourceUrl;
  const playRequest = useRef(0), wantsPlayback = useRef(false), mounted = useRef(true), activeRef = useRef(active);
  const transportKey = JSON.stringify([video.id, source, soundtrack?.id, audioSource, start]);
  const currentTransport = useRef(transportKey);
  activeRef.current = active; currentTransport.current = transportKey;
  const cancelPlay = useCallback(() => { playRequest.current++; wantsPlayback.current = false; }, []);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; cancelPlay(); }; }, [cancelPlay]);
  useEffect(() => { setSourceIndex(0); setError(null); setPosition(0); setDuration(0); setPlaying(false); }, [video.id, sourceKey, soundtrack?.id, soundtrack?.sourceUrl, start]);
  useEffect(() => { if (audioRef.current) { audioRef.current.volume = volume; audioRef.current.muted = muted; } }, [volume, muted, soundtrack?.id]);
  useLayoutEffect(() => {
    const element = videoRef.current, audio = audioRef.current;
    if (!element) return;
    if (!active) { cancelPlay(); element.pause(); setPlaying(false); }
    const release = { current: null as (() => void) | null };
    const hold = () => {
      if (!activeRef.current || currentTransport.current !== transportKey || paired && !wantsPlayback.current) { element.pause(); return; }
      release.current ??= suspendProfileAudioForMedia();
    };
    const stop = () => { release.current?.(); release.current = null; };
    element.addEventListener('play', hold); element.addEventListener('pause', stop); element.addEventListener('ended', stop);
    const unlink = paired && audio ? linkVideoSoundtrack(element, audio, start, active, setError) : undefined;
    return () => { cancelPlay(); unlink?.(); element.pause(); stop(); element.removeEventListener('play', hold); element.removeEventListener('pause', stop); element.removeEventListener('ended', stop); };
  }, [active, source, paired, audioSource, start, transportKey, cancelPlay]);
  if (!source) return <p role="status">This video has no playable source. Its original file is retained.</p>;
  if (soundtrack && !soundtrack.sourceUrl) return <p role="alert">The soundtrack is unavailable. Reload the project to try again.</p>;
  const syncPosition = (element: HTMLVideoElement) => {
    setPosition(Number.isFinite(element.currentTime) ? Math.max(0, element.currentTime) : 0);
    setDuration(Number.isFinite(element.duration) ? Math.max(0, element.duration) : 0);
  };
  const time = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
  return <div className="unified-video-player">
    <video ref={videoRef} src={source} poster={poster} controls={!soundtrack} playsInline preload="metadata" muted={Boolean(soundtrack)} aria-label={video.displayName}
      onLoadedMetadata={event => syncPosition(event.currentTarget)} onTimeUpdate={event => syncPosition(event.currentTarget)}
      onPlay={event => {
        if (event.currentTarget !== videoRef.current || !activeRef.current || currentTransport.current !== transportKey || paired && !wantsPlayback.current) { event.currentTarget.pause(); return; }
        if (!paired) wantsPlayback.current = true;
        setPlaying(!event.currentTarget.paused);
      }} onPause={event => { if (event.currentTarget !== videoRef.current || !event.currentTarget.paused) return; cancelPlay(); setPlaying(false); }}
      onEnded={event => { if (event.currentTarget !== videoRef.current || !event.currentTarget.ended) return; cancelPlay(); setPlaying(false); }} onError={event => {
        if (event.currentTarget !== videoRef.current || currentTransport.current !== transportKey || !event.currentTarget.error) return;
        cancelPlay(); setPlaying(false);
        if (sourceIndex + 1 < sources.length) setSourceIndex(sourceIndex + 1);
        else setError('This browser could not play the video. You can open the original file.');
      }} />
    {soundtrack?.sourceUrl && <audio ref={audioRef} src={soundtrack.sourceUrl} preload="metadata" aria-label={`Soundtrack: ${soundtrack.displayName}`} />}
    {soundtrack && <div className="unified-video-transport" role="group" aria-label="Video and soundtrack controls">
      <button type="button" disabled={!active} onClick={() => {
        const element = videoRef.current; if (!element || !activeRef.current || !mounted.current) return;
        if (wantsPlayback.current || !element.paused) { cancelPlay(); element.pause(); audioRef.current?.pause(); setPlaying(false); return; }
        wantsPlayback.current = true; const request = ++playRequest.current, key = transportKey;
        setError(null); setPlaying(true);
        const ownsRequest = () => mounted.current && activeRef.current && currentTransport.current === key && element === videoRef.current && request === playRequest.current;
        const failed = (caught: unknown) => {
          if (!ownsRequest() || !wantsPlayback.current) return;
          // A deliberate pause/source change commonly rejects native play with AbortError.
          if ((caught as { name?: string } | null)?.name === 'AbortError') { if (element.paused) { wantsPlayback.current = false; setPlaying(false); } return; }
          cancelPlay(); element.pause(); audioRef.current?.pause(); setPlaying(false); setError('Playback could not start. Try Play again.');
        };
        try { void Promise.resolve(element.play()).then(() => {
          if (!ownsRequest()) {
            // Never stop the same DOM element after a newer source/request has taken ownership.
            if (element !== videoRef.current || currentTransport.current === key && !wantsPlayback.current) element.pause();
            return;
          }
          if (!wantsPlayback.current) element.pause();
          setPlaying(!element.paused && !element.ended);
        }, failed); } catch (caught) { failed(caught); }
      }}>{playing ? 'Pause' : 'Play'}</button>
      <label className="unified-video-seek"><span className="sr-only">Seek within video</span><input type="range" min="0" max={duration || 1} step="0.1"
        value={Math.min(position, duration || 0)} disabled={!duration || !active} aria-valuetext={`${time(position)} of ${time(duration)}`}
        onChange={event => { const element = videoRef.current; if (element) { element.currentTime = Number(event.target.value); syncPosition(element); } }} /></label>
      <span>{time(position)} / {time(duration)}</span>
      <button type="button" aria-pressed={muted} onClick={() => setMuted(value => !value)}>{muted ? 'Unmute' : 'Mute'}</button>
      <label className="unified-video-volume"><span className="sr-only">Soundtrack volume</span><input type="range" min="0" max="1" step="0.05" value={volume}
        onChange={event => setVolume(Number(event.target.value))} /></label>
    </div>}
    {error && <div role="alert" className="unified-media-error"><p>{error}</p><button type="button" onClick={() => {
      cancelPlay(); setPlaying(false); setError(null); videoRef.current?.pause(); audioRef.current?.pause(); videoRef.current?.load(); audioRef.current?.load();
    }}>Reload media</button>
      {video.sourceUrl && <a href={video.sourceUrl} target="_blank" rel="noopener noreferrer">Open original video</a>}
      {soundtrack?.sourceUrl && <a href={soundtrack.sourceUrl} target="_blank" rel="noopener noreferrer">Open original soundtrack</a>}
    </div>}
  </div>;
}
