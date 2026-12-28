import { useCallback, useEffect, useRef, useState } from 'react';
import type { PreparedBanner } from '../../types/profile';
import { readImageDimensions } from '../../utils/imageMetadata';
import { BANNER_UNREADABLE, validateBannerFile } from './bannerValidation';

type BannerDraft = {
  scope: string;
  /** Omitted preserves the saved image; null explicitly removes it. */
  banner: PreparedBanner | null | undefined;
  previewUrl: string | null;
  error: string | null;
  busy: boolean;
};

export type BannerSelection = Omit<BannerDraft, 'scope'> & {
  dirty: boolean;
  select: (file: File | null) => Promise<boolean>;
  remove: () => void;
  reset: () => void;
};

const emptyDraft = (scope: string): BannerDraft => ({ scope, banner: undefined, previewUrl: null, error: null, busy: false });

/** A local image transaction. Only the profile service uploads the selected File. */
export function useBannerSelection(profileId: string | null, isOpen: boolean): BannerSelection {
  const scope = JSON.stringify([profileId, isOpen]);
  const lifecycle = useRef({ scope, revision: 0, mounted: false });
  // Invalidate old async work during the render that switches profiles, before
  // its effect cleanup. Scoped state prevents even one frame of the old preview.
  if (lifecycle.current.scope !== scope) {
    lifecycle.current.scope = scope;
    lifecycle.current.revision += 1;
  }
  const ownedUrl = useRef<string | null>(null);
  const [draft, setDraft] = useState<BannerDraft>(() => emptyDraft(scope));
  const releasePreview = useCallback(() => {
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = null;
  }, []);
  useEffect(() => {
    const current = lifecycle.current;
    current.mounted = true;
    releasePreview();
    setDraft(emptyDraft(scope));
    return () => {
      current.mounted = false;
      current.revision += 1;
      releasePreview();
    };
  }, [scope, releasePreview]);

  const reset = useCallback(() => {
    if (!lifecycle.current.mounted || lifecycle.current.scope !== scope) return;
    lifecycle.current.revision += 1;
    releasePreview();
    setDraft(emptyDraft(scope));
  }, [scope, releasePreview]);
  const remove = useCallback(() => {
    if (!profileId || !isOpen || !lifecycle.current.mounted || lifecycle.current.scope !== scope) return;
    lifecycle.current.revision += 1;
    releasePreview();
    setDraft({ ...emptyDraft(scope), banner: null });
  }, [profileId, isOpen, scope, releasePreview]);
  const select = useCallback(async (file: File | null) => {
    const current = lifecycle.current;
    if (!file || !profileId || !isOpen || !current.mounted || current.scope !== scope) return false;
    const revision = ++current.revision;
    const active = () => current.mounted && current.scope === scope && current.revision === revision;
    const rejection = validateBannerFile(file);
    if (rejection) {
      setDraft(previous => ({ ...(previous.scope === scope ? previous : emptyDraft(scope)), error: rejection, busy: false }));
      return false;
    }
    setDraft(previous => ({ ...(previous.scope === scope ? previous : emptyDraft(scope)), error: null, busy: true }));
    try {
      const dimensions = await readImageDimensions(file);
      if (!active()) return false;
      if (!dimensions || ![dimensions.widthPixels, dimensions.heightPixels].every(value => Number.isFinite(value) && value > 0)) {
        throw new Error(BANNER_UNREADABLE);
      }
      const previewUrl = URL.createObjectURL(file);
      releasePreview();
      ownedUrl.current = previewUrl;
      setDraft({
        scope, previewUrl, error: null, busy: false,
        banner: { file, fileName: file.name, sizeBytes: file.size, ...dimensions },
      });
      return true;
    } catch {
      if (active()) setDraft(previous => ({ ...(previous.scope === scope ? previous : emptyDraft(scope)), error: BANNER_UNREADABLE, busy: false }));
      return false;
    }
  }, [profileId, isOpen, scope, releasePreview]);
  const current = draft.scope === scope ? draft : emptyDraft(scope);
  return { banner: current.banner, previewUrl: current.previewUrl, error: current.error, busy: current.busy, dirty: current.banner !== undefined, select, remove, reset };
}
