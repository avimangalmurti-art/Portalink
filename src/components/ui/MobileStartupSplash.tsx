import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useModalFocus } from '../../hooks/useModalFocus';
import {
  MOBILE_SPLASH_ASSET_TIMEOUT_MS, MOBILE_SPLASH_END_MS, MOBILE_SPLASH_HANDOFF_MS, MOBILE_SPLASH_HOLD_MS,
  MOBILE_SPLASH_LAND_MS, MOBILE_SPLASH_MORPH_MS, mobileSplashPoint, mobileSplashScene,
  MOBILE_SPLASH_SPIN_MS, MOBILE_SPLASH_THROW_MS,
  type MobileSplashTarget,
} from './mobileSplashMotion';
import './mobile-startup-splash.css';

type Props = { onComplete: () => void; hidden?: boolean; introCompleted?: boolean; loading?: boolean };
type MeasuredTarget = { node: HTMLElement; target: MobileSplashTarget };

function restoreNativeGlobe() {
  delete document.documentElement.dataset.mobileSplashFlight;
  document.documentElement.style.removeProperty('--mobile-splash-morph');
}

/** Bootstrap owns destination readiness; this opening spins until it can throw. */
export function MobileStartupSplash({ onComplete, hidden = false, introCompleted = false, loading = false }: Props) {
  const [theme] = useState(() => document.documentElement.dataset.appearance === 'dark' ? 'dark' : 'light');
  const reduced = useReducedMotion();
  const [time, setTime] = useState(introCompleted ? MOBILE_SPLASH_END_MS : 0);
  const [artReady, setArtReady] = useState(false);
  const [point, setPoint] = useState<ReturnType<typeof mobileSplashPoint> | null>(null);
  const overlay = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const completeRef = useRef(onComplete);
  completeRef.current = onComplete;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const reported = useRef(introCompleted), skipped = useRef(introCompleted);
  const flightCancelled = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  const cancelFlight = useCallback(() => {
    flightCancelled.current = true;
    restoreNativeGlobe();
    setPoint(null);
  }, []);
  const finish = useCallback(() => {
    skipped.current = true;
    cleanupRef.current?.();
    restoreNativeGlobe();
    setTime(MOBILE_SPLASH_END_MS);
    setPoint(null);
    if (!reported.current) { reported.current = true; completeRef.current(); }
  }, []);
  const closed = hidden || time >= MOBILE_SPLASH_END_MS && !loading;
  const readyToPresent = artReady || time >= MOBILE_SPLASH_END_MS || hidden;
  useModalFocus(!closed && readyToPresent, overlay, () => undefined, true);

  useLayoutEffect(() => {
    const unusedVideo = document.getElementById('portalink-preboot-video') as HTMLVideoElement | null;
    // Stop any old preboot media before removing its host, including a stale
    // cached first-paint entry. The new opening never adopts or replays it.
    unusedVideo?.dispatchEvent(new Event('portalink:splash-adopt'));
    unusedVideo?.pause();
  }, []);
  useLayoutEffect(() => {
    // Keep the matching first frame until the atlas is ready to paint. Neither
    // the wordmark nor the character should appear on its own during download.
    if (readyToPresent) document.getElementById('portalink-preboot')?.remove();
  }, [readyToPresent]);

  useEffect(() => {
    if (introCompleted || reduced || hidden || skipped.current) { finish(); return; }
    let active = true, ready = false, released = false, handoffStarted = false;
    let frame: number | undefined, deadline: number | undefined;
    let elapsed = 0, spinning = 0, previous = 0, remaining = MOBILE_SPLASH_ASSET_TIMEOUT_MS, deadlineStarted = 0;
    let destination: MeasuredTarget | null = null;
    const image = new Image(), globe = new Image();
    const pendingArtwork = new Set([image, globe]);
    flightCancelled.current = false;

    const findTarget = (): MeasuredTarget | null => {
      const node = document.querySelector<HTMLElement>('.codex-shell[data-presentation="mobile"] .app-screen-layer.screen-active [data-mobile-splash-target] [data-mobile-splash-glyph]');
      const button = node?.closest<HTMLElement>('[data-mobile-splash-target]');
      // The decorative Earth itself is aria-hidden; its button owns semantics.
      if (!node || !button || button.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit')) return null;
      const rect = node.getBoundingClientRect();
      if (![rect.left, rect.top, rect.right, rect.bottom, rect.width, rect.height].every(Number.isFinite)
        || rect.width <= 0 || rect.height <= 0 || rect.left < 0 || rect.top < 0
        || rect.right > window.innerWidth || rect.bottom > window.innerHeight) return null;
      return { node, target: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, size: rect.width } };
    };
    const stopFrame = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
    };
    const pauseDeadline = () => {
      if (deadline === undefined) return;
      remaining = Math.max(0, remaining - Math.max(0, performance.now() - deadlineStarted));
      window.clearTimeout(deadline);
      deadline = undefined;
    };
    const startDeadline = () => {
      if (!active || ready || skipped.current || document.hidden || deadline !== undefined) return;
      deadlineStarted = performance.now();
      deadline = window.setTimeout(() => {
        deadline = undefined;
        remaining = 0;
        if (active) finish();
      }, remaining);
    };
    const updateFlight = () => {
      if (loadingRef.current) {
        if (handoffStarted) { handoffStarted = false; destination = null; cancelFlight(); }
        return;
      }
      if (!released || elapsed < MOBILE_SPLASH_HANDOFF_MS || flightCancelled.current) return;
      if (elapsed >= MOBILE_SPLASH_LAND_MS + MOBILE_SPLASH_MORPH_MS) {
        restoreNativeGlobe();
        setPoint(null);
        return;
      }
      const measured = findTarget();
      if (!handoffStarted) { handoffStarted = true; destination = measured; }
      // A missing or replaced native control ends this handoff permanently.
      if (!destination || !measured || measured.node !== destination.node || !stage.current) {
        destination = null;
        cancelFlight();
        return;
      }
      destination = measured;
      const scene = mobileSplashScene(elapsed);
      const rect = stage.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) { cancelFlight(); return; }
      document.documentElement.dataset.mobileSplashFlight = '';
      document.documentElement.style.setProperty('--mobile-splash-morph', String(scene.morph));
      setPoint(mobileSplashPoint(elapsed, rect, destination.target));
    };
    const tick = (now: number) => {
      frame = undefined;
      if (!active || skipped.current || document.hidden) return;
      const delta = Math.max(0, now - previous);
      previous = now;
      if (released) elapsed = Math.min(MOBILE_SPLASH_END_MS, elapsed + delta);
      else {
        const before = spinning;
        spinning += delta;
        // Finish the current rotation before the wind-up, avoiding a jump from
        // an arbitrary spinning frame when readiness changes between frames.
        const boundary = MOBILE_SPLASH_HOLD_MS
          + (Math.floor(Math.max(0, before - MOBILE_SPLASH_HOLD_MS) / MOBILE_SPLASH_SPIN_MS) + 1) * MOBILE_SPLASH_SPIN_MS;
        if (!loadingRef.current && spinning >= boundary) {
          released = true;
          elapsed = Math.min(MOBILE_SPLASH_END_MS, MOBILE_SPLASH_THROW_MS + spinning - boundary);
        } else elapsed = spinning < MOBILE_SPLASH_HOLD_MS ? spinning
          : MOBILE_SPLASH_HOLD_MS + (spinning - MOBILE_SPLASH_HOLD_MS) % MOBILE_SPLASH_SPIN_MS;
      }
      updateFlight();
      setTime(elapsed);
      if (elapsed >= MOBILE_SPLASH_END_MS) { finish(); return; }
      frame = window.requestAnimationFrame(tick);
    };
    const resume = () => {
      stopFrame();
      if (!active || skipped.current || document.hidden) return;
      startDeadline();
      if (ready) { previous = performance.now(); frame = window.requestAnimationFrame(tick); }
    };
    const visibility = () => {
      if (document.hidden) { stopFrame(); pauseDeadline(); }
      else resume();
    };
    const resize = () => { if (active && !skipped.current) updateFlight(); };
    const cleanup = () => {
      if (!active) return;
      active = false;
      stopFrame();
      if (deadline !== undefined) window.clearTimeout(deadline);
      deadline = undefined;
      restoreNativeGlobe();
      for (const asset of [image, globe]) asset.onload = asset.onerror = null;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', resize);
    };
    cleanupRef.current = cleanup;
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('resize', resize);
    const acceptArtwork = (asset: HTMLImageElement) => {
      if (!active || skipped.current || ready) return;
      pendingArtwork.delete(asset);
      if (pendingArtwork.size) return;
      ready = true;
      pauseDeadline();
      setArtReady(true);
      resume();
    };
    for (const asset of [image, globe]) {
      asset.onload = () => {
        // Both the stage and its released Earth must be decoded before starting
        // the clock: an uncached SVG cannot leave an empty canvas during flight.
        if (typeof asset.decode === 'function') asset.decode().then(() => acceptArtwork(asset), () => {
          if (active && !skipped.current) finish();
        });
        else acceptArtwork(asset);
      };
      asset.onerror = () => { if (active && !skipped.current) finish(); };
    }
    startDeadline();
    image.src = `/desktop-splash/atlas-${theme}.webp`;
    globe.src = `/desktop-splash/globe-${theme}.svg`;
    return () => {
      cleanup();
      if (cleanupRef.current === cleanup) cleanupRef.current = null;
    };
  }, [cancelFlight, finish, hidden, introCompleted, reduced, theme]);

  const scene = mobileSplashScene(time);
  // Exceptional/reduced-motion completion retains a still while Bootstrap is
  // pending. Successful asset loading has no deadline on the spinning phase.
  const holdArtwork = loading && time >= MOBILE_SPLASH_THROW_MS;
  const showAtlas = artReady && !(loading && time >= MOBILE_SPLASH_END_MS);
  const phase = time >= MOBILE_SPLASH_END_MS ? 'complete' : time >= MOBILE_SPLASH_LAND_MS ? 'landing'
    : time >= MOBILE_SPLASH_HANDOFF_MS ? 'flight' : time >= MOBILE_SPLASH_THROW_MS ? 'throw'
      : time < MOBILE_SPLASH_HOLD_MS ? 'hold' : 'spinning';
  return <motion.div ref={overlay} data-mobile-startup-splash="" data-presentation="mobile" data-theme={theme}
    data-phase={phase} className="mobile-startup-splash" role="dialog" aria-modal={!closed || undefined}
    aria-label="Opening Portalink Networks" aria-hidden={closed || undefined} tabIndex={-1}
    style={{ display: closed ? 'none' : undefined, visibility: readyToPresent ? undefined : 'hidden' }} initial={false} exit={{ opacity: 0 }} transition={{ duration: 0 }}>
    <div className="mobile-startup-canvas" style={{ opacity: holdArtwork ? 1 : 1 - scene.fade }} />
    <div ref={stage} className="mobile-startup-stage" aria-hidden="true" style={{ opacity: holdArtwork ? 1 : scene.opacity }}>
      <h1 className="mobile-startup-wordmark"><span>Portalink</span><span>Networks</span></h1>
      <div className="mobile-startup-character" style={{
        backgroundImage: `url('/desktop-splash/${showAtlas ? 'atlas' : 'poster'}-${theme}.webp')`,
        backgroundSize: showAtlas ? '400% 700%' : '100% 100%',
        backgroundPosition: showAtlas ? `${scene.frame % 4 / 3 * 100}% ${Math.floor(scene.frame / 4) / 6 * 100}%` : '0 0',
      }} />
    </div>
    {point && <img src={`/desktop-splash/globe-${theme}.svg`} alt="" aria-hidden="true" className="mobile-startup-earth"
      onError={cancelFlight} style={{ width: point.size, height: point.size, opacity: 1 - scene.morph,
        transform: `translate3d(${point.x - point.size / 2}px,${point.y - point.size / 2}px,0) rotate(${point.angle}deg) scale(${point.scale},${2 - point.scale})` }} />}
    <span role="status" aria-live="polite" className="sr-only">Portalink Networks is opening</span>
  </motion.div>;
}
