import { byteRange, MANIFEST_SUFFIX, mediaResponse, partPath, readMultipartSpec } from '../../public/portalink-media-core.js';

type Row = Record<string, unknown>;
export type PublicProjectAudioOptions = { supabaseUrl: string; publishableKey: string; fetch?: typeof fetch };
const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const MAX_PARTS = 10_000; // 390 GiB, while bounding metadata/signing work per request.
const MAX_JSON_BYTES = 256 * 1024;
// Match the platform's audio-family detection without imposing another codec
// list. The native player decides which valid audio format the device supports.
const AUDIO_TYPE = /^audio\/[a-z\d][a-z\d.+_-]{0,126}$/;
const AUDIO_EXTENSIONS: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' };
const record = (value: unknown): Row | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : null;
const sameId = (left: unknown, right: unknown) => typeof left === 'string' && typeof right === 'string' && left.toLowerCase() === right.toLowerCase();
function safePath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 1024 && /^[a-z\d._/-]+$/i.test(value)
    && value.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..');
}
function configuredOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /^[a-z\d-]+\.supabase\.co$/i.test(url.hostname)
      && !url.port && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/' ? url.origin : null;
  } catch { return null; }
}
async function boundedJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_JSON_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Unavailable');
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let text = '', size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_JSON_BYTES) throw new Error('Unavailable');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { await reader.cancel().catch(() => undefined); }
}
function signedAddress(value: unknown, origin: string, path: string): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.startsWith('/object/') ? '/storage/v1' + value : value, origin);
    const expected = '/storage/v1/object/sign/project-media/' + path;
    return url.origin === origin && url.pathname === expected && !url.username && !url.password && !url.hash
      && url.searchParams.size === 1 && Boolean(url.searchParams.get('token')) ? url.href : null;
  } catch { return null; }
}

/** Native audio URL for public multipart files in browsers without service workers.
 * Every request rechecks anonymous visibility; private originals and viewer credentials
 * never pass through this endpoint. The existing range streamer bounds media memory. */
