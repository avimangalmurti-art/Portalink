import type { Project } from '../../types/domain';

/** Portal membership combines the project's current primary and extra placements. */
export function projectBelongsToPortal(
  project: Pick<Project, 'categoryId' | 'additionalPortalIds'>,
  portalId: string | null | undefined,
): boolean {
  return Boolean(portalId && (project.categoryId === portalId || project.additionalPortalIds?.includes(portalId)));
}
