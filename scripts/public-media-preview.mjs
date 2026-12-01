import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Local Vite serves the same public-media handler as the deployed worker. */
export function publicMediaPreviewPlugin({ supabaseUrl, publishableKey }) {
  return {
    name: 'portalink-public-media-preview',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = (request.url ?? '/').split('?')[0];
        const audio = pathname === '/api/public-project-audio';
        if (!audio && pathname !== '/media' && !pathname.startsWith('/media/')) return next();
        const controller = audio ? new AbortController() : null;
        const abort = () => controller?.abort();
        const disconnected = () => { if (!response.writableFinished) abort(); };
        if (audio) {
          request.once('aborted', abort);
          response.once('close', disconnected);
          // IncomingMessage's normal close can precede the streamed response.
          // Only a canceled request or unfinished response closes its audio work.
          if (request.aborted || response.destroyed) abort();
        }
        try {
          const handlers = await server.ssrLoadModule(audio ? '/src/server/publicProjectAudio.ts' : '/src/server/publicMedia.ts');
          // Unknown /media prefixes must not fall through to Vite's SPA shell.
          if (!audio && !handlers.isPublicMediaRoute(pathname)) {
            response.statusCode = 404;
            response.setHeader('cache-control', 'no-store');
            response.end();
            return;
          }
          const headers = new Headers();
          for (const name of audio ? ['range'] : ['accept', 'if-none-match']) {
            const value = request.headers[name];
            if (typeof value === 'string') headers.set(name, value);
          }
          const input = new Request(new URL(request.url, 'http://127.0.0.1'), {
            method: request.method ?? 'GET', headers, ...(controller ? { signal: controller.signal } : {}),
          });
          const result = audio
            ? await handlers.handlePublicProjectAudio(input, { supabaseUrl, publishableKey })
            : await handlers.handlePublicMedia(input, { supabaseUrl });
          response.statusCode = result.status;
          result.headers.forEach((value, name) => response.setHeader(name, value));
          if (!result.body) response.end();
          else await pipeline(Readable.fromWeb(result.body), response);
        } catch {
          if (response.destroyed) return;
          if (response.headersSent) response.destroy();
          else {
            response.statusCode = 502;
            response.setHeader('cache-control', 'no-store');
            response.end();
          }
        } finally {
          if (audio) {
            request.off('aborted', abort);
            response.off('close', disconnected);
          }
        }
      });
    },
  };
}
