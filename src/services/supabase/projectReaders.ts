import type { ProjectService } from '../interfaces';
import type { ProjectDesign, ProjectView } from '../../types/domain';
import { ProjectMutationError } from '../../types/publishing';
import { ProfileServiceError } from '../../types/profile';
import { requireSupabase } from './client';
import { hydrateProjects, asDesign, throwProfileError, supabaseProfileReadService } from './contentReaders';
import type { ProfileRow, CategoryRow, ProjectRow, AttachmentRow } from './contentReaders';
import { readFeaturedPortals } from './projectPortalFeatures';
import { projectBelongsToPortal } from '../../features/projects/projectPortals';
import { assertProfileBlockReadCurrent, readBlockedProfileIds } from './profileBlockVisibility';

// The pre-migration Explore fallback can show artwork without fetching complete
// descriptions. Explicit columns also prevent a future description field from
// silently entering this preview-only read.
const PREVIEW_PROJECT_COLUMNS = 'id,profile_id,category_id,title,design,position,is_hidden,is_pinned,published_at,revision,cover_thumbnail,topic_keys,content_location,geographic_scope,geography_confidence,made_on,citation_permitted,made_in,field,story_answers,then_now_caption';

async function loadRequestedProjectViews(projectIds: string[], publicAudio = false, rejectBlocked = false, visibilityRead?: Promise<ReadonlySet<string>>, previewOnly = false): Promise<ProjectView[]> {
  const requestedIds = [...new Set(projectIds)];
  if (requestedIds.length === 0) return [];
  const client = requireSupabase();
  const [initialProjectResult, blocked] = await Promise.all([
    client.from('projects').select(previewOnly ? `${PREVIEW_PROJECT_COLUMNS},card_summary` : '*').in('id', requestedIds),
    publicAudio ? null : visibilityRead ?? readBlockedProfileIds(),
  ]);
  // Older schemas can still show cards; only the absent optional column permits
  // retrying the same description-free projection.
  const absentCardSummary = previewOnly && initialProjectResult.error
    && ['42703', 'PGRST204'].includes(initialProjectResult.error.code)
    && initialProjectResult.error.message.includes('card_summary');
  const projectResult = absentCardSummary
    ? await client.from('projects').select(PREVIEW_PROJECT_COLUMNS).in('id', requestedIds) : initialProjectResult;
  if (projectResult.error) throw new Error(projectResult.error.message);
  if (blocked) assertProfileBlockReadCurrent(blocked);
  const fetchedRows = ((projectResult.data ?? []) as unknown as ProjectRow[])
    .map(row => previewOnly ? { ...row, summary: '' } : row);
  if (rejectBlocked && fetchedRows.some(row => blocked?.has(row.profile_id))) {
    throw new ProfileServiceError('blocked', 'You blocked this creator. Unblock them in Messages → Blocked people to view their work.');
  }
  const projectRows = fetchedRows.filter(row => !blocked?.has(row.profile_id));
  if (projectRows.length === 0) return [];

  const profileIds = [...new Set(projectRows.map((row) => row.profile_id))];
  const categoryIds = [...new Set(projectRows.map((row) => row.category_id))];
  const [profileResult, categoryResult, attachmentResult] = await Promise.all([
    client.from('profiles').select('id,name,headline,avatar_url,location,is_private').in('id', profileIds),
    client.from('portfolio_categories').select('id,label,is_hidden').in('id', categoryIds),
    client.from('project_attachments').select('*').in('project_id', projectRows.map(row => row.id)).order('position'),
  ]);
  if (profileResult.error) throwProfileError(profileResult.error, 'Project creators could not be loaded.');
  if (categoryResult.error) throw new Error(categoryResult.error.message);
  if (attachmentResult.error) throw new Error(attachmentResult.error.message);

  const creatorRows = (profileResult.data ?? []) as unknown as Array<Pick<ProfileRow, 'id' | 'name' | 'headline' | 'avatar_url' | 'location' | 'is_private'>>;
  const categoryRows = (categoryResult.data ?? []) as unknown as Array<Pick<CategoryRow, 'id' | 'label' | 'is_hidden'>>;
  // Project RLS and category RLS are separate. A hidden category must not become
  // visible merely because its project id is known. Owners can read their own
  // hidden categories through the existing category policy.
  const readableCategories = new Set(categoryRows.map((row) => row.id));
  const readableCreators = new Set(creatorRows.map((row) => row.id));
  const readableProjects = projectRows.filter((row) => readableCategories.has(row.category_id) && readableCreators.has(row.profile_id));
  const readableIds = new Set(readableProjects.map((row) => row.id));
  const attachmentRows = ((attachmentResult.data ?? []) as unknown as AttachmentRow[]).filter((row) => readableIds.has(row.project_id));
  const projectsById = await hydrateProjects(readableProjects, categoryRows, attachmentRows, 'full', undefined, publicAudio);
  const creatorsById = new Map(creatorRows.map((row) => [row.id, {
    id: row.id,
    name: row.name,
    kind: row.headline,
    avatar: row.avatar_url,
    location: row.location,
    isPrivate: row.is_private,
  }]));
  const viewsById = new Map<string, ProjectView>();
  projectRows.forEach((row) => {
    const project = projectsById.get(row.id);
    const creator = creatorsById.get(row.profile_id);
    if (project && creator) viewsById.set(row.id, { project, creator });
  });
  if (blocked) assertProfileBlockReadCurrent(blocked);
  return projectIds.map((id) => viewsById.get(id)).filter((view): view is ProjectView => Boolean(view));
}

