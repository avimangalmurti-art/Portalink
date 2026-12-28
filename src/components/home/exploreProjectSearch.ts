import type { ProjectView } from '../../types/domain';

/** Search only the canonical, visibility-filtered records returned by the feed. */
export function matchesExploreProject(view: ProjectView, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = [view.project.title, view.project.summary, view.creator.name, ...(view.project.tags ?? [])]
    .filter(Boolean).join(' ').toLowerCase();
  return terms.every(term => text.includes(term));
}
