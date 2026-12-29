import type { Navigator } from 'react-router-dom';

export const OPENED_PROJECT_PAGE_HISTORY_MARKER = 'portalinkOpenedProjectPage';
export type OpenedProjectPageTarget = { attachmentId: string; page: number };
export type OpenedProjectPageHistoryOptions = {
  enabled: boolean; projectId: string; active?: boolean; target: OpenedProjectPageTarget | null;
  onRequestOpen: (target: OpenedProjectPageTarget) => void; onRequestClose: () => void;
};
export type OpenedProjectPageHistoryNavigator = Pick<Navigator, 'push' | 'replace' | 'go'>;
type Options = OpenedProjectPageHistoryOptions & { navigator: OpenedProjectPageHistoryNavigator | null; state: unknown };
type Browser = Pick<Window, 'history' | 'location' | 'addEventListener' | 'removeEventListener'>;
type Marker = { version: 1; projectId: string; token: string; baseHref: string; baseIndex: number };
type Entry = { marker: Marker; target: OpenedProjectPageTarget; phase: 'open' | 'closing' | 'closed'; awaitingOpen: boolean };
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
let sequence = 0;

function markerFrom(state: unknown): Marker | null {
  const marker = object(state) ? state[OPENED_PROJECT_PAGE_HISTORY_MARKER] : null;
  return object(marker) && marker.version === 1 && typeof marker.projectId === 'string'
    && typeof marker.token === 'string' && typeof marker.baseHref === 'string'
    && Number.isInteger(marker.baseIndex) && (marker.baseIndex as number) >= 0 ? marker as Marker : null;
}
export function isOpenedProjectPageEntry(state: unknown, projectId: string): boolean {
  return markerFrom(state)?.projectId === projectId;
}
const validTarget = (target: OpenedProjectPageTarget): boolean => typeof target.attachmentId === 'string'
  && target.attachmentId.length > 0 && target.attachmentId.length <= 1_024 && Number.isSafeInteger(target.page) && target.page >= 1;
const sameTarget = (a: OpenedProjectPageTarget, b: OpenedProjectPageTarget): boolean => a.attachmentId === b.attachmentId && a.page === b.page;
const href = (url: URL): string => `${url.pathname}${url.search}${url.hash}`;

/** Only existing private project routes may opt into this transient layer. */
function privateProject(url: URL, projectId: string): boolean {
  const match = /^(?:\/p\/[^/]+\/c\/[^/]+\/|\/item\/)([^/]+)\/?$/.exec(url.pathname);
  try { return Boolean(match && decodeURIComponent(match[1]) === projectId); } catch { return false; }
}
export function readOpenedProjectPageTarget(value: string): OpenedProjectPageTarget | null {
  const url = new URL(value);
  if (url.searchParams.get('view') !== 'page' && url.searchParams.get('comments') !== '1'
    && !url.searchParams.has('comment') && !url.searchParams.has('commentId')) return null;
  const target = { attachmentId: url.searchParams.get('media') ?? '', page: Number(url.searchParams.get('page')) };
  return validTarget(target) ? target : null;
}
export function openedProjectPageHref(value: string, target: OpenedProjectPageTarget, preserveComment = false): string {
  const url = new URL(value);
  const before = readOpenedProjectPageTarget(value);
  if (!preserveComment && before && !sameTarget(before, target)) { url.searchParams.delete('comment'); url.searchParams.delete('commentId'); }
  url.searchParams.set('media', target.attachmentId); url.searchParams.set('page', String(target.page)); url.searchParams.set('view', 'page');
  return href(url);
}
export function projectHrefWithoutOpenedPage(value: string): string {
  const url = new URL(value);
  if (readOpenedProjectPageTarget(value)) {
    url.searchParams.delete('media'); url.searchParams.delete('page'); url.searchParams.delete('view');
    url.searchParams.delete('comments'); url.searchParams.delete('comment'); url.searchParams.delete('commentId');
  }
  return href(url);
}

