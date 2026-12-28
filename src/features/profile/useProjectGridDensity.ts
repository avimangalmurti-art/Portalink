import { useCallback, useEffect, useMemo, useState } from 'react';
import { useServices } from '../../contexts/ServicesContext';
import { useProfileData } from '../../contexts/ProfileDataContext';
import type { ProfileService } from '../../services/interfaces';
import type { Profile } from '../../types/domain';
import { MAX_PROJECT_GRID_COLUMNS, MIN_PROJECT_GRID_COLUMNS, MIN_WEB_PROJECT_GRID_COLUMNS, normalizeProjectGridColumns } from '../../utils/projectGridDensity';
import { usePresentation, type Presentation } from '../../presentation/usePresentation';

const DEFAULT_MOBILE_PROJECT_GRID_COLUMNS = 4;
const DEFAULT_PUBLIC_CATALOGUE_PROJECT_GRID_COLUMNS = { mobile: 2, web: 10 };

type DensityState = {
  columns: number;
  saving: boolean;
  saveError: string | null;
  pending: number | null;
  localChoice: boolean;
  previewing: boolean;
  listeners: Set<() => void>;
};

function createState(columns: unknown, minimum: number): DensityState {
  return { columns: normalizeProjectGridColumns(columns, minimum), saving: false, saveError: null,
    pending: null, localChoice: false, previewing: false, listeners: new Set() };
}

// Preserve outstanding profile writes and separate Home choices across route
// unmounts without racing saves or resetting a device preference.
const ownerStates = new WeakMap<ProfileService, Map<string, DensityState>>();

function ownerState(service: ProfileService, id: string, columns: unknown, minimum: number): DensityState {
  let states = ownerStates.get(service);
  if (!states) { states = new Map(); ownerStates.set(service, states); }
  let state = states.get(id);
  if (!state) { state = createState(columns, minimum); states.set(id, state); }
  return state;
}

function notify(state: DensityState) {
  state.listeners.forEach(listener => listener());
}

function storedColumns(key: string): number | undefined {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return undefined;
    const columns = Number(stored);
    return Number.isFinite(columns) ? columns : undefined;
  }
  catch { return undefined; }
}

async function savePending(state: DensityState, service: ProfileService, id: string, invalidateProfiles: () => void) {
  if (state.saving) return;
  state.saving = true;
  notify(state);
  try {
    while (state.pending !== null) {
      const columns = state.pending;
      state.pending = null;
      try {
        // Density is an independent profile field; never resend profile data
        // or project ordering from a possibly stale render.
        if (service.updateProjectGridLayout) await service.updateProjectGridLayout(id, columns);
        else await service.updateProfile(id, { projectGridColumns: columns });
        invalidateProfiles();
        if (state.pending === columns) state.pending = null;
      } catch (error) {
        // A newer committed pinch supersedes a failed earlier write. Otherwise
        // retain the requested layout and expose an explicit retry.
        if (state.pending === null) {
          state.saveError = error instanceof Error && error.message
            ? error.message : 'Your project layout could not be saved. Please try again.';
          break;
        }
      }
    }
  } finally {
    state.saving = false;
    notify(state);
  }
}

