import { detectAsset, mediaKindFor } from './assetTypes';
import type { AssetFamily, AssetPreviewCapability } from '../../types/publishing';
import type { ProjectFileRole, ProjectPresentationAsset, ProjectPresentationMode, ProjectPresentationPlan, ProjectPresentationType } from '../../types/projectPresentation';

export const PROJECT_PRESENTATION_TYPES: Record<ProjectPresentationType, { label: string; description: string; modes: readonly ProjectPresentationMode[] }> = {
  images: { label: 'Image project', description: 'One image or an ordered gallery.', modes: ['image', 'gallery'] },
  reader: { label: 'Document reader', description: 'PDFs and images in one reading sequence.', modes: ['reader'] },
  audio: { label: 'Audio project', description: 'A track or collection with optional still or animated artwork.', modes: ['audio-only', 'audio-artwork', 'audio-animated', 'audio-collection'] },
  video: { label: 'Video project', description: 'One video with its own sound or an uploaded soundtrack.', modes: ['video', 'video-soundtrack'] },
  model: { label: '3D project', description: 'One model assembled with its uploaded resources.', modes: ['model'] },
  package: { label: 'Project package', description: 'An overview and downloadable original files.', modes: ['package'] },
  'case-study': { label: 'Case study', description: 'Images, video, audio and documents arranged into one story.', modes: ['case-study'] },
};

export const PROJECT_PRESENTATION_MODES: Record<ProjectPresentationMode, string> = {
  image: 'Single image', gallery: 'Image gallery', reader: 'Document reader',
  'audio-only': 'Audio only', 'audio-artwork': 'Audio with artwork', 'audio-animated': 'Audio with animated artwork', 'audio-collection': 'Audio collection',
  video: 'Original video sound', 'video-soundtrack': 'Video with uploaded soundtrack', model: '3D viewer', package: 'Project package', 'case-study': 'Case study',
};

export const PROJECT_FILE_ROLE_LABELS: Record<ProjectFileRole, string> = {
  unassigned: 'Needs a role', audio: 'Main audio track', track: 'Collection track', artwork: 'Still artwork', visual: 'Animated artwork',
  video: 'Main video', soundtrack: 'Replacement soundtrack', poster: 'Video poster', image: 'Gallery image', page: 'Reader content',
  model: 'Main model', dependency: 'Model resource', preview: 'Project preview', source: 'Original project file', section: 'Case-study section', support: 'Supporting file',
};

