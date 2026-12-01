import { useLayoutEffect, type RefObject } from 'react';

/** Center the resting entry without moving its origin as disclosures expand. */
export function useEntryCentering(rootRef: RefObject<HTMLElement>, enabled: boolean): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return;
    const frame = root.querySelector<HTMLElement>('.professional-entry-frame');
    if (!frame) return;
    let active = true;
    const center = () => {
      if (!active || root.querySelector('details[open]')) return;
      const availableHeight = root.clientHeight;
      const restingHeight = frame.getBoundingClientRect().height;
      if (availableHeight <= 0 || restingHeight <= 0) return;
      root.style.setProperty('--entry-resting-top', `${Math.max(0, (availableHeight - restingHeight) / 2)}px`);
    };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(root);
    observer.observe(frame);
    root.addEventListener('toggle', center, true);
    return () => {
      active = false;
      observer.disconnect();
      root.removeEventListener('toggle', center, true);
      root.style.removeProperty('--entry-resting-top');
    };
  }, [rootRef, enabled]);
}