export async function handlePublicProjectAudio(request: Request, options: PublicProjectAudioOptions): Promise<Response> {
  const fail = (status: number) => new Response(request.method === 'HEAD' ? null : 'Audio unavailable.', {
    status, headers: { 'cache-control': 'private, no-store', 'content-type': 'text/plain;charset=utf-8', 'x-content-type-options': 'nosniff',
      ...(status === 405 ? { allow: 'GET, HEAD' } : {}) },
  });
  if (!['GET', 'HEAD'].includes(request.method)) return fail(405);
  const url = new URL(request.url), projectId = url.searchParams.get('project'), attachmentId = url.searchParams.get('attachment');
  if (url.pathname !== '/api/public-project-audio' || url.hash || url.searchParams.size !== 2 || !projectId || !UUID.test(projectId)
    || !safePath(attachmentId)) return fail(400);
  const origin = configuredOrigin(options.supabaseUrl);
  if (!origin || !options.publishableKey || options.publishableKey.startsWith('sb_secret_')) return fail(503);
  const fetcher = options.fetch ?? fetch;
  const metadataSignal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
  // Explicit inner joins also exclude a hidden category or private creator when
  // the project and attachment policies independently permit their row reads.
  const query = new URLSearchParams({
    select: 'id,project_id,kind,status,file_name,mime_type,size_bytes,storage_path,metadata,project:projects!project_attachments_project_id_fkey!inner(id,profile_id,category_id,is_hidden,profile:profiles!projects_profile_id_fkey!inner(id,is_private),category:portfolio_categories!projects_category_id_fkey!inner(id,profile_id,is_hidden))',
    id: `eq.${attachmentId}`, project_id: `eq.${projectId}`, kind: 'eq.audio', status: 'eq.ready', limit: '1',
    'project.is_hidden': 'eq.false', 'project.profile.is_private': 'eq.false', 'project.category.is_hidden': 'eq.false',
  });
  try {
    request.signal.throwIfAborted();
    const data = await boundedJson(await fetcher(`${origin}/rest/v1/project_attachments?${query}`, {
      headers: { apikey: options.publishableKey, accept: 'application/json', 'Cache-Control': 'no-store' }, credentials: 'omit', redirect: 'manual', signal: metadataSignal,
    }));
    if (!Array.isArray(data) || data.length !== 1) return fail(404);
    const row = record(data[0]), project = record(row?.project), profile = record(project?.profile), category = record(project?.category);
    const path = row?.storage_path, declaredType = typeof row?.mime_type === 'string' ? row.mime_type.split(';')[0].trim().toLowerCase() : '';
    const extension = typeof row?.file_name === 'string' ? /\.([a-z\d]+)$/i.exec(row.file_name)?.[1].toLowerCase() : undefined;
    // Browsers may leave File.type empty or generic for a known audio extension.
    // An explicit non-audio type must never acquire audio privileges by its name.
    const mimeType = !declaredType || declaredType === 'application/octet-stream'
      ? (extension ? AUDIO_EXTENSIONS[extension] ?? '' : '') : declaredType;
    const spec = readMultipartSpec(record(row?.metadata)?.multipart);
    if (!row || row.id !== attachmentId || !sameId(row.project_id, projectId) || row.kind !== 'audio' || row.status !== 'ready'
      || !project || !sameId(project.id, projectId) || project.is_hidden !== false || !UUID.test(String(project.profile_id))
      || !profile || !sameId(profile.id, project.profile_id) || profile.is_private !== false
      || !category || !UUID.test(String(category.id)) || !sameId(category.id, project.category_id)
      || !sameId(category.profile_id, profile.id) || category.is_hidden !== false
      || !safePath(path) || path.split('/').length !== 3 || !sameId(path.split('/')[0], profile.id) || !UUID.test(path.split('/')[1])
      || !path.endsWith(MANIFEST_SUFFIX) || !UUID.test(path.split('/')[2].slice(0, 36)) || path.split('/')[2][36] !== '-'
      || !spec || spec.partCount > MAX_PARTS || spec.sizeBytes !== row.size_bytes || typeof mimeType !== 'string' || !AUDIO_TYPE.test(mimeType)
      || typeof row.file_name !== 'string' || !row.file_name || row.file_name.length > 1024
      || Array.from(row.file_name).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return fail(404);
    const range = byteRange(request.headers.get('range'), spec.sizeBytes);
    if (!range) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${spec.sizeBytes}`, 'cache-control': 'private, no-store' } });
    const urls: string[] = Array(spec.partCount).fill('');
    if (request.method !== 'HEAD') {
      const first = Math.floor(range.start / spec.partBytes), last = Math.floor(range.end / spec.partBytes);
      // Sign only the requested parts, at the same six-hour lifetime as the
      // existing viewer. No signed address is returned to the browser or cached.
      for (let start = first; start <= last; start += 100) {
        const paths = Array.from({ length: Math.min(100, last - start + 1) }, (_, index) => partPath(path, start + index));
        const signed = await boundedJson(await fetcher(`${origin}/storage/v1/object/sign/project-media`, {
          method: 'POST', headers: { apikey: options.publishableKey, 'content-type': 'application/json', 'Cache-Control': 'no-store' },
          body: JSON.stringify({ expiresIn: 6 * 60 * 60, paths }), credentials: 'omit', redirect: 'manual', signal: metadataSignal,
        }));
        if (!Array.isArray(signed) || signed.length !== paths.length) return fail(502);
        const returned = new Map<string, string>();
        for (const item of signed) {
          const entry = record(item);
          if (!entry || typeof entry.path !== 'string' || !paths.includes(entry.path) || returned.has(entry.path) || entry.error) return fail(502);
          const address = signedAddress(entry.signedURL, origin, entry.path);
          if (!address) return fail(502);
          returned.set(entry.path, address);
        }
        for (let index = 0; index < paths.length; index++) {
          const address = returned.get(paths[index]);
          if (!address) return fail(502);
          urls[start + index] = address;
        }
      }
    }
    request.signal.throwIfAborted();
    const response = await mediaResponse(request, { ...spec, urls, fileName: row.file_name, mimeType }, (address, init) => fetcher(address, {
      method: 'GET', headers: { Range: new Headers(init?.headers).get('range') ?? '', 'Cache-Control': 'no-store' }, signal: init?.signal,
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'manual',
    }));
    if (response.status >= 500) return fail(502);
    response.headers.set('x-robots-tag', 'noindex, nofollow');
    return response;
  } catch { return fail(502); }
}
