import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { PANEL_LAYOUT_RESET_EVENT } from '../../utils/panelLayoutDefaults';
import { useDesktopProjectPanels, type DesktopProjectPanel } from './useDesktopProjectPanels';

export type PublicProjectPanels = {
  enabled: boolean; overlay: boolean; sidebarCollapsed: boolean; sidebarOpen: boolean; indexOpen: boolean; detailsOpen: boolean;
  activePanel: DesktopProjectPanel | null; onPanelChange: (panel: DesktopProjectPanel | null) => void;
  onSidebarToggle: () => void; onSidebarCollapsedChange: (collapsed: boolean) => void;
  onIndexChange: (open: boolean) => void; onDetailsChange: (open: boolean) => void;
};
const PublicProjectPanelsContext = createContext<PublicProjectPanels | null>(null);

/** One public visit owns panel preferences; narrow layouts share one overlay. */
export function PublicProjectPanelsProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const { pathname } = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [indexOpen, setIndexOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const panels = useDesktopProjectPanels(enabled, pathname, sidebarCollapsed, setSidebarCollapsed, true);
  const onPanelChange = panels.onPanelChange;
  useEffect(() => {
    const reset = () => { setSidebarCollapsed(false); setIndexOpen(true); setDetailsOpen(false); onPanelChange(null); };
    window.addEventListener(PANEL_LAYOUT_RESET_EVENT, reset);
    return () => window.removeEventListener(PANEL_LAYOUT_RESET_EVENT, reset);
  }, [onPanelChange]);
  const change = (panel: 'index' | 'response', open: boolean) => {
    if (panels.overlay) {
      if (open) panels.onPanelChange(panel);
      else if (panels.activePanel === panel) panels.onPanelChange(null);
    } else if (panel === 'index') setIndexOpen(open);
    else setDetailsOpen(open);
  };
  return <PublicProjectPanelsContext.Provider value={{ enabled, overlay: panels.overlay,
    sidebarCollapsed, sidebarOpen: panels.sidebarOpen,
    indexOpen: panels.overlay ? panels.activePanel === 'index' : indexOpen,
    detailsOpen: panels.overlay ? panels.activePanel === 'response' : detailsOpen,
    activePanel: panels.activePanel, onPanelChange: panels.onPanelChange,
    onSidebarToggle: panels.onSidebarToggle, onSidebarCollapsedChange: setSidebarCollapsed,
    onIndexChange: open => change('index', open), onDetailsChange: open => change('response', open),
  }}>{children}</PublicProjectPanelsContext.Provider>;
}
export const usePublicProjectPanels = () => useContext(PublicProjectPanelsContext);
