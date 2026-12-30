import { useCallback, useEffect, useRef, useState } from 'react';
import type { PreparedBanner } from '../../types/profile';
import type { ImagePosition } from '../../types/imageCrop';
import { CENTER_IMAGE_POSITION, normalizeImagePosition } from '../../utils/imageCrop';
import { readImageDimensions } from '../../utils/imageMetadata';
import { isValidBannerPosition } from './bannerFraming';
import { BANNER_UNREADABLE, validateBannerFile } from './bannerValidation';

export type BannerCropDraft = {
  id: number;
  source: string | File;
  position: ImagePosition;
  sourceUrl?: string;
  savedPosition: ImagePosition;
  candidate?: PreparedBanner;
};
type BannerDraft = {
  scope: string;
  /** Omitted preserves the saved image; null explicitly removes it. */
  banner: PreparedBanner | null | undefined;
  /** Omitted preserves saved framing; null restores centered cover framing. */
  position: ImagePosition | null | undefined;
  sourceUrl: string | undefined;
  previewUrl: string | null;
  crop: BannerCropDraft | null;
  error: string | null;
  busy: boolean;
  preparing: boolean;
};
export type BannerSelection = Omit<BannerDraft, 'scope'> & {
  dirty: boolean;
  select: (file: File | null) => Promise<boolean>;
  reposition: (sourceUrl?: string | null, position?: ImagePosition | null) => boolean;
  applyCrop: (id: number, position: ImagePosition) => boolean;
  cancelCrop: (id: number) => void;
  cancelPending: () => void;
  remove: () => void;
  reset: () => void;
};
const emptyDraft = (scope: string): BannerDraft => ({
  scope, banner: undefined, position: undefined, sourceUrl: undefined,
  previewUrl: null, crop: null, error: null, busy: false, preparing: false,
});
const samePosition = (a: ImagePosition, b: ImagePosition) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;

