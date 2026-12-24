import type { DraftMetadata, PersistedAttachment, PersistedMedia, PreparedMedia, ProjectDraft, PublishResult } from '../../types/publishing';
export type FirstProjectStage = 'files' | 'details' | 'review';
export type FirstProjectDraft = {
  updatedAt?: string; version: 1; accountId: string; profileId: string; draft: ProjectDraft;
  metadata: DraftMetadata; location: string; stage: FirstProjectStage;
  hasChosenLocation?: boolean; ignoreInferredLocation?: boolean;
  media: PreparedMedia[]; persisted: PersistedMedia[]; attachments: PersistedAttachment[];
  committed?: PublishResult;
};
type Stored = Omit<FirstProjectDraft, 'media'> & { key: string; media: Array<Omit<PreparedMedia, 'file' | 'previewUrl'> & { lastModified: number }> };
const queues = new Map<string, Promise<unknown>>();
// A completed/discarded draft cannot be resurrected by an older queued save.
const retiredDrafts = new Set<string>();
const keyFor = (accountId: string, profileId: string, draftId?: string) => `${accountId}:${profileId}${draftId ? `:${draftId}` : ''}`;
function serial<T>(key: string, run: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(run);
  queues.set(key, next);
  void next.finally(() => { if (queues.get(key) === next) queues.delete(key); }).catch(() => undefined);
  return next;
}
async function transaction<T>(mode: IDBTransactionMode, run: (tx: IDBTransaction, done: (value: T) => void) => void): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Local draft storage is unavailable. Keep this screen open.')); return; }
    const request = indexedDB.open('portalink-first-project', 1);
    let blocked = false;
    request.onupgradeneeded = () => { request.result.createObjectStore('drafts'); request.result.createObjectStore('files'); };
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(new Error('Close other upload tabs and try again.')); };
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['drafts', 'files'], mode);
      let value: T;
      tx.oncomplete = () => resolve(value);
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Your local draft could not be saved. Keep this screen open and try again.'));
      try { run(tx, result => { value = result; }); } catch (error) { tx.abort(); reject(error); }
    });
  } finally { db.close(); }
}
export function saveFirstProjectDraft(input: FirstProjectDraft, draftId?: string): Promise<void> {
  const key = keyFor(input.accountId, input.profileId, draftId);
  const identity = keyFor(input.accountId, input.profileId, input.draft.id);
  return serial(key, () => retiredDrafts.has(identity) ? Promise.resolve() : transaction<void>('readwrite', tx => {
    const drafts = tx.objectStore('drafts'), files = tx.objectStore('files');
    const get = drafts.get(key);
    get.onsuccess = () => {
      const previous = get.result as Stored | undefined;
      const oldIds = new Set(previous?.media.map(item => item.id));
      const ids = new Set(input.media.map(item => item.id));
      for (const id of oldIds) if (!ids.has(id)) files.delete(`${key}:${id}`);
      for (const item of input.media) if (!oldIds.has(item.id)) files.put(item.file, `${key}:${item.id}`);
      drafts.put({ ...input, key, media: input.media.map(({ file, previewUrl: _url, ...item }) => { void _url; return { ...item, lastModified: file.lastModified }; }) } satisfies Stored, key);
    };
  }));
}
export function readFirstProjectDraft(accountId: string, profileId: string, draftId?: string): Promise<FirstProjectDraft | null> {
  const key = keyFor(accountId, profileId, draftId);
  return serial(key, () => transaction<FirstProjectDraft | null>('readonly', (tx, done) => {
    const request = tx.objectStore('drafts').get(key);
    request.onsuccess = () => {
      const row = request.result as Stored | undefined;
      if (!row || row.version !== 1 || row.accountId !== accountId || row.profileId !== profileId || row.draft.profileId !== profileId) { done(null); return; }
      const media: PreparedMedia[] = [];
      if (!row.media.length) { done({ ...row, media }); return; }
      let pending = row.media.length;
      for (const item of row.media) {
        const fileRequest = tx.objectStore('files').get(`${key}:${item.id}`);
        fileRequest.onsuccess = () => {
          const blob = fileRequest.result as Blob | undefined;
          if (!(blob instanceof Blob)) { tx.abort(); return; }
          const file = blob instanceof File ? blob : new File([blob], item.fileName, { type: item.mimeType, lastModified: item.lastModified });
          media.push({ ...item, file, previewUrl: null });
          pending -= 1;
          if (!pending) done({ ...row, media: media.sort((a, b) => a.order - b.order) });
        };
      }
    };
  }));
}
export function clearFirstProjectDraft(accountId: string, profileId: string, draftId?: string): Promise<void> {
  const key = keyFor(accountId, profileId, draftId);
  return serial(key, () => transaction<void>('readwrite', tx => {
    const drafts = tx.objectStore('drafts');
    const get = drafts.get(key);
    get.onsuccess = () => {
      const previous = get.result as Stored | undefined;
      for (const item of previous?.media ?? []) tx.objectStore('files').delete(`${key}:${item.id}`);
      drafts.delete(key);
    };
  }));
}

