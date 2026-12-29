import React from 'react';
import { MOBILE_SPLASH_HEIGHT, MOBILE_SPLASH_MEDIA, MOBILE_SPLASH_WIDTH } from './mobileSplashMedia';
import { MOBILE_STARTUP_POSTER, MOBILE_STARTUP_POSTER_HEIGHT, MOBILE_STARTUP_POSTER_WIDTH } from './mobileStartupPoster';

/** Hold the first artwork frame without starting an intro before Auth is ready. */
export function StartupArtwork({ presentation, personOnly = false }: { presentation: 'mobile' | 'web'; personOnly?: boolean }) {
  const common = personOnly;
  return <div data-presentation={presentation} data-mobile-startup-pending={common && presentation === 'mobile' ? '' : undefined}
    data-web-startup-pending={common && presentation === 'web' ? '' : undefined}
    className="portalink-startup-wait portalink-startup-poster" role="status" aria-label="Portalink is loading" style={common ? { zIndex: 1000 } : undefined}>
    <div className="portalink-startup-artwork" aria-hidden="true">
      {(['light', 'dark'] as const).map(theme => common
        ? <img key={theme} data-mobile-startup-theme={theme} src={MOBILE_STARTUP_POSTER[theme]}
            alt="" width={MOBILE_STARTUP_POSTER_WIDTH} height={MOBILE_STARTUP_POSTER_HEIGHT} decoding="sync" />
        : <img key={theme} data-startup-theme={theme} src={MOBILE_SPLASH_MEDIA[theme].poster}
            alt="" width={MOBILE_SPLASH_WIDTH} height={MOBILE_SPLASH_HEIGHT} decoding="sync" />)}
    </div>
  </div>;
}
