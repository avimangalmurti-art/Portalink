import { useCallback, useMemo, useState } from 'react';
import type { Profile } from '../../types/domain';

const bounded = (value: number) => Math.min(13, Math.max(3, Math.round(value)));

/** A read-only catalogue zoom preference, separate from the creator's saved layout. */
export function useCatalogueViewDensity(profile: Pick<Profile, 'id' | 'projectGridColumns'>) {
  const authored = profile.projectGridColumns;
  const initial = typeof authored === 'number' && Number.isInteger(authored) && authored >= 3 && authored <= 13 ? authored : 5;
  const key = `portalink.catalogue-zoom:web:${profile.id}`;
  const [, redraw] = useState(0);
  const state = useMemo(() => {
    let columns = initial;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
      // A subsequent in-app layout edit takes precedence over an older local view.
      if (saved?.authored === (authored ?? null) && Number.isInteger(saved.columns) && saved.columns >= 3 && saved.columns <= 13) columns = saved.columns;
    } catch { /* Storage may be unavailable; the live profile remains usable. */ }
    return { columns };
  }, [key, initial, authored]);
  const setColumns = useCallback((value: number) => {
    if (!Number.isFinite(value)) return;
    const columns = bounded(value);
    state.columns = columns;
    try { localStorage.setItem(key, JSON.stringify({ authored: authored ?? null, columns })); } catch { /* Retain the current view in memory. */ }
    redraw(revision => revision + 1);
  }, [state, key, authored]);
  return { columns: state.columns, setColumns };
}