/** One owner above all focused renderers; neither detach nor scope exit navigates. */
export class OpenedProjectPageHistoryController {
  private options: Options | null = null;
  private entry: Entry | null = null;
  private attached = false;
  private writing = false;
  private initialized: string | null = null;
  private suppressReopen = false;
  private queuedOpen: OpenedProjectPageTarget | null = null;
  constructor(private readonly browser: Browser) {}

  attach(): void {
    if (this.attached) return;
    this.attached = true; this.browser.addEventListener('popstate', this.onPop, true);
  }
  detach(): void {
    if (!this.attached) return;
    this.attached = false; this.browser.removeEventListener('popstate', this.onPop, true);
  }
  update(options: Options): void {
    const changed = this.options?.projectId !== options.projectId;
    this.options = options;
    if (changed) { this.entry = null; this.initialized = null; this.suppressReopen = false; this.queuedOpen = null; }
    if (!options.enabled || options.active === false) {
      this.entry = null; this.initialized = null; this.suppressReopen = false; this.queuedOpen = null;
      return;
    }
    if (!this.enabled() || this.writing) return;
    const linked = readOpenedProjectPageTarget(this.browser.location.href);
    if (linked && this.entry?.phase !== 'closing' && (!this.entry || !this.ownsCurrent(this.entry))) {
      this.initialized = options.projectId;
      this.adoptDirect(linked);
      return;
    }
    if (this.initialized !== options.projectId) {
      this.initialized = options.projectId;
      const target = readOpenedProjectPageTarget(this.browser.location.href);
      if (target) { this.adoptDirect(target); return; }
    }
    if (this.suppressReopen) {
      if (!options.target) this.suppressReopen = false;
      else return;
    }
    if (options.target && validTarget(options.target)) {
      if (!this.entry || this.entry.phase === 'closed') this.open(options.target, false);
      else if (this.entry.phase === 'open') {
        // The outgoing file can remain registered while the requested file
        // loads. It must not acknowledge or replace that incoming page URL.
        if (this.entry.awaitingOpen && !sameTarget(this.entry.target, options.target)) return;
        this.entry.awaitingOpen = false;
        if (!sameTarget(this.entry.target, options.target)) this.replace(options.target, false);
      }
    } else if (this.entry?.phase === 'open' && !this.entry.awaitingOpen) this.close();
    else if (this.entry?.phase === 'closing' && !this.ownsCurrent(this.entry)) this.entry.phase = 'closed';
  }
  open(target: OpenedProjectPageTarget, request = true, sourceHref?: string): void {
    if (!this.enabled() || !validTarget(target) || this.writing) return;
    if (this.entry?.phase === 'closing') { this.queuedOpen = target; return; }
    if (this.entry?.phase === 'open' && this.ownsCurrent(this.entry)) {
      if (!sameTarget(this.entry.target, target)) this.replace(target, request);
      return;
    }
    const options = this.options as Options;
    const baseHref = href(new URL(this.browser.location.href));
    const base = this.browser.history.state;
    const baseIndex = object(base) && Number.isInteger(base.idx) && (base.idx as number) >= 0 ? base.idx as number : 0;
    const marker: Marker = { version: 1, projectId: options.projectId, token: `page-${Date.now()}-${++sequence}`, baseHref, baseIndex };
    const entry: Entry = { marker, target, phase: 'open', awaitingOpen: request };
    this.entry = entry; this.suppressReopen = false;
    this.writing = true;
    try {
      options.navigator?.push(openedProjectPageHref(sourceHref ?? this.browser.location.href, target), options.state);
      this.mark(entry);
    } finally { this.writing = false; }
    if (request) this.options?.onRequestOpen(target);
  }
  replace(target: OpenedProjectPageTarget, request = true, preserveComment = false): void {
    if (!this.enabled() || !validTarget(target) || this.writing) return;
    const entry = this.entry;
    if (!entry || entry.phase !== 'open' || !this.ownsCurrent(entry)) { this.open(target, request); return; }
    if (sameTarget(entry.target, target) && openedProjectPageHref(this.browser.location.href, target, preserveComment) === href(new URL(this.browser.location.href))) return;
    entry.target = target; entry.awaitingOpen = request;
    const next = openedProjectPageHref(this.browser.location.href, target, preserveComment);
    if (next !== href(new URL(this.browser.location.href))) {
      this.writing = true;
      const outer = this.browser.history.state;
      try {
        this.options?.navigator?.replace(next, this.options.state);
        this.mark(entry, outer);
      } finally { this.writing = false; }
    }
    if (request) this.options?.onRequestOpen(target);
  }
  close(): void {
    const entry = this.entry;
    if (!this.enabled() || !entry || entry.phase !== 'open') return;
    entry.awaitingOpen = false; entry.phase = 'closing'; this.suppressReopen = true;
    this.options?.onRequestClose();
    if (this.ownsCurrent(entry)) this.options?.navigator?.go(-1);
    else if (this.sameProjectLocation()) {
      this.options?.navigator?.replace(entry.marker.baseHref, this.options.state);
      entry.phase = 'closed';
    }
  }
  private enabled(): boolean {
    return Boolean(this.attached && this.options?.enabled && this.options.active !== false && this.options.navigator && this.sameProjectLocation());
  }
  private sameProjectLocation(): boolean {
    return Boolean(this.options && privateProject(new URL(this.browser.location.href), this.options.projectId));
  }
  private mark(entry: Entry, previous?: unknown): void {
    const native = this.browser.history.state;
    this.browser.history.replaceState({ ...(object(previous) ? previous : {}), ...(object(native) ? native : {}),
      [OPENED_PROJECT_PAGE_HISTORY_MARKER]: entry.marker }, '', this.browser.location.href);
  }
  private ownsCurrent(entry: Entry): boolean {
    const native = this.browser.history.state;
    return markerFrom(native)?.token === entry.marker.token && object(native) && native.idx === entry.marker.baseIndex + 1 && this.sameProjectLocation();
  }
  private adoptDirect(target: OpenedProjectPageTarget): void {
    const options = this.options as Options;
    const native = this.browser.history.state, marker = markerFrom(native);
    let reusable = false;
    if (marker?.projectId === options.projectId && object(native) && native.idx === marker.baseIndex + 1) {
      const base = new URL(marker.baseHref, this.browser.location.href), current = new URL(this.browser.location.href);
      reusable = base.origin === current.origin && base.pathname === current.pathname && !readOpenedProjectPageTarget(base.href);
    }
    if (marker && reusable) this.entry = { marker, target, phase: 'open', awaitingOpen: true };
    else {
      // Seed a safe project stop beneath a pasted page; Back must stay in-app.
      const sourceHref = this.browser.location.href;
      const base = projectHrefWithoutOpenedPage(sourceHref);
      this.writing = true;
      try { options.navigator?.replace(base, options.state); } finally { this.writing = false; }
      this.open(target, false, sourceHref);
      if (this.entry) this.entry.awaitingOpen = true;
    }
    this.options?.onRequestOpen(target);
  }
  private onPop = (): void => {
    if (!this.attached || !this.options?.enabled || this.options.active === false) return;
    const entry = this.entry;
    const target = this.sameProjectLocation() ? readOpenedProjectPageTarget(this.browser.location.href) : null;
    const marker = markerFrom(this.browser.history.state);
    if (target && marker?.projectId === this.options.projectId) {
      this.entry = { marker, target, phase: 'open', awaitingOpen: true }; this.suppressReopen = false;
      this.options.onRequestOpen(target); return;
    }
    if (!entry || entry.phase === 'closed') return;
    const requested = entry.phase === 'closing';
    entry.phase = 'closed'; entry.awaitingOpen = false; this.suppressReopen = true;
    if (!requested) this.options.onRequestClose();
    const queued = this.queuedOpen; this.queuedOpen = null;
    if (queued) queueMicrotask(() => { if (this.enabled() && this.entry === entry) this.open(queued); });
  };
}