async function loadProjectView(projectId: string, publicAudio = false, previewOnly = false): Promise<ProjectView> {
  const visibilityRead = publicAudio ? undefined : readBlockedProfileIds();
  const [views, featured, blocked] = await Promise.all([
    loadRequestedProjectViews([projectId], publicAudio, true, visibilityRead, previewOnly), readFeaturedPortals([projectId]), visibilityRead,
  ]);
  if (blocked) assertProfileBlockReadCurrent(blocked);
  const view = views[0];
  if (!view) throw new ProjectMutationError('not_found', 'That project could not be found.');
  view.project.additionalPortalIds = featured.get(projectId)?.filter(id => id !== view.project.categoryId);
  return view;
}

async function loadProjectDesigns(projectIds: string[], publicRead = false, rejectBlocked = false): Promise<Record<string, ProjectDesign>> {
  if (projectIds.length === 0) return {};
  const [result, blocked] = await Promise.all([
    requireSupabase().from('projects').select('id,profile_id,category_id,design').in('id', [...new Set(projectIds)]),
    publicRead ? null : readBlockedProfileIds(),
  ]);
  if (result.error) throw new Error(result.error.message);
  if (blocked) assertProfileBlockReadCurrent(blocked);
  const fetched = (result.data ?? []) as unknown as Array<Pick<ProjectRow, 'id' | 'profile_id' | 'category_id' | 'design'>>;
  if (rejectBlocked && fetched.some(row => blocked?.has(row.profile_id))) {
    throw new ProfileServiceError('blocked', 'You blocked this creator. Unblock them in Messages → Blocked people to view their work.');
  }
  const rows = fetched.filter(row => !blocked?.has(row.profile_id));
  if (rows.length === 0) return {};
  const categories = await requireSupabase().from('portfolio_categories').select('id').in('id', [...new Set(rows.map(row => row.category_id))]);
  if (categories.error) throw new Error(categories.error.message);
  if (blocked) assertProfileBlockReadCurrent(blocked);
  const readableIds = new Set((categories.data ?? []).map(row => row.id));
  return Object.fromEntries(rows.filter(row => readableIds.has(row.category_id)).map(row => [row.id, asDesign(row.design) ?? { typefaceId: 'default' }]));
}

export const supabaseProjectReadService: Pick<ProjectService, 'getProject' | 'getProjectView' | 'getProjectPreviewView' | 'listProjectViews' | 'listProjects' | 'getProjectDesign' | 'listProjectDesigns'> = {
async getProject(projectId) {
    return (await this.getProjectView(projectId)).project;
  },

async getProjectView(projectId) {
    return loadProjectView(projectId);
  },

async getProjectPreviewView(projectId) {
    return loadProjectView(projectId, false, true);
  },

async listProjectViews(projectIds) {
    return loadRequestedProjectViews(projectIds);
  },

async listProjects(profileId, categoryId) {
    const projects = (await supabaseProfileReadService.getProfile(profileId)).projects;
    return categoryId ? projects.filter((project) => projectBelongsToPortal(project, categoryId)) : projects;
  },

async getProjectDesign(projectId) {
    const designs = await loadProjectDesigns([projectId], false, true);
    if (!designs[projectId]) throw new ProjectMutationError('not_found', 'That project could not be found.');
    return designs[projectId];
  },

async listProjectDesigns(projectIds) {
    return loadProjectDesigns(projectIds);
  }
};

/** Same project reads; public multipart audio does not depend on browser workers. */
export const supabasePublicProjectReadService: typeof supabaseProjectReadService = {
  ...supabaseProjectReadService,
  getProjectView: projectId => loadProjectView(projectId, true),
  getProjectPreviewView: projectId => loadProjectView(projectId, true, true),
  listProjectViews: projectIds => loadRequestedProjectViews(projectIds, true),
  listProjectDesigns: projectIds => loadProjectDesigns(projectIds, true),
  async getProjectDesign(projectId) {
    const designs = await loadProjectDesigns([projectId], true);
    if (!designs[projectId]) throw new ProjectMutationError('not_found', 'That project could not be found.');
    return designs[projectId];
  },
  async listProjects(profileId, categoryId) {
    const projects = (await supabaseProfileReadService.getSharedProfile(profileId)).projects;
    return categoryId ? projects.filter(project => projectBelongsToPortal(project, categoryId)) : projects;
  },
};

export { loadRequestedProjectViews };

/** A missing preview RPC must never fall back to downloading descriptions. */
export function loadRequestedProjectPreviewViews(projectIds: string[]): Promise<ProjectView[]> {
  return loadRequestedProjectViews(projectIds, false, false, undefined, true);
}
