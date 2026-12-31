import React from 'react';
import { ListIcon, PanelLeftIcon, PanelRightIcon } from 'lucide-react';
import { ProjectPagesPerRowControl } from './ProjectPagesPerRowControl';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import { usePresentation } from '../../presentation/usePresentation';
import './desktop-project-workspace.css';

export type DesktopWorkspaceControls = {
  sidebarOpen: boolean;
  onSidebarToggle: () => void;
  projectsOpen: boolean;
  onProjectsToggle: () => void;
};

export function ProjectPanelButton({ panel, open, onClick, buttonRef, controls, disabled, focusOnMove = false }: {
  panel: 'sidebar' | 'projects' | 'details'; open: boolean; onClick: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement>; controls?: string; disabled?: boolean; focusOnMove?: boolean;
}) {
  const Icon = panel === 'projects' ? ListIcon : panel === 'sidebar' ? PanelLeftIcon : PanelRightIcon;
  const label = `${open ? 'Hide' : 'Show'} ${panel}`;
  const toggle = (event?: React.MouseEvent<HTMLButtonElement>) => {
    const trigger = event?.currentTarget;
    const focused = focusOnMove && trigger && document.activeElement === trigger;
    const shell = focused ? trigger.closest('[data-presentation]') : null;
    onClick();
    if (!shell || !focused) return;
    // Follow the same control when React moves it between the sidebar and bar.
    requestAnimationFrame(() => {
      if (trigger.isConnected && trigger.getClientRects().length) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== trigger && active.isConnected) return;
      const selector = panel === 'sidebar' ? '[data-workspace-sidebar-toggle]' : '[data-project-index-toggle]';
      const next = Array.from(shell.querySelectorAll<HTMLButtonElement>(selector))
        .find(button => !button.disabled && button.getClientRects().length);
      next?.focus({ preventScroll: true });
    });
  };
  return <button ref={buttonRef} type="button" className="project-workspace-panel-toggle" aria-expanded={open}
    aria-controls={controls} aria-label={label} title={label} onClick={toggle} disabled={disabled}
    data-workspace-sidebar-toggle={panel === 'sidebar' ? '' : undefined}
    data-project-index-toggle={panel === 'projects' ? '' : undefined}
    data-workspace-details-toggle={panel === 'details' ? '' : undefined}>
    <InterfaceIcon icon={Icon} weight="medium" mirroredInRtl={panel !== 'projects'} />
  </button>;
}

/** One desktop reading bar for resolved media and its pending project metadata. */
export function DesktopProjectPageBar({ title, counter, density, workspaceControls, creator, detailsControl, showTextTooltips = true }: {
  title: string;
  counter?: React.ReactNode;
  density?: Omit<React.ComponentProps<typeof ProjectPagesPerRowControl>, 'variant'>;
  workspaceControls?: DesktopWorkspaceControls;
  creator?: React.ReactNode;
  detailsControl?: React.ReactNode;
  showTextTooltips?: boolean;
}) {
  const isMobile = usePresentation() === 'mobile';
  const showSidebar = workspaceControls && (isMobile || !workspaceControls.sidebarOpen);
  const showProjects = workspaceControls && (isMobile || !workspaceControls.projectsOpen);
  return <header data-project-page-bar="" data-project-control-header="" data-project-workspace-header={workspaceControls ? '' : undefined} className="global-control-header flex shrink-0 items-center gap-4 px-5">
    {workspaceControls && (showSidebar || showProjects) && <div className="project-workspace-panel-controls" role="group" aria-label="Project panels">
      {showSidebar && <ProjectPanelButton panel="sidebar" open={workspaceControls.sidebarOpen} onClick={workspaceControls.onSidebarToggle} focusOnMove={!isMobile} />}
      {showProjects && <ProjectPanelButton panel="projects" open={workspaceControls.projectsOpen} onClick={workspaceControls.onProjectsToggle} focusOnMove={!isMobile} />}
    </div>}
    <h2 data-project-page-title="" title={showTextTooltips ? title : undefined} tabIndex={workspaceControls ? 0 : undefined} className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]">{title}</h2>
    <div data-project-page-controls="" className="flex shrink-0 items-center gap-5">
      {counter}
      {!workspaceControls && density && <ProjectPagesPerRowControl {...density} showTextTooltips={showTextTooltips} variant="header" />}
      {creator}
      {detailsControl}
    </div>
  </header>;
}
