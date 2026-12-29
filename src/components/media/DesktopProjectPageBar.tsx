import React from 'react';
import { ListIcon, PanelLeftIcon } from 'lucide-react';
import { ProjectPagesPerRowControl } from './ProjectPagesPerRowControl';
import { InterfaceIcon } from '../ui/InterfaceIcon';
import './desktop-project-workspace.css';

export type DesktopWorkspaceControls = {
  sidebarOpen: boolean;
  onSidebarToggle: () => void;
  projectsOpen: boolean;
  onProjectsToggle: () => void;
};

/** One desktop reading bar for resolved media and its pending project metadata. */
export function DesktopProjectPageBar({ title, counter, density, workspaceControls, creator, detailsControl }: {
  title: string;
  counter?: React.ReactNode;
  density?: Omit<React.ComponentProps<typeof ProjectPagesPerRowControl>, 'variant'>;
  workspaceControls?: DesktopWorkspaceControls;
  creator?: React.ReactNode;
  detailsControl?: React.ReactNode;
}) {
  return <header data-project-page-bar="" data-project-control-header="" data-project-workspace-header={workspaceControls ? '' : undefined} className="global-control-header flex shrink-0 items-center gap-4 px-5">
    {workspaceControls && <div className="project-workspace-panel-controls" role="group" aria-label="Project panels">
      <button type="button" data-workspace-sidebar-toggle="" className="project-workspace-panel-toggle" aria-expanded={workspaceControls.sidebarOpen}
        aria-label={workspaceControls.sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} title={workspaceControls.sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
        onClick={workspaceControls.onSidebarToggle}>
        <InterfaceIcon icon={PanelLeftIcon} weight="medium" mirroredInRtl />
      </button>
      <button type="button" data-project-index-toggle="" className="project-workspace-panel-toggle" aria-expanded={workspaceControls.projectsOpen}
        aria-label={workspaceControls.projectsOpen ? 'Hide projects' : 'Show projects'} title={workspaceControls.projectsOpen ? 'Hide projects' : 'Show projects'}
        onClick={workspaceControls.onProjectsToggle}>
        <InterfaceIcon icon={ListIcon} weight="medium" />
      </button>
    </div>}
    <h2 data-project-page-title="" title={title} tabIndex={workspaceControls ? 0 : undefined} className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]">{title}</h2>
    <div data-project-page-controls="" className="flex shrink-0 items-center gap-5">
      {counter}
      {!workspaceControls && density && <ProjectPagesPerRowControl {...density} variant="header" />}
      {creator}
      {detailsControl}
    </div>
  </header>;
}
