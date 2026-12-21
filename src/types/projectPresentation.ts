/** Creator intent is separate from detected file formats and catalogue covers. */
export type ProjectPresentationType = 'images' | 'reader' | 'audio' | 'video' | 'model' | 'package' | 'case-study';
export type ProjectPresentationMode = 'image' | 'gallery' | 'reader' | 'audio-only' | 'audio-artwork' | 'audio-animated' | 'audio-collection' | 'video' | 'video-soundtrack' | 'model' | 'package' | 'case-study';
export type ProjectFileRole = 'unassigned' | 'audio' | 'track' | 'artwork' | 'visual' | 'video' | 'soundtrack' | 'poster' | 'image' | 'page' | 'model' | 'dependency' | 'preview' | 'source' | 'section' | 'support';

/** Repeated on each attachment so publication is one existing atomic write. */
export type ProjectPresentationPlan = {
  version: 1;
  type: ProjectPresentationType;
  mode: ProjectPresentationMode;
  loopArtwork: boolean;
  soundtrackStartSeconds: number;
  artworkConfirmed: boolean;
  soundtrackConfirmed: boolean;
  modelResourcesConfirmed: boolean;
};

/** Minimal shape accepted for prepared files and persisted attachments alike. */
export type ProjectPresentationAsset = {
  id: string;
  family?: string;
  kind?: string;
  capability?: string;
  fileName?: string;
  displayName?: string;
  displayTitle?: string;
  mimeType?: string;
  extension?: string;
  order?: number;
  metadata?: {
    projectPresentation?: unknown;
    projectRole?: unknown;
    relativePath?: unknown;
    modelResourceUris?: unknown;
    durationSeconds?: number;
  };
};
