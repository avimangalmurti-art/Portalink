import React, { useEffect, useRef } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { isProfileLinkAction } from '../../features/profile/profileLinks';
import { PlatformGrid } from './PlatformGrid';

type Props = React.ComponentProps<typeof PlatformGrid>;

/** Overflow is a disclosure of the existing link controls, never a new action model. */
export function CatalogueProfileLinks({ links, ...props }: Props) {
  const moreRef = useRef<HTMLDetailsElement>(null);
  const readable = links.filter(link => !link.hidden && !(props.isSharedView && link.action === 'message')
    && (link.action !== 'collaboration' || Boolean(props.profileAudio)));
  const actions = readable.filter(link => isProfileLinkAction(link.action));
  const external = readable.filter(link => !isProfileLinkAction(link.action));
  const visible = [...actions, ...external].slice(0, 4);
  const overflow = external.slice(Math.max(0, 4 - actions.length));

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const more = moreRef.current;
      if (more?.open && event.target instanceof Node && !more.contains(event.target)) more.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  useEffect(() => { if (moreRef.current) moreRef.current.open = false; }, [props.profileName]);

  return <div className="catalogue-profile-links">
    <PlatformGrid {...props} links={visible} />
    {overflow.length > 0 && <details ref={moreRef} className="catalogue-profile-links-more" onKeyDown={event => {
      if (event.key !== 'Escape' || !moreRef.current?.open) return;
      event.preventDefault();
      event.stopPropagation();
      moreRef.current.open = false;
      moreRef.current.querySelector('summary')?.focus();
    }}>
      <summary aria-label="More profile links" title="More profile links"><ChevronDownIcon aria-hidden="true" size={22} /></summary>
      <div className="catalogue-profile-links-popup" onClick={event => {
        if ((event.target as Element).closest('a') && moreRef.current) moreRef.current.open = false;
      }}><PlatformGrid {...props} links={overflow} /></div>
    </details>}
  </div>;
}
