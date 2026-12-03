import React, { useLayoutEffect, useRef, useState } from 'react';
import { PortalinkSplashLoader } from './PortalinkSplashLoader';
import { MobileAboutSplash } from './MobileAboutSplash';

type Props = React.ComponentProps<typeof PortalinkSplashLoader> & { introPending?: boolean };

/** Keep one About destination mounted while its own opening finishes above it. */
export function MobileAboutOpening({ introPending = false, ...props }: Props) {
  const [destinationReady, setDestinationReady] = useState(false);
  const destination = useRef<HTMLDivElement>(null);
  const ready = Boolean(props.landing?.ready) && !props.hidden;
  const missingDestination = introPending && !props.landing;
  useLayoutEffect(() => { if (destination.current) destination.current.inert = introPending; }, [introPending]);
  useLayoutEffect(() => {
    setDestinationReady(false);
    if (!introPending || !ready) return;
    let active = true;
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => { if (active) setDestinationReady(true); });
    });
    return () => { active = false; window.cancelAnimationFrame(frame); };
  }, [introPending, ready]);

  return <>
    <div ref={destination} data-mobile-about-destination="" aria-hidden={introPending || undefined} style={{ display: 'contents' }}>
      <PortalinkSplashLoader {...props} hidden={props.hidden || missingDestination} stillOnly={props.stillOnly || missingDestination}
        onComplete={introPending ? undefined : props.onComplete}
        landing={props.landing ? { ...props.landing, suspendFocus: introPending || props.landing.suspendFocus } : undefined} />
    </div>
    {introPending && <MobileAboutSplash onComplete={() => props.onComplete?.()} hidden={props.hidden}
      loading={Boolean(props.loading) || Boolean(props.landing) && !destinationReady} />}
  </>;
}
