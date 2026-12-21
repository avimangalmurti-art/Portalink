import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useServices } from '../../contexts/ServicesContext';
import { canBeCover, canPreviewLocally, detectAsset, initialProcessingState } from './assetTypes';
import type { MediaPreparationState, MediaRejectionCode, PreparedMedia, UploadCapability } from '../../types/publishing';
import { readImageDimensions } from '../../utils/imageMetadata';
import type { ProjectCoverFrame } from '../../types/domain';
import { reorderPhotoSlots } from './reorderPhotoSlots';
import { readPresentationMediaMetadata } from './readPresentationMediaMetadata';
import type { ProjectFileRole, ProjectPresentationPlan } from '../../types/projectPresentation';

/**
 * Universal local asset preparation. NOTHING IS UPLOADED.
 *
 * A project is an ordered collection of assets of any family, so this hook is
 * deliberately format-agnostic: it detects what each file is, validates it
 * against that family's limit, keeps the ordering and cover the creator
 * chooses, and owns every object URL it creates. It reports the upload
 * capability from `MediaService` rather than assuming one, so a real
 * implementation adds uploading/progress/retry without rewriting this UI.
 */
const MAX_ASSETS = 105;

function rejectionMessage(code: MediaRejectionCode, detail: string): string {
  switch (code) {
    case 'too_large':
      return `${detail} is too large for its format.`;
    case 'too_many':
      return `A project can hold up to ${detail} files.`;
    case 'unsupported_type':
      return `${detail} could not be identified.`;
    default:
      return 'That file could not be read. Choose another.';
  }
}
function defaultCoverPage(item: PreparedMedia): PreparedMedia {
  // Only native documents have a page renderer here. A converted source such
  // as DOCX must not be presented as though its first page was generated.
  return item.isCover && item.family === 'document' && item.capability === 'native' && item.metadata?.coverPageNumber === undefined
    ? { ...item, metadata: { ...item.metadata, coverPageNumber: 1 } }
    : item;
}
function reindex(items: PreparedMedia[]): PreparedMedia[] {
  const ordered = items.map((item, index) => ({
    ...item,
    order: index
  }));
  // A project always has a cover if anything in it can be one.
  if (ordered.some((item) => item.isCover && canBeCover(item.family, item.capability))) {
    return ordered.map((item) => ({
      ...item,
      isCover: item.isCover && canBeCover(item.family, item.capability)
    })).map(defaultCoverPage);
  }
  const suggested = ordered.find((item) => canBeCover(item.family, item.capability));
  return ordered.map((item) => ({
    ...item,
    isCover: item.id === suggested?.id
  })).map(defaultCoverPage);
}
export function useMediaPreparation() {
  const {
    media: mediaService
  } = useServices();
  const [items, setItems] = useState<PreparedMedia[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [capability, setCapability] = useState<UploadCapability | null>(null);
  // Ownership can be handed to a published project, which keeps its preview
  // alive; anything still owned here is revoked on unmount.
  const ownedUrlsRef = useRef<string[]>([]);
  const preparationGenerationRef = useRef(0);
  const hasReleasedRef = useRef(false);
  useEffect(() => {
    let isCurrent = true;
    mediaService.getUploadCapability().then((next) => {
      if (isCurrent) {
        setCapability(next);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [mediaService]);
  useEffect(() => () => {
    preparationGenerationRef.current += 1;
    if (hasReleasedRef.current) {
      return;
    }
    ownedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    ownedUrlsRef.current = [];
  }, []);
  const revoke = useCallback((url: string | null) => {
    if (!url) {
      return;
    }
    URL.revokeObjectURL(url);
    ownedUrlsRef.current = ownedUrlsRef.current.filter((owned) => owned !== url);
  }, []);
  const select = useCallback((files: FileList | File[] | null, replaceId?: string) => {
    const chosen = files ? Array.from(files) : [];
    if (chosen.length === 0) {
      return;
    }
    setIsSelecting(true);
    const generation = ++preparationGenerationRef.current;
    setError(null);
    const room = replaceId ? 1 : MAX_ASSETS - items.length;
    if (chosen.length > room) {
      setError(rejectionMessage('too_many', String(MAX_ASSETS)));
      setIsSelecting(false);
      return;
    }
    const candidates = chosen.map((file) => ({
      file,
      detected: detectAsset(file)
    }));
    const preparedUrls: string[] = [];
    void Promise.all(candidates.map(async ({ file, detected }): Promise<PreparedMedia> => {
        const previewUrl = canPreviewLocally(detected.family, detected.capability) ? URL.createObjectURL(file) : null;
        if (previewUrl) {
          ownedUrlsRef.current.push(previewUrl);
          preparedUrls.push(previewUrl);
        }
        const dimensions = detected.family === 'image' ? await readImageDimensions(file) : null;
        const presentationMetadata = await readPresentationMediaMetadata(file, detected.family, previewUrl);
        return {
          id: `asset-${crypto.randomUUID()}`,
          file,
          fileName: file.name,
          displayTitle: file.name,
          sizeBytes: file.size,
          mimeType: file.type,
          family: detected.family,
          typeLabel: detected.typeLabel,
          capability: detected.capability,
          processingState: initialProcessingState(detected.capability),
          order: 0,
          isCover: false,
          previewUrl,
          metadata: { ...dimensions, ...presentationMetadata }
        };
      })).then((prepared) => {
      if (generation !== preparationGenerationRef.current) { preparedUrls.forEach(revoke); return; }
      setItems((current) => {
        if (!replaceId) {
          return reindex([...current, ...prepared]);
        }
        return reindex(current.map((item) => {
          if (item.id !== replaceId) {
            return item;
          }
          revoke(item.previewUrl);
          // Replacing keeps the slot and the cover role it held.
          return {
            ...prepared[0],
            isCover: item.isCover
          };
        }));
      });
    }).catch(() => {
        preparedUrls.forEach(revoke);
        if (generation === preparationGenerationRef.current) setError(rejectionMessage('unreadable', ''));
      }).finally(() => {
        if (generation === preparationGenerationRef.current) setIsSelecting(false);
    });
  }, [items.length, revoke]);
  const remove = useCallback((mediaId: string) => {
    setError(null);
    setItems((current) => reindex(current.filter((item) => {
      if (item.id !== mediaId) {
        return true;
      }
      revoke(item.previewUrl);
      return false;
    })));
  }, [revoke]);
  const clear = useCallback(() => {
    preparationGenerationRef.current += 1;
    setIsSelecting(false);
    setError(null);
    setItems((current) => {
      current.forEach((item) => revoke(item.previewUrl));
      return [];
    });
  }, [revoke]);
  /** Presentation order is the order visitors will experience the work in. */
  const reorder = useCallback((fromIndex: number, toIndex: number) => {
    setItems((current) => {
      if (toIndex < 0 || toIndex >= current.length || fromIndex === toIndex) {
        return current;
      }
      const next = [...current];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return reindex(next);
    });
  }, []);
  const moveImage = useCallback((mediaId: string, direction: -1 | 1) => {
    setItems((current) => {
      const index = current.findIndex(item => item.id === mediaId && item.family === 'image');
      if (index < 0) return current;

      let nextIndex = index + direction;
      while (nextIndex >= 0 && nextIndex < current.length && current[nextIndex].family !== 'image') {
        nextIndex += direction;
      }
      if (nextIndex < 0 || nextIndex >= current.length) return current;

      // Swap the photos in place without shifting any of the other media.
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return reindex(next);
    });
  }, []);
  const reorderImages = useCallback((movingId: string, targetId: string) => {
    setItems(current => {
      const next = reorderPhotoSlots(current, item => item.family === 'image', movingId, targetId);
      return next === current ? current : reindex(next);
    });
  }, []);
  const setCover = useCallback((mediaId: string) => {
    setItems((current) => {
      const target = current.find(item => item.id === mediaId);
      if (!target || !canBeCover(target.family, target.capability)) return current;
      if (current.every((item) => item.isCover === (item.id === mediaId))) {
        return current;
      }
      return reindex(current.map((item) => ({
        ...item,
        isCover: item.id === mediaId
      })));
    });
  }, []);
  const setPageCount = useCallback((mediaId: string, pageCount: number, size?: { widthPixels: number; heightPixels: number }) => {
    if (!Number.isInteger(pageCount) || pageCount < 1) return;
    setItems((current) => current.map((item) => item.id !== mediaId || (item.metadata?.pageCount === pageCount && (!size || item.metadata?.widthPixels === size.widthPixels && item.metadata.heightPixels === size.heightPixels)) ? item : {
      ...item, metadata: { ...item.metadata, pageCount, ...size },
    }));
  }, []);
  const setCoverPage = useCallback((mediaId: string, pageNumber: number, pageCount?: number, frame?: ProjectCoverFrame) => {
    const safePageCount = pageCount && Number.isInteger(pageCount) && pageCount > 0 ? pageCount : undefined;
    const safePageNumber = Math.max(1, Math.min(Math.round(pageNumber), safePageCount ?? Number.MAX_SAFE_INTEGER));
    setItems((current) => {
      const target = current.find((item) => item.id === mediaId);
      if (!target || !canBeCover(target.family, target.capability)) {
        return current;
      }
      const nextPageCount = safePageCount ?? target.metadata?.pageCount;
      const changedPage = (target.metadata?.coverPageNumber ?? 1) !== safePageNumber;
      const coverFrame = frame ?? (changedPage ? { x: .5, y: .5, zoom: 1, aspectRatio: target.metadata?.coverFrame?.aspectRatio ?? 4 / 3 } : target.metadata?.coverFrame);
      const isUnchanged = current.every((item) => item.isCover === (item.id === mediaId))
        && target.metadata?.coverPageNumber === safePageNumber
        && target.metadata?.pageCount === nextPageCount
        && target.metadata?.coverFrame === coverFrame;
      if (isUnchanged) {
        return current;
      }
      return reindex(current.map((item) => item.id === mediaId ? {
        ...item,
        isCover: true,
        metadata: {
          ...item.metadata,
          ...(nextPageCount ? { pageCount: nextPageCount } : {}),
          coverPageNumber: safePageNumber,
          coverFrame,
        },
      } : {
        ...item,
        isCover: false,
      }));
    });
  }, []);
  const setCoverFrame = useCallback((mediaId: string, coverFrame: ProjectCoverFrame, pageNumber?: number) => {
    setItems((current) => current.map((item) => item.id === mediaId && (pageNumber === undefined || (item.isCover && (item.metadata?.coverPageNumber ?? 1) === pageNumber)) ? {
      ...item,
      metadata: {
        ...item.metadata,
        coverFrame,
      },
    } : item));
  }, []);
  const rename = useCallback((mediaId: string, title: string) => {
    setItems((current) => current.map((item) => item.id === mediaId ? {
      ...item,
      displayTitle: title.trim() || item.fileName
    } : item));
  }, []);
  const assignPresentation = useCallback((plan: ProjectPresentationPlan, roles?: Record<string, ProjectFileRole>) => {
    setItems(current => current.map(item => ({ ...item, metadata: {
      ...item.metadata,
      projectPresentation: plan,
      projectRole: roles?.[item.id] ?? item.metadata?.projectRole ?? 'unassigned',
    } })));
  }, []);
  const setPresentationMetadata = useCallback((mediaId: string, patch: Pick<NonNullable<PreparedMedia['metadata']>, 'projectRole' | 'relativePath'>) => {
    setItems(current => current.map(item => item.id === mediaId ? { ...item, metadata: { ...item.metadata, ...patch } } : item));
  }, []);
  /**
   * Hands the previews to a published project. After this the hook stops
   * revoking them, so the work still renders for the rest of the session.
   */
  const releaseOwnership = useCallback(() => {
    hasReleasedRef.current = true;
    ownedUrlsRef.current = [];
  }, []);
  const restore = useCallback((saved: PreparedMedia[]) => {
    preparationGenerationRef.current += 1;
    const generation = preparationGenerationRef.current;
    setIsSelecting(false);
    ownedUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    ownedUrlsRef.current = [];
    hasReleasedRef.current = false;
    const restored = reindex(saved.map(item => {
      const previewUrl = canPreviewLocally(item.family, item.capability) ? URL.createObjectURL(item.file) : null;
      if (previewUrl) ownedUrlsRef.current.push(previewUrl);
      return { ...item, previewUrl };
    }));
    setItems(restored);
    // Older device drafts predate role-aware metadata. Inspect their retained
    // originals locally so selecting a soundtrack/model never requires another
    // upload merely to learn its duration or resource references.
    const inspect = restored.filter(item => ((item.family === 'audio' || item.family === 'video') && item.metadata?.durationSeconds === undefined)
      || (item.family === 'model' && item.metadata?.modelResourceUris === undefined));
    if (inspect.length) {
      setIsSelecting(true);
      void Promise.all(inspect.map(async item => ({ id: item.id, metadata: await readPresentationMediaMetadata(item.file, item.family, item.previewUrl) }))).then(facts => {
        if (generation !== preparationGenerationRef.current) return;
        const byId = new Map(facts.map(fact => [fact.id, fact.metadata]));
        setItems(current => current.map(item => byId.has(item.id) ? { ...item, metadata: { ...byId.get(item.id), ...item.metadata,
          ...(byId.get(item.id)?.durationSeconds !== undefined ? { durationSeconds: byId.get(item.id)?.durationSeconds } : {}),
          ...(byId.get(item.id)?.modelResourceUris !== undefined ? { modelResourceUris: byId.get(item.id)?.modelResourceUris } : {}),
        } } : item));
      }).catch(() => { /* The originals stay available; role validation explains missing preview facts. */ })
        .finally(() => { if (generation === preparationGenerationRef.current) setIsSelecting(false); });
    }
  }, []);
  const cover = useMemo(() => items.find((item) => item.isCover) ?? null, [items]);
  const state: MediaPreparationState = error ? 'invalid' : isSelecting ? 'selecting' : items.length === 0 ? 'empty' : capability?.isAvailable ? 'ready' : 'upload-unavailable';
  return {
    items,
    restore,
    cover,
    error,
    state,
    capability,
    isFull: items.length >= MAX_ASSETS,
    maxAssets: MAX_ASSETS,
    isComplete: items.length > 0,
    select,
    remove,
    clear,
    reorder,
    moveImage,
    reorderImages,
    setCover,
    setPageCount,
    setCoverPage,
    setCoverFrame,
    rename,
    assignPresentation,
    setPresentationMetadata,
    releaseOwnership
  };
}
export type MediaPreparation = ReturnType<typeof useMediaPreparation>;
