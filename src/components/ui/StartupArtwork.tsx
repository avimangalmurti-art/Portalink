import React from 'react';
import { MOBILE_SPLASH_HEIGHT, MOBILE_SPLASH_MEDIA, MOBILE_SPLASH_WIDTH } from './mobileSplashMedia';

/** Hold the first artwork frame without starting an intro before Auth is ready. */
export function StartupArtwork({ presentation }: { presentation: 'mobile' | 'web' }) {
  return <div data-presentation={presentation} className="portalink-startup-wait portalink-startup-poster" role="status" aria-label="Portalink is loading">
    <div className="portalink-startup-artwork" aria-hidden="true">
      {(['light', 'dark'] as const).map(theme => <img key={theme} data-startup-theme={theme} src={MOBILE_SPLASH_MEDIA[theme].poster}
        alt="" width={MOBILE_SPLASH_WIDTH} height={MOBILE_SPLASH_HEIGHT} decoding="sync" />)}
    </div>
  </div>;
}
