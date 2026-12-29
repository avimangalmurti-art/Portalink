import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useModalFocus } from '../../hooks/useModalFocus';
import { MOBILE_STARTUP_POSTER } from './mobileStartupPoster';
import {
  DESKTOP_SPLASH_ASSET_TIMEOUT_MS, DESKTOP_SPLASH_END_MS, DESKTOP_SPLASH_HANDOFF_MS,
  DESKTOP_SPLASH_HOLD_MS, DESKTOP_SPLASH_LAND_MS, DESKTOP_SPLASH_SPIN_MS,
  DESKTOP_SPLASH_THROW_MS, desktopSplashPoint, desktopSplashScene, type SplashTarget,
} from './desktopSplashMotion';
import './desktop-startup-splash.css';

type Props = { onComplete: () => void; loading?: boolean; hidden?: boolean; introCompleted?: boolean };
type MeasuredTarget = { node: HTMLElement; target: SplashTarget };

function restoreNativeGlobe() {
  delete document.documentElement.dataset.desktopSplashFlight;
  document.documentElement.style.removeProperty('--desktop-splash-morph');
}

/** WEB waits for its real workspace, then lands only on its own native globe. */
export function DesktopStartupSplash({ onComplete, loading = false, hidden = false, introCompleted = false }: Props) {
  const [theme] = useState<'light' | 'dark'>(() => document.documentElement.dataset.appearance === 'dark' ? 'dark' : 'light');
  const reduced = useReducedMotion();
  const [time, setTime] = useState(introCompleted ? DESKTOP_SPLASH_END_MS : 0);
  const [artReady, setArtReady] = useState(false);
  const overlay = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const completeRef = useRef(onComplete), loadingRef = useRef(loading);
  completeRef.current = onComplete;
  loadingRef.current = loading;
  const reported = useRef(introCompleted), skipped = useRef(introCompleted);
  const cancelled = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const [point, setPoint] = useState<ReturnType<typeof desktopSplashPoint> | null>(null);
  const finish = useCallback(() => {
    skipped.current = true;
    cleanupRef.current?.();
    restoreNativeGlobe();
    setTime(DESKTOP_SPLASH_END_MS);
    setPoint(null);
    if (!reported.current) { reported.current = true; completeRef.current(); }
  }, []);
  const closed = hidden || time >= DESKTOP_SPLASH_END_MS && !loading;
  useModalFocus(!closed, overlay, () => undefined, true);

  useLayoutEffect(() => {
    // The text-free inline poster stays until both moving assets are decoded.
    // Never adopt or restart Hello World's separate account-entry video.
    const video = document.getElementById('portalink-preboot-video') as HTMLVideoElement | null;
    video?.pause();
    if (artReady || time >= DESKTOP_SPLASH_END_MS || hidden) document.getElementById('portalink-preboot')?.remove();
  }, [artReady, time, hidden]);

  useEffect(() => {
    if (introCompleted || reduced || hidden || skipped.current) { finish(); return; }
    let active = true, ready = false, released = false, handoffStarted = false;
    let frame: number | undefined, deadline: number | undefined;
    let elapsed = 0, spinning = 0, previous = 0, remaining = DESKTOP_SPLASH_ASSET_TIMEOUT_MS, deadlineStarted = 0;
    let destination: MeasuredTarget | null = null;
    const image = new Image(), globe = new Image();
    const pending = new Set([image, globe]);
    cancelled.current = false;
    const cancelFlight = () => { cancelled.current = true; destination = null; restoreNativeGlobe(); setPoint(null); };
    const findTarget = (): MeasuredTarget | null => {
      const node = document.querySelector<HTMLElement>('.codex-shell[data-presentation="web"] [data-desktop-splash-target]');
      const button = node?.closest('button');
      if (!node || !button || !node.isConnected || button.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit')) return null;
      const rect = node.getBoundingClientRect(), style = window.getComputedStyle(button);
      if (style.visibility === 'hidden' || style.display === 'none'
        || ![rect.left, rect.top, rect.right, rect.bottom, rect.width, rect.height].every(Number.isFinite)
        || rect.width <= 0 || rect.height <= 0 || rect.left < 0 || rect.top < 0
        || rect.right > window.innerWidth || rect.bottom > window.innerHeight) return null;
      return { node, target: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, size: rect.width } };
    };
    const stopFrame = () => { if (frame !== undefined) window.cancelAnimationFrame(frame); frame = undefined; };
    const pauseDeadline = () => {
      if (deadline === undefined) return;
      remaining = Math.max(0, remaining - Math.max(0, performance.now() - deadlineStarted));
      window.clearTimeout(deadline); deadline = undefined;
    };
    const startDeadline = () => {
      if (!active || ready || skipped.current || document.hidden || deadline !== undefined) return;
      deadlineStarted = performance.now();
      deadline = window.setTimeout(() => { deadline = undefined; if (active) finish(); }, remaining);
    };
    const updateFlight = () => {
      if (!released || elapsed < DESKTOP_SPLASH_HANDOFF_MS || cancelled.current) return;
      if (loadingRef.current) { cancelFlight(); return; }
      const measured = findTarget();
      if (!handoffStarted) { handoffStarted = true; destination = measured; }
      // Re-measure the same glyph through resize; never jump to a replaced one.
      if (!destination || !measured || measured.node !== destination.node || !stage.current) { cancelFlight(); return; }
      destination = measured;
      const rect = stage.current.getBoundingClientRect();
      if (![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) { cancelFlight(); return; }
      const scene = desktopSplashScene(elapsed);
      document.documentElement.dataset.desktopSplashFlight = '';
      document.documentElement.style.setProperty('--desktop-splash-morph', String(scene.morph));
      setPoint(desktopSplashPoint(elapsed, rect, measured.target, window.innerHeight));
    };
    const tick = (now: number) => {
      frame = undefined;
      if (!active || skipped.current || document.hidden) return;
      const delta = Math.max(0, now - previous); previous = now;
      if (released) elapsed = Math.min(DESKTOP_SPLASH_END_MS, elapsed + delta);
      else {
        const before = spinning; spinning += delta;
        const boundary = DESKTOP_SPLASH_HOLD_MS
          + (Math.floor(Math.max(0, before - DESKTOP_SPLASH_HOLD_MS) / DESKTOP_SPLASH_SPIN_MS) + 1) * DESKTOP_SPLASH_SPIN_MS;
        if (!loadingRef.current && spinning >= boundary) {
          released = true;
          elapsed = Math.min(DESKTOP_SPLASH_END_MS, DESKTOP_SPLASH_THROW_MS + spinning - boundary);
        } else elapsed = spinning < DESKTOP_SPLASH_HOLD_MS ? spinning
          : DESKTOP_SPLASH_HOLD_MS + (spinning - DESKTOP_SPLASH_HOLD_MS) % DESKTOP_SPLASH_SPIN_MS;
      }
      updateFlight();
      if (cancelled.current) { finish(); return; }
      setTime(elapsed);
      if (elapsed >= DESKTOP_SPLASH_END_MS) { finish(); return; }
      frame = window.requestAnimationFrame(tick);
    };
    const resume = () => {
      stopFrame();
      if (!active || skipped.current || document.hidden) return;
      startDeadline();
      if (ready) { previous = performance.now(); frame = window.requestAnimationFrame(tick); }
    };
    const visibility = () => { if (document.hidden) { stopFrame(); pauseDeadline(); } else resume(); };
    const resize = () => { if (active && !skipped.current) { updateFlight(); if (cancelled.current) finish(); } };
    const cleanup = () => {
      if (!active) return;
      active = false; stopFrame();
      if (deadline !== undefined) window.clearTimeout(deadline);
      deadline = undefined; restoreNativeGlobe();
      for (const asset of [image, globe]) asset.onload = asset.onerror = null;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', resize);
    };
    cleanupRef.current = cleanup;
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('resize', resize);
    const acceptArtwork = (asset: HTMLImageElement) => {
      if (!active || skipped.current || ready) return;
      pending.delete(asset);
      if (pending.size) return;
      ready = true; pauseDeadline(); setArtReady(true); resume();
    };
    for (const asset of [image, globe]) {
      asset.onload = () => {
        if (typeof asset.decode === 'function') asset.decode().then(() => acceptArtwork(asset), () => { if (active && !skipped.current) finish(); });
        else acceptArtwork(asset);
      };
      asset.onerror = () => { if (active && !skipped.current) finish(); };
    }
    startDeadline();
    image.src = `/desktop-splash/atlas-${theme}.webp`;
    globe.src = `/desktop-splash/globe-${theme}.svg`;
    return () => { cleanup(); if (cleanupRef.current === cleanup) cleanupRef.current = null; };
  }, [finish, hidden, introCompleted, reduced, theme]);

  const scene = desktopSplashScene(time);
  const waiting = loading && time >= DESKTOP_SPLASH_END_MS;
  const phase = time >= DESKTOP_SPLASH_END_MS ? 'complete' : time >= DESKTOP_SPLASH_LAND_MS ? 'landing'
    : time >= DESKTOP_SPLASH_HANDOFF_MS ? 'flight' : time >= DESKTOP_SPLASH_THROW_MS ? 'throw'
      : time < DESKTOP_SPLASH_HOLD_MS ? 'hold' : 'spinning';
  return <motion.div ref={overlay} data-desktop-startup-splash="" data-presentation="web" data-theme={theme}
    data-phase={waiting ? 'loading' : phase} className="desktop-startup-splash" role="dialog" aria-modal={!closed || undefined}
    aria-label="Opening Portalink Networks" aria-hidden={closed || undefined} tabIndex={-1}
    style={{ display: closed ? 'none' : undefined }} initial={false} exit={{ opacity: 0 }} transition={{ duration: 0 }}>
    <div className="desktop-startup-canvas" style={{ opacity: waiting ? 1 : scene.background }} />
    <div ref={stage} className="desktop-startup-stage" aria-hidden="true" style={{ opacity: waiting ? 1 : scene.character }}>
      <div className="desktop-startup-character" style={{
        backgroundImage: `url('${artReady && !waiting ? `/desktop-splash/atlas-${theme}.webp` : MOBILE_STARTUP_POSTER[theme]}')`,
        backgroundSize: artReady && !waiting ? '400% 700%' : '100% 100%',
        backgroundPosition: artReady && !waiting ? `${scene.frame % 4 / 3 * 100}% ${Math.floor(scene.frame / 4) / 6 * 100}%` : '0 0',
      }} />
    </div>
    {point && !waiting && <img src={`/desktop-splash/globe-${theme}.svg`} alt="" aria-hidden="true" className="desktop-startup-earth"
      onError={finish}
      style={{ width: point.size, height: point.size, transform: `translate3d(${point.x - point.size / 2}px,${point.y - point.size / 2}px,0) rotate(${point.angle}deg) scale(${point.scale},${2 - point.scale})`, opacity: 1 - scene.morph }} />}
    <span role="status" aria-live="polite" className="sr-only">Opening your workspace...</span>
    {waiting && <span className="premium-media-loading-mark desktop-startup-loading" aria-hidden="true" />}
  </motion.div>;
}
