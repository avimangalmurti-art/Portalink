import { useCallback, useEffect, useState } from 'react';
import { beginPublicWebAppearanceVisit, DEFAULT_WEB_DARK_ACCENT_COLOR, INTERFACE_APPEARANCE_EVENT, interfaceAppearanceKey, readInterfaceAppearance, readPublicWebAppearanceVisit, refreshPublicWebAppearanceVisit, resolveAppearance, writeInterfaceAppearance, type AppearanceScope, type InterfaceAppearance, type StoredAppearanceMode } from '../utils/appearancePreferences';
import type { Presentation } from '../presentation/usePresentation';

function readSettings(scope: AppearanceScope) {
  return { web: scope === 'public' ? readPublicWebAppearanceVisit() ?? readInterfaceAppearance('web', scope) : readInterfaceAppearance('web', scope), mobile: readInterfaceAppearance('mobile', scope) };
}

/** Device appearance is independent of a signed-in account's public branding. */
export function useDeviceAppearance(presentation: Presentation, scope: AppearanceScope = 'platform', options?: { publicWebTranslucencyPerVisit?: boolean }) {
  // Keep both namespaces intact through route changes, including when storage
  // is unavailable. Only the active namespace is persisted below.
  const [settingsByScope, setSettingsByScope] = useState(() => {
    if (options?.publicWebTranslucencyPerVisit) beginPublicWebAppearanceVisit();
    return { platform: readSettings('platform'), public: readSettings('public') };
  });
  const settings = settingsByScope[scope];
  const appearance = settings[presentation];
  const [systemTheme, setSystemTheme] = useState(() => resolveAppearance('auto'));
  const theme = appearance.mode === 'auto' ? systemTheme : appearance.mode;
  const webDark = presentation === 'web' && theme === 'dark';
  const resolvedAppearance = webDark ? {
    ...appearance,
    accentColor: appearance.webDarkAccentColor ?? DEFAULT_WEB_DARK_ACCENT_COLOR,
    reduceTranslucency: appearance.webDarkReduceTranslucency ?? true,
    publicAccentColor: appearance.webDarkPublicAccentColor ?? DEFAULT_WEB_DARK_ACCENT_COLOR,
  } : appearance;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let query: MediaQueryList | undefined;
    try { query = window.matchMedia?.('(prefers-color-scheme: dark)'); } catch { /* Use the light fallback. */ }
    const sync = () => setSystemTheme(resolveAppearance('auto'));
    const visible = () => { if (document.visibilityState === 'visible') sync(); };
    const syncSettings = (key: string | null, value?: InterfaceAppearance) => {
      setSettingsByScope(previousByScope => {
        let nextByScope = previousByScope;
        for (const targetScope of ['platform', 'public'] as const) {
          const previous = previousByScope[targetScope];
          let next = previous;
          for (const target of ['web', 'mobile'] as const) {
            if (key !== null && key !== interfaceAppearanceKey(target, targetScope)) continue;
            const updated = value ?? readInterfaceAppearance(target, targetScope);
            const current = previous[target];
            if ((Object.keys({ ...current, ...updated }) as Array<keyof InterfaceAppearance>).every(name => updated[name] === current[name])) continue;
            next = { ...next, [target]: updated };
          }
          if (next !== previous) nextByScope = { ...nextByScope, [targetScope]: next };
        }
        return nextByScope;
      });
    };
    const stored = (event: StorageEvent) => {
      if (event.key === null || event.key === interfaceAppearanceKey('web', 'public')) refreshPublicWebAppearanceVisit();
      syncSettings(event.key);
    };
    const chosen = (event: Event) => {
      const { key, value } = (event as CustomEvent<{ key: string; value: InterfaceAppearance }>).detail;
      syncSettings(key, value);
    };
    if (query?.addEventListener) query.addEventListener('change', sync);
    else query?.addListener?.(sync);
    // Mobile browsers may suspend media-query events while the app is away.
    window.addEventListener('pageshow', sync);
    window.addEventListener('focus', sync);
    window.addEventListener('storage', stored);
    window.addEventListener(INTERFACE_APPEARANCE_EVENT, chosen);
    document.addEventListener('visibilitychange', visible);
    sync();
    return () => {
      if (query?.removeEventListener) query.removeEventListener('change', sync);
      else query?.removeListener?.(sync);
      window.removeEventListener('pageshow', sync);
      window.removeEventListener('focus', sync);
      window.removeEventListener('storage', stored);
      window.removeEventListener(INTERFACE_APPEARANCE_EVENT, chosen);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  const chooseAppearance = useCallback((patch: Partial<InterfaceAppearance>) => {
    setSettingsByScope(previousByScope => {
      const previous = previousByScope[scope];
      const current = previous[presentation], mode = patch.mode ?? current.mode;
      const targetTheme = mode === 'auto' ? resolveAppearance('auto') : mode;
      const next = { ...current, ...patch };
      if (presentation === 'web' && targetTheme === 'dark') {
        if ('accentColor' in patch) { next.webDarkAccentColor = patch.accentColor; next.accentColor = current.accentColor; }
        if ('reduceTranslucency' in patch) { next.webDarkReduceTranslucency = patch.reduceTranslucency; next.reduceTranslucency = current.reduceTranslucency; }
        if ('publicAccentColor' in patch) { next.webDarkPublicAccentColor = patch.publicAccentColor; next.publicAccentColor = current.publicAccentColor; }
      }
      return { ...previousByScope, [scope]: { ...previous, [presentation]: next } };
    });
    if (patch.mode === 'auto') setSystemTheme(resolveAppearance('auto'));
  }, [presentation, scope]);
  // Persist explicit slots, never whichever presentation happens to be active
  // when an effect runs. Both initial snapshots preserve existing preferences.
  useEffect(() => { writeInterfaceAppearance('web', settings.web, scope); }, [settings.web, scope]);
  useEffect(() => { writeInterfaceAppearance('mobile', settings.mobile, scope); }, [settings.mobile, scope]);
  const chooseMode = useCallback((mode: StoredAppearanceMode) => chooseAppearance({ mode }), [chooseAppearance]);
  // A manual welcome choice can still seed legacy branding; a synthesized
  // default must never become an account write when the app first mounts.
  const brandingAccentColor = webDark ? appearance.webDarkAccentColor ?? appearance.accentColor : appearance.accentColor;
  return { ...resolvedAppearance, brandingAccentColor, chooseAppearance, chooseMode, systemTheme, theme };
}
