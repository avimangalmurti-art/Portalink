import './mobile/pull-dismiss-mobile.css';
import { UNSAFE_LocationContext, type Location, type NavigationType } from 'react-router-dom';
import { finishPullDismiss } from './mobile/pullDismissMotion';
import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useScreenTransition } from '../app/useScreenTransition';
import { MobileBackScope } from './mobile/MobileBackNavigation';
import {
  getMobileScreenNavigationMark,
  getServerMobileScreenNavigationMark,
  isMobileScreenNavigationFresh,
  subscribeMobileScreenNavigation
} from './mobile/backNavigationTransition';
import { usePresentation } from './usePresentation';

type RouteContext = { location: Location; navigationType: NavigationType };
type ScreenSnapshot = { mainClassName: string; ariaLabel: string; content: React.ReactNode; routeContext?: RouteContext };
type Navigation = RouteContext & { scope: string };

/** Coordinates route layers for desktop workspaces and the mobile navigation stack. */
export function AppScreenLayers({ screenKey, mobileProfileKey, webPortalScope, snapshot, reduceMotion, skipLayerTransition, mainContentRef, onScroll, navigation }: {
  screenKey: string;
  navigation?: Navigation;
  mobileProfileKey?: string;
  webPortalScope?: string;
  snapshot: ScreenSnapshot;
  reduceMotion: boolean;
  skipLayerTransition: boolean;
  mainContentRef: React.RefObject<HTMLElement>;
  onScroll: React.UIEventHandler<HTMLElement>;
}) {
  const presentation = usePresentation();
  useLayoutEffect(() => { if (typeof document === 'undefined') return; if (document.documentElement.dataset.mobilePullDismiss === 'committing') finishPullDismiss(); delete document.documentElement.dataset.mobileStackNavigation; }, [navigation?.location.key]);
  const navigationMark = useSyncExternalStore(subscribeMobileScreenNavigation, getMobileScreenNavigationMark, getServerMobileScreenNavigationMark);
  const identity = useRef({
    screenKey, mobileProfileKey, webPortalScope, presentation,
    entryKey: navigation?.location.key, scope: navigation?.scope,
    instantPortalSwitch: false,
    layerKey: presentation === 'mobile' && mobileProfileKey ? mobileProfileKey : screenKey,
  });
  if (identity.current.screenKey !== screenKey || identity.current.mobileProfileKey !== mobileProfileKey || identity.current.webPortalScope !== webPortalScope || identity.current.presentation !== presentation) {
    const resizeOnly = identity.current.presentation !== presentation && identity.current.screenKey === screenKey &&
      identity.current.entryKey === navigation?.location.key && identity.current.scope === navigation?.scope && identity.current.webPortalScope === webPortalScope;
    // A marked move keeps the leaving workspace mounted for one transition so the
    // two screens can travel together. Unmarked mobile navigation still retains
    // the layer, so an expired or absent mark falls back to existing behavior.
    const isDirectedNavigation = presentation === 'mobile' && !reduceMotion && !skipLayerTransition &&
      isMobileScreenNavigationFresh(navigationMark);
    const sameMobileProfile = !isDirectedNavigation && presentation === 'mobile' && mobileProfileKey && identity.current.mobileProfileKey === mobileProfileKey;
    const destinationKey = presentation === 'mobile' && mobileProfileKey ? mobileProfileKey : screenKey;
    // A retained mobile key may name an earlier WEB destination after resizing.
    const nextKey = destinationKey === identity.current.layerKey ? `${destinationKey}:next` : destinationKey;
    identity.current = {
      screenKey,
      mobileProfileKey,
      webPortalScope,
      presentation,
      entryKey: navigation?.location.key,
      scope: navigation?.scope,
      // Reset portal-local editors and filters, but show the new desktop portal immediately.
      instantPortalSwitch: presentation === 'web' && webPortalScope !== undefined && identity.current.webPortalScope === webPortalScope,
      layerKey: resizeOnly || sameMobileProfile ? identity.current.layerKey : nextKey,
    };
  }
  // Same-workspace history entries may change without allocating a layer.
  // Record them so only an unchanged entry/account can qualify as a resize.
  identity.current.entryKey = navigation?.location.key;
  identity.current.scope = navigation?.scope;
  // Resizing alone never replaces a mounted workspace or its unsaved state.
  const activeKey = identity.current.layerKey;
  const skipMotion = skipLayerTransition || (presentation === 'web' && identity.current.instantPortalSwitch);
  const layers = useScreenTransition(activeKey, { ...snapshot, routeContext: navigation }, reduceMotion, skipMotion, presentation === 'mobile' && navigation ? { entryKey: navigation.location.key, action: navigation.navigationType, scope: navigation.scope, reset: typeof document !== 'undefined' && document.documentElement.dataset.mobileStackNavigation === 'dock' } : undefined, navigation?.scope);
  return <>{layers.map(layer => <ScreenLayer key={layer.id} layer={layer} active={!layer.retained && layer.screenKey === activeKey} mobile={presentation === 'mobile'} navigation={navigation} mainContentRef={mainContentRef} onScroll={onScroll} />)}</>;
}

