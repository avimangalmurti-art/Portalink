import type { ProjectAttachment } from '../../types/domain';

/** Resource paths belong to the upload, never to the signed Storage URL. */
export function modelResourcePath(path: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(path).replace(/\\/g, '/'); } catch { return null; }
  if (!decoded || decoded.startsWith('/') || /[:?#]/.test(decoded) || [...decoded].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  const parts: string[] = [];
  for (const part of decoded.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) return null; parts.pop(); }
    else parts.push(part);
  }
  return parts.length ? parts.join('/') : null;
}

/** Whitelist the main upload and the creator's matched resources. Unknown references fail closed. */
export function createModelResourceResolver(main: ProjectAttachment, resources: readonly ProjectAttachment[]): (url: string) => string {
  const source = main.sourceUrl;
  if (!source) throw new Error('The model source is unavailable.');
  const urls = new Map<string, string>([[source, source]]);
  const relativeMain = modelResourcePath(main.metadata?.relativePath ?? main.fileName);
  const directory = relativeMain?.includes('/') ? relativeMain.slice(0, relativeMain.lastIndexOf('/') + 1) : '';
  const byPath = new Map<string, ProjectAttachment[]>();
  for (const resource of resources) {
    const path = modelResourcePath(resource.metadata?.relativePath ?? resource.fileName);
    if (path) byPath.set(path, [...(byPath.get(path) ?? []), resource]);
  }
  for (const uri of main.metadata?.modelResourceUris ?? []) {
    if (/^data:/i.test(uri)) continue;
    const path = modelResourcePath(directory + uri);
    if (!modelResourcePath(uri) && !uri.startsWith('../')) throw new Error(`Unsupported model reference: ${uri}`);
    const matches = path ? byPath.get(path) : undefined;
    if (!matches || matches.length !== 1 || !matches[0].sourceUrl) throw new Error(`Missing or ambiguous model resource: ${uri}`);
    urls.set(uri, matches[0].sourceUrl);
    urls.set('./' + uri, matches[0].sourceUrl);
    urls.set(source.slice(0, source.lastIndexOf('/') + 1) + uri, matches[0].sourceUrl);
    try { urls.set(new URL(uri, source).href, matches[0].sourceUrl); } catch { /* A blob main is resolved by its original relative URI. */ }
  }
  return request => {
    const mapped = urls.get(request);
    if (mapped) return mapped;
    // GLTFLoader creates these for embedded buffer-view images; they make no network request.
    if (/^(?:data:|blob:)/i.test(request)) return request;
    throw new Error('This model references a resource outside its uploaded project files.');
  };
}
