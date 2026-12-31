import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { WallItem } from './ImageWallLayout';

type History = { seen: Set<number>; changes: number; updatedAt: number };
type Measurements = { scope: string; heights: Record<string, number>; compactKeys: Set<string>; histories: Record<string, History> };

/** Only natural footer geometry participates; expanded hover details never do. */
export function useProjectCardMetadata(surface: RefObject<HTMLDivElement | null>, items: WallItem[], scope: string) {
  const keys = useMemo(() => items.map(item => item.key), [items]);
  const [measured, setMeasured] = useState<Measurements>({ scope, heights: {}, compactKeys: new Set(), histories: {} });
  const prepaint = useRef({ count: 0, frame: null as number | null, stopped: false });
  const measure = useCallback(() => {
    const root = surface.current;
    // A direct gesture preview owns geometry until its final committed layout.
    if (!root || root.closest('[data-catalogue-zoom-preview]')) return;
    // Outgoing/retained phone screens report zeros. Those zeros are not new
    // geometry and must not replace the last visible footer measurements.
    if (root.getBoundingClientRect().width <= 0 || root.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit')) return;
    const byKey = new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-project-card-key]'))
      .map(cell => [cell.dataset.projectCardKey, cell]));
    const heights = Object.fromEntries(keys.map(key => {
      const footer = byKey.get(key)?.querySelector<HTMLElement>('[data-project-card-metadata]');
      const card = footer?.closest?.<HTMLElement>('.project-preview-card');
      const scale = card && typeof getComputedStyle === 'function' ? getComputedStyle(card).scale?.trim().split(/\s+/) : undefined;
      const ownScale = Number(scale?.[1] ?? scale?.[0]);
      // Individual card scale is a hover presentation, not new row geometry.
      // Keep ancestor transforms/zoom in the measured box exactly as before.
      const height = (footer?.getBoundingClientRect().height ?? 0) / (Number.isFinite(ownScale) && ownScale > 0 ? ownScale : 1);
      const margin = footer && typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(footer).marginTop) || 0 : 0;
      return [key, height > 0 ? height + margin : 0];
    }));
    const updatedAt = typeof performance === 'undefined' ? Date.now() : performance.now();
    setMeasured(current => {
      if (current.scope === scope && keys.length === Object.keys(current.heights).length
        && keys.every(key => Math.abs((current.heights[key] ?? 0) - heights[key]) < 0.5)) return current;
      const sameScope = current.scope === scope;
      const compactKeys = new Set(sameScope ? current.compactKeys : []);
      const histories: Record<string, History> = sameScope ? { ...current.histories } : {};
      // Wrapping is discrete. If two width/line-count candidates oscillate,
      // one-line compact presentation makes the next measurement independent
      // of card width instead of allowing an unbounded observer feedback loop.
      for (const key of keys) {
        if (sameScope && key in current.heights && Math.abs(current.heights[key] - heights[key]) < .5) continue;
        const previous = histories[key];
        const settling = previous && updatedAt - previous.updatedAt < 500;
        const seen = new Set(settling ? previous.seen : []);
        const value = Math.round(heights[key] * 2);
        const repeated = seen.has(value);
        seen.add(value);
        const changes = (settling ? previous.changes : 0) + 1;
        if (repeated || changes > 8) compactKeys.add(key);
        histories[key] = { seen, changes, updatedAt };
      }
      return { scope, heights, compactKeys, histories };
    });
  }, [keys, scope, surface]);
  const latestMeasure = useRef(measure);
  latestMeasure.current = measure;
  useLayoutEffect(() => {
    const budget = prepaint.current;
    budget.stopped = false; budget.count = 0;
    return () => {
      budget.stopped = true;
      if (budget.frame !== null) window.cancelAnimationFrame(budget.frame);
      budget.frame = null;
    };
  }, []);
  useLayoutEffect(() => {
    const budget = prepaint.current;
    // Seed natural footer geometry before paint, but never let responsive
    // width/line-count feedback create an unbounded nested React commit chain.
    // The budget spans scope changes; a scrollbar width candidate cannot reset it.
    if (budget.count < 3) { budget.count++; measure(); }
    else if (budget.frame === null) budget.frame = window.requestAnimationFrame(() => {
      budget.frame = null; budget.count = 0;
      if (!budget.stopped) latestMeasure.current();
    });
  });
  useEffect(() => {
    const root = surface.current;
    if (!root) return;
    let frame: number | null = null, stopped = false;
    const schedule = () => {
      if (stopped || frame !== null) return;
      frame = window.requestAnimationFrame(() => { frame = null; if (!stopped) measure(); });
    };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    resize?.observe(root);
    root.querySelectorAll<HTMLElement>('[data-project-card-metadata]').forEach(footer => resize?.observe(footer));
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule);
    mutations?.observe(root, { childList: true, characterData: true, subtree: true });
    const zoomHost = root.closest('.catalogue-project-grid');
    const previewChanges = zoomHost && typeof MutationObserver !== 'undefined' ? new MutationObserver(() => {
      if (!root.closest('[data-catalogue-zoom-preview]')) schedule();
    }) : null;
    if (zoomHost) previewChanges?.observe(zoomHost, { attributes: true, attributeFilter: ['data-catalogue-zoom-preview'] });
    return () => {
      stopped = true;
      resize?.disconnect(); mutations?.disconnect(); previewChanges?.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [measure, surface]);
  const compactKeys = measured.scope === scope ? measured.compactKeys : new Set<string>();
  return { heights: measured.heights, compactKeys, compact: compactKeys.size > 0 };
}
