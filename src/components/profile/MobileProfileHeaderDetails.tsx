import React, { useLayoutEffect, useRef } from 'react';
import { usePresentation } from '../../presentation/usePresentation';
import './mobile-profile-header.css';

import { observeMobileProfileHeader } from './observeMobileProfileHeader';

export function MobileProfileHeaderDetails({ active = true, scope, children }: { active?: boolean; scope: string; children: React.ReactNode }) {
  const isMobile = usePresentation() === 'mobile';
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (isMobile && active && ref.current) return observeMobileProfileHeader(ref.current);
  }, [isMobile, active, scope]);
  if (!isMobile) return <>{children}</>;
  return <div ref={ref} data-mobile-profile-details=""><div data-mobile-profile-details-content="">{children}</div></div>;
}