export type DeviceDraft = Pick<FirstProjectDraft, 'draft' | 'metadata' | 'updatedAt' | 'stage' | 'committed'>;
/** Metadata only: listing drafts never reads their files or creates object URLs. */
export async function listDeviceDrafts(accountId: string, profileId: string, includeCommitted = false) {
 return transaction<DeviceDraft[]>('readonly',(tx,done)=>{
  const request=tx.objectStore('drafts').getAll();
  request.onsuccess=()=>done((request.result as Stored[]).filter(r=>r.version===1&&r.accountId===accountId&&r.profileId===profileId&&r.draft.profileId===profileId&&(includeCommitted||!r.committed)).map(r=>({draft:r.draft,metadata:r.metadata,stage:r.stage,updatedAt:r.updatedAt,committed:r.committed})));
 });
}

/** Offer only work in this creator's current Portals; never delete unavailable work. */
export function latestDeviceDraft(drafts: DeviceDraft[], categoryIds: string[], allowUnassigned = false): DeviceDraft | null {
 return [...drafts].filter(row=>categoryIds.includes(row.draft.categoryId) || (allowUnassigned && row.draft.localOnly === true && row.draft.categoryId === '' && !row.committed))
  .sort((a,b)=>Number(Boolean(b.committed))-Number(Boolean(a.committed))||(b.updatedAt??b.draft.createdAt).localeCompare(a.updatedAt??a.draft.createdAt))[0]??null;
}

/** Clear the legacy first-project alias only when it belongs to this draft. */
export async function clearDraftWorkspace(accountId:string,profileId:string,draftId:string, restoreOnFailure = false) {
 const identity=keyFor(accountId,profileId,draftId);
 retiredDrafts.add(identity);
 try {
  await clearFirstProjectDraft(accountId,profileId,draftId);
  const legacy=await readFirstProjectDraft(accountId,profileId);
  if(legacy?.draft.id===draftId)await clearFirstProjectDraft(accountId,profileId);
 } catch(error) {
  // A device-only draft still exists if its removal failed. It must remain
  // editable/saveable; remote-deleted drafts keep their resurrection guard.
  if(restoreOnFailure)retiredDrafts.delete(identity);
  throw error;
 }
}

/** File bytes and temporary URLs are not edits; authored content and reached step are. */
export function draftWorkspaceFingerprint(value: Pick<FirstProjectDraft,'metadata'|'location'|'hasChosenLocation'|'ignoreInferredLocation'|'stage'|'media'|'persisted'|'attachments'|'committed'> & {draft?: Pick<ProjectDraft,'id'|'categoryId'|'localOnly'>}) {
 const {draft,...contents}=value;
 // Checkpoint writes and restored/status snapshots may insert draft in a
 // different position. Its identity must serialize in one stable position.
 return JSON.stringify({...(draft?{draft:{id:draft.id,categoryId:draft.categoryId,localOnly:draft.localOnly}}:{}),...contents,media:value.media.map(({file,previewUrl,...item})=>{void previewUrl;return {...item,lastModified:file.lastModified};})});
}
