import { useLayoutEffect, type RefObject } from 'react';

/** The audio transport owns the clock; this video can never contribute sound. */
export function linkAudioVisualPlayback(audio: HTMLAudioElement, video: HTMLVideoElement, active: boolean, onBlocked?: (blocked: boolean) => void, loop = true): () => void {
  let live = true;
  let waiting = false;
  let stopped = false;
  let pending = false;
  let blocked = false;
  const canPlay = () => live && active && document.visibilityState !== 'hidden'
    && !audio.paused && !audio.ended && !audio.error && !audio.seeking && !waiting && !stopped
    && (loop || !Number.isFinite(video.duration) || audio.currentTime < video.duration);
  const sync = (force = false) => {
    if (!live) return;
    video.defaultMuted = true;
    video.muted = true;
    const duration = video.duration;
    if (Number.isFinite(duration) && duration > 0 && Number.isFinite(audio.currentTime)) {
      const time = loop ? Math.max(0, audio.currentTime) % duration : Math.min(Math.max(0, audio.currentTime), duration);
      if (Math.abs(video.currentTime - time) > (force ? 0.05 : 0.2)) {
        try { video.currentTime = time; } catch { /* Metadata/seekability may still be arriving. */ }
      }
    }
    if (Number.isFinite(audio.playbackRate) && audio.playbackRate > 0 && video.playbackRate !== audio.playbackRate) {
      try { video.playbackRate = audio.playbackRate; } catch { /* The audio controls remain usable at unsupported video rates. */ }
    }
    if (!canPlay()) { video.pause(); return; }
    if (!video.paused || pending || blocked) return;
    pending = true;
    try {
      void Promise.resolve(video.play()).then(() => {
        pending = false;
        if (live && !canPlay()) video.pause();
      }, error => {
        pending = false;
        if (live && error?.name === 'NotAllowedError') { blocked = true; onBlocked?.(true); }
      });
    } catch (error) {
      pending = false;
      if (live && (error as Error)?.name === 'NotAllowedError') { blocked = true; onBlocked?.(true); }
    }
  };
  const resume = () => { waiting = false; stopped = false; sync(true); };
  const pause = () => { if (audio.paused || audio.ended || audio.error) video.pause(); };
  const stop = (event: Event) => {
    if (event.type === 'ended' && !audio.ended || event.type === 'error' && !audio.error || event.type === 'emptied' && !audio.paused) return;
    stopped = true; sync(true);
  };
  const buffer = () => { waiting = true; video.pause(); };
  const seek = () => sync(true);
  const tick = () => sync();
  const mute = () => { if (!video.muted) video.muted = true; };
  const visualPlaying = () => {
    if (!canPlay()) { video.pause(); return; }
    blocked = false;
    onBlocked?.(false);
  };
  const audioEvents: Array<[string, (event: Event) => void]> = [
    ['play', resume], ['playing', resume], ['pause', pause], ['ended', stop], ['error', stop], ['emptied', stop],
    ['waiting', buffer], ['seeking', seek], ['seeked', seek], ['timeupdate', tick], ['ratechange', tick],
  ];
  const videoEvents: Array<[string, () => void]> = [
    ['loadedmetadata', seek], ['durationchange', seek], ['canplay', tick], ['ended', seek], ['volumechange', mute], ['playing', visualPlaying],
  ];
  for (const [event, handler] of audioEvents) audio.addEventListener(event, handler);
  for (const [event, handler] of videoEvents) video.addEventListener(event, handler);
  document.addEventListener('visibilitychange', seek);
  sync(true);
  return () => {
    live = false;
    for (const [event, handler] of audioEvents) audio.removeEventListener(event, handler);
    for (const [event, handler] of videoEvents) video.removeEventListener(event, handler);
    document.removeEventListener('visibilitychange', seek);
    video.pause();
  };
}

export function useAudioVisualPlayback(audioRef: RefObject<HTMLAudioElement>, videoRef: RefObject<HTMLVideoElement>, active: boolean, sourceKey: string | undefined, onBlocked?: (blocked: boolean) => void, loop = true): void {
  useLayoutEffect(() => {
    const audio = audioRef.current, video = videoRef.current;
    if (!audio || !video || !sourceKey) return;
    return linkAudioVisualPlayback(audio, video, active, onBlocked, loop);
  }, [audioRef, videoRef, active, sourceKey, onBlocked, loop]);
}
