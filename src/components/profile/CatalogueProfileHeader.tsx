import React, { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { AudioLinesIcon, InfoIcon, MoreHorizontalIcon } from 'lucide-react';
import type { Profile } from '../../types/domain';
import type { ImagePosition } from '../../types/imageCrop';
import { imagePositionStyle } from '../../utils/imageCrop';
import { ProfileAvatar } from './ProfileAvatar';
import './catalogue-profile-header.css';

type Identity = Pick<Profile, 'id' | 'name' | 'avatar' | 'location'>;
export type CatalogueProfileHeaderProps = {
  profile: Identity;
  navigation: ReactNode;
  links: ReactNode;
  /** In-app controls are supplied by the caller; shared catalogues omit them. */
  actions?: ReactNode;
  leadingActions?: ReactNode;
  /** Presentation only. Uploading and profile persistence belong to the caller. */
  bannerSrc?: string;
  bannerPosition?: ImagePosition | null;
  highContrast?: boolean;
  showTextTooltips?: boolean;
  active?: boolean;
  scrollRef?: RefObject<HTMLDivElement>;
  onScrollToTop?: () => void;
};

type SurfaceProps = Omit<CatalogueProfileHeaderProps, 'active' | 'scrollRef'> & { preview?: boolean; overlayOnly?: boolean; aspectRatio?: number; reserveActionsSpace?: boolean; scrolling?: boolean };

/** Native resize delivery must finish before a measured node's geometry changes. */
function resizeFrame(update: () => void) {
  let frame: number | null = null, disposed = false;
  return {
    schedule() {
      if (disposed || frame !== null) return;
      frame = requestAnimationFrame(() => { frame = null; if (!disposed) update(); });
    },
    destroy() { disposed = true; if (frame !== null) cancelAnimationFrame(frame); frame = null; },
  };
}

function setGeometry(element: HTMLElement, property: string, value: string) {
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
}

/** The same identity and shade are used on the page and in both banner previews. */
function CatalogueProfileSurface({ profile, navigation, links, actions, leadingActions, bannerSrc, bannerPosition,
  highContrast = false, showTextTooltips = true, preview = false, overlayOnly = false, aspectRatio = 6, reserveActionsSpace = false, scrolling = false, onScrollToTop }: SurfaceProps) {
  const headerRef = useRef<HTMLElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const controlsMoreRef = useRef<HTMLDetailsElement>(null);
  const combinedMoreRef = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    const header = headerRef.current, more = combinedMoreRef.current;
    const root = header?.closest<HTMLElement>('[data-catalogue-scroll-header]');
    if (!scrolling || !header || !root || !more) return;
    let width = header.clientWidth, combined = false, live = true;
    const update = () => {
      if (!live) return;
      const focused = document.activeElement, ownsFocus = focused instanceof Node && more.contains(focused);
      const modal = Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]'));
      const next = width < 340 && Number(root.style.getPropertyValue('--catalogue-links-right-stage')) >= 1;
      const opacity = root.style.getPropertyValue('--catalogue-links-opacity') || '1';
      const inert = next && Number(opacity) < .001 && !ownsFocus && !modal;
      const nextOpacity = next ? ownsFocus || modal ? '1' : opacity : '';
      if (more.inert !== inert) more.inert = inert;
      if (more.style.opacity !== nextOpacity) more.style.opacity = nextOpacity;
      if (next === combined) return;
      const restore = !next && focused === more.querySelector('summary');
      combined = next; header.toggleAttribute('data-combined-actions', next); more.open = !next || ownsFocus || modal;
      if (restore) more.querySelector<HTMLElement>('.profile-link-icons :is(a, button):not([disabled]), .profile-header-options')?.focus({ preventScroll: true });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"], .profile-audio-overlay')) return;
      if (combined && event.target instanceof Node && !more.contains(event.target)) more.open = false;
    };
    update();
    const resized = resizeFrame(() => { width = header.clientWidth; update(); });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resized.schedule);
    resize?.observe(header);
    const changes = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update);
    changes?.observe(root, { attributes: true, attributeFilter: ['style'] });
    document.addEventListener('pointerdown', outside);
    return () => { live = false; resized.destroy(); resize?.disconnect(); changes?.disconnect(); document.removeEventListener('pointerdown', outside); header.removeAttribute('data-combined-actions'); more.inert = false; more.style.removeProperty('opacity'); more.open = true; };
  }, [scrolling, profile.id]);
  useLayoutEffect(() => {
    const header = headerRef.current, more = controlsMoreRef.current;
    const root = header?.closest<HTMLElement>('[data-catalogue-scroll-header]');
    const controls = more?.parentElement;
    if (!scrolling || !leadingActions || !header || !root || !controls || !more) return;
    let width = header.clientWidth, compact = false, live = true;
    const update = () => {
      if (!live) return;
      const focused = document.activeElement;
      const preserveFocus = focused instanceof Node && controls.contains(focused) && !compact;
      const next = width >= 340 && width < 480 && Number(root.style.getPropertyValue('--catalogue-links-right-stage')) >= 1 && !preserveFocus;
      const linksOpacity = root.style.getPropertyValue('--catalogue-links-opacity') || '1';
      const inert = !preserveFocus && Number(linksOpacity) < .001;
      const opacity = preserveFocus ? '1' : linksOpacity;
      if (controls.inert !== inert) controls.inert = inert;
      if (controls.style.opacity !== opacity) controls.style.opacity = opacity;
      if (next === compact) return;
      const restore = !next && focused === more.querySelector('summary');
      compact = next; header.toggleAttribute('data-compact-actions', next); more.open = !next;
      if (restore) controls.querySelector<HTMLElement>('.catalogue-profile-leading button')?.focus({ preventScroll: true });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[role="dialog"], .profile-audio-overlay')) return;
      if (compact && event.target instanceof Node && !more.contains(event.target)) more.open = false;
    };
    const focusOut = () => queueMicrotask(update);
    update();
    const resized = resizeFrame(() => { width = header.clientWidth; update(); });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resized.schedule);
    resize?.observe(header);
    const changes = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update);
    changes?.observe(root, { attributes: true, attributeFilter: ['style'] });
    controls.addEventListener('focusout', focusOut); document.addEventListener('pointerdown', outside);
    return () => {
      live = false; resized.destroy(); resize?.disconnect(); changes?.disconnect(); controls.removeEventListener('focusout', focusOut); document.removeEventListener('pointerdown', outside);
      header.removeAttribute('data-compact-actions'); controls.inert = false; controls.style.removeProperty('opacity'); more.open = true;
    };
  }, [scrolling, leadingActions, profile.id]);
  useLayoutEffect(() => {
    const header = headerRef.current, copy = copyRef.current;
    if (!header || !copy) return;
    const measure = () => {
      const bounds = header.getBoundingClientRect();
      if (!bounds.width) return;
      const scale = preview ? Math.min(1, bounds.width / (aspectRatio * 164)) : 1;
      setGeometry(header, '--catalogue-header-scale', String(scale));
      const text = copy.getBoundingClientRect();
      const end = Math.min(bounds.width, Math.ceil(text.right - bounds.left + 8 * scale));
      setGeometry(header, '--catalogue-shade-end', `${end}px`);
      const fullShade = text.width >= bounds.width - 72 * scale;
      if (header.hasAttribute('data-full-shade') !== fullShade) header.toggleAttribute('data-full-shade', fullShade);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const resized = resizeFrame(measure);
    const observer = new ResizeObserver(resized.schedule);
    observer.observe(header); observer.observe(copy);
    return () => { resized.destroy(); observer.disconnect(); };
  }, [profile.name, profile.location, preview, aspectRatio]);
  return <header ref={headerRef} className={`catalogue-profile-header${preview ? ' catalogue-profile-preview' : ''}`}
    data-catalogue-profile-header="" data-catalogue-header-expanded={scrolling ? '' : undefined} data-profile-id={profile.id} data-banner={bannerSrc || overlayOnly ? '' : undefined}
    data-high-contrast={highContrast || undefined} data-has-actions={actions || reserveActionsSpace ? '' : undefined}
    data-has-leading-actions={leadingActions ? '' : undefined} aria-hidden={preview || undefined}
    style={preview ? { aspectRatio } : undefined}>
    {(bannerSrc || overlayOnly) && <div className="catalogue-profile-banner" aria-hidden="true">
      {bannerSrc && <img src={bannerSrc} alt="" draggable={false} style={bannerPosition ? imagePositionStyle(bannerPosition) : undefined} />}
    </div>}
    {scrolling && <details ref={combinedMoreRef} open className="catalogue-profile-combined-more" data-catalogue-combined-actors="" onKeyDown={event => {
      if (event.key !== 'Escape' || !headerRef.current?.hasAttribute('data-combined-actions') || !combinedMoreRef.current?.open) return;
      event.preventDefault(); event.stopPropagation(); combinedMoreRef.current.open = false; combinedMoreRef.current.querySelector('summary')?.focus({ preventScroll: true });
    }} onClick={event => {
      if (!headerRef.current?.hasAttribute('data-combined-actions') || !(event.target as Element).closest('a') || !combinedMoreRef.current) return;
      combinedMoreRef.current.open = false; combinedMoreRef.current.querySelector('summary')?.focus({ preventScroll: true });
    }}>
      <summary aria-label="More profile actions and links" title="More profile actions and links"><MoreHorizontalIcon aria-hidden="true" size={22} /></summary>
      <div className="catalogue-profile-combined-popup">
    {(actions || leadingActions) && <div className="catalogue-profile-controls">
      <details ref={controlsMoreRef} open className="catalogue-profile-controls-more" onKeyDown={event => {
        if (event.key !== 'Escape' || !headerRef.current?.hasAttribute('data-compact-actions') || !controlsMoreRef.current?.open) return;
        event.preventDefault(); event.stopPropagation(); controlsMoreRef.current.open = false; controlsMoreRef.current.querySelector('summary')?.focus();
      }}>
        <summary aria-label="More profile actions" title="More profile actions"><MoreHorizontalIcon aria-hidden="true" size={22} /></summary>
        <div className="catalogue-profile-controls-popup">
      {leadingActions && <div className="catalogue-profile-leading">{leadingActions}</div>}
      {actions && <div className="catalogue-profile-actions">{actions}</div>}
        </div>
      </details>
    </div>}
    <div className="catalogue-profile-links-row catalogue-profile-scroll-links" data-catalogue-scroll-links="">{links}</div>
      </div>
    </details>}
    {scrolling && leadingActions && <div className="catalogue-profile-controls-reserve" aria-hidden="true" />}
    <div className="catalogue-profile-identity">
      <div className="catalogue-profile-avatar" data-catalogue-scroll-avatar={scrolling ? '' : undefined} onClickCapture={scrolling ? event => {
        const root = headerRef.current?.closest<HTMLElement>('[data-catalogue-scroll-header]');
        if (!root || Number(root.style.getPropertyValue('--catalogue-collapse-progress')) < 1 || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault(); event.stopPropagation(); onScrollToTop?.();
      } : undefined}>
        <ProfileAvatar name={profile.name} avatar={profile.avatar} size="profile" priority="viewport" />
      </div>
      <div ref={copyRef} className="catalogue-profile-copy" data-catalogue-header-copy={scrolling ? '' : undefined}>
        <h1 className="catalogue-profile-name" aria-label={scrolling ? profile.name : undefined}>{scrolling ? <><span className="catalogue-profile-full-name" aria-hidden="true">{profile.name}</span><button className="catalogue-profile-short-name" type="button" data-catalogue-scroll-top="" disabled tabIndex={-1} aria-hidden="true" title={showTextTooltips ? profile.name : undefined} aria-label={`Back to the top of ${profile.name}'s profile`} onClick={onScrollToTop}>{profile.name}</button></> : profile.name}</h1>
        <p className="catalogue-profile-location" data-catalogue-header-location={scrolling ? '' : undefined} aria-hidden={!profile.location || undefined}>{profile.location || String.fromCharCode(160)}</p>
        <div className="catalogue-profile-navigation" data-catalogue-header-navigation={scrolling ? '' : undefined}>{navigation}</div>
        {scrolling ? <div className="catalogue-profile-links-row catalogue-profile-links-reserve" data-catalogue-links-reserve="" aria-hidden="true" />
          : <div className="catalogue-profile-links-row">{links}</div>}
      </div>
    </div>
  </header>;
}

/** One identity composition; actions and permissions remain with the caller. */
export function CatalogueProfileHeader({ active = true, actions, leadingActions, scrollRef, onScrollToTop, ...props }: CatalogueProfileHeaderProps) {
  const localRef = useRef<HTMLDivElement>(null);
  const compositionRef = scrollRef ?? localRef;
  useLayoutEffect(() => {
    const root = compositionRef.current;
    const expanded = root?.querySelector<HTMLElement>('[data-catalogue-header-expanded]');
    if (!root || !expanded) return;
    let live = true;
    const offset = (element: HTMLElement) => {
      let x = 0, y = 0, node: HTMLElement | null = element;
      while (node && node !== expanded) { x += node.offsetLeft; y += node.offsetTop; node = node.offsetParent as HTMLElement | null; }
      return { x, y };
    };
    const measure = () => {
      if (!live || expanded.offsetWidth <= 0 || expanded.offsetHeight <= 0) return;
      const avatar = expanded.querySelector<HTMLElement>('[data-catalogue-scroll-avatar]');
      const copy = expanded.querySelector<HTMLElement>('[data-catalogue-header-copy]');
      const nav = expanded.querySelector<HTMLElement>('[data-catalogue-header-navigation]');
      const reserve = expanded.querySelector<HTMLElement>('[data-catalogue-links-reserve]');
      const links = expanded.querySelector<HTMLElement>('[data-catalogue-scroll-links]');
      if (!avatar || !copy || !nav || !reserve || !links) return;
      const controls = expanded.querySelector<HTMLElement>('.catalogue-profile-controls');
      if (expanded.hasAttribute('data-has-leading-actions') && Number(root.style.getPropertyValue('--catalogue-collapse-progress')) === 0) setGeometry(expanded, '--catalogue-controls-reserve-height', `${(controls?.offsetHeight ?? 40) + 18}px`);
      const a = offset(avatar), c = offset(copy), n = offset(nav), l = offset(reserve);
      setGeometry(root, '--catalogue-expanded-height', `${expanded.offsetHeight + 36}px`);
      setGeometry(expanded, '--catalogue-header-width', `${expanded.offsetWidth}px`);
      const compactCopyLeft = expanded.offsetWidth < 340 ? 60 : 64;
      setGeometry(expanded, '--catalogue-compact-copy-left', `${compactCopyLeft}px`);
      setGeometry(expanded, '--catalogue-copy-dx', `${compactCopyLeft - c.x}px`);
      setGeometry(expanded, '--catalogue-copy-dy', `${11 - c.y}px`);
      setGeometry(expanded, '--catalogue-avatar-dx', `${10 - a.x}px`);
      setGeometry(expanded, '--catalogue-avatar-dy', `${9 - a.y}px`);
      setGeometry(expanded, '--catalogue-nav-dy', `${35 - n.y - (11 - c.y)}px`);
      setGeometry(expanded, '--catalogue-links-x', `${l.x}px`);
      setGeometry(expanded, '--catalogue-links-y', `${l.y}px`);
      const action = expanded.querySelector<HTMLElement>('.catalogue-profile-actions');
      const actionWidth = action?.querySelector('.profile-header-options') ? 32 : action?.offsetWidth ?? 0;
      setGeometry(expanded, '--catalogue-icons-right', `${actionWidth ? actionWidth + 18 : 10}px`);
      if (Number(root.style.getPropertyValue('--catalogue-collapse-progress')) === 0 || !expanded.style.getPropertyValue('--catalogue-full-links-width')) setGeometry(expanded, '--catalogue-full-links-width', `${links.scrollWidth}px`);
      const compactLinksWidth = parseFloat(expanded.style.getPropertyValue('--catalogue-full-links-width')) - links.querySelectorAll('.profile-link-icons :is(a, button), .profile-link-icons > span').length * 8;
      setGeometry(expanded, '--catalogue-compact-links-width', `${Math.max(0, compactLinksWidth)}px`);
      if (controls) setGeometry(expanded, '--catalogue-controls-dy', `${14 - offset(controls).y}px`);
      const leading = expanded.querySelector<HTMLElement>('.catalogue-profile-leading');
      if (leading) {
        setGeometry(expanded, '--catalogue-leading-dx', `${expanded.offsetWidth - 26 - actionWidth - compactLinksWidth - leading.offsetWidth - offset(leading).x}px`);
        setGeometry(expanded, '--catalogue-compact-leading-width', `${leading.offsetWidth + 8}px`);
      } else { for (const property of ['--catalogue-leading-dx', '--catalogue-compact-leading-width']) if (expanded.style.getPropertyValue(property)) expanded.style.removeProperty(property); }
      const nameHeight = expanded.querySelector<HTMLElement>('.catalogue-profile-name')?.offsetHeight ?? 28;
      setGeometry(expanded, '--catalogue-name-clip', `${Math.max(0, nameHeight - 28)}px`);
      const avatarButton = avatar.querySelector('button');
      if (avatarButton && !avatarButton.hasAttribute('data-catalogue-avatar-top')) avatarButton.setAttribute('data-catalogue-avatar-top', '');
    };
    measure();
    const resized = resizeFrame(measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
      if (entries.some(entry => entry.target === expanded) || Number(root.style.getPropertyValue('--catalogue-collapse-progress')) === 0) resized.schedule();
    });
    observer?.observe(expanded);
    const linkRow = expanded.querySelector<HTMLElement>('[data-catalogue-scroll-links]');
    if (linkRow) observer?.observe(linkRow);
    void document.fonts?.ready.then(resized.schedule);
    return () => { live = false; resized.destroy(); observer?.disconnect(); };
  }, [active, compositionRef, props.profile.id, props.profile.name, props.profile.location, props.bannerSrc, actions, leadingActions]);
  return <div ref={compositionRef} className="catalogue-profile-composition catalogue-profile-scroll-composition" data-catalogue-scroll-header="" data-profile-id={props.profile.id} data-header-active={active || undefined}>
    <div className="catalogue-profile-project-fade" data-catalogue-header-fade="" aria-hidden="true" />
    <div className="catalogue-profile-scrolling-bar" data-catalogue-header-bar="">
      <CatalogueProfileSurface {...props} reserveActionsSpace={Boolean(actions)} actions={actions} leadingActions={leadingActions} scrolling onScrollToTop={onScrollToTop} />
    </div>
  </div>;
}

/** Static, inert overlay: crop gestures belong to the image beneath it. */
export function CatalogueBannerPreview({ profile, bannerSrc, bannerPosition, aspectRatio = 6, overlayOnly = false }: {
  profile: Identity; bannerSrc?: string; bannerPosition?: ImagePosition | null; aspectRatio?: number; overlayOnly?: boolean;
}) {
  return <div className="catalogue-banner-preview" aria-hidden="true" ref={element => { if (element) element.inert = true; }}>
    <CatalogueProfileSurface profile={profile} bannerSrc={bannerSrc} bannerPosition={bannerPosition} preview overlayOnly={overlayOnly} aspectRatio={aspectRatio}
      navigation={<div className="journey-toggle"><span data-selected>Catalogue</span><span className="journey-toggle-separator">·</span><span>Timeline</span></div>}
      links={<div className="profile-link-icons"><span><InfoIcon aria-hidden="true" /></span><span><AudioLinesIcon aria-hidden="true" /></span></div>} />
  </div>;
}
