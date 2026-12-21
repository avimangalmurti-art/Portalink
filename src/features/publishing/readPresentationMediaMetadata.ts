import type { ProjectAttachment } from '../../types/domain';
import type { AssetFamily } from '../../types/publishing';

type Metadata = NonNullable<ProjectAttachment['metadata']>;
const MAX_MODEL_JSON_BYTES = 16 * 1024 * 1024;

/** Inspect only the JSON descriptor; geometry and original bytes remain intact. */
export async function readModelResourceUris(file: File): Promise<string[] | undefined> {
  try {
    let json: string;
    if (/\.gltf$/i.test(file.name)) {
      if (file.size > MAX_MODEL_JSON_BYTES) return undefined;
      json = await file.text();
    } else if (/\.glb$/i.test(file.name)) {
      const header = new DataView(await file.slice(0, 20).arrayBuffer());
      if (header.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(16, true) !== 0x4e4f534a) return undefined;
      const length = header.getUint32(12, true);
      if (length > MAX_MODEL_JSON_BYTES || 20 + length > file.size) return undefined;
      json = await file.slice(20, 20 + length).text();
    } else return undefined;
    const model = JSON.parse(json.trim()) as { asset?: { version?: string }; buffers?: Array<{ uri?: unknown }>; images?: Array<{ uri?: unknown }> };
    if (!model || !model.asset || model.asset.version !== '2.0') return undefined;
    const refs = [...(Array.isArray(model.buffers) ? model.buffers : []), ...(Array.isArray(model.images) ? model.images : [])];
    return [...new Set(refs.flatMap(item => typeof item?.uri === 'string' && !/^data:/i.test(item.uri) ? [item.uri] : []))];
  } catch { return undefined; }
}

/** Durations come from the browser decoder, never the filename or a guessed value. */
export function readMediaDuration(source: string, family: 'audio' | 'video'): Promise<number | undefined> {
  if (typeof document === 'undefined') return Promise.resolve(undefined);
  return new Promise(resolve => {
    const element = document.createElement(family);
    let finished = false;
    const finish = (duration?: number) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      element.onloadedmetadata = null;
      element.ondurationchange = null;
      element.onerror = null;
      element.removeAttribute('src');
      element.load();
      resolve(duration);
    };
    const read = () => { if (Number.isFinite(element.duration) && element.duration > 0) finish(element.duration); };
    const timeout = setTimeout(() => finish(), 10000);
    element.preload = 'metadata';
    element.onloadedmetadata = read;
    element.ondurationchange = read;
    element.onerror = () => finish();
    element.src = source;
    element.load();
  });
}

export async function readPresentationMediaMetadata(file: File, family: AssetFamily, source: string | null): Promise<Metadata> {
  const metadata: Metadata = { relativePath: file.webkitRelativePath || file.name };
  if ((family === 'audio' || family === 'video') && source) {
    const durationSeconds = await readMediaDuration(source, family);
    if (durationSeconds !== undefined) metadata.durationSeconds = durationSeconds;
  }
  if (family === 'model') {
    const uris = await readModelResourceUris(file);
    if (uris !== undefined) metadata.modelResourceUris = uris;
  }
  return metadata;
}
