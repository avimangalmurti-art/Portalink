import { useCompactNavigation } from '../../hooks/useCompactNavigation';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useModalFocus } from '../../hooks/useModalFocus';
import { usePublicProjectPanels } from './PublicProjectPanels';
import { BlendIcon, ContrastIcon, ChevronLeftIcon, ChevronRightIcon, LayoutGridIcon, ListIcon, MoonIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, SettingsIcon, SunIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getCategoryIcon } from './categoryIcons';
import { CatalogueRowName } from './PreviewCreatorName';
import { CreatorAvatar } from './CreatorAvatar';
import { InterfaceIcon, type InterfaceIconSource } from '../ui/InterfaceIcon';
import { Button } from '../ui/Button';
import { ProjectPanelButton } from '../media/DesktopProjectPageBar';
import type { Profile } from '../../types/domain';
import type { AppearanceTheme } from '../../utils/appearancePreferences';
import { buildPath } from '../../app/routes';
import { useResizablePanelWidth } from '../ui/ResizablePanelHandle';
import { panelLayoutDefaults, PANEL_LAYOUT_RESET_EVENT } from '../../utils/panelLayoutDefaults';
import { usePresentation } from '../../presentation/usePresentation';
import { useMobilePortalScrollFade } from '../../presentation/mobile/useMobilePortalScrollFade';
import { PublicProfileDrawer } from '../../visitor/mobile/PublicProfileDrawer';
import { portalChildren, portalRootId } from '../../features/profile/portalHierarchy';
import './shared-profile-appearance.css';

type SidebarAppearanceControls = {
  highContrast: boolean;
  reduceTranslucency: boolean;
  onHighContrastChange: (value: boolean) => void;
  onReduceTranslucencyChange: (value: boolean) => void;
};

/** Icon presentation only; the public appearance controller owns every setting. */
function FooterIconButton({ label, tooltip = label, icon, control, pressed, onClick }: {
  label: string;
  tooltip?: string;
  icon: InterfaceIconSource;
  control: 'settings' | 'theme' | 'high-contrast' | 'translucency';
  pressed?: boolean;
  onClick: () => void;
}) {
  const tooltipId = useId();
  const [tip, setTip] = useState({ hovered: false, focused: false, dismissed: false });
  const visible = (tip.hovered || tip.focused) && !tip.dismissed;
  return <div className="shared-catalogue-footer-slot" data-footer-control={control}
    onPointerEnter={() => setTip(current => ({ ...current, hovered: true, dismissed: false }))}
    onPointerLeave={() => setTip(current => ({ ...current, hovered: false }))}>
    <Button variant="ghost" aria-label={label} aria-pressed={pressed} aria-describedby={visible ? tooltipId : undefined}
      data-system-color="" data-ui-shape="icon" className="sidebar-primary-control shared-catalogue-footer-button" onClick={onClick}
      onFocus={() => setTip(current => ({ ...current, focused: true, dismissed: false }))}
      onBlur={() => setTip(current => ({ ...current, focused: false }))}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !visible) return;
        event.preventDefault(); event.stopPropagation();
        setTip(current => ({ ...current, dismissed: true }));
      }}>
      <InterfaceIcon icon={icon} size="md" weight="medium" />
    </Button>
    <span id={tooltipId} role="tooltip" hidden={!visible} className="shared-catalogue-footer-tooltip">{tooltip}</span>
  </div>;
}

type SharedProfileSidebarProps = {
  profile: Profile;
  mobileNavigationEnabled?: boolean;
  mobileNavigationRequest?: object;
  useMobileHeaderOpener?: boolean;
  activeCategoryId: string | null;
  theme: AppearanceTheme;
  desktopNavigationStyle?: React.CSSProperties;
  appearanceControls?: SidebarAppearanceControls;
  /** Align public project navigation with the desktop viewer's header. */
  projectViewer?: boolean;
  onThemeChange: (theme: AppearanceTheme) => void;
  onOpenCategory: (categoryId: string) => void;
  onSettingsOpen: () => void;
};

