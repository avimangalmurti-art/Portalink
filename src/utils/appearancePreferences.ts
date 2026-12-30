// Appearance preferences persist, so whatever the viewer has set in Control
// Center is what the product opens with next time — their current settings
// become the default rather than resetting to a built-in theme.
import type { Presentation } from '../presentation/usePresentation';
/**
 * The resolved appearance the interface is actually rendering in. Distinct from
 * `StoredAppearanceMode`, which may be 'auto' and has to be resolved against the
 * platform first. Lives here — with the other appearance types and no React or
 * UI dependency — so every surface reads it from one neutral module.
 */
export type AppearanceTheme = 'light' | 'dark';
export type StoredAppearanceMode = 'light' | 'dark' | 'auto';
export type StoredContrastMode = 'default' | 'increased';
export type StoredIconColor = 'default' | 'black' | 'white' | 'gray';
export type StoredLanguage = 'auto' | 'en' | 'es' | 'fr' | 'de';
export type StudioView = 'categories' | 'list';

const STUDIO_VIEW_KEY = 'portalinknetworks.studioView.mobile';

const MODE_KEY = 'portalinknetworks.appearanceMode';
// The old key was also populated from account branding. Start device appearance
// in System mode rather than migrating an indistinguishable account override.
export const DEVICE_APPEARANCE_MODE_KEY = 'portalinknetworks.deviceAppearanceMode';
const ACCENT_KEY = 'portalinknetworks.accentColor';
const CONTRAST_KEY = 'portalinknetworks.contrastMode';
const ICON_COLOR_KEY = 'portalinknetworks.iconColor';
const LANGUAGE_KEY = 'portalinknetworks.language';
const HIGH_CONTRAST_KEY = 'portalinknetworks.highContrast'; // Legacy
const REDUCE_TRANSLUCENCY_KEY = 'portalinknetworks.reduceTranslucency'; // Legacy

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {

    // Storage unavailable (private mode): fall back to session-only settings.
  }}

export function readAppearanceMode(fallback: StoredAppearanceMode): StoredAppearanceMode {
  const stored = read(MODE_KEY);
  return stored === 'light' || stored === 'dark' || stored === 'auto' ? stored : fallback;
}

export function writeAppearanceMode(mode: StoredAppearanceMode): void {
  write(MODE_KEY, mode);
}

export function readDeviceAppearanceMode(): StoredAppearanceMode {
  const stored = read(DEVICE_APPEARANCE_MODE_KEY);
  return stored === 'light' || stored === 'dark' || stored === 'auto' ? stored : 'auto';
}

export function writeDeviceAppearanceMode(mode: StoredAppearanceMode): void {
  write(DEVICE_APPEARANCE_MODE_KEY, mode);
}

