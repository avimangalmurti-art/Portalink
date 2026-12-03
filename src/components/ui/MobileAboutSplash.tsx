import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useModalFocus } from '../../hooks/useModalFocus';
import { MOBILE_SPLASH_MEDIA, MOBILE_SPLASH_WIDTH, MOBILE_SPLASH_HEIGHT } from './mobileSplashMedia';
import { MOBILE_ABOUT_PHASE_MEDIA, MOBILE_ABOUT_HOLD_FRAMES, MOBILE_ABOUT_FPS } from './mobileAboutSplashMedia';
import './mobile-about-splash.css';

const LAST_HOLD_FRAME = (MOBILE_ABOUT_HOLD_FRAMES - 1) / MOBILE_ABOUT_FPS;
const EXIT_MS = 200, LOAD_TIMEOUT_MS = 4000, STALL_TIMEOUT_MS = 2200;
type Phase = 'spinning' | 'throw' | 'exiting' | 'poster' | 'complete';
type Props = { loading: boolean; onComplete: () => void; hidden?: boolean };
const keepOpening = () => undefined;

/** Separate native clips keep throw frames out of a waiting loop, even while JS is busy. */
export function MobileAboutSplash({ loading, onComplete, hidden = false }: Props) {
  const [theme] = useState<'light' | 'dark'>(() => document.documentElement.dataset.appearance === 'dark' ? 'dark' : 'light');
  const media = MOBILE_SPLASH_MEDIA[theme], phases = MOBILE_ABOUT_PHASE_MEDIA[theme];
  const reduced = Boolean(useReducedMotion());
  const overlay = useRef<HTMLDivElement>(null), poster = useRef<HTMLImageElement>(null);
  const holdVideo = useRef<HTMLVideoElement>(null), throwVideo = useRef<HTMLVideoElement>(null);
  const loadingRef = useRef(loading), completeRef = useRef(onComplete), reported = useRef(false);
  const hasThrown = useRef(false), retiredNative = useRef(false);
  loadingRef.current = loading; completeRef.current = onComplete;
  const controller = useRef<{ sync: () => void } | null>(null);
  const [phase, setPhase] = useState<Phase>('spinning');
  const [visual, setVisual] = useState<'poster' | 'hold' | 'throw'>('poster');
  const [posterReady, setPosterReady] = useState(false), [opacity, setOpacity] = useState(1);
  const acceptPoster = useCallback(() => {
    if (!poster.current?.complete || !poster.current.naturalWidth) return;
    setPosterReady(true); document.getElementById('portalink-preboot')?.remove();
  }, []);
  useLayoutEffect(acceptPoster, [acceptPoster]);
  useModalFocus(!hidden && phase !== 'complete' && (posterReady || visual !== 'poster'), overlay, keepOpening, true);

  useEffect(() => {
    const hold = holdVideo.current, throwing = throwVideo.current;
    if (!hold || !throwing || reported.current) return;
    let active = true, fallback = reduced || retiredNative.current || hasThrown.current, threw = hasThrown.current, exiting = false;
    let frame: number | undefined, framedVideo: HTMLVideoElement | null = null, raf: number | undefined, timer: number | undefined;
    let remaining = LOAD_TIMEOUT_MS, deadlineAt = 0, exitElapsed = 0, previousExit = 0;
    let progress = hold.currentTime, lastHoldTime = -1, frameGeneration = 0, fallbackPaints = 0, playAttempt = 0, playPending = false;
    const currentVideo = () => threw ? throwing : hold;
    const stopFrames = () => {
      frameGeneration++;
      if (frame !== undefined) framedVideo?.cancelVideoFrameCallback?.(frame);
      if (raf !== undefined) window.cancelAnimationFrame(raf);
      frame = raf = undefined; framedVideo = null;
    };
    const pause = () => { playAttempt++; playPending = false; hold.pause(); throwing.pause(); };
    const clearDeadline = () => { if (timer !== undefined) window.clearTimeout(timer); timer = undefined; };
    const pauseDeadline = () => { if (timer !== undefined) remaining = Math.max(0, remaining - Math.max(0, performance.now() - deadlineAt)); clearDeadline(); };
    const visible = () => active && !hidden && !document.hidden && !reported.current;
    let dispose: () => void = () => undefined;
    const finish = () => {
      if (!active || reported.current) return;
      reported.current = true; setPhase('complete'); setOpacity(0); dispose(); completeRef.current();
    };
    const exitTick = (now: number) => {
      raf = undefined;
      if (!visible() || !exiting) return;
      if (loadingRef.current) { sync(); return; }
      exitElapsed += Math.max(0, now - previousExit); previousExit = now;
      setOpacity(Math.max(0, 1 - exitElapsed / EXIT_MS));
      if (exitElapsed >= EXIT_MS) finish(); else scheduleExit();
    };
    const scheduleExit = () => {
      const generation = frameGeneration;
      raf = window.requestAnimationFrame(now => { if (active && generation === frameGeneration) exitTick(now); });
    };
    const beginExit = () => {
      if (!visible() || loadingRef.current || exiting) return;
      pause(); stopFrames(); clearDeadline(); exiting = true; setPhase('exiting'); previousExit = performance.now();
      if (reduced) finish(); else scheduleExit();
    };
    const fail = () => {
      if (!active || reported.current) return;
      fallback = true; retiredNative.current = true; pause(); stopFrames(); clearDeadline(); setVisual('poster'); setPhase('poster');
      if (!loadingRef.current) beginExit();
    };
    const armDeadline = (reset = false) => {
      if (reset) { clearDeadline(); remaining = STALL_TIMEOUT_MS; }
      if (!visible() || fallback || exiting || timer !== undefined) return;
      deadlineAt = performance.now();
      timer = window.setTimeout(() => {
        timer = undefined; remaining = 0;
        if (!visible()) return;
        const native = currentVideo();
        if (threw && native.ended && !loadingRef.current) { beginExit(); return; }
        // JS may have been busy while the native waiting clip kept progressing.
        if (!native.paused && !native.seeking && !native.error && native.readyState >= 2
          && native.videoWidth > 0 && native.videoHeight > 0 && native.currentTime !== progress) { inspect(native, false); return; }
        fail();
      }, remaining);
    };
    const play = () => {
      const native = currentVideo();
      if (!visible() || fallback || exiting || playPending || !native.paused) return;
      playPending = true; const attempt = ++playAttempt;
      try {
        void native.play()?.then(() => {
          if (!active || attempt !== playAttempt) return;
          playPending = false; track();
        }, () => { if (active && attempt === playAttempt && visible()) fail(); });
      } catch { if (active && attempt === playAttempt) fail(); }
    };
    const startThrow = () => {
      if (!visible() || loadingRef.current || threw || fallback) return;
      // The last held frame stays visible until this second native clip paints.
      pause(); stopFrames(); threw = true; hasThrown.current = true; progress = throwing.currentTime; fallbackPaints = 0;
      clearDeadline(); remaining = LOAD_TIMEOUT_MS; setPhase('throw'); armDeadline(); play(); track();
    };
    const inspect = (native: HTMLVideoElement, presented: boolean, mediaTime = native.currentTime) => {
      if (!visible() || fallback || exiting || native !== currentVideo() || native.seeking) return;
      if (loadingRef.current && threw) { sync(); return; }
      const readyFrame = !native.paused && native.readyState >= 2 && !native.error && native.videoWidth > 0 && native.videoHeight > 0;
      const wrapped = !threw && presented && readyFrame && lastHoldTime > mediaTime + 1 / MOBILE_ABOUT_FPS;
      if (!threw && presented && readyFrame) lastHoldTime = mediaTime;
      if (presented && readyFrame) {
        setVisual(threw ? 'throw' : 'hold'); document.getElementById('portalink-preboot')?.remove();
      }
      if (readyFrame && mediaTime !== progress) { progress = mediaTime; armDeadline(true); }
      if (!threw && presented && readyFrame && (mediaTime >= LAST_HOLD_FRAME || wrapped)) startThrow();
    };
    const track = () => {
      if (!visible() || fallback || exiting) return;
      const native = currentVideo(), generation = frameGeneration;
      if (native.requestVideoFrameCallback && frame === undefined) {
        framedVideo = native;
        frame = native.requestVideoFrameCallback((_now, metadata) => {
          if (!active || generation !== frameGeneration || native !== currentVideo()) return;
          frame = undefined; inspect(native, true, metadata.mediaTime); track();
        });
      }
      if (raf === undefined) raf = window.requestAnimationFrame(() => {
        if (!active || generation !== frameGeneration || native !== currentVideo()) return;
        raf = undefined;
        const readyFrame = !native.paused && native.readyState >= 2 && !native.seeking;
        fallbackPaints = readyFrame ? fallbackPaints + 1 : 0;
        inspect(native, !native.requestVideoFrameCallback && fallbackPaints >= 2); track();
      });
    };
    const sync = () => {
      if (!active || reported.current) return;
      if (loadingRef.current && (threw || exiting)) {
        fallback = true; retiredNative.current = true; exiting = false; exitElapsed = 0; pause(); stopFrames(); clearDeadline();
        setVisual('poster'); setOpacity(1); setPhase('poster');
      }
      if (!visible()) return;
      if (fallback) { if (!loadingRef.current) beginExit(); return; }
      armDeadline(); play(); track();
    };
    const ready = (event: Event) => { if (!active || fallback || event.currentTarget !== currentVideo()) return; inspect(currentVideo(), false); play(); track(); };
    const playing = (event: Event) => { if (!active || fallback || event.currentTarget !== currentVideo()) return; playPending = false; fallbackPaints = 0; inspect(currentVideo(), false); track(); };
    const timeUpdate = (event: Event) => { if (event.currentTarget === currentVideo()) inspect(currentVideo(), false); };
    const waiting = (event: Event) => { if (event.currentTarget === currentVideo()) { fallbackPaints = 0; armDeadline(); } };
    const error = (event: Event) => { if (event.currentTarget === currentVideo()) fail(); };
    const ended = (event: Event) => {
      if (!visible() || event.currentTarget !== currentVideo()) return;
      if (threw) { if (loadingRef.current) fail(); else beginExit(); }
      else if (!loadingRef.current) startThrow(); else play();
    };
    const visibility = () => {
      if (document.hidden) { pause(); stopFrames(); pauseDeadline(); }
      else if (exiting) { previousExit = performance.now(); scheduleExit(); }
      else sync();
    };
    const listeners: [string, EventListener][] = [['loadeddata', ready], ['canplay', ready], ['playing', playing], ['timeupdate', timeUpdate], ['waiting', waiting], ['stalled', waiting], ['error', error], ['ended', ended]];
    dispose = () => {
      if (!active) return; active = false; pause(); stopFrames(); clearDeadline();
      for (const native of [hold, throwing]) for (const [event, callback] of listeners) native.removeEventListener(event, callback);
      document.removeEventListener('visibilitychange', visibility);
    };
    controller.current = { sync };
    for (const native of [hold, throwing]) {
      native.muted = true; native.defaultMuted = true; native.playsInline = true; native.setAttribute('webkit-playsinline', '');
      for (const [event, callback] of listeners) native.addEventListener(event, callback);
    }
    hold.loop = true; throwing.loop = false;
    document.addEventListener('visibilitychange', visibility);
    if (hidden) finish(); else { setPhase(fallback ? 'poster' : 'spinning'); sync(); }
    return () => { dispose(); if (controller.current?.sync === sync) controller.current = null; };
  }, [hidden, reduced, theme]);
  useEffect(() => { controller.current?.sync(); }, [loading]);

  return <div ref={overlay} data-mobile-about-splash="" data-presentation="mobile" data-theme={theme} data-phase={phase}
    className="mobile-about-splash" role="dialog" aria-label="Hello World - Portalink" aria-modal={!hidden && phase !== 'complete' || undefined}
    aria-hidden={hidden || phase === 'complete' || undefined} tabIndex={-1}
    style={{ opacity, display: hidden || phase === 'complete' ? 'none' : undefined }}>
    <div className="mobile-about-splash-stage" aria-hidden="true" style={{ visibility: posterReady || visual !== 'poster' ? undefined : 'hidden' }}>
      <img ref={poster} src={media.poster} alt="" width={MOBILE_SPLASH_WIDTH} height={MOBILE_SPLASH_HEIGHT} decoding="sync" onLoad={acceptPoster} />
      <video ref={holdVideo} data-about-phase="hold" src={phases.hold} loop muted playsInline preload="auto" controls={false} disablePictureInPicture disableRemotePlayback tabIndex={-1}
        width={MOBILE_SPLASH_WIDTH} height={MOBILE_SPLASH_HEIGHT} style={{ opacity: visual === 'hold' ? 1 : 0 }} />
      <video ref={throwVideo} data-about-phase="throw" src={phases.throw} muted playsInline preload="auto" controls={false} disablePictureInPicture disableRemotePlayback tabIndex={-1}
        width={MOBILE_SPLASH_WIDTH} height={MOBILE_SPLASH_HEIGHT} style={{ opacity: visual === 'throw' ? 1 : 0 }} />
    </div>
    <span className="sr-only" role="status" aria-live="polite">Hello World - Portalink is opening</span>
  </div>;
}
