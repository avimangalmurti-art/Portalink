const entryCooldowns = new WeakMap<Document, number>();
const controls = 'button, a, input, textarea, select, [contenteditable="true"]';

/** Restore keyboard reading without competing with the overview's scroll anchor. */
export function restoreInAppPageFocus(surface: HTMLElement | null, page: number): void {
  surface?.querySelector<HTMLElement>(`[data-project-page-number="${page}"]`)?.focus({ preventScroll: true });
}

/** Ignore the remainder of the overview gesture after its page has opened. */
export function inAppPageEntryCoolingDown(owner: Document | undefined): boolean {
  return Boolean(owner && performance.now() < (entryCooldowns.get(owner) ?? 0));
}

/** Stationary activation opens a page; selected desktop images require a double-click. */
export function installInAppPageEntry(surface: HTMLElement, onOpen: (page: number) => void, doubleClickToOpen = false): () => void {
  const owner = surface.ownerDocument;
  const pointers = new Set<number>();
  let contact: { id: number; page: number; x: number; y: number; pointerType: string } | null = null;
  let ready: { page: number; time: number; pointerType: string } | null = null;
  let firstClickPage: number | null = null;
  let interrupted = false;
  const pageOf = (target: EventTarget | null) => {
    const element = target as HTMLElement | null;
    if (element?.closest?.(controls)) return null;
    const page = element?.closest?.<HTMLElement>('[data-project-page-number]');
    const number = Number(page?.dataset.projectPageNumber);
    return page && surface.contains(page) && Number.isInteger(number) && number > 0 ? number : null;
  };
  const down = (event: PointerEvent) => {
    ready = null;
    pointers.add(event.pointerId);
    if (pointers.size !== 1) { interrupt(); return; }
    interrupted = false;
    const page = pageOf(event.target);
    contact = page !== null && event.isPrimary && event.button === 0
      ? { id: event.pointerId, page, x: event.clientX, y: event.clientY, pointerType: event.pointerType || 'mouse' } : null;
  };
  const moved = (event: PointerEvent) => contact?.id === event.pointerId
    && Math.hypot(event.clientX - contact.x, event.clientY - contact.y) > 8;
  const move = (event: PointerEvent) => {
    if (moved(event)) interrupt();
  };
  const up = (event: PointerEvent) => {
    const candidate = contact;
    if (candidate?.id === event.pointerId && !interrupted && !moved(event) && pageOf(event.target) === candidate.page) {
      ready = { page: candidate.page, time: performance.now(), pointerType: candidate.pointerType };
    }
    pointers.delete(event.pointerId);
    if (candidate?.id === event.pointerId) contact = null;
  };
  const cancel = (event: PointerEvent) => { pointers.delete(event.pointerId); interrupt(); };
  const interrupt = () => { contact = null; ready = null; firstClickPage = null; interrupted = true; };
  const touch = (event: TouchEvent) => { if (event.touches.length > 1) interrupt(); };
  const click = (event: MouseEvent) => {
    const page = pageOf(event.target);
    // Assistive activation can dispatch click without pointer events.
    const candidate = ready ?? (event.detail === 0 && pointers.size === 0 && page !== null
      ? { page, time: performance.now(), pointerType: '' } : null);
    ready = null;
    if (!candidate || inAppPageEntryCoolingDown(owner) || page !== candidate.page || performance.now() - candidate.time > 700 || event.defaultPrevented
      || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) { firstClickPage = null; return; }
    if (doubleClickToOpen && candidate.pointerType === 'mouse' && event.detail > 0) {
      const doubleClick = event.detail === 2 && firstClickPage === page;
      firstClickPage = event.detail === 1 ? page : null;
      if (!doubleClick) return;
    }
    firstClickPage = null;
    event.preventDefault(); event.stopPropagation();
    entryCooldowns.set(owner, performance.now() + 500);
    onOpen(page);
  };
  owner.addEventListener('pointerdown', down, true);
  owner.addEventListener('pointermove', move, true);
  owner.addEventListener('pointerup', up, true);
  owner.addEventListener('pointercancel', cancel, true);
  owner.addEventListener('touchstart', touch, { capture: true, passive: true });
  owner.addEventListener('touchmove', touch, { capture: true, passive: true });
  if (doubleClickToOpen) {
    owner.addEventListener('wheel', interrupt, { capture: true, passive: true });
    owner.addEventListener('gesturestart', interrupt, true);
  }
  surface.addEventListener('scroll', interrupt, true);
  surface.addEventListener('click', click, true);
  return () => {
    owner.removeEventListener('pointerdown', down, true);
    owner.removeEventListener('pointermove', move, true);
    owner.removeEventListener('pointerup', up, true);
    owner.removeEventListener('pointercancel', cancel, true);
    owner.removeEventListener('touchstart', touch, true);
    owner.removeEventListener('touchmove', touch, true);
    if (doubleClickToOpen) {
      owner.removeEventListener('wheel', interrupt, true);
      owner.removeEventListener('gesturestart', interrupt, true);
    }
    surface.removeEventListener('scroll', interrupt, true);
    surface.removeEventListener('click', click, true);
  };
}