// 'auto' resolves against the platform at read time.
export function resolveAppearance(mode: StoredAppearanceMode): 'light' | 'dark' {
  if (mode !== 'auto') {
    return mode;
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function readAccentColor(fallback: string): string {
  const stored = read(ACCENT_KEY);
  return stored || fallback;
}

export function writeAccentColor(color: string): void {
  write(ACCENT_KEY, color);
}

export function readContrastMode(fallback: StoredContrastMode): StoredContrastMode {
  const stored = read(CONTRAST_KEY);
  return stored === 'default' || stored === 'increased' ? stored : fallback;
}

export function writeContrastMode(mode: StoredContrastMode): void {
  write(CONTRAST_KEY, mode);
}

export function readIconColor(fallback: StoredIconColor): StoredIconColor {
  const stored = read(ICON_COLOR_KEY);
  return stored === 'default' || stored === 'black' || stored === 'white' || stored === 'gray' ? stored : fallback;
}

export function writeIconColor(color: StoredIconColor): void {
  write(ICON_COLOR_KEY, color);
}

export function readLanguage(fallback: StoredLanguage): StoredLanguage {
  const stored = read(LANGUAGE_KEY);
  return stored === 'auto' || stored === 'en' || stored === 'es' || stored === 'fr' || stored === 'de' ? stored : fallback;
}

export function writeLanguage(lang: StoredLanguage): void {
  write(LANGUAGE_KEY, lang);
}

/** Studio presentation is a MOBILE preference and never changes WEB layout. */
export function readStudioView(): StudioView {
  return read(STUDIO_VIEW_KEY) === 'list' ? 'list' : 'categories';
}

export function writeStudioView(view: StudioView): void {
  write(STUDIO_VIEW_KEY, view);
}

// The navigation-button system gray. Stored by id rather than by hex, because
// one gray resolves to two different values depending on the appearance.
const NAV_GRAY_KEY = 'portalinknetworks.navSystemGray';

export function readNavSystemGray(fallback: string): string {
  return read(NAV_GRAY_KEY) || fallback;
}

export function writeNavSystemGray(id: string): void {
  write(NAV_GRAY_KEY, id);
}

export function readHighContrast(fallback: boolean): boolean {
  const stored = read(HIGH_CONTRAST_KEY);
  return stored === null ? fallback : stored === 'true';
}

export function writeHighContrast(enabled: boolean): void {
  write(HIGH_CONTRAST_KEY, String(enabled));
}

export function readReduceTranslucency(fallback: boolean): boolean {
  const stored = read(REDUCE_TRANSLUCENCY_KEY);
  return stored === null ? fallback : stored === 'true';
}

export function writeReduceTranslucency(enabled: boolean): void {
  write(REDUCE_TRANSLUCENCY_KEY, String(enabled));
}

export type InterfaceAppearance = {
  mode: StoredAppearanceMode;
  accentColor: string;
  publicAccentColor?: string;
  systemGray: string;
  highContrast: boolean;
  reduceTranslucency: boolean;
  /** Explicit WEB-dark choices leave the existing light/MOBILE values intact. */
  webDarkAccentColor?: string;
  webDarkReduceTranslucency?: boolean;
  webDarkPublicAccentColor?: string;
};

export const DEFAULT_WEB_DARK_ACCENT_COLOR = '#FF375F';
// Keep the established Blue swatch independent of the initial accent.
export const WEB_DARK_BLUE_ACCENT_COLOR = '#3a83f7';
export type AppearanceScope = 'platform' | 'public';
export const INTERFACE_APPEARANCE_EVENT = 'portalink:interface-appearance';
export function interfaceAppearanceKey(presentation: Presentation, scope: AppearanceScope = 'platform'): string {
  return `portalinknetworks.${scope === 'public' ? 'publicAppearance' : 'interfaceAppearance'}.${presentation}`;
}

/** Legacy values are a starting snapshot only; new choices never write them. */
export function readInterfaceAppearance(presentation: Presentation, scope: AppearanceScope = 'platform'): InterfaceAppearance {
  const fallbackMode = readDeviceAppearanceMode();
  // The palette runs light-to-dark in Dark mode and dark-to-light in Light mode.
  const startingSystemGray = (mode: StoredAppearanceMode) => {
    const brightest = presentation === 'web' && resolveAppearance(mode) === 'dark' ? 'gray' : 'gray6';
    const stored = readNavSystemGray(brightest);
    return presentation === 'web' && !/^gray(?:[2-6])?$/.test(stored) ? brightest : stored;
  };
  const fallback: InterfaceAppearance = scope === 'public' ? {
    // Seed the newly separate WEB record once, retaining existing choices.
    // Subsequent catalogue changes only persist in its own namespace.
    ...readInterfaceAppearance(presentation),
    ...(presentation === 'mobile' ? {
      publicAccentColor: undefined,
      // Public mobile starts with standard contrast and translucency.
      highContrast: false,
      reduceTranslucency: false,
    } : {}),
  } : {
    mode: fallbackMode,
    accentColor: readAccentColor('#FF375F'),
    systemGray: startingSystemGray(fallbackMode),
    highContrast: readHighContrast(false),
    reduceTranslucency: readReduceTranslucency(false),
  };
  try {
    const value = JSON.parse(read(interfaceAppearanceKey(presentation, scope)) ?? 'null');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
    const mode: StoredAppearanceMode = ['light', 'dark', 'auto'].includes(value.mode) ? value.mode : fallback.mode;
    return {
      mode,
      accentColor: typeof value.accentColor === 'string' && /^#[\da-f]{6}$/i.test(value.accentColor) ? value.accentColor : fallback.accentColor,
      publicAccentColor: typeof value.publicAccentColor === 'string' && /^#[\da-f]{6}$/i.test(value.publicAccentColor) ? value.publicAccentColor : undefined,
      systemGray: typeof value.systemGray === 'string' && /^gray(?:[2-6])?$/.test(value.systemGray) ? value.systemGray : presentation === 'web' ? startingSystemGray(mode) : fallback.systemGray,
      highContrast: typeof value.highContrast === 'boolean' ? value.highContrast : fallback.highContrast,
      reduceTranslucency: typeof value.reduceTranslucency === 'boolean' ? value.reduceTranslucency : fallback.reduceTranslucency,
      ...(presentation === 'web' ? {
        webDarkAccentColor: typeof value.webDarkAccentColor === 'string' && /^#[\da-f]{6}$/i.test(value.webDarkAccentColor) ? value.webDarkAccentColor : undefined,
        webDarkReduceTranslucency: typeof value.webDarkReduceTranslucency === 'boolean' ? value.webDarkReduceTranslucency : undefined,
        webDarkPublicAccentColor: typeof value.webDarkPublicAccentColor === 'string' && /^#[\da-f]{6}$/i.test(value.webDarkPublicAccentColor) ? value.webDarkPublicAccentColor : undefined,
      } : {}),
    };
  } catch { return fallback; }
}

// Shared desktop glass starts on once per document. Later consumers, including
// auth/settings surfaces without storage access, reuse this visit's live choice.
let publicWebAppearanceVisit: InterfaceAppearance | undefined;

export function beginPublicWebAppearanceVisit(): void {
  if (typeof window === 'undefined' || publicWebAppearanceVisit) return;
  publicWebAppearanceVisit = { ...readInterfaceAppearance('web', 'public'), reduceTranslucency: false, webDarkReduceTranslucency: false };
}

export function readPublicWebAppearanceVisit(): InterfaceAppearance | undefined {
  return publicWebAppearanceVisit ? { ...publicWebAppearanceVisit } : undefined;
}

/** Another tab's explicit choice remains live until this document reloads. */
export function refreshPublicWebAppearanceVisit(): void {
  if (publicWebAppearanceVisit) publicWebAppearanceVisit = readInterfaceAppearance('web', 'public');
}

export function writeInterfaceAppearance(presentation: Presentation, value: InterfaceAppearance, scope: AppearanceScope = 'platform'): void {
  if (presentation === 'web' && scope === 'public' && publicWebAppearanceVisit) publicWebAppearanceVisit = { ...value };
  const key = interfaceAppearanceKey(presentation, scope), encoded = JSON.stringify(value);
  if (read(key) === encoded) return;
  write(key, encoded);
  // Storage events cover other tabs. The welcome and app are mounted together,
  // so explicit choices also notify this document, including when storage is blocked.
  if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
    window.dispatchEvent(new window.CustomEvent(INTERFACE_APPEARANCE_EVENT, { detail: { key, value } }));
  }
}
