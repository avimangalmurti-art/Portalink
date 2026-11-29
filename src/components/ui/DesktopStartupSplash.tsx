import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useModalFocus } from '../../hooks/useModalFocus';
import {
  DESKTOP_SPLASH_ASSET_TIMEOUT_MS, DESKTOP_SPLASH_END_MS, DESKTOP_SPLASH_HANDOFF_MS,
  DESKTOP_SPLASH_LAND_MS, desktopSplashPoint, desktopSplashScene, type SplashTarget,
} from './desktopSplashMotion';
import './desktop-startup-splash.css';

type Props = { onComplete: () => void; loading?: boolean; hidden?: boolean; introCompleted?: boolean };

/** The WEB opening shares readiness ownership with Bootstrap, never with media. */
export function DesktopStartupSplash({ onComplete, loading = false, hidden = false, introCompleted = false }: Props) {
  const [theme] = useState(() => document.documentElement.dataset.appearance === 'dark' ? 'dark' : 'light');
  const reduced = useReducedMotion();
  const [time, setTime] = useState(introCompleted ? DESKTOP_SPLASH_END_MS : 0);
  const [artReady, setArtReady] = useState(false);
  const [artFailed, setArtFailed] = useState(false);
  const overlay = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const completeRef = useRef(onComplete);
  completeRef.current = onComplete;
  const reported = useRef(introCompleted);
  const skipped = useRef(introCompleted);
  const target = useRef<SplashTarget | null>(null);
  const [point, setPoint] = useState<ReturnType<typeof desktopSplashPoint> | null>(null);
  const finish = useCallback(() => {
    delete document.documentElement.dataset.desktopSplashFlight;
    skipped.current = true;
    setTime(DESKTOP_SPLASH_END_MS);
    setPoint(null);
    if (!reported.current) { reported.current = true; completeRef.current(); }
  }, []);
  useModalFocus(!hidden, overlay, finish, true);

  useLayoutEffect(() => {
    // First paint and React use the same desktop artwork. MOBILE retains its
    // existing native video and adoption path in PortalinkSplashLoader.
    document.getElementById('portalink-preboot')?.remove();
  }, []);

  useEffect(() => {
    if (introCompleted || reduced || hidden) { finish(); return; }
    let active = true, frame = 0, elapsed = 0, previous = 0;
    const image = new Image();
    const findTarget = () => {
      const node = document.querySelector<HTMLElement>('[data-desktop-splash-target]');
      if (!node || node.closest('[hidden], [inert]')) return null;
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0
        && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, size: rect.width } : null;
    };
    const stop = () => { window.cancelAnimationFrame(frame); frame = 0; };
    const tick = (now: number) => {
      if (!active || skipped.current || document.hidden) return;
      elapsed = Math.min(DESKTOP_SPLASH_END_MS, elapsed + Math.max(0, now - previous));
      previous = now;
      // Never invent a landing location for signed-out or public surfaces.
      if (elapsed < DESKTOP_SPLASH_HANDOFF_MS) target.current = findTarget();
      if (elapsed >= DESKTOP_SPLASH_HANDOFF_MS && target.current && stage.current) {
        const liveTarget = findTarget();
        if (liveTarget) target.current = liveTarget;
        else target.current = null;
        setPoint(target.current ? desktopSplashPoint(elapsed, stage.current.getBoundingClientRect(), target.current, window.innerHeight) : null);
      }
      if (target.current && elapsed >= DESKTOP_SPLASH_HANDOFF_MS && elapsed < DESKTOP_SPLASH_LAND_MS) document.documentElement.dataset.desktopSplashFlight = '';
      else delete document.documentElement.dataset.desktopSplashFlight;
      setTime(elapsed);
      if (elapsed >= DESKTOP_SPLASH_END_MS) { finish(); return; }
      frame = window.requestAnimationFrame(tick);
    };
    const resume = () => {
      stop();
      if (!active || skipped.current || document.hidden || !image.complete || !image.naturalWidth) return;
      previous = performance.now(); frame = window.requestAnimationFrame(tick);
    };
    const assetTimeout = window.setTimeout(() => { if (active) { setArtFailed(true); finish(); } }, DESKTOP_SPLASH_ASSET_TIMEOUT_MS);
    image.onload = () => {
      if (!active || skipped.current) return;
      window.clearTimeout(assetTimeout); setArtReady(true); resume();
    };
    image.onerror = () => {
      if (!active) return;
      window.clearTimeout(assetTimeout); setArtFailed(true); finish();
    };
    image.src = `/desktop-splash/atlas-${theme}.webp`;
    const visibility = () => { if (document.hidden) stop(); else resume(); };
    const resize = () => { target.current = findTarget(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('resize', resize);
    return () => {
      active = false; stop(); window.clearTimeout(assetTimeout);
      delete document.documentElement.dataset.desktopSplashFlight;
      image.onload = image.onerror = null;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', resize);
    };
  }, [finish, hidden, introCompleted, reduced, theme]);

  const scene = desktopSplashScene(time);
  const waiting = loading && (introCompleted || time >= DESKTOP_SPLASH_END_MS);
  const fullCanvas = loading ? 1 : scene.background;
  const landed = time >= DESKTOP_SPLASH_LAND_MS;
  return <motion.div ref={overlay} data-desktop-startup-splash="" data-presentation="web" data-theme={theme}
    data-phase={waiting ? 'loading' : time >= DESKTOP_SPLASH_END_MS ? 'complete' : time >= DESKTOP_SPLASH_HANDOFF_MS ? 'flight' : 'throw'}
    className="desktop-startup-splash" role="dialog" aria-modal={!hidden || undefined}
    aria-label="Opening Portalink Networks" aria-hidden={hidden || undefined} tabIndex={-1}
    style={{ display: hidden ? 'none' : undefined }} initial={false} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .16 }}>
    <div className="desktop-startup-canvas" style={{ opacity: fullCanvas }} />
    <div ref={stage} className="desktop-startup-stage" aria-hidden="true">
      <h1 className="desktop-startup-wordmark" style={{ opacity: waiting ? 1 : scene.brand }}><span>Portalink</span><span>Networks</span></h1>
      <div className="desktop-startup-character" style={{
        opacity: waiting ? 1 : scene.character,
        backgroundImage: `url('/desktop-splash/${artReady && !artFailed ? 'atlas' : 'poster'}-${theme}.webp')`,
        backgroundSize: artReady && !artFailed ? '400% 700%' : '100% 100%',
        backgroundPosition: artReady && !artFailed ? `${scene.frame % 4 / 3 * 100}% ${Math.floor(scene.frame / 4) / 6 * 100}%` : '0 0',
      }} />
    </div>
    {point && !waiting && <img src={`/desktop-splash/globe-${theme}.svg`} alt="" aria-hidden="true" className="desktop-startup-earth"
      style={{ width: point.size, height: point.size, transform: `translate3d(${point.x - point.size / 2}px,${point.y - point.size / 2}px,0) rotate(${point.angle}deg) scale(${point.scale},${2 - point.scale})`, opacity: landed && !loading ? Math.min(1, scene.background * 3) : 1 }} />}
    <span role="status" aria-live="polite" className="sr-only">{waiting ? 'Opening your workspace…' : 'Portalink Networks is opening'}</span>
    {waiting ? <span className="premium-media-loading-mark desktop-startup-loading" aria-hidden="true" />
      : time < DESKTOP_SPLASH_END_MS && <button type="button" className="desktop-startup-skip" onClick={finish}>Skip intro</button>}
  </motion.div>;
}
