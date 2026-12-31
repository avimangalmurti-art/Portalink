import { useCallback, useEffect, useState } from 'react';
import { usePresentation } from '../../presentation/usePresentation';

export type DesktopProjectPanel = 'sidebar' | 'index' | 'response';
export type DesktopProjectPanels = {
  overlay: boolean;
  activePanel: DesktopProjectPanel | null;
  onPanelChange: (panel: DesktopProjectPanel | null) => void;
  sidebarOpen: boolean;
  onSidebarToggle: () => void;
};

/** Available window space changes panel presentation, never the app's presentation boundary. */
export function useDesktopProjectPanels(enabled: boolean, scope: string, sidebarCollapsed: boolean,
  onSidebarCollapsedChange: (collapsed: boolean) => void, includeMobile = false): DesktopProjectPanels {
  const isWeb = usePresentation() === 'web';
  const [width, setWidth] = useState(() => document.documentElement.clientWidth);
  const [activePanel, setActivePanel] = useState<DesktopProjectPanel | null>(null);
  const overlay = enabled && (isWeb || includeMobile) && width <= 1100;
  useEffect(() => {
    const observer = new ResizeObserver(entries => {
      const next = entries[0]?.contentRect.width;
      if (next !== undefined) setWidth(next);
    });
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setActivePanel(null), [scope, overlay]);
  const onSidebarToggle = useCallback(() => {
    if (overlay) setActivePanel(current => current === 'sidebar' ? null : 'sidebar');
    else onSidebarCollapsedChange(!sidebarCollapsed);
  }, [overlay, sidebarCollapsed, onSidebarCollapsedChange]);
  return { overlay, activePanel, onPanelChange: setActivePanel,
    sidebarOpen: overlay ? activePanel === 'sidebar' : !sidebarCollapsed, onSidebarToggle };
}
