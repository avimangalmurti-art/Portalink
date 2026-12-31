import './header-material.css';
import { useMobileHeaderMaterial } from './mobile/useMobileHeaderMaterial';
import { InternalContentShareProvider } from '../features/sharing/InternalContentShare';
import '../components/media/mobile-project-popup.css';
import React from 'react';
import { MotionNavigation } from './motion/MotionNavigation';
import { useLocation } from 'react-router-dom';
import { PresentationContext, usePresentation } from './usePresentation';
import { useViewportPresentation } from './useViewportPresentation';
import { useMobileBrowserSurface } from './mobile/useMobileBrowserSurface';
import { useMobileViewportFrame } from './mobile/useMobileViewportFrame';
import { useAppZoomBoundary } from './useAppZoomBoundary';
import { useMobileSelectionBoundary } from './mobile/useMobileSelectionBoundary';
import { useProjectScrollActivity } from './mobile/useProjectScrollActivity';
import { PublicProjectPanelsProvider } from '../components/profile/PublicProjectPanels';
import '../components/profile/public-project-workspace.css';
import { MobileContextProvider } from './mobile/MobileContextActions';
import './web/web.css';
import './navigation.css';
import './controls.css';
import './sliders.css';
import './surfaces.css';
import './reduced-translucency.css';
import './mobile/shapes.css';
import './mobile/selection.css';
import './mobile/reader-scroll-controls.css';
import './mobile/project-page-wall.css';
import './mobile/project-back-swipe.css';

/** One presentation choice also covers the shell's appearance state. */
export function AppPresentationProvider({ children }: { children: React.ReactNode }) {
  const presentation = useViewportPresentation();
  return <PresentationContext.Provider value={presentation}><MotionNavigation>{children}</MotionNavigation></PresentationContext.Provider>;
}

/** Keep one host and stable children as the presentation changes. */
export function AppPresentation({ children, actionSheet, showFloatingActions = true, publicProjectViewer = false, ...props }: React.ComponentPropsWithoutRef<'div'> & { showFloatingActions?: boolean; publicProjectViewer?: boolean; actionSheet?: React.ComponentProps<typeof MobileContextProvider>['sheet'] }) {
  const presentation = usePresentation();
  const frameRef = useMobileBrowserSurface(presentation, props.style);
  useMobileViewportFrame(presentation, frameRef);
  const { pathname } = useLocation();
  useProjectScrollActivity(presentation === 'mobile', pathname, frameRef);
  useMobileHeaderMaterial(true, pathname, frameRef);
  useAppZoomBoundary();
  useMobileSelectionBoundary(presentation);
  return <div {...props} ref={frameRef} data-presentation={presentation} data-public-project-workspace={publicProjectViewer ? '' : undefined}><PublicProjectPanelsProvider enabled={publicProjectViewer}><InternalContentShareProvider><MobileContextProvider sheet={actionSheet} showFloatingButton={showFloatingActions}>{children}</MobileContextProvider></InternalContentShareProvider></PublicProjectPanelsProvider></div>;
}