/** Local crop transactions retain the original File. Only profile Save uploads it. */
export function useBannerSelection(profileId: string | null, isOpen: boolean): BannerSelection {
  const scope = JSON.stringify([profileId, isOpen]);
  const lifecycle = useRef({ scope, revision: 0, mounted: false });
  // Invalidate async work before the effect for a new profile/opening runs.
  if (lifecycle.current.scope !== scope) {
    lifecycle.current.scope = scope;
    lifecycle.current.revision += 1;
  }
  const ownedUrl = useRef<string | null>(null);
  const candidateUrl = useRef<string | null>(null);
  const [draft, setDraft] = useState<BannerDraft>(() => emptyDraft(scope));
  const latest = useRef(draft);
  const install = useCallback((next: BannerDraft) => { latest.current = next; setDraft(next); }, []);
  const releasePreview = useCallback(() => {
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = null;
  }, []);
  const releaseCandidate = useCallback(() => {
    if (candidateUrl.current) URL.revokeObjectURL(candidateUrl.current);
    candidateUrl.current = null;
  }, []);
  useEffect(() => {
    const current = lifecycle.current;
    current.mounted = true;
    releasePreview(); releaseCandidate(); install(emptyDraft(scope));
    return () => {
      current.mounted = false;
      current.revision += 1;
      releasePreview(); releaseCandidate();
    };
  }, [scope, releasePreview, releaseCandidate, install]);
  const active = useCallback(() => Boolean(profileId && isOpen && lifecycle.current.mounted && lifecycle.current.scope === scope), [profileId, isOpen, scope]);
  const reset = useCallback(() => {
    if (!active()) return;
    lifecycle.current.revision += 1;
    releasePreview(); releaseCandidate(); install(emptyDraft(scope));
  }, [active, scope, releasePreview, releaseCandidate, install]);
  const remove = useCallback(() => {
    if (!active()) return;
    lifecycle.current.revision += 1;
    releasePreview(); releaseCandidate();
    install({ ...emptyDraft(scope), banner: null, position: null });
  }, [active, scope, releasePreview, releaseCandidate, install]);
  const select = useCallback(async (file: File | null) => {
    if (!file || !active()) return false;
    const current = lifecycle.current;
    const revision = ++current.revision;
    const previous = latest.current.scope === scope ? latest.current : emptyDraft(scope);
    const fresh = () => active() && current.revision === revision;
    releaseCandidate();
    const rejection = validateBannerFile(file);
    if (rejection) {
      install({ ...previous, crop: null, error: rejection, busy: false, preparing: false });
      return false;
    }
    install({ ...previous, crop: null, error: null, busy: true, preparing: true });
    try {
      const dimensions = await readImageDimensions(file);
      if (!fresh()) return false;
      if (!dimensions || ![dimensions.widthPixels, dimensions.heightPixels].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error(BANNER_UNREADABLE);
      candidateUrl.current = URL.createObjectURL(file);
      install({
        ...previous, error: null, busy: true, preparing: false,
        crop: {
          id: revision, source: file, position: CENTER_IMAGE_POSITION, savedPosition: CENTER_IMAGE_POSITION,
          candidate: { file, fileName: file.name, sizeBytes: file.size, ...dimensions },
        },
      });
      return true;
    } catch {
      if (fresh()) {
        releaseCandidate();
        install({ ...previous, crop: null, error: BANNER_UNREADABLE, busy: false, preparing: false });
      }
      return false;
    }
  }, [active, scope, releaseCandidate, install]);
  const reposition = useCallback((sourceUrl?: string | null, position?: ImagePosition | null) => {
    if (!active()) return false;
    const previous = latest.current.scope === scope ? latest.current : emptyDraft(scope);
    if (previous.busy || previous.banner === null) return false;
    const source = previous.banner?.file ?? sourceUrl;
    if (!source) return false;
    const savedPosition = normalizeImagePosition(position);
    const id = ++lifecycle.current.revision;
    install({ ...previous, error: null, busy: true, preparing: false, crop: {
      id, source, savedPosition,
      position: previous.position === undefined ? savedPosition : normalizeImagePosition(previous.position),
      sourceUrl: previous.banner ? undefined : sourceUrl ?? undefined,
    } });
    return true;
  }, [active, scope, install]);
  const cancelCrop = useCallback((id: number) => {
    if (!active() || latest.current.crop?.id !== id) return;
    lifecycle.current.revision += 1;
    releaseCandidate();
    install({ ...latest.current, crop: null, busy: false, preparing: false });
  }, [active, releaseCandidate, install]);
  const cancelPending = useCallback(() => {
    if (!active() || !latest.current.busy) return;
    lifecycle.current.revision += 1;
    releaseCandidate();
    install({ ...latest.current, crop: null, busy: false, preparing: false });
  }, [active, releaseCandidate, install]);
  const applyCrop = useCallback((id: number, position: ImagePosition) => {
    const previous = latest.current;
    const crop = previous.crop;
    if (!active() || !crop || crop.id !== id || lifecycle.current.revision !== id || !isValidBannerPosition(position)) return false;
    lifecycle.current.revision += 1;
    const nextPosition = samePosition(position, CENTER_IMAGE_POSITION) ? null : { ...position };
    if (crop.candidate) {
      releasePreview();
      ownedUrl.current = candidateUrl.current;
      candidateUrl.current = null;
      install({ ...previous, banner: crop.candidate, previewUrl: ownedUrl.current, position: nextPosition, sourceUrl: undefined, crop: null, error: null, busy: false, preparing: false });
    } else {
      const changed = Boolean(previous.banner) || !samePosition(position, crop.savedPosition);
      install({ ...previous, position: changed ? nextPosition : undefined, sourceUrl: changed ? crop.sourceUrl : undefined, crop: null, error: null, busy: false, preparing: false });
    }
    return true;
  }, [active, releasePreview, install]);
  const current = draft.scope === scope ? draft : emptyDraft(scope);
  return {
    banner: current.banner, position: current.position, sourceUrl: current.sourceUrl, previewUrl: current.previewUrl,
    crop: current.crop, error: current.error, busy: current.busy, preparing: current.preparing,
    dirty: current.banner !== undefined || current.position !== undefined,
    select, reposition, applyCrop, cancelCrop, cancelPending, remove, reset,
  };
}
