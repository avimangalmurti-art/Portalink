export const MOBILE_SPLASH_HOLD_MS = 75;
// Atlas frames 0–15 keep the Earth in the character's hands. Frames 16–27
// contain the wind-up, release and follow-through, and must only run once ready.
export const MOBILE_SPLASH_SPIN_MS = 400;
export const MOBILE_SPLASH_THROW_MS = MOBILE_SPLASH_HOLD_MS + MOBILE_SPLASH_SPIN_MS;
export const MOBILE_SPLASH_HANDOFF_MS = 600;
export const MOBILE_SPLASH_FLIGHT_MS = 500;
export const MOBILE_SPLASH_LAND_MS = MOBILE_SPLASH_HANDOFF_MS + MOBILE_SPLASH_FLIGHT_MS;
export const MOBILE_SPLASH_MORPH_MS = 100;
export const MOBILE_SPLASH_END_MS = MOBILE_SPLASH_LAND_MS + MOBILE_SPLASH_MORPH_MS;
// The native control finishes this decorative slowdown over the usable page.
// It does not extend the splash or keep focus/navigation locked.
export const MOBILE_SPLASH_SETTLE_MS = 650;
export const MOBILE_SPLASH_SETTLE_DEGREES = 540;
export const MOBILE_SPLASH_SETTLE_EASING = 'cubic-bezier(0.3333333333, 1, 0.6666666667, 1)';
export const MOBILE_SPLASH_ASSET_TIMEOUT_MS = 4000;

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export type MobileSplashTarget = { x: number; y: number; size: number };
export type MobileSplashStageRect = { left: number; top: number; width: number; height: number };

/** Phone artwork keeps its approved proportions while fitting shorter screens. */
export function mobileSplashStage(viewportWidth: number, viewportHeight: number): MobileSplashStageRect {
  const width = Math.max(0, Math.min(viewportWidth - 76, 344, viewportHeight * .86 * .676));
  const height = width * 852 / 576;
  // Both poster themes and frame zero have visible centre (279.5,617.5).
  // Translate the intact canvas; do not recenter individual moving frames.
  return { left: viewportWidth / 2 - width * 279.5 / 576,
    top: viewportHeight / 2 - width * 617.5 / 576, width, height };
}

export function mobileSplashScene(time: number) {
  return {
    frame: Math.min(27, Math.floor(Math.max(0, time - MOBILE_SPLASH_HOLD_MS) * 16 / MOBILE_SPLASH_SPIN_MS)),
    // Keep the destination hidden until the Earth arrives. The shared figure
    // and wordmark leave together at release, independently of the canvas.
    fade: time >= MOBILE_SPLASH_LAND_MS ? 1 : 0,
    opacity: time >= MOBILE_SPLASH_HANDOFF_MS ? 0 : 1,
    flight: time >= MOBILE_SPLASH_HANDOFF_MS,
    morph: clamp((time - MOBILE_SPLASH_LAND_MS) / MOBILE_SPLASH_MORPH_MS),
  };
}

/** The Earth launches from the supplied art and lands only at a measured glyph. */
export function mobileSplashPoint(time: number, stage: MobileSplashStageRect, target: MobileSplashTarget) {
  const start = { x: stage.left + stage.width * .4507, y: stage.top + stage.height * .3228 };
  const u = clamp((time - MOBILE_SPLASH_HANDOFF_MS) / MOBILE_SPLASH_FLIGHT_MS);
  const e = 1 - (1 - u) ** 2, m = 1 - e;
  const control = { x: start.x - 5, y: Math.max(30, target.y - 12) };
  const z = clamp((time - MOBILE_SPLASH_LAND_MS) / MOBILE_SPLASH_MORPH_MS);
  const scale = time < MOBILE_SPLASH_LAND_MS ? 1 : z < .3 ? lerp(1, 1.1, z / .3)
    : z < .7 ? lerp(1.1, .97, (z - .3) / .4) : lerp(.97, 1, (z - .7) / .3);
  return {
    x: m * m * start.x + 2 * m * e * control.x + e * e * target.x,
    y: m * m * start.y + 2 * m * e * control.y + e * e * target.y,
    size: lerp(stage.width * .2513, target.size, e),
    angle: 180 * e + MOBILE_SPLASH_SETTLE_DEGREES
      * (1 - (1 - clamp((time - MOBILE_SPLASH_LAND_MS) / MOBILE_SPLASH_SETTLE_MS)) ** 3), scale,
  };
}