type Assets = readonly ProjectPresentationAsset[];
type PreviewKind = 'image' | 'pdf' | 'audio' | 'video' | 'model' | 'source';
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (value: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(value, key);

/** Uses the existing file registry; a converted/source upload is not a preview. */
export function projectPresentationAssetKind(asset: ProjectPresentationAsset): PreviewKind {
  const detected = detectAsset({ name: asset.fileName ?? '', type: asset.mimeType ?? '' });
  const family = (asset.family ?? detected.family) as AssetFamily;
  const capability = (asset.capability ?? detected.capability) as AssetPreviewCapability;
  const kind = asset.kind ?? mediaKindFor(family, capability);
  if (kind === 'video') return 'video'; // Codec support is checked by the actual player.
  if (capability !== 'native') return 'source';
  if (kind === 'image') return 'image';
  if (kind === 'audio') return 'audio';
  if (kind === 'document' && (/\.pdf$/i.test(asset.fileName ?? '') || asset.mimeType?.toLowerCase() === 'application/pdf')) return 'pdf';
  if (kind === 'model3d' && /\.(glb|gltf)$/i.test(asset.fileName ?? '')) return 'model';
  return 'source';
}

export function readPresentationPlan(value: unknown): ProjectPresentationPlan | null {
  if (!isObject(value) || value.version !== 1 || typeof value.type !== 'string' || !hasOwn(PROJECT_PRESENTATION_TYPES, value.type)) return null;
  const type = value.type as ProjectPresentationType;
  if (typeof value.mode !== 'string' || !PROJECT_PRESENTATION_TYPES[type].modes.includes(value.mode as ProjectPresentationMode)) return null;
  if (['loopArtwork', 'artworkConfirmed', 'soundtrackConfirmed', 'modelResourcesConfirmed'].some(key => typeof value[key] !== 'boolean')) return null;
  if (typeof value.soundtrackStartSeconds !== 'number' || !Number.isFinite(value.soundtrackStartSeconds) || value.soundtrackStartSeconds < 0) return null;
  return {
    version: 1, type, mode: value.mode as ProjectPresentationMode,
    loopArtwork: value.loopArtwork as boolean,
    soundtrackStartSeconds: value.soundtrackStartSeconds,
    artworkConfirmed: value.artworkConfirmed as boolean,
    soundtrackConfirmed: value.soundtrackConfirmed as boolean,
    modelResourcesConfirmed: value.modelResourcesConfirmed as boolean,
  };
}

export function readProjectFileRole(value: unknown): ProjectFileRole | null {
  return typeof value === 'string' && hasOwn(PROJECT_FILE_ROLE_LABELS, value) ? value as ProjectFileRole : null;
}

/** Resource names stay relative and cannot introduce remote or parent loads. */
export function normalizeProjectResourcePath(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > 1024) return null;
  let path: string;
  try { path = decodeURIComponent(value).replace(/\\/g, '/'); } catch { return null; }
  if (!path || path.startsWith('/') || /[:?#]/.test(path) || Array.from(path).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  const segments = path.split('/').filter(part => part !== '.' && part !== '');
  if (!segments.length || segments.some(part => part === '..')) return null;
  return segments.join('/');
}

/** Read GLTF references from bytes before writing them into this metadata. */
export function readModelResourceUris(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 105) return null;
  const normalized = value.map(normalizeProjectResourcePath);
  if (normalized.some(path => path === null)) return null;
  // Keep the URI spelling from the model. The loader will request that exact
  // spelling (including percent escapes); normalization is for matching only.
  return [...new Set(value as string[])];
}

export function createPresentationPlan(type: ProjectPresentationType, assets: Assets): ProjectPresentationPlan {
  const kinds = assets.map(projectPresentationAssetKind);
  let mode = PROJECT_PRESENTATION_TYPES[type].modes[0];
  if (type === 'images') mode = kinds.filter(kind => kind === 'image').length > 1 ? 'gallery' : 'image';
  if (type === 'audio') mode = kinds.filter(kind => kind === 'audio').length > 1 ? 'audio-collection' : kinds.includes('video') ? 'audio-animated' : kinds.includes('image') ? 'audio-artwork' : 'audio-only';
  if (type === 'video') mode = kinds.includes('audio') ? 'video-soundtrack' : 'video';
  return { version: 1, type, mode, loopArtwork: true, soundtrackStartSeconds: 0, artworkConfirmed: false, soundtrackConfirmed: false, modelResourcesConfirmed: false };
}

export function suggestedPresentationType(assets: Assets): ProjectPresentationType {
  const kinds = assets.map(projectPresentationAssetKind);
  if (kinds.includes('model')) return 'model';
  if (kinds.includes('audio') && !kinds.includes('pdf')) return 'audio';
  if (kinds.includes('video') && !kinds.includes('pdf') && !kinds.includes('audio')) return 'video';
  if (kinds.includes('pdf') && kinds.every(kind => ['pdf', 'image', 'source'].includes(kind))) return 'reader';
  if (kinds.includes('image') && kinds.every(kind => ['image', 'source'].includes(kind))) return 'images';
  if (kinds.some(kind => kind !== 'source')) return 'case-study';
  return 'package';
}

export function allowedFileRoles(asset: ProjectPresentationAsset, plan: ProjectPresentationPlan): ProjectFileRole[] {
  const kind = projectPresentationAssetKind(asset), roles: ProjectFileRole[] = ['unassigned'];
  switch (plan.mode) {
    case 'image': case 'gallery': if (kind === 'image') roles.push('image'); break;
    case 'reader': if (kind === 'image' || kind === 'pdf') roles.push('page'); break;
    case 'audio-only': case 'audio-artwork': case 'audio-animated':
      if (kind === 'audio') roles.push('audio');
      if (plan.mode === 'audio-artwork' && kind === 'image') roles.push('artwork');
      if (plan.mode === 'audio-animated' && kind === 'video') roles.push('visual');
      break;
    case 'audio-collection':
      if (kind === 'audio') roles.push('track');
      if (kind === 'image') roles.push('artwork');
      if (kind === 'video') roles.push('visual');
      break;
    case 'video': case 'video-soundtrack':
      if (kind === 'video') roles.push('video');
      if (kind === 'image') roles.push('poster');
      if (plan.mode === 'video-soundtrack' && kind === 'audio') roles.push('soundtrack');
      break;
    case 'model':
      if (kind === 'model') roles.push('model');
      if (kind === 'image' || kind === 'source') roles.push('dependency');
      break;
    case 'package':
      if (kind === 'image' || kind === 'pdf') roles.push('preview');
      roles.push('source');
      break;
    case 'case-study': if (['image', 'pdf', 'video', 'audio'].includes(kind)) roles.push('section'); break;
  }
  roles.push('support');
  return roles;
}

function requiredResourcePaths(model: ProjectPresentationAsset): string[] | null {
  const uris = readModelResourceUris(model.metadata?.modelResourceUris);
  if (!uris) return null;
  const path = normalizeProjectResourcePath(model.metadata?.relativePath ?? model.fileName);
  const directory = path?.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
  const paths = uris.map(uri => normalizeProjectResourcePath(directory + uri));
  return paths.every((path): path is string => path !== null) ? paths : null;
}

export function suggestPresentationRoles(plan: ProjectPresentationPlan, assets: Assets): Record<string, ProjectFileRole> {
  const roles: Record<string, ProjectFileRole> = {};
  const taken = new Set<ProjectFileRole>();
  const model = assets.find(asset => projectPresentationAssetKind(asset) === 'model');
  const required = model ? requiredResourcePaths(model) : [];
  const repeatable = new Set<ProjectFileRole>(['image', 'page', 'track', 'section', 'source', 'dependency']);
  for (const asset of assets) {
    const available = allowedFileRoles(asset, plan).filter(role => role !== 'unassigned' && role !== 'support');
    let role: ProjectFileRole = available.find(candidate => repeatable.has(candidate) || !taken.has(candidate)) ?? 'support';
    if (plan.mode === 'image' && role === 'image' && taken.has('image')) role = 'support';
    if (plan.mode === 'model' && role === 'dependency') {
      const path = normalizeProjectResourcePath(asset.metadata?.relativePath ?? asset.fileName);
      if (!path || !required?.includes(path)) role = 'support';
    }
    // A readable package preview is separate from its downloadable originals.
    if (plan.mode === 'package' && role === 'preview' && taken.has('preview')) role = 'source';
    roles[asset.id] = role;
    taken.add(role);
  }
  return roles;
}

export function suggestedFileRole(asset: ProjectPresentationAsset, plan: ProjectPresentationPlan, allAssets: Assets): ProjectFileRole {
  return suggestPresentationRoles(plan, allAssets)[asset.id] ?? 'support';
}

export function validateProjectPresentation(plan: ProjectPresentationPlan | null | undefined, assets: Assets): string[] {
  const parsed = readPresentationPlan(plan);
  if (!parsed) return ['Choose a project type.'];
  const issues: string[] = [];
  if (!assets.length) issues.push('Add at least one file.');
  if (new Set(assets.map(asset => asset.id)).size !== assets.length) issues.push('Each uploaded file needs its own identity.');
  const byRole = (role: ProjectFileRole) => assets.filter(asset => asset.metadata?.projectRole === role);
  if (assets.some(asset => !readProjectFileRole(asset.metadata?.projectRole) || asset.metadata?.projectRole === 'unassigned')) issues.push('Assign a role to every file.');
  if (assets.some(asset => { const role = readProjectFileRole(asset.metadata?.projectRole); return role && !allowedFileRoles(asset, parsed).includes(role); })) issues.push('Some file roles do not match the project type or available preview.');
  const exactly = (role: ProjectFileRole, label: string) => { if (byRole(role).length !== 1) issues.push(`Choose one ${label}.`); };
  const atLeast = (role: ProjectFileRole, label: string) => { if (!byRole(role).length) issues.push(`Choose at least one ${label}.`); };
  switch (parsed.mode) {
    case 'image': exactly('image', 'main image'); break;
    case 'gallery': atLeast('image', 'gallery image'); break;
    case 'reader': atLeast('page', 'PDF or image for the reader'); break;
    case 'audio-only': case 'audio-artwork': case 'audio-animated': exactly('audio', 'main audio track'); break;
    case 'audio-collection': atLeast('track', 'collection track'); break;
    case 'video': case 'video-soundtrack': exactly('video', 'main video'); break;
    case 'model': exactly('model', 'main GLB or GLTF model'); break;
    // A preview is itself an original file, available in the package downloads.
    case 'package': break;
    case 'case-study': atLeast('section', 'viewable case-study section'); break;
  }
  if (parsed.mode === 'audio-artwork') exactly('artwork', 'still artwork image');
  if (parsed.mode === 'audio-animated') exactly('visual', 'animated artwork video');
  if (byRole('artwork').length + byRole('visual').length > 1) issues.push('Choose one artwork source for the audio player.');
  if (byRole('visual').length && !parsed.artworkConfirmed) issues.push('Confirm that the video is muted artwork and the audio supplies sound and duration.');
  if (byRole('poster').length > 1) issues.push('Choose one video poster.');
  if (byRole('preview').length > 1) issues.push('Choose one project preview.');
  if (parsed.mode === 'video-soundtrack') {
    exactly('soundtrack', 'replacement soundtrack');
    if (!parsed.soundtrackConfirmed) issues.push('Confirm the replacement soundtrack segment.');
    const video = byRole('video')[0], audio = byRole('soundtrack')[0];
    if (video && audio) {
      const videoDuration = video.metadata?.durationSeconds, audioDuration = audio.metadata?.durationSeconds;
      if (typeof videoDuration !== 'number' || !Number.isFinite(videoDuration) || videoDuration <= 0 || typeof audioDuration !== 'number' || !Number.isFinite(audioDuration) || audioDuration <= 0) issues.push('The video or audio duration could not be read. Choose a browser-playable file or keep the original video sound.');
      else if (parsed.soundtrackStartSeconds + videoDuration > audioDuration + .05) issues.push('The selected soundtrack segment is shorter than the video. Choose an earlier start or another audio file.');
    }
  }
  if (parsed.mode === 'model') {
    if (!parsed.modelResourcesConfirmed) issues.push('Review and confirm the model resources.');
    const model = byRole('model')[0];
    if (model) {
      const required = requiredResourcePaths(model);
      if (!required) issues.push('Read the model resource references before continuing.');
      else for (const path of required) {
        const matches = byRole('dependency').filter(asset => normalizeProjectResourcePath(asset.metadata?.relativePath ?? asset.fileName) === path);
        if (matches.length !== 1) issues.push(matches.length ? `Resolve the ambiguous model resource: ${path}.` : `Add and assign the required model resource: ${path}.`);
      }
      if (byRole('dependency').some(asset => !normalizeProjectResourcePath(asset.metadata?.relativePath ?? asset.fileName))) issues.push('Give every model resource a safe relative path.');
    }
  }
  return [...new Set(issues)];
}

/** Invalid/missing envelopes retain the existing project presentation. */
export function readProjectPresentation(assets: Assets): ProjectPresentationPlan | null {
  if (!assets.length) return null;
  const plan = readPresentationPlan(assets[0].metadata?.projectPresentation);
  if (!plan) return null;
  const signature = JSON.stringify(plan);
  if (assets.some(asset => JSON.stringify(readPresentationPlan(asset.metadata?.projectPresentation)) !== signature)) return null;
  return validateProjectPresentation(plan, assets).length ? null : plan;
}

/** Stamping does not change IDs, role choices, order, cover or original paths. */
export function applyProjectPresentation<T extends ProjectPresentationAsset>(plan: ProjectPresentationPlan, assets: readonly T[]): T[] {
  const parsed = readPresentationPlan(plan);
  if (!parsed) throw new Error('Choose a valid project presentation.');
  return assets.map(asset => ({ ...asset, metadata: { ...asset.metadata, projectPresentation: { ...parsed } } }));
}
