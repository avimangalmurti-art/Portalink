import { WALL_GAP, type WallItem } from './ImageWallLayout';
import { packProjectCardRows, positionImageWallRows } from './projectCardRows';

const clamp = (value: number) => Math.max(3, Math.min(13, value));
type Layout = ReturnType<typeof positionImageWallRows>;
type Cell = { element: HTMLElement; item: WallItem; base: { x: number; y: number; width: number; height: number }; restore: () => void };
const activeLayouts = new WeakMap<HTMLElement, () => void>();

/** Cancel before an unrelated React commit replaces the cached geometry. */
export function cancelCatalogueGridGestureForLayout(surface: HTMLElement | null) {
  const grid = surface?.closest<HTMLElement>('[data-catalogue-zoom-preview]');
  if (grid) activeLayouts.get(grid)?.();
}

function rememberStyle(element: HTMLElement, names: string[]) {
  const saved = names.map(name => [name, element.style.getPropertyValue(name), element.style.getPropertyPriority(name)] as const);
  return () => saved.forEach(([name, value, priority]) => {
    if (value) element.style.setProperty(name, value, priority);
    else element.style.removeProperty(name);
  });
}

/** Cached compositor previews follow one pinch; React owns the final layout. */
export function createCatalogueGridGesture<Anchor>({ grid, scrollport, getItems, getColumns, commit, captureAnchor, restoreAnchor, onCancel }: {
  grid: HTMLElement;
  scrollport: HTMLElement;
  getItems: () => WallItem[];
  getColumns: () => number;
  commit: (columns: number) => void;
  captureAnchor: () => Anchor | null;
  restoreAnchor: (anchor: Anchor) => () => void;
  onCancel?: () => void;
}) {
  let session: {
    value: number; width: number; wall: HTMLElement; cells: Cell[];
    layouts: Map<number, Layout>; restore: () => void; reading: { index: number; y: number; scrollTop: number; lastTop: number } | null;
  } | null = null;
  let frame: number | null = null;
  let stopRestoration: () => void = () => undefined;
  let settling = false;

  const begin = () => {
    if (session) return true;
    stopRestoration();
    const wall = grid.querySelector<HTMLElement>('[data-stable-catalogue-wall]');
    if (!wall || !grid.isConnected || grid.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit')) return false;
    const width = parseFloat(getComputedStyle(wall).width) || wall.clientWidth;
    if (!Number.isFinite(width) || width <= 0) return false;
    const byKey = new Map([...wall.querySelectorAll<HTMLElement>('[data-project-card-key]')]
      .map(element => [element.dataset.projectCardKey, element]));
    const items = getItems();
    if (!items.length || items.some(item => !byKey.has(item.key))) return false;
    const metadata: Record<string, number> = {};
    const cells = items.map(item => {
      const element = byKey.get(item.key) as HTMLElement;
      const footer = element.querySelector<HTMLElement>('[data-project-card-metadata]');
      const card = footer?.closest<HTMLElement>('.project-preview-card');
      const scale = card ? getComputedStyle(card).scale?.trim().split(/\s+/) : undefined;
      const ownScale = Number(scale?.[1] ?? scale?.[0]);
      const extra = (footer?.getBoundingClientRect().height ?? 0) / (Number.isFinite(ownScale) && ownScale > 0 ? ownScale : 1);
      metadata[item.key] = extra > 0 ? extra + (footer ? parseFloat(getComputedStyle(footer).marginTop) || 0 : 0) : 0;
      const width = parseFloat(element.style.width) || 0, rect = element.getBoundingClientRect();
      const height = rect.width > 0 && rect.height > 0 ? rect.height * width / rect.width
        : (parseFloat(element.style.getPropertyValue('--project-cover-height')) || 0) + metadata[item.key];
      // Preview layers scale the whole card, including its natural footer.
      return { element, item: { ...item, ratio: width / height },
        base: { x: parseFloat(element.style.left) || 0, y: parseFloat(element.style.top) || 0, width, height },
      restore: rememberStyle(element, ['transform', 'transform-origin', 'will-change']) };
    });
    if (cells.some(cell => !Number.isFinite(cell.base.width) || cell.base.width <= 0
      || !Number.isFinite(cell.base.height) || cell.base.height <= 0)) return false;
    const value = clamp(getColumns());
    const layouts = new Map<number, Layout>();
    const effective = Math.min(Math.round(value), Math.max(1, Math.floor(width / 60)));
    layouts.set(effective, {
      cells: cells.map(({ item, base }) => ({ item: { ...item, width: base.width, height: base.height },
      x: base.x, y: base.y, justified: true })),
      height: parseFloat(wall.style.height) || 0,
    });
    const initial = layouts.get(effective);
    if (!initial) return false;
    const maximum = Math.min(13, Math.max(1, Math.floor(width / 60)));
    for (let count = Math.min(3, maximum); count <= maximum; count++) {
      if (!layouts.has(count)) layouts.set(count, positionImageWallRows(packProjectCardRows(cells.map(cell => cell.item), width, count,
        width / count / .82, {}, WALL_GAP)));
    }
    const reservedHeight = Math.max(...[...layouts.values()].map(layout => layout.height));
    const viewportTop = (scrollport.getBoundingClientRect().top || 0) - (wall.getBoundingClientRect().top || 0);
    const index = initial.cells.findIndex(cell => cell.y + cell.item.height > viewportTop);
    const scrollTop = scrollport.scrollTop || 0;
    const reading = index < 0 ? null : { index, y: initial.cells[index].y, scrollTop, lastTop: scrollTop };
    const restoreWall = rememberStyle(wall, ['height', 'min-height']);
    const restoreGrid = rememberStyle(grid, ['overflow-anchor']);
    session = { value, width, wall, cells, layouts, reading,
      restore: () => { cells.forEach(cell => cell.restore()); restoreWall(); restoreGrid(); } };
    grid.setAttribute('data-catalogue-zoom-preview', '');
    grid.style.setProperty('overflow-anchor', 'none');
    wall.style.setProperty('height', `${reservedHeight}px`);
    wall.style.setProperty('min-height', `${reservedHeight}px`);
    cells.forEach(({ element }) => {
      element.style.setProperty('transform-origin', '0 0');
      element.style.setProperty('will-change', 'transform');
    });
    activeLayouts.set(grid, () => { if (!settling) cancel(); });
    return true;
  };

  const paint = () => {
    frame = null;
    const current = session;
    if (!current) return;
    const value = Math.min(current.value, Math.max(1, Math.floor(current.width / 60)));
    const lower = Math.floor(value), upper = Math.ceil(value), fraction = value - lower;
    const layout = (columns: number) => {
      let result = current.layouts.get(columns);
      if (!result) {
        result = positionImageWallRows(packProjectCardRows(current.cells.map(cell => cell.item), current.width, columns,
          current.width / columns / .82, {}, WALL_GAP));
        current.layouts.set(columns, result);
      }
      return result;
    };
    const from = layout(lower), to = layout(upper);
    const between = (a: number, b: number) => a + (b - a) * fraction;
    current.cells.forEach(({ element, base }, index) => {
      const a = from.cells[index], b = to.cells[index];
      element.style.transform = `translate3d(${between(a.x, b.x) - base.x}px, ${between(a.y, b.y) - base.y}px, 0) scale(${between(a.item.width, b.item.width) / base.width})`;
    });
    if (current.reading) {
      const anchor = current.reading;
      const top = anchor.scrollTop + between(from.cells[anchor.index].y, to.cells[anchor.index].y) - anchor.y;
      if (Math.abs(top - anchor.lastTop) > .001) { scrollport.scrollTop = top; anchor.lastTop = top; }
    }
  };

  const cancelFrame = () => { if (frame !== null) window.cancelAnimationFrame(frame); frame = null; };
  const cancel = () => {
    const active = session !== null;
    cancelFrame(); stopRestoration();
    session?.restore(); session = null;
    activeLayouts.delete(grid);
    grid.removeAttribute('data-catalogue-zoom-preview');
    if (active) onCancel?.();
  };
  return {
    get active() { return session !== null; },
    get value() { return session?.value ?? getColumns(); },
    begin,
    update(value: number) {
      if (!Number.isFinite(value) || !begin() || !session) return;
      session.value = clamp(value);
      if (frame === null) frame = window.requestAnimationFrame(paint);
    },
    finish() {
      if (!session) return;
      if (!grid.isConnected || grid.closest('[hidden], [inert], [aria-hidden="true"], .screen-exit')) { cancel(); return; }
      cancelFrame(); paint();
      const current = session, anchor = captureAnchor();
      current.restore();
      settling = true;
      try { commit(clamp(Math.round(current.value))); }
      finally { settling = false; session = null; activeLayouts.delete(grid); grid.removeAttribute('data-catalogue-zoom-preview'); }
      if (anchor) stopRestoration = restoreAnchor(anchor);
    },
    cancel,
  };
}
