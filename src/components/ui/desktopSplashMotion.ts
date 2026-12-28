export const DESKTOP_SPLASH_HOLD_MS = 75;
export const DESKTOP_SPLASH_SPIN_MS = 400;
export const DESKTOP_SPLASH_THROW_MS = DESKTOP_SPLASH_HOLD_MS + DESKTOP_SPLASH_SPIN_MS;
export const DESKTOP_SPLASH_HANDOFF_MS = 600;
export const DESKTOP_SPLASH_LAND_MS = 1100;
export const DESKTOP_SPLASH_MORPH_MS = 100;
export const DESKTOP_SPLASH_END_MS = DESKTOP_SPLASH_LAND_MS + DESKTOP_SPLASH_MORPH_MS;
export const DESKTOP_SPLASH_ASSET_TIMEOUT_MS = 4000;

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function desktopSplashScene(time: number) {
  return {
    frame: Math.min(27, Math.floor(Math.max(0, time - DESKTOP_SPLASH_HOLD_MS) * 16 / DESKTOP_SPLASH_SPIN_MS)),
    background: time >= DESKTOP_SPLASH_LAND_MS ? 0 : 1,
    character: time >= DESKTOP_SPLASH_HANDOFF_MS ? 0 : 1,
    morph: clamp((time - DESKTOP_SPLASH_LAND_MS) / DESKTOP_SPLASH_MORPH_MS),
  };
}

export type SplashTarget = { x: number; y: number; size: number };
type StageRect = { left: number; top: number; width: number; height: number };

export function desktopSplashPoint(time: number, stage: StageRect, target: SplashTarget, viewportHeight: number) {
  const p0 = { x: stage.left + .4507 * stage.width, y: stage.top + .3228 * stage.height };
  const u = clamp((time - DESKTOP_SPLASH_HANDOFF_MS) / (DESKTOP_SPLASH_LAND_MS - DESKTOP_SPLASH_HANDOFF_MS)), e = 1 - (1 - u) ** 2, m = 1 - e;
  const control = { x: lerp(p0.x, target.x, .35), y: Math.max(18, target.y - viewportHeight * .12) };
  const z = clamp((time - DESKTOP_SPLASH_LAND_MS) / DESKTOP_SPLASH_MORPH_MS);
  const scale = time < DESKTOP_SPLASH_LAND_MS ? 1 : z < .3 ? lerp(1, 1.12, z / .3)
    : z < .7 ? lerp(1.12, .96, (z - .3) / .4) : lerp(.96, 1, (z - .7) / .3);
  return {
    x: m * m * p0.x + 2 * m * e * control.x + e * e * target.x,
    y: m * m * p0.y + 2 * m * e * control.y + e * e * target.y,
    size: lerp(.2513 * stage.width, target.size, e), angle: 360 * e, scale,
  };
}
