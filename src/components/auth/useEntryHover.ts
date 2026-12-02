import { useLayoutEffect, type RefObject } from 'react';

type HoverGroup = {
  host: HTMLElement;
  rows: HTMLElement[];
  pointer: HTMLElement | null;
  focus: HTMLElement | null;
  active: HTMLElement | null;
};
const properties = ['--entry-hover-x', '--entry-hover-y', '--entry-hover-width', '--entry-hover-height'];

/** Presentation-only FLIP: the row's own pseudo-element travels; its content never moves. */
export function useEntryHover(rootRef: RefObject<HTMLElement>, enabled: boolean): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return;
    const groups: HoverGroup[] = [...root.querySelectorAll<HTMLElement>('[data-entry-hover-group]')].map(host => ({
      host, rows: [...host.querySelectorAll<HTMLElement>('[data-entry-hover-row]')].filter(row => row.closest('[data-entry-hover-group]') === host),
      pointer: null, focus: null, active: null,
    }));
    const hover = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const disposers: Array<() => void> = [];
    let live = true, frame = 0;
    const hidden = () => document.visibilityState === 'hidden' || !root.isConnected || Boolean(root.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit'));
    const available = (row: HTMLElement) => !hidden() && !row.matches(':disabled, [aria-disabled="true"]')
      && !row.closest('[hidden], [inert], [aria-hidden="true"]') && row.getClientRects().length > 0;
    const metrics = (row: HTMLElement) => {
      const bounds = row.getBoundingClientRect(), style = getComputedStyle(row);
      const width = parseFloat(style.width) || row.offsetWidth || bounds.width;
      const height = parseFloat(style.height) || row.offsetHeight || bounds.height;
      return { bounds, width, height, scaleX: bounds.width / width || 1, scaleY: bounds.height / height || 1 };
    };
    const painted = (row: HTMLElement) => {
      const box = metrics(row), style = getComputedStyle(row, '::before');
      const matrix = style.transform.match(/^matrix(3d)?\(([^)]+)\)$/);
      const values = matrix?.[2].split(',').map(Number) ?? [];
      const x = values[matrix?.[1] ? 12 : 4] || 0, y = values[matrix?.[1] ? 13 : 5] || 0;
      return {
        left: box.bounds.left + (6 + x) * box.scaleX,
        top: box.bounds.top + (4 + y) * box.scaleY,
        width: (parseFloat(style.width) || box.width - 12) * box.scaleX,
        height: (parseFloat(style.height) || box.height - 8) * box.scaleY,
      };
    };
    const setBox = (row: HTMLElement, x: number, y: number, width: number, height: number) => {
      [x, y, Math.max(0, width), Math.max(0, height)].forEach((value, index) => row.style.setProperty(properties[index], `${value}px`));
    };
    const show = (group: HoverGroup, candidate: HTMLElement | null, snap = false) => {
      const next = candidate && available(candidate) ? candidate : null;
      const previous = group.active;
      if (previous === next && !snap) return;
      const from = previous && next && previous !== next && !snap && !reduced.matches ? painted(previous) : null;
      if (previous && previous !== next) {
        if (next) previous.dataset.entryHoverSnap = 'true';
        delete previous.dataset.entryHoverActive;
        if (next) { void previous.offsetHeight; delete previous.dataset.entryHoverSnap; }
      }
      group.active = next;
      if (!next) return;
      const box = metrics(next), width = box.width - 12, height = box.height - 8;
      next.dataset.entryHoverSnap = 'true';
      if (from) {
        setBox(next, (from.left - box.bounds.left) / box.scaleX - 6, (from.top - box.bounds.top) / box.scaleY - 4, from.width / box.scaleX, from.height / box.scaleY);
        next.dataset.entryHoverActive = 'true';
      } else {
        setBox(next, 0, 0, width, height);
        if (snap || reduced.matches || previous === next) next.dataset.entryHoverActive = 'true';
        else delete next.dataset.entryHoverActive;
      }
      void next.offsetHeight;
      delete next.dataset.entryHoverSnap;
      setBox(next, 0, 0, width, height);
      next.dataset.entryHoverActive = 'true';
    };
    const refresh = (group: HoverGroup, snap = false) => show(group, group.pointer || group.focus, snap);
    const rowAt = (group: HoverGroup, target: EventTarget | null) => {
      const row = target instanceof Element ? target.closest<HTMLElement>('[data-entry-hover-row]') : null;
      return row && group.rows.includes(row) && available(row) ? row : null;
    };
    const listen = (target: EventTarget, name: string, handler: EventListener, capture = false) => {
      target.addEventListener(name, handler, capture);
      disposers.push(() => target.removeEventListener(name, handler, capture));
    };
    const clear = () => groups.forEach(group => { group.pointer = null; group.focus = null; show(group, null); });
    const schedule = () => {
      if (frame || !live) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (hidden()) clear();
        else groups.forEach(group => refresh(group, true));
      });
    };
    groups.forEach(group => {
      listen(group.host, 'pointerover', event => {
        const pointer = event as PointerEvent;
        if (!hover.matches || pointer.pointerType === 'touch') return;
        group.pointer = rowAt(group, event.target);
        refresh(group);
      });
      const leave = () => { group.pointer = null; refresh(group); };
      listen(group.host, 'pointerleave', leave);
      listen(group.host, 'pointercancel', leave);
      listen(group.host, 'focusin', event => {
        const row = rowAt(group, event.target);
        const keyboard = row?.matches(':focus-visible');
        if (keyboard) groups.forEach(other => { other.pointer = null; });
        group.focus = keyboard ? row : null;
        groups.forEach(other => refresh(other));
      });
      listen(group.host, 'focusout', event => {
        group.focus = group.focus ? rowAt(group, (event as FocusEvent).relatedTarget) : null;
        refresh(group);
      });
    });
    listen(root, 'scroll', schedule, true);
    listen(root, 'toggle', schedule, true);
    listen(window, 'resize', schedule);
    listen(window, 'blur', clear);
    listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') clear(); else schedule(); });
    const hoverChanged = () => { if (!hover.matches) groups.forEach(group => { group.pointer = null; refresh(group); }); };
    hover.addEventListener('change', hoverChanged);
    reduced.addEventListener('change', schedule);
    disposers.push(() => hover.removeEventListener('change', hoverChanged), () => reduced.removeEventListener('change', schedule));
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    resize?.observe(root);
    groups.forEach(group => { resize?.observe(group.host); group.rows.forEach(row => resize?.observe(row)); });
    const mutation = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule);
    for (let ancestor: HTMLElement | null = root; ancestor; ancestor = ancestor.parentElement) {
      mutation?.observe(ancestor, { attributes: true, attributeFilter: ['hidden', 'inert', 'aria-hidden', 'class', 'style'] });
    }
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      disposers.forEach(dispose => dispose());
      resize?.disconnect(); mutation?.disconnect();
      groups.forEach(group => group.rows.forEach(row => {
        delete row.dataset.entryHoverActive; delete row.dataset.entryHoverSnap;
        properties.forEach(property => row.style.removeProperty(property));
      }));
    };
  }, [rootRef, enabled]);
}