/** Authored WEB layouts and viewer density preferences are kept separately. */
export function useProjectGridDensity(
  profile: Pick<Profile, 'id' | 'projectGridColumns'> | null,
  canSave: boolean,
  scope: 'profile' | 'home' | 'public-catalogue' = 'profile',
  options?: { defaultWebProfileColumns?: number },
) {
  const { profiles } = useServices();
  const { invalidateProfiles } = useProfileData();
  const presentation = usePresentation();
  const isMobile = presentation === 'mobile';
  const minimum = isMobile ? MIN_PROJECT_GRID_COLUMNS : MIN_WEB_PROJECT_GRID_COLUMNS;
  const profileId = profile?.id ?? null;
  // The existing Home key belongs to WEB so its saved choice survives this split.
  const homeKey = `portalink.home-grid-columns:${isMobile ? 'mobile:' : ''}${profileId ?? 'guest'}`;
  const mobileProfileKey = `portalink.profile-grid-columns:mobile:${profileId ?? 'guest'}`;
  const publicCatalogueKey = scope === 'public-catalogue' && profileId
    ? `portalink.public-catalogue-grid-columns:${presentation}:${profileId}` : null;
  const saveProfile = canSave && scope === 'profile' && !isMobile;
  const authoredColumns = profile?.projectGridColumns;
  const hasAuthoredWebLayout = typeof authoredColumns === 'number' && Number.isInteger(authoredColumns)
    && authoredColumns >= MIN_WEB_PROJECT_GRID_COLUMNS && authoredColumns <= MAX_PROJECT_GRID_COLUMNS;
  const profileDefault = !isMobile && scope === 'profile' ? options?.defaultWebProfileColumns : undefined;
  const canonicalColumns = normalizeProjectGridColumns(profileDefault !== undefined && !hasAuthoredWebLayout ? profileDefault : authoredColumns, minimum);
  const [, render] = useState(0);
  // A new profile/service starts a new visitor view; resizing keeps both slots.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const visitorStates = useMemo(() => new Map<Presentation, DensityState>(), [profiles, profileId, canSave, scope]);
  const state = useMemo(() => {
    if (scope === 'home') {
      return ownerState(profiles, `home:${presentation}:${profileId ?? 'guest'}`,
        storedColumns(homeKey) ?? (isMobile ? DEFAULT_MOBILE_PROJECT_GRID_COLUMNS : undefined), minimum);
    }
    if (scope === 'profile' && canSave && profileId) return isMobile
      ? ownerState(profiles, `profile:mobile:${profileId}`, storedColumns(mobileProfileKey) ?? DEFAULT_MOBILE_PROJECT_GRID_COLUMNS, minimum)
      : ownerState(profiles, profileId, canonicalColumns, minimum);
    let visitor = visitorStates.get(presentation);
    if (!visitor) {
      const savedPublicColumns = publicCatalogueKey ? storedColumns(publicCatalogueKey) : undefined;
      visitor = createState(scope === 'public-catalogue'
        ? savedPublicColumns ?? DEFAULT_PUBLIC_CATALOGUE_PROJECT_GRID_COLUMNS[presentation]
        : isMobile ? storedColumns(mobileProfileKey) ?? DEFAULT_MOBILE_PROJECT_GRID_COLUMNS : canonicalColumns, minimum);
      visitor.localChoice = savedPublicColumns !== undefined;
      visitorStates.set(presentation, visitor);
    }
    return visitor;
  },
  // Canonical refreshes hydrate below; they must not recreate a visitor pinch
  // or discard an owner write when the profile cache is invalidated.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [profiles, profileId, canSave, scope, presentation, visitorStates]);

  useEffect(() => {
    const listener = () => render(revision => revision + 1);
    state.listeners.add(listener);
    return () => { state.listeners.delete(listener); };
  }, [state]);

  const { columns, saving, saveError } = state;
  useEffect(() => {
    if (scope === 'home' || scope === 'public-catalogue' || isMobile || state.previewing) return;
    if (state.localChoice) {
      // Ignore old refetches until the service has echoed the latest confirmed
      // owner choice. Visitors' local zoom is never written to the profile.
      if (canSave && !saving && !saveError && canonicalColumns === columns) state.localChoice = false;
      return;
    }
    if (state.columns !== canonicalColumns) {
      state.columns = canonicalColumns;
      notify(state);
    }
  }, [state, canonicalColumns, canSave, columns, saving, saveError, scope, isMobile]);

  const setColumns = useCallback((value: number) => {
    const next = normalizeProjectGridColumns(value, minimum);
    if (state.columns === next && !state.saveError && !state.previewing) return;
    state.previewing = false;
    state.columns = next;
    state.localChoice = true;
    state.saveError = null;
    if (scope === 'home') {
      try { localStorage.setItem(homeKey, String(next)); } catch { /* Keep the in-memory choice. */ }
    } else if (publicCatalogueKey) {
      try { localStorage.setItem(publicCatalogueKey, String(next)); } catch { /* Keep the in-memory choice. */ }
    } else if (isMobile && canSave && profileId) {
      try { localStorage.setItem(mobileProfileKey, String(next)); } catch { /* Keep the in-memory choice. */ }
    }
    if (saveProfile && profileId) state.pending = next;
    notify(state);
    if (saveProfile && profileId) void savePending(state, profiles, profileId, invalidateProfiles);
  }, [state, saveProfile, profileId, profiles, invalidateProfiles, scope, homeKey, publicCatalogueKey, isMobile, canSave, mobileProfileKey, minimum]);

  const retry = useCallback(() => {
    if (!saveProfile || !profileId || !state.saveError) return;
    state.saveError = null;
    state.pending = state.columns;
    void savePending(state, profiles, profileId, invalidateProfiles);
  }, [state, saveProfile, profileId, profiles, invalidateProfiles]);

  const previewColumns = useCallback((value: number) => {
    const next = normalizeProjectGridColumns(value, minimum);
    state.previewing = true;
    state.localChoice = true;
    if (state.columns === next) return;
    state.columns = next;
    notify(state);
  }, [state, minimum]);
  return { columns, setColumns, previewColumns, saving, saveError, retry };
}
