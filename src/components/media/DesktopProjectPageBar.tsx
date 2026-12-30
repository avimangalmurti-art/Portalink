import React from 'react';
import { ProjectPagesPerRowControl } from './ProjectPagesPerRowControl';

/** One desktop reading bar for resolved media and its pending project metadata. */
export function DesktopProjectPageBar({ title, counter, density, showTextTooltips = true }: {
  title: string;
  counter?: React.ReactNode;
  density?: Omit<React.ComponentProps<typeof ProjectPagesPerRowControl>, 'variant'>;
  showTextTooltips?: boolean;
}) {
  return <header data-project-page-bar="" data-project-control-header="" className="global-control-header flex shrink-0 items-center gap-4 px-5">
    <h2 data-project-page-title="" title={showTextTooltips ? title : undefined} className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]">{title}</h2>
    <div data-project-page-controls="" className="flex shrink-0 items-center gap-5">
      {counter}
      {density && <ProjectPagesPerRowControl {...density} showTextTooltips={showTextTooltips} variant="header" />}
    </div>
  </header>;
}
