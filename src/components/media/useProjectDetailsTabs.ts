import { useCallback, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';

export type ProjectDetailsTab = 'about' | 'comments';
export type ProjectDetailsTabState = {
  tab: ProjectDetailsTab;
  select: (tab: ProjectDetailsTab) => void;
  positions: MutableRefObject<Record<ProjectDetailsTab, number>>;
  handledPost?: MutableRefObject<number | null>;
};

/** A mounted project owns its tabs, including while its panel is closed. */
export function useProjectDetailsTabs(projectId: string, active = true): ProjectDetailsTabState {
  const [selection, setSelection] = useState<{ projectId: string; tab: ProjectDetailsTab }>(() => ({ projectId, tab: 'about' }));
  const scope = useRef(projectId);
  const positions = useRef<Record<ProjectDetailsTab, number>>({ about: 0, comments: 0 });
  const handledPost = useRef<number | null>(null);
  if (scope.current !== projectId) {
    scope.current = projectId;
    positions.current = { about: 0, comments: 0 };
    handledPost.current = null;
  }
  useLayoutEffect(() => {
    if (!active) positions.current = { about: 0, comments: 0 };
    setSelection(previous => active && previous.projectId === projectId ? previous : { projectId, tab: 'about' });
  }, [projectId, active]);
  const select = useCallback((tab: ProjectDetailsTab) => {
    if (active) setSelection({ projectId, tab });
  }, [projectId, active]);
  return { tab: active && selection.projectId === projectId ? selection.tab : 'about', select, positions, handledPost };
}