function ScreenLayer({ layer, active, mobile, navigation, mainContentRef, onScroll }: {
  layer: ReturnType<typeof useScreenTransition<ScreenSnapshot>>[number]; active: boolean; mobile: boolean; navigation?: Navigation;
  mainContentRef: React.RefObject<HTMLElement>; onScroll: React.UIEventHandler<HTMLElement>;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const saved = useRef<{ outside: Array<[HTMLElement, number, number]>; inside: Array<[HTMLElement, number, number]>; material: Array<[HTMLElement, string]> }>({ outside: [], inside: [], material: [] });
  const state = useRef({ active, underlay: layer.underlay }); state.current = { active, underlay: layer.underlay };
  useLayoutEffect(() => {
    if (!mobile) return;
    const capture = () => {
      const element = host.current;
      if (!element || !state.current.active) return;
      const outside = new Set<HTMLElement>();
      for (let parent = element.parentElement; parent; parent = parent.parentElement) outside.add(parent);
      if (document.scrollingElement) outside.add(document.scrollingElement as HTMLElement);
      saved.current = {
        outside: [...outside].map(node => [node, node.scrollTop, node.scrollLeft]),
        material: [...element.querySelectorAll<HTMLElement>('[data-mobile-header-underlap]')].map(node => [node, node.dataset.mobileHeaderUnderlap ?? 'false']),
        inside: [element, ...element.querySelectorAll<HTMLElement>('[class*="overflow"], [data-screen-scroll], .mobile-profile-wall, .feed-edge-fade, [data-mobile-scroll-end]')].map(node => [node, node.scrollTop, node.scrollLeft]),
      };
    };
    const reveal = () => {
      const element = host.current;
      if (!element || !state.current.underlay) return;
      for (const [node, top, left] of saved.current.inside) { node.scrollTop = top; node.scrollLeft = left; }
      for (const [node, value] of saved.current.material) node.dataset.mobileHeaderUnderlap = value;
      element.scrollTop = saved.current.outside.reduce((sum, [, top]) => sum + top, 0);
    };
    document.addEventListener('portalink-before-navigation', capture);
    window.addEventListener('popstate', capture);
    document.addEventListener('portalink-reveal-underlay', reveal);
    return () => { document.removeEventListener('portalink-before-navigation', capture); window.removeEventListener('popstate', capture); document.removeEventListener('portalink-reveal-underlay', reveal); };
  }, [mobile]);
  useLayoutEffect(() => {
    if (!mobile || !active || !layer.restored) return;
    // Restore DOM offsets before paint, not through an entrance animation or a refetch.
    finishPullDismiss();
    let frame = 0, attempts = 0, completeFrames = 0, stopped = false;
    const inputTypes = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      for (const type of inputTypes) window.removeEventListener(type, stop, true);
    };
    const restore = () => {
      if (stopped) return;
      if (!host.current?.isConnected) { stop(); return; }
      let complete = true;
      for (const [node, top, left] of [...saved.current.inside, ...saved.current.outside]) {
        if (!node.isConnected) continue;
        node.scrollTop = top; node.scrollLeft = left;
        if (Math.abs(node.scrollTop - top) >= 2 || Math.abs(node.scrollLeft - left) >= 2) complete = false;
      }
      completeFrames = complete ? completeFrames + 1 : 0;
      // A revealed grid needs its ResizeObserver measurement before the document
      // can hold the saved offset. Stop once it fits, or after a bounded wait.
      if (++attempts < 30 && completeFrames < 2) frame = requestAnimationFrame(restore);
      else stop();
    };
    for (const type of inputTypes) window.addEventListener(type, stop, { capture: true, passive: true });
    restore();
    return stop;
  }, [active, layer.restored, mobile]);
  const scope = <MobileBackScope active={active} enabled={false}>{layer.snapshot.content}</MobileBackScope>;
  const context = mobile || layer.retained ? layer.snapshot.routeContext : navigation;
  return <div ref={element => { host.current = element; if (element) element.inert = !active; }} className={`app-screen-layer ${layer.phase}`} aria-hidden={!active || undefined}
    data-mobile-screen-retained={layer.retained ? '' : undefined} data-mobile-screen-underlay={mobile && layer.underlay ? '' : undefined} data-mobile-back-underlay={mobile && active && layer.backUnderlay ? '' : undefined} data-mobile-screen-restored={mobile && active && layer.restored ? '' : undefined}>
    <main ref={active ? mainContentRef : undefined} tabIndex={-1} onScroll={active ? onScroll : undefined} className={layer.snapshot.mainClassName} aria-label={layer.snapshot.ariaLabel}>
      {context ? <UNSAFE_LocationContext.Provider value={context}>{scope}</UNSAFE_LocationContext.Provider> : scope}
    </main>
  </div>;
}
