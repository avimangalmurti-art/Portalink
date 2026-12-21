/** The picture owns the timeline. Both original uploads remain untouched. */
export function linkVideoSoundtrack(video: HTMLVideoElement, audio: HTMLAudioElement, start: number, active: boolean, onError: (message: string) => void): () => void {
  let live = true, waiting = false, playingRequest = 0;
  const offset = Number.isFinite(start) ? Math.max(0, start) : 0;
  const usable = () => live && active && !video.paused && !video.ended && !video.error && !video.seeking && !waiting;
  const pause = () => { playingRequest++; audio.pause(); };
  const fail = (message: string) => { if (!live) return; pause(); video.pause(); onError(message); };
  const validate = () => {
    if (Number.isFinite(video.duration) && video.duration > 0 && Number.isFinite(audio.duration) && audio.duration > 0 && offset + video.duration > audio.duration + 0.05) {
      fail('The uploaded soundtrack does not cover the complete video.'); return false;
    }
    return true;
  };
  const sync = () => {
    if (!live) return;
    video.defaultMuted = true; video.muted = true;
    if (!validate()) return;
    const position = offset + Math.max(0, Number.isFinite(video.currentTime) ? video.currentTime : 0);
    if (Math.abs(audio.currentTime - position) > 0.12) { try { audio.currentTime = position; } catch { /* Metadata may still be arriving. */ } }
    if (Number.isFinite(video.playbackRate) && video.playbackRate > 0) audio.playbackRate = video.playbackRate;
    if (!usable()) { pause(); return; }
    if (!audio.paused) return;
    const request = ++playingRequest;
    try {
      void Promise.resolve(audio.play()).then(() => { if (!live || !usable()) audio.pause(); }, () => {
        if (live && request === playingRequest) fail('The soundtrack could not play. Use Play to retry or open the original files.');
      });
    } catch { fail('The soundtrack could not play. Use Play to retry or open the original files.'); }
  };
  const resume = () => { waiting = false; sync(); };
  const buffer = () => { waiting = true; pause(); };
  const stop = () => { pause(); };
  const videoError = () => fail('The video could not be played.');
  const audioError = () => fail('The soundtrack could not be played.');
  const audioEnded = () => { if (!video.ended && Math.abs(video.duration - video.currentTime) > 0.1) fail('The soundtrack ended before the video.'); };
  const muted = () => { if (!video.muted) video.muted = true; };
  const soundtrackBuffer = () => {
    if (!live || !active || video.paused || video.ended || video.error) return;
    pause(); video.pause(); onError('The soundtrack is buffering. Press Play when it is ready.');
  };
  const events: Array<[EventTarget, string, () => void]> = [
    [video, 'play', resume], [video, 'playing', resume], [video, 'pause', stop], [video, 'ended', stop],
    [video, 'seeking', sync], [video, 'seeked', resume], [video, 'timeupdate', sync], [video, 'ratechange', sync],
    [video, 'loadedmetadata', sync], [video, 'waiting', buffer], [video, 'volumechange', muted], [video, 'error', videoError],
    [audio, 'loadedmetadata', sync], [audio, 'canplay', sync], [audio, 'waiting', soundtrackBuffer], [audio, 'error', audioError], [audio, 'ended', audioEnded],
  ];
  for (const [target, name, handler] of events) target.addEventListener(name, handler);
  sync();
  return () => { live = false; for (const [target, name, handler] of events) target.removeEventListener(name, handler); pause(); video.pause(); };
}