/**
 * The shell used by a shared profile URL. It deliberately contains only the
 * catalogue and public Portal navigation: no account, messaging,
 * network, publishing, following, or platform-discovery controls. Visitors can
 * sign in or create a Portalink account in Settings.
 */
export function SharedProfileSidebar({
  profile,
  mobileNavigationEnabled = true,
  mobileNavigationRequest,
  useMobileHeaderOpener,
  activeCategoryId,
  theme,
  desktopNavigationStyle,
  appearanceControls,
  projectViewer = false,
  onThemeChange,
  onOpenCategory,
  onSettingsOpen
}: SharedProfileSidebarProps) {
  const isMobile = usePresentation() === 'mobile';
  const panels = usePublicProjectPanels();
  const coordinatedProject = Boolean(panels?.enabled);
  const isProjectViewer = coordinatedProject || projectViewer && !isMobile;
  const desktopProjectViewer = !isMobile && isProjectViewer;
  const catalogueHome = !isMobile && !isProjectViewer;
  const rootPortals = portalChildren(profile.categories);
  const activeRootId = portalRootId(profile.categories, activeCategoryId);
  const sharedSidebarWidth = useResizablePanelWidth({
    id: 'shared-profile-navigation-standard', defaultWidth: panelLayoutDefaults.navigation,
    minWidth: 180, maxWidth: 360, viewportReserve: 320,
  });
  // Coordinated public routes share the same browsing preference; standalone
  // callers retain their existing local preference and MOBILE catalogue drawer.
  const [localCollapsed, setLocalCollapsed] = useState(false);
  const preferredCollapsed = panels?.sidebarCollapsed ?? localCollapsed;
  const setCollapsed = panels?.onSidebarCollapsedChange ?? setLocalCollapsed;
  const [portalLayout, setPortalLayout] = useState<'list' | 'grid'>('list');
  const portalScrollRef = useMobilePortalScrollFade<HTMLElement>();
  const sidebarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const reset = () => setCollapsed(false);
    window.addEventListener(PANEL_LAYOUT_RESET_EVENT, reset);
    return () => window.removeEventListener(PANEL_LAYOUT_RESET_EVENT, reset);
  }, [setCollapsed]);
  const compactNavigation = useCompactNavigation(preferredCollapsed, setCollapsed);
  const isCollapsed = coordinatedProject ? !panels?.sidebarOpen : !isMobile && compactNavigation.collapsed;
  const overlayOpen = coordinatedProject && Boolean(panels?.overlay && panels.sidebarOpen);
  const dismissOverlay = useCallback(() => {
    if (panels?.overlay && panels.sidebarOpen) panels.onSidebarToggle();
  }, [panels]);
  useModalFocus(overlayOpen, sidebarRef, dismissOverlay, true);
  const expandedWidth = overlayOpen ? sharedSidebarWidth.preferredWidth ?? sharedSidebarWidth.width : sharedSidebarWidth.width;
  const sidebarStyle = { ...desktopNavigationStyle, width: isCollapsed ? '52px' : `${expandedWidth}px`,
    '--public-sidebar-width': `${expandedWidth}px` } as React.CSSProperties;
  const portalsHeading = `${profile.name}'s Portals`;
  const toggleLabel = isCollapsed ? 'Show sidebar' : 'Hide sidebar';
  const renderToggle = () => <button type="button" onClick={compactNavigation.toggle} aria-label={toggleLabel} title={toggleLabel}
    aria-expanded={!isCollapsed} aria-controls="shared-profile-portals" data-sidebar-toggle="" data-structural-toggle=""
    className="public-sidebar-toggle shape-compact flex shrink-0 items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
      <InterfaceIcon icon={isCollapsed ? PanelLeftOpenIcon : PanelLeftCloseIcon} size="md" weight="medium" />
    </button>;
  const closeNavigation = () => {
    if (overlayOpen) dismissOverlay();
    else compactNavigation.closeCompact();
  };
  const renderSidebar = () => <aside ref={sidebarRef} data-mobile-shared-sidebar={isMobile || undefined}
    data-public-project-sidebar={coordinatedProject ? '' : undefined} data-panel-overlay={overlayOpen ? '' : undefined}
    data-project-viewer-sidebar={isProjectViewer ? '' : undefined} data-resizable-panel="" data-collapsed={String(isCollapsed)}
    style={sidebarStyle} role={overlayOpen ? 'dialog' : undefined} aria-modal={overlayOpen || undefined}
    tabIndex={overlayOpen ? -1 : undefined} aria-label={`${profile.name} shared profile navigation`}
    className="shared-profile-sidebar sidebar-starfield relative flex h-full min-h-0 shrink-0 flex-col bg-transparent">
      <div data-shared-navigation-header="" data-project-viewer-sidebar-header={isProjectViewer ? '' : undefined}
        className="global-control-header public-sidebar-header shrink-0">
        <div data-shared-navigation-row="" className="public-sidebar-header-row flex h-full w-full min-w-0 items-center">
          {(!isCollapsed || coordinatedProject || desktopProjectViewer) && <Link onClick={closeNavigation} reloadDocument={catalogueHome} to={catalogueHome ? buildPath('home') : buildPath('sharedProfile', { profileId: profile.id })}
            data-shared-profile-home="" data-project-viewer-profile={isProjectViewer ? '' : undefined}
            data-shared-catalogue-home={catalogueHome ? '' : undefined}
            aria-label={catalogueHome ? 'Portalink home' : `View ${profile.name}'s profile`} title={isMobile || isCollapsed ? portalsHeading : undefined} aria-current={catalogueHome || activeCategoryId ? undefined : 'page'}
            className="public-sidebar-profile flex min-w-0 items-center bg-transparent text-left text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
            {(isMobile || isCollapsed) && <CreatorAvatar name={profile.name} avatar={profile.avatar} className="h-[34px] w-[34px]" />}
            {!isCollapsed && <span data-shared-portals-heading="" className="cdx-dense-label min-w-0 flex-1 truncate text-[14px] font-semibold">{catalogueHome ? 'Portalink' : desktopProjectViewer ? profile.name : portalsHeading}</span>}
          </Link>}
          {desktopProjectViewer ? !isCollapsed && <ProjectPanelButton panel="sidebar" open focusOnMove controls="shared-profile-portals"
            onClick={coordinatedProject && panels ? panels.onSidebarToggle : compactNavigation.toggle} /> : !coordinatedProject && renderToggle()}
        </div>
      </div>
      <nav id="shared-profile-portals" ref={portalScrollRef} aria-label={`${profile.name} portals`}
        className="public-sidebar-scroll sidebar-scroll-fade scrollbar-hidden is-at-top is-at-bottom min-h-0 flex-1 overflow-y-auto">
        <ul className="public-sidebar-portals sidebar-pill-group m-0 flex list-none flex-col p-0">
          {rootPortals.map(category => {
            const isActive = category.id === activeCategoryId, isActiveBranch = category.id === activeRootId;
            return <li key={category.id} className="side-panel-row group/row relative list-none">
              <button type="button" data-category-row="" onClick={() => { closeNavigation(); onOpenCategory(category.id); }}
                aria-label={category.label} title={isMobile || isCollapsed ? category.label : undefined} aria-current={isActive ? 'page' : undefined}
                className={`ps-list-btn sidebar-pill-row flex w-full items-center text-left text-[14px] transition-colors duration-[var(--m-base)] ease-[var(--m-enter)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)] ${isActiveBranch ? 'bg-[var(--surface-selected)] font-semibold text-[var(--accent-text)]' : 'font-medium text-[var(--text-primary)] hover:bg-[var(--surface-sunken)]'}`}>
                <span aria-hidden="true" data-icon-tile="" className="flex shrink-0 items-center justify-center">
                  <InterfaceIcon icon={getCategoryIcon(category.iconName)} size="md" weight="medium" />
                </span>
                {!isCollapsed && <CatalogueRowName name={category.label} showTooltip={isMobile} className="cdx-dense-label min-w-0 flex-1 truncate" />}
              </button>
            </li>;
          })}
        </ul>
      </nav>
      <div data-shared-account-footer="" className="public-sidebar-footer relative z-40 shrink-0 border-t border-[var(--hairline)]">
        <div data-shared-footer-controls="" className={`relative items-center ${isCollapsed ? 'flex flex-col' : 'grid grid-cols-4'}`}>
          <FooterIconButton control="settings" label="Open settings" tooltip="Settings" icon={SettingsIcon} onClick={() => { closeNavigation(); onSettingsOpen(); }} />
          <FooterIconButton control="theme" label={theme === 'dark' ? 'Switch shared Portalink to light mode' : 'Switch shared Portalink to dark mode'}
            tooltip={theme === 'dark' ? 'Light mode' : 'Dark mode'} icon={theme === 'dark' ? SunIcon : MoonIcon} onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')} />
          {!isCollapsed && appearanceControls && <>
            <FooterIconButton control="high-contrast" label="High Contrast" icon={ContrastIcon} pressed={appearanceControls.highContrast}
              onClick={() => appearanceControls.onHighContrastChange(!appearanceControls.highContrast)} />
            <FooterIconButton control="translucency" label="Translucency" icon={BlendIcon} pressed={!appearanceControls.reduceTranslucency}
              onClick={() => appearanceControls.onReduceTranslucencyChange(!appearanceControls.reduceTranslucency)} />
          </>}
        </div>
      </div>
    </aside>;
  if (coordinatedProject) return <>
    {overlayOpen && <div data-public-sidebar-slot="" aria-hidden="true" />}
    {overlayOpen && <button type="button" data-public-sidebar-backdrop="" aria-label="Close sidebar" tabIndex={-1} onClick={dismissOverlay} />}
    {renderSidebar()}
  </>;
  return isMobile ? <PublicProfileDrawer name={profile.name} enabled={mobileNavigationEnabled} openRequest={mobileNavigationRequest} hideFloatingOpener={useMobileHeaderOpener}>{close => <section className="mobile-portals-page shared-mobile-portals" data-portals-layout={portalLayout} aria-label={`${profile.name} portals`}>
    <header className="global-control-header shrink-0 gap-2 px-4">
      <button type="button" aria-label="Go back" className="mobile-portal-action mobile-profile-popup-back" onClick={close}><InterfaceIcon icon={ChevronLeftIcon} size="lg" mirroredInRtl /></button>
      <h1 className="min-w-0 flex-1 truncate text-[20px] font-semibold">Portals</h1>
      <div className="flex shrink-0 items-center">
        <button type="button" className="mobile-portal-action" aria-label={portalLayout === 'list' ? 'Show portals as cards' : 'Show portals as list'} onClick={() => setPortalLayout(value => value === 'list' ? 'grid' : 'list')}>
          <InterfaceIcon icon={portalLayout === 'list' ? LayoutGridIcon : ListIcon} size="lg" />
        </button>
      </div>
    </header>
    <nav ref={portalScrollRef} className="mobile-portals-scroll scrollbar-overlay sidebar-scroll-fade is-at-top is-at-bottom" aria-label={`${profile.name} public portals`}>
      <ul className="mobile-portals-list">
        {rootPortals.map(category => <li key={category.id} className="mobile-portal-item"><button type="button" data-category-row="" className="mobile-portal-row" aria-current={category.id === activeCategoryId ? 'page' : undefined} onClick={() => { close(); onOpenCategory(category.id); }}>
          <InterfaceIcon icon={getCategoryIcon(category.iconName)} size="lg" weight="medium" /><span className="mobile-portal-label">{category.label}</span><InterfaceIcon icon={ChevronRightIcon} size="sm" className="text-[var(--text-tertiary)]" />
        </button></li>)}
      </ul>
      {!rootPortals.length && <p className="p-4 text-[var(--text-secondary)]">No portals yet</p>}
    </nav>
  </section>}</PublicProfileDrawer> : renderSidebar();
}
