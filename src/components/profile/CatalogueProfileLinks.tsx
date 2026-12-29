import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { ChevronDownIcon, MoreHorizontalIcon } from 'lucide-react';
import { isProfileLinkAction } from '../../features/profile/profileLinks';
import { PlatformGrid } from './PlatformGrid';

type Props = React.ComponentProps<typeof PlatformGrid>;

/** Overflow is a disclosure of the existing link controls, never a new action model. */
export function CatalogueProfileLinks({ links, ...props }: Props) {
  const moreRef = useRef<HTMLDetailsElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const compactMoreRef = useRef<HTMLDetailsElement>(null);
  const readable = links.filter(link => !link.hidden && !(props.isSharedView && link.action === 'message')
    && (link.action !== 'collaboration' || Boolean(props.profileAudio)));
  const actions = readable.filter(link => isProfileLinkAction(link.action));
  const external = readable.filter(link => !isProfileLinkAction(link.action));
  const visible = [...actions, ...external].slice(0, 4);
  const overflow = external.slice(Math.max(0, 4 - actions.length));

  useLayoutEffect(() => {
    const host = hostRef.current, compact = compactMoreRef.current;
    const root = host?.closest<HTMLElement>('[data-catalogue-scroll-header]');
    const header = host?.closest<HTMLElement>('[data-catalogue-header-expanded]');
    if (!host || !compact || !root || !header) return;
    if (host.hasAttribute('data-compact-links')) host.removeAttribute('data-compact-links');
    if (!compact.open) compact.open = true;
    let width = header.clientWidth, collapsed = false, oldOverflowOpen = false, combined = false, combinedOverflowOpen = false;
    let live = true, frame: number | null = null;
    let focusMore = false, focusFirst = false;
    const update = () => {
      if (!live) return;
      const right = Number(root.style.getPropertyValue('--catalogue-links-right-stage')) >= 1;
      const next = width >= 340 && width < 480 && right;
      if (next !== collapsed) {
        const focused = document.activeElement;
        focusMore = next && focused instanceof HTMLElement && host.contains(focused);
        focusFirst = !next && focused === compact.querySelector('summary');
        collapsed = next;
        host.toggleAttribute('data-compact-links', next);
        if (next) {
          oldOverflowOpen = moreRef.current?.open ?? false;
          compact.open = Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
          if (moreRef.current) moreRef.current.open = true;
        } else {
          compact.open = true;
          if (moreRef.current) moreRef.current.open = oldOverflowOpen;
        }
      }
      const nextCombined = width < 340 && right;
      if (nextCombined !== combined) {
        combined = nextCombined;
        if (combined) { combinedOverflowOpen = moreRef.current?.open ?? false; if (moreRef.current) moreRef.current.open = true; }
        else if (moreRef.current) moreRef.current.open = combinedOverflowOpen;
      }
      if (focusMore && !host.closest('[inert]')) { compact.querySelector('summary')?.focus({ preventScroll: true }); focusMore = false; }
      if (focusFirst && !host.closest('[inert]')) { host.querySelector<HTMLElement>('.profile-link-icons :is(a, button):not([disabled])')?.focus({ preventScroll: true }); focusFirst = false; }
    };
    update();
    const scheduleResize = () => {
      if (!live || frame !== null) return;
      frame = requestAnimationFrame(() => { frame = null; if (!live) return; width = header.clientWidth; update(); });
    };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleResize);
    resize?.observe(header);
    const changes = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update);
    changes?.observe(root, { attributes: true, attributeFilter: ['style'] });
    return () => { live = false; if (frame !== null) cancelAnimationFrame(frame); frame = null; resize?.disconnect(); changes?.disconnect(); };
  }, [props.profileName]);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const more = moreRef.current;
      if (event.target instanceof Element && event.target.closest('[role="dialog"], .profile-audio-overlay, [data-profile-audio-backdrop]')) return;
      if (!hostRef.current?.hasAttribute('data-compact-links') && !hostRef.current?.closest('[data-combined-actions]') && more?.open && event.target instanceof Node && !more.contains(event.target)) more.open = false;
      if (hostRef.current?.hasAttribute('data-compact-links') && compactMoreRef.current?.open && event.target instanceof Node && !compactMoreRef.current.contains(event.target)) compactMoreRef.current.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  useEffect(() => { if (moreRef.current) moreRef.current.open = Boolean(hostRef.current?.hasAttribute('data-compact-links') || hostRef.current?.closest('[data-combined-actions]')); }, [props.profileName]);

  return <div ref={hostRef} className="catalogue-profile-links">
    <details ref={compactMoreRef} open className="catalogue-profile-compact-more" onKeyDown={event => {
      if (event.key !== 'Escape' || !hostRef.current?.hasAttribute('data-compact-links') || !compactMoreRef.current?.open) return;
      event.preventDefault(); event.stopPropagation(); compactMoreRef.current.open = false;
      compactMoreRef.current.querySelector('summary')?.focus();
    }} onClick={event => {
      if (hostRef.current?.hasAttribute('data-compact-links') && (event.target as Element).closest('a') && compactMoreRef.current) {
        compactMoreRef.current.open = false; compactMoreRef.current.querySelector('summary')?.focus({ preventScroll: true });
      }
    }}>
      <summary aria-label="More profile links" title="More profile links"><MoreHorizontalIcon aria-hidden="true" size={22} /></summary>
      <div className="catalogue-profile-compact-popup">
    <PlatformGrid {...props} links={visible} />
    {overflow.length > 0 && <details ref={moreRef} className="catalogue-profile-links-more" onKeyDown={event => {
      if (hostRef.current?.hasAttribute('data-compact-links') || hostRef.current?.closest('[data-combined-actions]')) return;
      if (event.key !== 'Escape' || !moreRef.current?.open) return;
      event.preventDefault();
      event.stopPropagation();
      moreRef.current.open = false;
      moreRef.current.querySelector('summary')?.focus();
    }}>
      <summary aria-label="More profile links" title="More profile links"><ChevronDownIcon aria-hidden="true" size={22} /></summary>
      <div className="catalogue-profile-links-popup" onClick={event => {
        if (!hostRef.current?.hasAttribute('data-compact-links') && !hostRef.current?.closest('[data-combined-actions]') && (event.target as Element).closest('a') && moreRef.current) moreRef.current.open = false;
      }}><PlatformGrid {...props} links={overflow} /></div>
    </details>}
      </div>
    </details>
  </div>;
}
